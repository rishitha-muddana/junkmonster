// The three rooms: who lives there, what they eat, and what feeding them really does.
import { homedir } from 'node:os';
import { basename, dirname, join, relative } from 'node:path';
import { findBiggest, findCopies, identical, scan, unchanged } from './files.js';
import { closeProgram, listPrograms } from './programs.js';
import { showInFolder } from './system.js';
import { moveToTrash, putBack } from './trash.js';
import { kind, since } from './words.js';

const MOST = 8; // a longer list is a chore, not a meal

/** Where something is, starting from your home folder or from the folder you picked. */
const short = (path, root) => {
  const inside = relative(homedir(), path);
  return inside && !inside.startsWith('..') ? inside : join(basename(root), relative(root, path));
};
const cloud = (path) => (process.env.OneDrive && path.startsWith(process.env.OneDrive) ? ' It leaves OneDrive too.' : '');

const REAL = { scan, findCopies, listPrograms, closeProgram, moveToTrash, putBack, unchanged, identical, showInFolder };

export function makeRooms(folders, { doing = REAL } = {}) {
  const stop = { now: false };
  const eaten = new Map(); // path of a file in the trash -> the receipt to get it back
  const staying = [], leaving = new Set(); // originals whose copy is being eaten, and files the dragon is eating
  let looked = 0;
  const looking = doing.scan(folders, { stop, progress: (n) => (looked = n) });
  looking.catch(() => {}); // each room reports it

  const programs = {
    title: 'Slow programs', monster: 'ogre', color: [143, 212, 90], unit: 'memory',
    about: 'These use the most memory and slow your computer down. What the ogre eats gets closed.',
    empty: 'No program is using much memory, so the ogre is asleep.',
    busy: 'Asking it to close...', done: 'closed',
    ask: () => 'It gets closed, so save your work in it first.',
    async load() {
      return (await doing.listPrograms()).slice(0, MOST).map((program) => ({
        name: program.name, size: program.memory, program,
        detail: `Open for ${since(Date.now() - program.started)}${program.parts > 1 ? `, in ${program.parts} parts` : ''}`,
      }));
    },
    async feed(item) {
      return (await doing.closeProgram(item.program)) === 'gone' ? 'It was already closed.' : `${item.name} is closed.`;
    },
  };

  /** What the two rooms with files share. */
  const files = {
    unit: 'disk', busy: 'Checking it once more...', done: 'eaten',
    /** Something to say when it wasn't allowed to look everywhere. */
    async note() {
      const { unread } = await looking;
      return unread ? `I wasn't allowed to look into ${unread === 1 ? 'one folder' : `${unread.toLocaleString('en')} folders`}.` : '';
    },
    show: (item) => doing.showInFolder(item.file.path, dirname(item.file.path)),
    async eat(item) {
      eaten.set(item.file.path, await doing.moveToTrash(item.file.path));
      return `${item.name} is in the trash.`;
    },
    async spit(item) {
      await doing.putBack(eaten.get(item.file.path));
      eaten.delete(item.file.path);
      return `Bleh! ${item.name} is back where it was.`;
    },
  };

  const copies = {
    ...files, title: 'Duplicate files', monster: 'chest', color: [240, 180, 90],
    about: 'Exact copies of files you already have. The chest only eats the copies. The originals stay.',
    empty: 'You have no large duplicate files, so the chest is asleep.',
    ask: (item) => `This copy goes to the trash. ${short(item.original.path, item.original.root)} stays.${cloud(item.file.path)}`,
    status: () => (looked ? `Comparing files, ${looked.toLocaleString('en')} so far` : ''),
    async load() {
      const found = await doing.findCopies((await looking).files, { stop, most: MOST });
      return found.slice(0, MOST).map(({ file, original }) => ({
        name: basename(file.path), size: file.size, file, original,
        detail: `In ${short(dirname(file.path), file.root)}. Same as ${short(original.path, original.root)}`,
      }));
    },
    async feed(item) {
      if (eaten.has(item.original.path)) throw new Error('the original is in the trash, so this is your last one');
      if (leaving.has(item.original.path)) throw new Error('the original is being eaten right now');
      staying.push(item.original.path);
      try {
        if (!(await doing.unchanged(item.file))) throw new Error('it has changed since I looked');
        if (!(await doing.unchanged(item.original)) || !(await doing.identical(item.file.path, item.original.path)))
          throw new Error("the original has changed, so this isn't a copy any more");
        return await files.eat(item);
      } finally {
        staying.splice(staying.indexOf(item.original.path), 1);
      }
    },
  };

  const biggest = {
    ...files, title: 'Biggest files', monster: 'dragon', color: [255, 106, 85],
    about: 'The files taking up the most space. What the dragon eats goes to the trash.',
    empty: 'You have no very big files, so the dragon is asleep.',
    ask: (item) => `It goes to the trash. ${item.lastOne() ? 'Its copies are gone, so this is your last one.' : 'The dragon can spit it back out.'}${cloud(item.file.path)}`,
    status: () => (looked ? `Looking through your files, ${looked.toLocaleString('en')} so far` : ''),
    async load() {
      const list = findBiggest((await looking).files);
      const extra = new Map((await copies.items).map((c) => [c.file.path, c])); // copies have their own room
      return list.filter((file) => !extra.has(file.path)).slice(0, MOST).map((file) => ({
        name: basename(file.path), size: file.size, file,
        detail: `${kind(file.path)} in ${short(dirname(file.path), file.root)}, changed ${since(Date.now() - file.mtimeMs)} ago`,
        lastOne: () => {
          const its = [...extra.values()].filter((c) => c.original.path === file.path);
          return its.length > 0 && its.every((c) => eaten.has(c.file.path));
        },
      }));
    },
    async feed(item) {
      if (staying.includes(item.file.path)) throw new Error('its copy is being eaten right now');
      leaving.add(item.file.path);
      try {
        if (!(await doing.unchanged(item.file))) throw new Error('it has changed since I looked');
        return await files.eat(item);
      } finally {
        leaving.delete(item.file.path);
      }
    },
  };

  const rooms = [programs, copies, biggest];
  for (const room of rooms) {
    room.items = room.load();
    room.items.catch(() => {});
  }
  return { rooms, stop: () => (stop.now = true) };
}

