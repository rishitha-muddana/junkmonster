import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { test } from 'node:test';
import { findBiggest, findCopies, onlyOuter, scan } from '../src/files.js';
import { Game, Start } from '../src/game.js';
import { groupPrograms, readWindowsList } from '../src/programs.js';
import { plain, wrap } from '../src/render.js';
import { makeRooms, practiceRooms } from '../src/rooms.js';
import { readKeys } from '../src/screen.js';
import { moveToTrash, putBack, readBinNote } from '../src/trash.js';
import { since, size } from '../src/words.js';

const linux = process.platform === 'linux' ? test : test.skip;
const base = mkdtempSync(join(tmpdir(), 'junkmonster-'));
process.env.XDG_DATA_HOME = join(base, 'data');
let made = 0;
/** A folder of practice files. Each letter is a different content, 200 KB long. */
function folder(files, age = 10) {
  const root = join(base, `home${++made}`);
  for (const [name, letter] of Object.entries(files)) {
    const path = join(root, name), days = letter.length > 1 ? +letter.slice(1) : age;
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, letter[0].repeat(200_000));
    utimesSync(path, new Date(Date.now() - days * 864e5), new Date(Date.now() - days * 864e5));
  }
  return root;
}
const names = (list, root) => list.map((f) => f.path.slice(root.length + 1)).sort();
const pairs = async (root) => (await findCopies((await scan([root])).files)).map((c) => [c.file.path.slice(root.length + 1), c.original.path.slice(root.length + 1)]);
const trashed = () => (existsSync(join(base, 'data/Trash/files')) ? readdirSync(join(base, 'data/Trash/files')) : []);
const quiet = { listPrograms: async () => [] };

test('leaves projects, hidden things, libraries, links and unfinished files alone', async () => {
  const root = folder({
    'a.zip': 'a', 'sub/b.zip': 'b', '.hidden/c.zip': 'c', '.d.zip': 'd', 'app/node_modules/e.zip': 'e', 'code/.git/config': 'f', 'code/g.zip': 'g',
    'py/pyproject.toml': 'h', 'py/deep/i.zip': 'i', 'Photos.photoslibrary/j.jpg': 'j', 'Game.app/k.bin': 'k', 'l.zip.crdownload': 'l',
  });
  symlinkSync(join(root, 'a.zip'), join(root, 'link.zip'));
  symlinkSync(join(root, 'code'), join(root, 'linked'));
  writeFileSync(join(root, 'just-now.zip'), 'm'.repeat(200_000));
  writeFileSync(join(root, 'tiny.txt'), 'n');
  assert.deepEqual(names((await scan([root])).files, root), ['a.zip', 'sub/b.zip'].map((p) => join(p)));
});

test('only exact copies count, and the right one stays', async () => {
  const root = folder({ 'Documents/tax.pdf': 'a5', 'Downloads/tax.pdf': 'a90', 'Downloads/x.zip': 'b', 'Downloads/x (1).zip': 'b99', 'Downloads/x - Copy.zip': 'b99', 'other.zip': 'c' });
  const almost = Buffer.alloc(200_000, 'c');
  almost[100_000] = 1;
  writeFileSync(join(root, 'almost.zip'), almost);
  utimesSync(join(root, 'almost.zip'), 1e9, 1e9);
  linkSync(join(root, 'other.zip'), join(root, 'same-file-twice.zip'));
  assert.deepEqual((await pairs(root)).sort(), [
    [join('Downloads/tax.pdf'), join('Documents/tax.pdf')],
    [join('Downloads/x (1).zip'), join('Downloads/x.zip')],
    [join('Downloads/x - Copy.zip'), join('Downloads/x.zip')],
  ].sort());
});

test('never looks at one folder twice', () => {
  const root = folder({ 'in/a.zip': 'a' });
  assert.equal(onlyOuter([root, join(root, 'in'), root]).length, 1);
});

