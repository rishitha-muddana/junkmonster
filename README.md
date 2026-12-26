<div align="center">
  <img src="assets/icon.png" width="128" alt="A treasure chest with teeth">
  <h1>Junk Monster</h1>
  <p><b>Feed your junk files to a hungry monster.</b><br>
  A free game that finds duplicate files, big forgotten files and slow programs on your computer, and lets you feed them to monsters.</p>
  <p>
    <a href="https://github.com/rishitha-muddana/junkmonster/releases/latest/download/JunkMonster.exe"><b>Download for Windows</b></a> &nbsp;|&nbsp;
    <a href="https://github.com/rishitha-muddana/junkmonster/releases/latest/download/JunkMonster-Mac.zip"><b>Download for Mac</b></a> &nbsp;|&nbsp;
    <a href="#developers"><b>Install for developers</b></a> &nbsp;|&nbsp;
    <a href="https://rishitha-muddana.github.io/junkmonster/"><b>Try it in your browser</b></a>
  </p>
  <p>
    <a href="https://github.com/rishitha-muddana/junkmonster/actions/workflows/test.yml"><img src="https://github.com/rishitha-muddana/junkmonster/actions/workflows/test.yml/badge.svg" alt="Tests"></a>
    <a href="https://github.com/rishitha-muddana/junkmonster/releases/latest"><img src="https://img.shields.io/github/v/release/rishitha-muddana/junkmonster" alt="Latest release"></a>
    <a href="LICENSE"><img src="https://img.shields.io/github/license/rishitha-muddana/junkmonster" alt="License: MIT"></a>
  </p>
  <img src="docs/demo.gif" width="800" alt="The chest eats a duplicate file, then the dragon eats a 5.5 GB file and spits it back out">
</div>

## See it in 52 seconds

https://github.com/user-attachments/assets/f51136a2-3cb0-46ba-98ce-f9ad9b7ccb33

It has sound. If the video doesn't show here, [watch it on the page](https://rishitha-muddana.github.io/junkmonster/#video).

## Why

Computers fill up with copies, old installers and huge files nobody remembers. Cleaning that up is boring, so it rarely happens. Junk Monster turns it into a small game: you look at what each file is, and you decide whether a monster gets to eat it.

## The monsters

| Monster | What it eats | What really happens |
| --- | --- | --- |
| **The ogre** | The programs using the most memory | The program is asked to close, like when you click the X |
| **The chest** | Exact copies of files you already have | The copy goes to the trash. The original stays |
| **The dragon** | Your biggest files | The file goes to the trash |

## Install

