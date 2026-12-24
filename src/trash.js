// Moves one file to the trash, and takes it back out. Nothing here deletes a file for good.
import { existsSync, realpathSync } from 'node:fs';
import { lstat, mkdir, open, readFile, readdir, rename, unlink } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, dirname, extname, isAbsolute, join, parse, relative } from 'node:path';
import { call, powershell } from './system.js';

/** Returns a receipt, which putBack needs: { path, now, note }. */
export async function moveToTrash(path) {
  if (!isAbsolute(path) || !(await lstat(path)).isFile()) throw new Error("it isn't a normal file");
  const receipt = process.platform === 'win32' ? await onWindows(path) : process.platform === 'darwin' ? await onMac(path) : await onLinux(path);
  if (existsSync(path)) throw new Error('it is still there');
  return { path, ...receipt };
}

/** Puts a file back where it was. Never replaces anything. */
export async function putBack({ path, now, note }) {
  // A Mac doesn't let programs look into the trash, so there the Finder finds out.
  if (!now || (process.platform !== 'darwin' && !existsSync(now))) throw new Error("I can't find it in the trash any more");
  if (existsSync(path)) throw new Error('there is another file with that name there now');
  if (!existsSync(dirname(path))) throw new Error('its folder is gone');
  if (process.platform === 'darwin') return macPutBack(now, path);
  try {
    await rename(now, path);
  } catch {
    throw new Error("it couldn't be moved back");
  }
  if (note) await unlink(note).catch(() => {}); // only the trash's own note about it
}

async function onWindows(path) {
  const whole = realpathSync.native(path); // C:\Users\RISHIT~1 is C:\Users\rishitha, and the bin knows only the second
  // Network drives and memory sticks have no Recycle Bin, so Windows would delete the
  // file for good. AllDialogs makes Windows warn about anything too big for the bin.
  const script = `
    $p=$env:JUNKMONSTER_PATH
    if($p.StartsWith('\\\\')){throw 'NOBIN'}
    if((New-Object IO.DriveInfo ([IO.Path]::GetPathRoot($p))).DriveType -ne 'Fixed'){throw 'NOBIN'}
    Add-Type -AssemblyName Microsoft.VisualBasic
    [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile($p,'AllDialogs','SendToRecycleBin','ThrowException')`;
  try {
    await powershell(script, { JUNKMONSTER_PATH: path }, 10 * 60_000);
  } catch (error) {
    if (/NOBIN/.test(error.said)) throw new Error('that drive has no Recycle Bin');
    if (/OperationCanceled|cancel/i.test(error.said)) throw new Error('you cancelled it');
    throw new Error("Windows wouldn't move it. It may be open in another program");
  }
  return (await inRecycleBin(path, whole)) || {};
}

/** Reads a Recycle Bin note: when the file was thrown away, and where it was. */
export function readBinNote(data) {
  const version = data.readBigInt64LE(0), when = Number(data.readBigInt64LE(16) / 10_000n) - 11_644_473_600_000;
  const text = version === 2n ? data.subarray(28, 28 + data.readInt32LE(24) * 2) : data.subarray(24, 24 + 520);
  return { when, path: text.toString('utf16le').replace(/\0[^]*$/, '') };
}

/** In the bin, $Rabc.zip is a file and $Iabc.zip is the note about it. */
async function inRecycleBin(path, whole, bin = join(parse(path).root, '$Recycle.Bin')) {
  let newest = null;
  for (const owner of await readdir(bin).catch(() => []))
    for (const name of await readdir(join(bin, owner)).catch(() => [])) {
      if (!name.startsWith('$I')) continue;
      try {
        const note = join(bin, owner, name), found = readBinNote(await readFile(note)), now = join(bin, owner, `$R${name.slice(2)}`);
        if ([path, whole].some((p) => p.toLowerCase() === found.path.toLowerCase()) && existsSync(now) && !(newest?.when > found.when)) newest = { when: found.when, now, note };
      } catch {} // someone else's, or not a note
    }
  return newest && { now: newest.now, note: newest.note };
}

const finder = (lines, args) => call('osascript', [...['on run argv', 'tell application "Finder"', ...lines, 'end tell', 'end run'].flatMap((line) => ['-e', line]), ...args]);

async function onMac(path) {
  try {
    const now = await finder(['set thrown to delete (POSIX file (item 1 of argv) as alias)', 'try', 'return POSIX path of (thrown as alias)', 'on error', 'return ""', 'end try'], [path]);
    return { now: now.replace(/\n$/, '') };
  } catch {
    throw new Error("your Mac wouldn't move it. It may have to allow this in System Settings, under Privacy & Security, Automation");
  }
}

async function macPutBack(now, path) {
  try {
    await finder(['set moved to move (POSIX file (item 1 of argv) as alias) to folder (POSIX file (item 2 of argv) as alias)', 'if name of moved is not item 3 of argv then set name of moved to item 3 of argv'], [now, dirname(path), basename(path)]);
  } catch {
    if (!existsSync(path)) throw new Error("your Mac wouldn't move it back");
  }
}

/** The standard Linux trash: the file, plus a note on where it came from so it can be put back. */
async function onLinux(path) {
  const data = process.env.XDG_DATA_HOME && isAbsolute(process.env.XDG_DATA_HOME) ? process.env.XDG_DATA_HOME : join(homedir(), '.local', 'share');
  const { dev } = await lstat(path);
  let trash = join(data, 'Trash'), from = path;
  await mkdir(data, { recursive: true });
  if ((await lstat(data)).dev !== dev) {
    // Another disk has a trash of its own, at its top folder.
    let top = dirname(path);
    while (dirname(top) !== top && (await lstat(dirname(top))).dev === dev) top = dirname(top);
    trash = join(top, `.Trash-${process.getuid()}`);
    from = relative(top, path);
  }
  try {
    for (const part of ['files', 'info']) await mkdir(join(trash, part), { recursive: true, mode: 0o700 });
    if ((await lstat(trash)).dev !== dev) throw new Error();
  } catch {
    throw new Error('there is no trash on that disk');
  }
  const time = new Date(Date.now() - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 19);
  const note = `[Trash Info]\nPath=${from.split('/').map(encodeURIComponent).join('/')}\nDeletionDate=${time}\n`;
  const ending = extname(path), stem = basename(path, ending);
  for (let n = 1; n < 10_000; n++) {
    const name = n === 1 ? stem + ending : `${stem}.${n}${ending}`, info = join(trash, 'info', `${name}.trashinfo`), target = join(trash, 'files', name);
    let handle;
    try {
      handle = await open(info, 'wx', 0o600); // fails if the name is taken
    } catch (error) {
      if (error.code === 'EEXIST') continue;
      throw new Error("the trash can't be written to");
    }
    try {
      await handle.writeFile(note);
      await handle.close();
      if (existsSync(target)) throw Object.assign(new Error(), { code: 'EEXIST' });
      await rename(path, target);
      return { now: target, note: info };
    } catch (error) {
      await unlink(info).catch(() => {}); // only our own note
      if (error.code === 'EEXIST') continue;
      throw new Error(error.code === 'EACCES' || error.code === 'EPERM' ? "you aren't allowed to move it" : "it couldn't be moved");
    }
  }
  throw new Error('the trash is full of files with that name');
}