linux('the trash keeps the file, and where it came from', async () => {
  const root = folder({ 'my file é%.zip': 'a', 'deep/my file é%.zip': 'b' });
  await moveToTrash(join(root, 'my file é%.zip'));
  await moveToTrash(join(root, 'deep/my file é%.zip'));
  const kept = trashed().filter((n) => n.startsWith('my file'));
  assert.deepEqual(kept.sort(), ['my file é%.2.zip', 'my file é%.zip']);
  assert.equal(readFileSync(join(base, 'data/Trash/files/my file é%.2.zip'), 'utf8')[0], 'b');
  const note = readFileSync(join(base, 'data/Trash/info/my file é%.2.zip.trashinfo'), 'utf8');
  assert.equal(decodeURIComponent(note.match(/^Path=(.*)$/m)[1]), join(root, 'deep/my file é%.zip'));
  await assert.rejects(moveToTrash(root), /normal file/);
  await assert.rejects(moveToTrash('relative.zip'), /normal file/);
  assert.ok(existsSync(join(root, 'deep')));
});

linux('spitting out puts a file back, and never replaces one', async () => {
  const root = folder({ 'in/one.zip': 'a', 'in/two.zip': 'b', 'in/three.zip': 'c' }), at = (name) => join(root, 'in', name);
  const before = trashed().length;
  const one = await moveToTrash(at('one.zip')), two = await moveToTrash(at('two.zip')), three = await moveToTrash(at('three.zip'));
  await putBack(one);
  assert.equal(readFileSync(at('one.zip'), 'utf8')[0], 'a');
  assert.ok(!existsSync(one.note) && !existsSync(one.now));
  await assert.rejects(putBack(one), /can't find it/);
  writeFileSync(at('two.zip'), 'something new');
  await assert.rejects(putBack(two), /another file with that name/);
  assert.equal(readFileSync(at('two.zip'), 'utf8'), 'something new');
  renameSync(join(root, 'in'), join(root, 'elsewhere'));
  await assert.rejects(putBack(three), /folder is gone/);
  assert.equal(trashed().length, before + 2);
});

test('reads the notes in the Windows Recycle Bin', () => {
  const path = 'C:\\Users\\Zoë\\Downloads\\photos (1).zip', when = Date.UTC(2026, 11, 24, 10);
  const note = Buffer.alloc(28 + (path.length + 1) * 2);
  note.writeBigInt64LE(2n, 0);
  note.writeBigInt64LE(BigInt(when + 11_644_473_600_000) * 10_000n, 16);
  note.writeInt32LE(path.length + 1, 24);
  note.write(path, 28, 'utf16le');
  assert.deepEqual(readBinNote(note), { when, path });
});

// Only on the test machines, because this uses the real trash of the computer.
(process.env.JUNKMONSTER_REAL_TRASH ? test : test.skip)('the real trash takes a file and gives it back', async () => {
  const path = join(folder({ 'practice é (1).zip': 'q' }), 'practice é (1).zip');
  const receipt = await moveToTrash(path);
  assert.ok(!existsSync(path) && receipt.now);
  await putBack(receipt);
  assert.equal(readFileSync(path, 'utf8'), 'q'.repeat(200_000));
});

linux('a copy only goes if it is still a copy and the original is still there', async () => {
  const start = async () => {
    const root = folder({ 'keep.zip': 'a', 'keep (1).zip': 'a', 'keep (2).zip': 'a' });
    const { rooms } = makeRooms([root], { doing: { ...(await real()), ...quiet } });
    return { root, room: rooms[1], items: await rooms[1].items };
  };
  let { root, room, items } = await start();
  assert.equal(items.length, 2);
  writeFileSync(items[0].file.path, 'changed');
  await assert.rejects(room.feed(items[0]), /has changed since/);
  assert.ok(existsSync(items[0].file.path));

  ({ root, room, items } = await start());
  const { mtime, atime } = { mtime: new Date(items[0].original.mtimeMs), atime: new Date() };
  writeFileSync(join(root, 'keep.zip'), 'z'.repeat(200_000)); // same size and time, other content
  utimesSync(join(root, 'keep.zip'), atime, mtime);
  await assert.rejects(room.feed(items[0]), /isn't a copy any more/);
  assert.ok(existsSync(items[0].file.path));

  ({ root, room, items } = await start());
  await moveToTrash(join(root, 'keep.zip'));
  await assert.rejects(room.feed(items[0]), /isn't a copy any more/);
  assert.ok(existsSync(items[0].file.path));

  ({ root, room, items } = await start());
  await room.feed(items[0]);
  await room.feed(items[1]);
  assert.deepEqual(readdirSync(root), ['keep.zip']);
});

linux('the last one of its kind is never lost by surprise', async () => {
  const root = folder({ 'big.zip': 'a', 'big (1).zip': 'a' });
  const doing = { ...(await real()), ...quiet };
  const { files } = await scan([root]);
  // Pretend they are big enough for the dragon.
  doing.scan = async () => ({ files: files.map((f) => ({ ...f })) });
  const { rooms } = makeRooms([root], { doing });
  const copies = await rooms[1].items;
  const dragon = { file: files.find((f) => basename(f.path) === 'big.zip'), name: 'big.zip' };
  await rooms[2].feed(dragon); // the original goes first
  await assert.rejects(rooms[1].feed(copies[0]), /your last one/);
  assert.deepEqual(readdirSync(root), ['big (1).zip']);
  await rooms[2].spit(dragon); // with the original back, the copy may go
  await rooms[1].feed(copies[0]);
  assert.deepEqual(readdirSync(root), ['big.zip']);
  await rooms[1].spit(copies[0]);
  assert.deepEqual(readdirSync(root).sort(), ['big (1).zip', 'big.zip']);
});

linux('the original stays while its copy is being eaten, and the other way round', async () => {
  const root = folder({ 'film.mov': 'a', 'film (1).mov': 'a' }), base = await real();
  const [copy, original] = (await base.scan([root])).files.sort((a, b) => a.path.localeCompare(b.path));
  let compared, moved;
  const doing = {
    ...base, ...quiet, scan: async () => ({ files: [original, copy], unread: 0 }), findCopies: async () => [{ file: copy, original }],
    identical: () => new Promise((done) => (compared = () => done(true))), // two big files take a while
  };
  const dragon = { file: original, name: 'film.mov' };
  let { rooms } = makeRooms([root], { doing }), [item] = await rooms[1].items;
  const chest = rooms[1].feed(item);
  while (!compared) await new Promise(setImmediate);
  await assert.rejects(rooms[2].feed(dragon), /its copy is being eaten/);
  compared();
  await chest;
  assert.deepEqual(readdirSync(root), ['film.mov']);
  await rooms[1].spit(item);

  // Moving a file can take a while too, like when Windows asks if you're sure.
  ({ rooms } = makeRooms([root], { doing: { ...doing, moveToTrash: () => new Promise((done) => (moved = () => done({}))) } }));
  [item] = await rooms[1].items;
  const eating = rooms[2].feed(dragon);
  while (!moved) await new Promise(setImmediate);
  await assert.rejects(rooms[1].feed(item), /the original is being eaten/);
  moved();
  await eating;
  assert.ok(existsSync(copy.path));
});

linux("only says it's your last one when every copy is gone", async () => {
  const root = folder({ 'film.mov': 'a', 'film (1).mov': 'a', 'film (2).mov': 'a' }), doing = { ...(await real()), ...quiet };
  const files = (await doing.scan([root])).files.map((f) => ({ ...f, size: 2e7 })), original = files.find((f) => basename(f.path) === 'film.mov');
  const { rooms } = makeRooms([root], {
    doing: { ...doing, scan: async () => ({ files }), findCopies: async () => files.filter((f) => f !== original).map((file) => ({ file, original })), unchanged: async () => true, identical: async () => true },
  });
  const [copies, [film]] = [await rooms[1].items, await rooms[2].items];
  await rooms[1].feed(copies[0]);
  assert.doesNotMatch(rooms[2].ask(film), /last one/);
  await rooms[1].feed(copies[1]);
  assert.match(rooms[2].ask(film), /your last one/);
});

const real = async () => {
  const f = await import('../src/files.js');
  return { scan: f.scan, findCopies: f.findCopies, unchanged: f.unchanged, identical: f.identical, moveToTrash, putBack };
};

test('programs: only yours, never the ones that keep things running, never us', () => {
  const p = (pid, parent, name, mb, uid = 5) => ({ pid, parent, uid, memory: mb * 1e6, started: 'Thu Dec 24 10:00:00 2026', path: name });
  const all = [p(1, 0, 'systemd', 900, 0), p(10, 1, '/usr/bin/zsh', 300), p(11, 10, 'node', 200), p(20, 1, 'chrome', 300), p(21, 20, 'chrome', 200), p(22, 21, 'chrome', 100), p(30, 1, 'gnome-shell', 900), p(40, 1, 'mysqld', 900, 7), p(50, 1, 'small', 20), p(60, 1, 'slack', 90)];
  const found = groupPrograms(all, { me: 5, self: 11, platform: 'linux' });
  assert.deepEqual(found.map((g) => [g.name, g.memory / 1e6, g.parts, g.leaders.map((l) => l.pid)]), [['chrome', 600, 3, [20]], ['slack', 90, 1, [60]]]);
  const mac = [p(5, 1, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', 300), p(6, 5, '/Applications/Google Chrome.app/Contents/Frameworks/X.framework/Helpers/Google Chrome Helper.app/Contents/MacOS/Google Chrome Helper', 200), p(7, 1, '/System/Library/CoreServices/Finder.app/Contents/MacOS/Finder', 200), p(8, 1, '/usr/libexec/thing', 200), p(9, 1, '/System/Applications/Utilities/Terminal.app/Contents/MacOS/Terminal', 200)];
  assert.deepEqual(groupPrograms(mac, { me: 5, self: 99, platform: 'darwin', home: '/Users/me' }).map((g) => [g.name, g.parts]), [['Google Chrome', 2]]);
  const windows = readWindowsList(JSON.stringify([{ name: 'chrome', title: 'Google Chrome', memory: 9e8, parts: 9, started: 1, leaders: { pid: 4, started: '1' } }, { name: 'explorer', title: 'x', memory: 9e8, leaders: [] }, { name: 'tiny', memory: 5, leaders: [] }]));
  assert.deepEqual(windows.map((w) => [w.name, w.process, w.leaders.length]), [['Google Chrome', 'chrome', 1]]);
  assert.deepEqual(readWindowsList(''), []);
});

const wait = (ms) => new Promise((done) => setTimeout(done, ms));
async function playing() {
  const fed = [], { rooms } = practiceRooms();
  for (const room of rooms) room.feed = async (item) => (fed.push(item.name), `${item.name}!`);
  const game = new Game({ rooms, out: { write() {}, columns: 100, rows: 30, on() {}, off() {} }, depth: 'none' });
  await Promise.all(rooms.map((r) => r.items));
  await wait(5);
  return { game, fed };
}

test('nothing happens without a yes that had time to be read', async () => {
  const { game, fed } = await playing();
  for (const key of ['y', 'f', 'y', 'n', 'f', 'escape', 'y', 'f', 'u', 'k', 'down', 'enter', 'n', 'u', 'o']) game.key(key);
  await wait(400);
  game.key('y');
  assert.deepEqual(fed, []);
  game.key('f');
  await wait(400);
  game.key('y');
  game.key('y');
  await wait(5);
  assert.equal(fed.length, 1);
});

test('keep, spit out, and what happens when a monster refuses', async () => {
  const { game } = await playing();
  const feed = async () => {
    game.key('f');
    game.question.since -= 400;
    game.key('y');
    await wait(5);
  };
  game.key('2');
  const [first, second] = game.room.list;
  game.room.spit = async (item) => `${item.name} is back.`;
  await feed();
  assert.equal(first.state, 'eaten');
  assert.equal(game.item, second);
  game.key('u'); // nothing is decided about the second, so it's the first that comes back
  await wait(5);
  assert.equal(first.state, undefined);
  assert.equal(game.item, first);
  game.key('k');
  assert.equal(first.state, 'kept');
  game.room.feed = async () => {
    throw new Error('it has changed since I looked');
  };
  await feed();
  assert.equal(second.state, undefined);
  assert.match(game.message.text, /Yuck! .* stays: it has changed/);
});

test('pasted text presses no keys', () => {
  const memory = {};
  assert.deepEqual(readKeys('\x1b[200~kyky', memory), []);
  assert.deepEqual(readKeys('ky\x1b[201~q', memory), ['q']);
  assert.deepEqual(readKeys('\x1b[A\x1bOB\x1b[1;5CK\r\x1b'), ['up', 'down', 'k', 'enter', 'escape']);
});

test('every size of window draws, in every room and state', async () => {
  const { game } = await playing();
  for (const [cols, rows] of [[20, 5], [40, 16], [71, 24], [80, 24], [200, 60]]) {
    Object.assign(game.out, { columns: cols, rows });
    for (const key of ['1', 'f', 'n', 'k', '2', 'f', '3', 'down', 'k', 'k', 'k', 'k', 'k']) {
      game.last = performance.now() - 80;
      game.key(key);
      game.draw();
      assert.equal(game.lines.length >= rows, true);
    }
  }
  const start = new Start({ out: { write() {} }, depth: 'none' });
  for (const [columns, rows] of [[20, 5], [80, 24], [200, 60]]) {
    Object.assign(start.out, { columns, rows });
    start.last = performance.now();
    start.draw();
  }
  assert.deepEqual(wrap('one two three', 7), ['one two', 'three']);
  assert.equal(plain('nice\x1b[2J\x1b]0;title\x07\u202e.zip'), 'nice.zip');
});

test('a huge number of files of the same size never freezes it', async () => {
  const same = (size, count) => Array.from({ length: count }, (_, i) => ({ path: join(base, `none${size}`, `${i}`), root: base, size, mtimeMs: 1, dev: 1, ino: size + i }));
  let longest = 0, last = performance.now();
  const watch = setInterval(() => ((longest = Math.max(longest, performance.now() - last)), (last = performance.now())), 5);
  assert.deepEqual(await findCopies(same(200_000, 60_000)), []);
  clearInterval(watch);
  assert.ok(longest < 2000, `it stood still for ${Math.round(longest)} ms`);
});

test('reads no more files than it needs to fill the menu', async () => {
  const root = folder({ 'a.bin': 'a', 'b/a.bin': 'a' });
  for (const name of ['big.bin', 'b/big.bin']) writeFileSync(join(root, name), 'x'.repeat(300_000));
  for (const name of ['big.bin', 'b/big.bin']) utimesSync(join(root, name), new Date(0), new Date(0));
  const read = new Set(), { files } = await scan([root]);
  const copies = await findCopies(files, { most: 1, progress: (file) => read.add(file.size) });
  assert.deepEqual([copies.length, copies[0].file.size, [...read]], [1, 300_000, [300_000]]);
  assert.equal((await findCopies(files)).length, 2);
});

test('stops drawing when nobody plays, and wakes up on a key', async (t) => {
  const out = Object.assign(new EventEmitter(), { columns: 100, rows: 40, writes: 0, write() { this.writes++; } });
  const input = Object.assign(new EventEmitter(), { resume() {}, pause() {} }), pause = (ms) => new Promise((done) => setTimeout(done, ms));
  const start = new Start({ out, rest: 200 }), choice = start.play(input);
  t.after(() => start.leave('quit'));
  await pause(1500);
  assert.ok(start.resting);
  const before = out.writes;
  await pause(400);
  assert.equal(out.writes, before);
  input.emit('data', Buffer.from('x'));
  assert.ok(!start.resting && out.writes > before);
  await pause(1500);
  out.emit('resize');
  assert.ok(!start.resting);
  input.emit('data', Buffer.from('q'));
  assert.equal(await choice, 'quit');

  // Not while it is still looking
  const game = new Game({ rooms: [{ monster: 'chest', items: new Promise(() => {}) }], out });
  assert.ok(game.working);
});

test('says so when it may not look into a folder', async () => {
  const doing = { ...(await real()), ...quiet, scan: async () => ({ files: [], unread: 2 }) };
  const { rooms } = makeRooms([base], { doing });
  assert.match(await rooms[2].note(), /wasn't allowed to look into 2 folders/);
});

test('plain words', () => {
  assert.deepEqual([0, 999, 1500, 95e6, 5.2e9, 120e9].map(size), ['0 MB', '999 bytes', '2 KB', '95 MB', '5.2 GB', '120 GB']);
  assert.deepEqual([3e4, 6e4, 72e5, 9 * 864e5, 90 * 864e5, 800 * 864e5].map(since), ['less than a minute', '1 minute', '2 hours', '9 days', '2 months', '2 years']);
});

test('the source has no way to delete or force anything', () => {
  for (const name of readdirSync(new URL('../src/', import.meta.url))) {
    const text = readFileSync(new URL(`../src/${name}`, import.meta.url), 'utf8');
    assert.doesNotMatch(text, /\brm\(|rmSync|unlinkSync|rmdir|SIGKILL|taskkill|Stop-Process|Remove-Item|DeletePermanently/, name);
    for (const line of text.split('\n')) if (/unlink\(/.test(line)) assert.match(line, /unlink\((info|note)\)/);
  }
});

test('--list changes nothing, and mistakes get a clear message', () => {
  const root = folder({ 'a.zip': 'a', 'a (1).zip': 'a' });
  const cli = (...args) => spawnSync(process.execPath, [new URL('../bin/junkmonster.js', import.meta.url).pathname.replace(/^\/([A-Z]:)/, '$1'), ...args], { encoding: 'utf8' });
  assert.match(cli('--list', root).stdout, /a \(1\)\.zip/);
  assert.equal(readdirSync(root).length, 2);
  assert.match(cli(root).stderr, /need a terminal/);
  assert.match(cli('--wat').stderr, /don't know --wat/);
  assert.match(cli('/no/such/folder').stderr, /isn't a folder/);
});

test('two copies with the same number on Windows are still two copies', async () => {
  // NTFS puts more digits in a file's number than JavaScript can hold, so neighbours can come out equal.
  const number = (record) => Number((900n << 48n) | record);
  assert.equal(number(1001n), number(1002n));
  const { files } = await scan([folder({ 'trip.zip': 'a', 'trip (1).zip': 'a' })]);
  files.forEach((file, i) => (file.ino = number(1001n + BigInt(i))));
  assert.deepEqual((await findCopies(files)).map((c) => basename(c.file.path)), ['trip (1).zip']);
});

test('never offers to close the desktop itself, and tells time right', () => {
  const start = 'Mon Dec 28 10:00:00 2026';
  const desktops = ['niri', 'cosmic-comp', 'wayfire', 'labwc', 'openbox', 'qtile', 'gnome-session-b'];
  const all = [...desktops, 'slack'].map((path, i) => ({ pid: 100 + i, parent: 1, uid: 1000, memory: 9e7, started: start, path }));
  assert.deepEqual(groupPrograms(all, { me: 1000, self: 1, platform: 'linux' }).map((p) => p.name), ['slack']);
  assert.equal(since(60 * 86_400_000), '60 days');
  assert.equal(since(730.5 * 86_400_000), '24 months');
  assert.equal(since(731 * 86_400_000), '2 years');
});