/** Made-up things, so you can try it without anything real being touched. */
export function practiceRooms() {
  const now = Date.now(), home = homedir(), wait = (ms) => new Promise((done) => setTimeout(done, ms));
  const file = (path, mb, days) => {
    const time = now - days * 86_400_000;
    return { path: join(home, path), root: home, size: mb * 1e6, mtimeMs: time, birthMs: time };
  };
  const files = [
    file('Downloads/windows.iso', 5200, 760), file('Movies/holiday-2024.mp4', 3800, 508), file('Documents/backup.zip', 1500, 1100),
    file('Movies/birthday.mov', 910, 590), file('Pictures/photos.zip', 640, 300), file('Downloads/installer.exe', 95, 64),
  ];
  const report = file('Documents/report-final.pdf', 12, 20);
  const copies = [
    { file: file('Downloads/photos-copy.zip', 640, 40), original: files[4] },
    { file: file('Downloads/installer (1).exe', 95, 1), original: files[5] },
    { file: file('Downloads/report-final (2).pdf', 12, 3), original: report },
  ];
  const program = (name, mb, hours, parts) => ({ name, memory: mb * 1e6, started: now - hours * 3_600_000, parts, leaders: [] });
  const programs = [program('Docker Desktop', 2400, 220, 9), program('Chrome', 1900, 31, 24), program('Slack', 780, 9, 6)];
  return makeRooms([], {
    doing: {
      scan: async () => (await wait(600), { files, unread: 0 }),
      findCopies: async () => (await wait(500), copies),
      listPrograms: async () => programs,
      closeProgram: async () => (await wait(400), 'closed'),
      moveToTrash: async () => (await wait(250), {}),
      putBack: () => wait(150),
      unchanged: async () => true,
      identical: async () => true,
      showInFolder: async () => {
        throw new Error('this is only practice');
      },
    },
  });
}