| | Download | Works on |
| --- | --- | --- |
| **Windows** | [JunkMonster.exe](https://github.com/rishitha-muddana/junkmonster/releases/latest/download/JunkMonster.exe) | Windows 10 and 11 |
| **Mac** | [JunkMonster-Mac.zip](https://github.com/rishitha-muddana/junkmonster/releases/latest/download/JunkMonster-Mac.zip) | macOS 11 or newer, with an Apple or Intel chip |
| **Developers** | [One command](#developers) | Windows, Mac and Linux with Node.js 18 or newer |

### Windows

1. Download **[JunkMonster.exe](https://github.com/rishitha-muddana/junkmonster/releases/latest/download/JunkMonster.exe)** and open it. There is nothing to install.
2. Windows may say **"Windows protected your PC"**, because it doesn't know this app yet. Click **More info**, then **Run anyway**.
3. Press **Enter** to look for junk, or **P** to practice with made-up files.

> [!NOTE]
> If **Smart App Control** is on, Windows blocks new apps like this one and shows no "Run anyway". Use the [developer way](#developers) instead.

### Mac

1. Download **[JunkMonster-Mac.zip](https://github.com/rishitha-muddana/junkmonster/releases/latest/download/JunkMonster-Mac.zip)**, open it, and drag **Junk Monster** to your Applications folder.
2. Open it. Your Mac will say it can't check the app. Click **Done**.
3. Go to **System Settings**, then **Privacy & Security**, scroll down and click **Open Anyway**. You only do this once.
4. The game opens in Terminal. Allow it to look into your folders when your Mac asks.

### Developers

Try it without installing anything:

```sh
npx --allow-git=root github:rishitha-muddana/junkmonster
```

Or keep it:

```sh
npm install -g --allow-git=root github:rishitha-muddana/junkmonster
junkmonster
```

You need [Node.js](https://nodejs.org) 18 or newer, and git. Junk Monster has no dependencies. The `--allow-git=root` part is there because newer versions of npm don't install from GitHub without it.

## How to play

| Key | What it does |
| --- | --- |
| <kbd>↑</kbd> <kbd>↓</kbd> | Choose something from the menu |
| <kbd>F</kbd> or <kbd>Enter</kbd> | Feed it to the monster. It asks first: <kbd>Y</kbd> for yes, <kbd>N</kbd> for no |
| <kbd>K</kbd> | Keep it, and go to the next one |
| <kbd>U</kbd> | Spit the last file back out, to the folder it came from |
| <kbd>O</kbd> | Open the folder it is in, so you can check what it is |
| <kbd>←</kbd> <kbd>→</kbd> or <kbd>1</kbd> <kbd>2</kbd> <kbd>3</kbd> | Go to another monster |
| <kbd>Q</kbd> | Quit |

Your disk only gets the space back when you empty the trash.

### In a terminal

```sh
junkmonster                 # look in Desktop, Documents, Downloads, Pictures, Videos and Music
junkmonster ~/Downloads     # look in one folder
junkmonster --practice      # made-up files, nothing real is touched
junkmonster --list          # only show what it finds
junkmonster --still         # no movement
```

## Is it safe?

- **It asks before every bite.** Nothing happens without your yes, and pasted text can't press a key.
- **Files only go to the trash.** There is no code in this project that deletes a file for good, and [a test](test/junkmonster.test.js) checks that.
- **A copy is checked again right before it goes.** If the original is gone or differs by a single byte, the copy stays.
- **Programs are never forced to close.** They can still ask you to save your work.
- **It stays away from things that belong together:** code projects, app folders, photo libraries, hidden files, files that exist only in the cloud, and files changed in the last two minutes.
- **It rests when you don't play.** After a minute without a key the monster falls asleep, and the game does no work at all until you press one.
- **It never goes online.** Nothing about your files leaves your computer.

> [!IMPORTANT]
> The monsters find junk, but they can't know what matters to you. Look at a file before you feed it. <kbd>O</kbd> opens its folder.

## When something doesn't work

**"Yuck! ... stays"**: the monster refused, and the message says why. Usually the file is open in another program, or it changed since the game looked.

**It can't look into some folders on a Mac**: allow Terminal in System Settings, under Privacy & Security, Files and Folders.

**A program is still open**: it is probably asking you to save something. Look at its window.

**A drive has no trash**: memory sticks and network drives often have none, so the monsters leave those files alone.

Something else? [Open an issue](https://github.com/rishitha-muddana/junkmonster/issues).

## Work on it

```sh
git clone https://github.com/rishitha-muddana/junkmonster
cd junkmonster
npm install
npm start -- --practice
npm test
```

| Where | What |
| --- | --- |
| [`src/monsters.js`](src/monsters.js) | The monsters. Each one is a formula, not a picture, so it stays sharp at any size |
| [`src/render.js`](src/render.js) | Turns a monster into letters and colors |
| [`src/game.js`](src/game.js), [`src/screen.js`](src/screen.js) | The game, and the full-screen terminal under it |
| [`src/files.js`](src/files.js) | Finds big files and exact copies. It only reads |
| [`src/trash.js`](src/trash.js) | Moves a file to the trash and back, on Windows, Mac and Linux |
| [`src/programs.js`](src/programs.js) | Finds programs and asks them to close |
| [`scripts/build.js`](scripts/build.js) | Makes the Windows and Mac downloads |
| [`site/`](site) | The page |

Want to add a monster? Write its shape in `src/monsters.js` and give it a room in `src/rooms.js`.

## Similar tools

- [npkill](https://github.com/voidcosmos/npkill) finds old `node_modules` folders, which Junk Monster leaves alone.
- [Czkawka and Krokiet](https://github.com/qarmin/czkawka) also find pictures that look alike, with a normal window.
- [dust](https://github.com/bootandy/dust) shows which folders take up space.

## License

[MIT](LICENSE) © Rishitha Muddana. The page uses the [Recursive](https://github.com/arrowtype/recursive) typeface, under the [Open Font License](site/recursive-license.txt).
