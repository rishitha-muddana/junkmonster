// Looks through your folders for big files and exact copies. Only ever reads.
import { createHash } from 'node:crypto';
import { existsSync, realpathSync } from 'node:fs';
import { lstat, open, readdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, dirname, extname, join, relative, sep } from 'node:path';

const SMALLEST_COPY = 100_000;
const SMALLEST_BIG = 10_000_000;
const CHUNK = 1 << 20;
const FRESH = 2 * 60_000; // may still be downloading or being saved

// Folders that look like one thing to you, or belong to a program. Removing a
// single file from inside one could break it.
const SKIP_NAMES = new Set(['node_modules', '__pycache__', 'site-packages', 'venv', 'AppData', 'Library', '$RECYCLE.BIN', 'System Volume Information', 'steamapps', 'lost+found']);
const SKIP_ENDINGS = new Set(['.app', '.bundle', '.framework', '.photoslibrary', '.musiclibrary', '.tvlibrary', '.imovielibrary', '.fcpbundle', '.lrdata', '.lrlibrary', '.sparsebundle', '.logicx', '.band', '.pvm', '.vmwarevm', '.utm', '.aplibrary']);
// A folder with one of these is a project, where files are there for a reason.
const PROJECT = new Set(['.git', 'package.json', 'pyvenv.cfg', 'Cargo.toml', 'go.mod', 'pom.xml', 'pyproject.toml', 'CMakeLists.txt']);
const UNFINISHED = new Set(['.crdownload', '.part', '.partial', '.download', '.tmp', '.opdownload']);

/** The folders people keep their own things in. */
export function personalFolders(home = homedir(), env = process.env) {
  const names = ['Desktop', 'Documents', 'Downloads', 'Pictures', 'Movies', 'Videos', 'Music'];
  const bases = [home, env.OneDrive, env.OneDriveConsumer].filter(Boolean);
  return onlyOuter(bases.flatMap((base) => names.map((name) => join(base, name))).filter((p) => existsSync(p)));
}

/** Drops folders that are inside another one, so nothing is looked at twice. */
export function onlyOuter(folders) {
  const real = [...new Set(folders.map((f) => realpathSync(f)))];
  return real.filter((f) => !real.some((other) => other !== f && f.startsWith(other.endsWith(sep) ? other : other + sep)));
}

export async function scan(roots, { progress = () => {}, stop = { now: false }, now = Date.now() } = {}) {
  const files = [];
  let unread = 0;
  for (const root of roots) {
    const device = (await lstat(root)).dev, waiting = [root];
    while (waiting.length && !stop.now) {
      const folder = waiting.pop();
      let entries;
      try {
        entries = await readdir(folder, { withFileTypes: true });
      } catch {
        unread++;
        continue;
      }
      if (folder !== root && entries.some((e) => PROJECT.has(e.name))) continue;
      for (const entry of entries) {
        const path = join(folder, entry.name), ending = extname(entry.name).toLowerCase();
        if (entry.name.startsWith('.') || SKIP_NAMES.has(entry.name) || SKIP_ENDINGS.has(ending)) continue;
        if (!entry.isDirectory() && !entry.isFile()) continue; // links and the like
        let info;
        try {
          info = await lstat(path);
        } catch {
          continue;
        }
        if (info.dev !== device) continue; // another disk
        if (info.isDirectory()) {
          waiting.push(path);
          continue;
        }
        // In the cloud and not on this computer: takes no space, and reading it would download it.
        if (!info.blocks && info.size > 4096) continue;
        if (info.size < SMALLEST_COPY || UNFINISHED.has(ending) || now - info.mtimeMs < FRESH) continue;
        files.push({ path, root, size: info.size, mtimeMs: info.mtimeMs, birthMs: info.birthtimeMs, dev: info.dev, ino: info.ino, names: info.nlink });
      }
      progress(files.length);
    }
  }
  return { files, unread };
}

/** Whether the file is still exactly the one that was looked at. */
export async function unchanged(file) {
  try {
    const info = await lstat(file.path);
    return info.isFile() && info.size === file.size && info.mtimeMs === file.mtimeMs && info.ino === file.ino && info.dev === file.dev;
  } catch {
    return false;
  }
}

