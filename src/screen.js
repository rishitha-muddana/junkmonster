// A full-screen program in the terminal: opens, draws, reads keys, and always tidies up.
import { Canvas, colorDepth } from './render.js';

const ENTER = '\x1b[?1049h\x1b[?25l\x1b[?2004h\x1b[2J';
const LEAVE = '\x1b[?2026l\x1b[0m\x1b[?2004l\x1b[?25h\x1b[?1049l';
const FRAME = 1000 / 12, SMOOTH = 1000 / 24;
const REST = 60_000; // without a key, before it stops drawing

export class Screen {
  constructor({ out = process.stdout, still = false, depth = colorDepth(), rest = REST } = {}) {
    Object.assign(this, { out, still, depth, rest, resting: false, time: 0, lines: [] });
  }

  /** For subclasses: paint(canvas, dt) and key(name). `lively` asks for smooth motion, and `working` for no rest yet. */
  paint() {}
  key() {}
  get lively() {
    return false;
  }
  get working() {
    return false;
  }

  /** Resolves with whatever is given to leave(). */
  play(input = process.stdin) {
    this.input = input;
    this.isOpen = true;
    this.last = this.touched = performance.now();
    this.out.write(ENTER);
    input.setRawMode?.(true);
    input.resume();
    this.onData = (data) => {
      readKeys(data.toString('utf8'), this).forEach((key) => this.isOpen && this.key(key));
      wake();
    };
    this.onResize = () => {
      this.lines = [];
      this.resized?.();
      this.out.write('\x1b[2J');
      wake();
    };
    input.on('data', this.onData);
    this.out.on('resize', this.onResize);
    const next = () => {
      const before = performance.now();
      if (this.lively || this.working) this.touched = before;
      // Forgotten in a corner: one last picture, and then no work at all until a key.
      this.resting = before - this.touched > this.rest;
      this.draw();
      if (this.resting) return;
      const cost = performance.now() - before;
      // On a slow computer, fewer frames instead of a hot processor.
      if (this.isOpen) this.timer = setTimeout(next, this.lively ? Math.max(5, SMOOTH - cost) : Math.max(cost * 5, FRAME - cost));
    };
    const wake = () => {
      this.touched = performance.now();
      if (this.resting && this.isOpen) next();
    };
    next();
    return new Promise((done) => (this.done = done));
  }

  /** Gives the terminal back exactly as it was. Safe to call more than once. */
  leave(result) {
    if (!this.isOpen) return;
    this.isOpen = false;
    clearTimeout(this.timer);
    this.input.off('data', this.onData);
    this.out.off('resize', this.onResize);
    this.input.setRawMode?.(false);
    this.input.pause();
    this.out.write(LEAVE);
    this.done?.(result);
  }

  draw() {
    const now = performance.now(), dt = Math.min(0.2, (now - this.last) / 1000);
    this.last = now;
    if (!this.still) this.time += dt;
    const canvas = new Canvas(this.out.columns || 80, this.out.rows || 24, this.depth);
    this.paint(canvas, dt);
    let text = '';
    for (let y = 0; y < canvas.height; y++) {
      const line = canvas.line(y);
      if (line !== this.lines[y]) text += `\x1b[${y + 1};1H${line}\x1b[K`;
      this.lines[y] = line;
    }
    if (text) this.out.write(`\x1b[?2026h${text}\x1b[?2026l`);
  }
}

const KEYS = {
  '\x1b[A': 'up', '\x1b[B': 'down', '\x1b[C': 'right', '\x1b[D': 'left',
  '\x1bOA': 'up', '\x1bOB': 'down', '\x1bOC': 'right', '\x1bOD': 'left',
  '\x03': 'ctrl-c', '\r': 'enter', '\n': 'enter', '\t': 'tab', '\x1b': 'escape',
};

/** Turns what the terminal sent into key names. Pasted text is ignored, so it can't press anything. */
export function readKeys(text, memory = {}) {
  const keys = [];
  while (text) {
    if (memory.pasting) {
      const end = text.indexOf('\x1b[201~');
      if (end < 0) return keys;
      memory.pasting = false;
      text = text.slice(end + 6);
      continue;
    }
    if (text.startsWith('\x1b[200~')) {
      memory.pasting = true;
      text = text.slice(6);
      continue;
    }
    const code = text.match(/^\x1b(?:\[[0-?]*[ -/]*[@-~]|O.)/)?.[0] || [...text][0];
    text = text.slice(code.length);
    const key = KEYS[code] || (code.length === 1 && code > ' ' ? code.toLowerCase() : null);
    if (key) keys.push(key);
  }
  return keys;
}
