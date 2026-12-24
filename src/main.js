// Reads what was typed after `junkmonster`, and starts the right thing.
import { statSync } from 'node:fs';
import { resolve } from 'node:path';
import { onlyOuter, personalFolders } from './files.js';
import { Game, Start } from './game.js';
import { plain } from './render.js';
import { makeRooms, practiceRooms } from './rooms.js';
import { VERSION } from './version.js';
import { size } from './words.js';

const HELP = `Junk Monster: feed your junk to a hungry monster.

  junkmonster                 look in your Desktop, Documents, Downloads, Pictures,
                              Movies or Videos, and Music folders
  junkmonster <folder>        look in this folder instead
  junkmonster --practice      try it with made-up files and programs

  --list                      only show what it finds, and change nothing
  --still                     no movement
  --help, --version

It asks before everything it does. Files go to the trash, never further, and
programs are asked to close, never forced.`;

const FLAGS = ['--practice', '--list', '--still', '--help', '-h', '--version', '-v'];

class Mistake extends Error {}

/** `app` is true for the version you double-click, whose window closes when it's done. */
export async function main(args, { app = false } = {}) {
  if (app && process.stdout.isTTY) {
    process.title = 'Junk Monster';
    process.stdout.write('\x1b[8;34;112t'); // asks the window for more room
  }
  let left = false;
  try {
    left = await start(args);
  } catch (error) {
    if (!(error instanceof Mistake)) throw error;
    process.stderr.write(`junkmonster: ${error.message}\n`);
    process.exitCode = 2;
  }
  if (app && !left && process.stdin.isTTY) await windowStays();
  process.exit();
}

/** Returns true if you left before anything started. */
async function start(args) {
  const flags = new Set(args.filter((arg) => arg.startsWith('-'))), given = args.filter((arg) => !arg.startsWith('-'));
  for (const flag of flags) if (!FLAGS.includes(flag)) throw new Mistake(`I don't know ${flag}. Try junkmonster --help`);
  if (flags.has('--help') || flags.has('-h')) return console.log(HELP);
  if (flags.has('--version') || flags.has('-v')) return console.log(VERSION);

  let practice = flags.has('--practice');
  const still = flags.has('--still'), list = flags.has('--list');
  const folders = practice ? [] : whichFolders(given);
  if (!list && !(process.stdout.isTTY && process.stdin.isTTY && process.env.TERM !== 'dumb'))
    throw new Mistake('the monsters need a terminal. To only see what it finds, add --list');

  let screen;
  const bail = (error) => {
    screen?.leave('quit');
    console.error(error);
    process.exit(70);
  };
  process.on('uncaughtException', bail).on('unhandledRejection', bail).on('exit', () => screen?.leave('quit'));
  for (const signal of ['SIGTERM', 'SIGHUP', 'SIGINT']) process.on(signal, () => (screen ? screen.leave('quit') : process.exit(130)));

  if (!list && !practice && !given.length) {
    screen = new Start({ still });
    const choice = await screen.play();
    if (choice === 'quit') return true;
    practice = choice === 'practice';
  }
  const { rooms, stop } = practice ? practiceRooms() : makeRooms(folders);
  if (list) return printList(rooms);

  const game = (screen = new Game({ rooms, practice, still }));
  await game.play();
  stop();
  const disk = game.eaten('disk'), memory = game.eaten('memory');
  if (practice) return console.log('That was practice. Nothing real was touched.');
  if (disk) console.log(`${size(disk)} is in the trash. Empty the trash to get the space back.`);
  if (memory) console.log(`${size(memory)} of memory is free again.`);
  if (!disk && !memory) console.log('Nothing was changed.');
}

function whichFolders(given) {
  for (const folder of given) {
    const info = statSync(folder, { throwIfNoEntry: false });
    if (!info?.isDirectory()) throw new Mistake(`"${folder}" isn't a folder I can open`);
  }
  return given.length ? onlyOuter(given.map((folder) => resolve(folder))) : personalFolders();
}

async function printList(rooms) {
  let said;
  for (const room of rooms) {
    console.log(room.title);
    const items = await room.items.catch(() => null);
    if (!items) console.log('  Something went wrong while looking.');
    else if (!items.length) console.log(`  ${room.empty}`);
    for (const item of items || []) console.log(`  ${size(item.size).padStart(8)}  ${plain(item.name)}\n            ${plain(item.detail)}`);
    console.log('');
    said ||= items && (await room.note?.());
  }
  if (said) console.log(said);
}

/** On Windows the window goes away with the program, before you could read the last line. */
function windowStays() {
  if (process.platform !== 'win32') return console.log('\nYou can close this window now.');
  process.stdout.write('\nPress any key to close this window.');
  process.stdin.setRawMode(true);
  process.stdin.resume();
  return new Promise((done) => process.stdin.once('data', done));
}