async function hash(path, size, whole, stop, buffer) {
  const sum = createHash('sha256'), handle = await open(path, 'r');
  try {
    if (!whole) {
      for (const at of new Set([0, Math.max(0, size - 65536)])) {
        const { bytesRead } = await handle.read(buffer, 0, 65536, at);
        sum.update(buffer.subarray(0, bytesRead));
      }
      return sum.digest('hex');
    }
    for (let at = 0; ; ) {
      if (stop.now) return '';
      const { bytesRead } = await handle.read(buffer, 0, CHUNK, at);
      if (!bytesRead) return sum.digest('hex');
      sum.update(buffer.subarray(0, bytesRead));
      at += bytesRead;
    }
  } finally {
    await handle.close();
  }
}

/** Compares two files byte by byte. */
export async function identical(one, other) {
  const [a, b] = await Promise.all([open(one, 'r'), open(other, 'r').catch((e) => e)]);
  if (b instanceof Error) return await a.close(), false;
  try {
    const x = Buffer.allocUnsafe(CHUNK), y = Buffer.allocUnsafe(CHUNK);
    for (let at = 0; ; ) {
      const [p, q] = await Promise.all([a.read(x, 0, CHUNK, at), b.read(y, 0, CHUNK, at)]);
      if (p.bytesRead !== q.bytesRead || !x.subarray(0, p.bytesRead).equals(y.subarray(0, q.bytesRead))) return false;
      if (!p.bytesRead) return true;
      at += p.bytesRead;
    }
  } finally {
    await Promise.all([a.close(), b.close()]);
  }
}

const COPY_NAME = /( \(\d+\)|[ _-]+copy([ _-]?\d+| \(\d+\))?)$/i;
const looksCopied = (path) => {
  const name = basename(path, extname(path));
  return COPY_NAME.test(name) || /^copy of /i.test(name);
};
const born = (file) => Math.min(file.birthMs || Infinity, file.mtimeMs);
const inDownloads = (file) => /(^|[\\/])downloads([\\/]|$)/i.test(relative(dirname(file.root), dirname(file.path)));

/** The one to keep: not named like a copy, sorted away somewhere, the oldest. */
export const pickOriginal = (group) =>
  [...group].sort(
    (a, b) =>
      looksCopied(a.path) - looksCopied(b.path) || inDownloads(a) - inDownloads(b) || born(a) - born(b) ||
      a.path.length - b.path.length || (a.path < b.path ? -1 : 1),
  )[0];

const groupBy = (list, key) => {
  const groups = new Map();
  for (const item of list) {
    const group = groups.get(key(item));
    if (group) group.push(item);
    else groups.set(key(item), [item]);
  }
  return [...groups.values()].filter((g) => g.length > 1);
};

/** The extra copies, biggest first, with the original that stays. Stops reading once it has `most` of them. */
export async function findCopies(files, { stop = { now: false }, progress = () => {}, most = Infinity } = {}) {
  const found = [], buffer = Buffer.allocUnsafe(CHUNK);
  // Two names for one file on disk are not two copies. Windows gives files such long numbers that two of
  // them can look the same here, so it only counts for a file that says it has more than one name.
  const seen = new Set(), separate = files.filter((f) => !(f.names > 1) || (!seen.has(`${f.dev}:${f.ino}`) && seen.add(`${f.dev}:${f.ino}`)));
  for (const sameSize of groupBy(separate, (f) => f.size).sort((a, b) => b[0].size - a[0].size)) {
    if (found.length >= most) break; // the rest are smaller
    let groups = [sameSize];
    for (const whole of [false, true]) {
      const next = [];
      for (const group of groups) {
        const sums = [];
        for (const file of group) {
          if (stop.now) return [];
          progress(file);
          try {
            sums.push({ file, sum: await hash(file.path, file.size, whole, stop, buffer) });
          } catch {} // gone, or not ours to read
        }
        for (const same of groupBy(sums, (s) => s.sum)) next.push(same.map((s) => s.file));
      }
      groups = next;
    }
    for (const group of groups) {
      const original = pickOriginal(group);
      for (const file of group) if (file !== original) found.push({ file, original });
    }
  }
  return found;
}

export const findBiggest = (files) => files.filter((f) => f.size >= SMALLEST_BIG).sort((a, b) => b.size - a.size);
