// Turns a monster into a grid of characters, and characters into terminal codes.

const RAMP = ' .,:;i1tfLCG08@';
export const WIDTH_PER_ROW = 1.88; // a character is about twice as tall as it is wide
const UNITS_WIDE = 2.62;
const LIFT = 0.05;
export const AT_REST = { time: 0, mouth: 0, belly: 0 };

/** Light on a surface that faces (x, y, z), from 0 to 1. */
const light = (x, y, z) => {
  const l = Math.max(0, x * -0.5 + y * 0.62 + z * 0.6);
  return Math.min(1, 0.16 + l * 0.92 + (l > 0.93 ? 0.2 : 0));
};

/**
 * One view of a monster: a list of { x, y, char, part, light }.
 * `mood` is { time, mouth, belly }. `within` saves work by searching less.
 */
export function view(monster, width, height, { angle = 0, mood = AT_REST, within } = {}) {
  const c = Math.cos(angle), s = Math.sin(angle), unit = UNITS_WIDE / width, near = Math.max(0.015, unit * 0.4);
  const p = [0, 0, 0];
  let part = 0;
  const distance = (x, y, z) => {
    p[0] = x * c - z * s;
    p[1] = y;
    p[2] = x * s + z * c;
    const parts = monster.shape(p, mood);
    let best = 9;
    for (let i = 0; i < parts.length; i++) if (parts[i] < best) (best = parts[i]), (part = i);
    return best;
  };
  const cells = [], { x0 = 0, x1 = width - 1, y0 = 0, y1 = height - 1 } = within || {};
  for (let row = Math.max(0, y0); row <= Math.min(height - 1, y1); row++)
    for (let col = Math.max(0, x0); col <= Math.min(width - 1, x1); col++) {
      const x = (col + 0.5 - width / 2) * unit, y = LIFT - (row + 0.5 - height / 2) * unit * 2;
      let z = 1.5, d = 0;
      for (let step = 0; step < 34; step++) {
        d = distance(x, y, z);
        if (d < near || z < -1.5) break;
        z -= d * 0.88;
      }
      if (d >= near + 0.005) continue;
      const e = 0.02, here = distance(x, y, z), hit = part;
      const nx = distance(x + e, y, z) - here, ny = distance(x, y + e, z) - here, nz = distance(x, y, z + e) - here;
      const length = Math.hypot(nx, ny, nz) || 1;
      let b = light(nx / length, ny / length, nz / length);
      if (monster.glow.includes(hit)) b = 0.8 + b * 0.2;
      cells.push({ x: col, y: row, char: RAMP[1 + Math.floor(b * (RAMP.length - 2))], part: hit, light: b });
    }
  return cells;
}

/** Where the mouth is in a view, in characters. */
export function mouthAt(monster, width, height, angle) {
  const [x, y, z] = monster.mouth, unit = UNITS_WIDE / width;
  return {
    x: (x * Math.cos(angle) + z * Math.sin(angle)) / unit + width / 2,
    y: (LIFT - y) / (unit * 2) + height / 2,
  };
}

// -- colors -----------------------------------------------------------------------

/** 'full', '256' or 'none', from what the terminal says about itself. */
export function colorDepth(env = process.env) {
  if (env.NO_COLOR) return 'none';
  if (/truecolor|24bit/i.test(env.COLORTERM || '')) return 'full';
  if (env.WT_SESSION || /vscode|iTerm|WezTerm|ghostty|Hyper/i.test(env.TERM_PROGRAM || '')) return 'full';
  if (/kitty|alacritty|direct/i.test(env.TERM || '')) return 'full';
  if (process.platform === 'win32') return 'full'; // every console since Windows 10
  return env.TERM === 'dumb' ? 'none' : '256';
}

const cube = (v) => (v < 48 ? 0 : v < 115 ? 1 : Math.min(5, Math.floor((v - 35) / 40)));
const code = (rgb, base, depth) =>
  depth === 'full'
    ? `${base};2;${rgb[0]};${rgb[1]};${rgb[2]}`
    : `${base};5;${16 + 36 * cube(rgb[0]) + 6 * cube(rgb[1]) + cube(rgb[2])}`;

export const tint = (rgb, amount) => {
  const a = Math.round(amount * 14) / 14; // few steps, so there is less to send
  return rgb.map((v) => Math.max(0, Math.min(255, Math.round(v * a))));
};

/** A rectangle of characters with colors, written out line by line. */
export class Canvas {
  constructor(width, height, depth) {
    Object.assign(this, { width, height, depth, rows: Array.from({ length: height }, () => []) });
  }

  put(x, y, text, fg, bg, bold) {
    y = Math.floor(y);
    x = Math.floor(x);
    if (y < 0 || y >= this.height) return;
    for (const char of text) {
      const wide = charWidth(char);
      if (!wide) continue;
      if (x >= 0 && x + wide <= this.width) {
        this.rows[y][x] = { char, fg, bg, bold };
        if (wide === 2) this.rows[y][x + 1] = { char: '' };
      }
      x += wide;
    }
  }

  line(y) {
    const row = this.rows[y];
    let out = '', last = '';
    for (let x = 0; x < row.length; x++) {
      const cell = row[x];
      if (cell?.char === '') continue;
      const codes = [];
      if (cell?.bold) codes.push('1');
      if (cell?.fg && this.depth !== 'none') codes.push(code(cell.fg, 38, this.depth));
      if (cell?.bg && this.depth !== 'none') codes.push(code(cell.bg, 48, this.depth));
      const style = codes.join(';');
      if (style !== last) out += `\x1b[0${style ? ';' + style : ''}m`;
      last = style;
      out += cell ? cell.char : ' ';
    }
    return out + (last ? '\x1b[0m' : '');
  }
}

/** Draws a view on a canvas. `dim` below 1 is for a monster that is asleep. */
export function paint(canvas, monster, cells, left, top, dim = 1) {
  for (const { x, y, char, part, light: b } of cells) {
    const color = monster.colors[part] || monster.colors[0];
    const back = canvas.depth === 'none' || b < 0.45 ? undefined : tint(color, (b * 0.5 - 0.08) * dim);
    canvas.put(left + x, top + y, char, tint(color, (0.35 + b * 0.8) * dim), back, b > 0.8);
  }
}

// -- text ---------------------------------------------------------------------------

export function charWidth(char) {
  const c = char.codePointAt(0);
  if (c < 32 || (c >= 0x7f && c < 0xa0) || c === 0x200d || (c >= 0x300 && c < 0x370) || (c >= 0xfe00 && c <= 0xfe0f)) return 0;
  const wide =
    (c >= 0x1100 && c <= 0x115f) || (c >= 0x2e80 && c <= 0xa4cf) || (c >= 0xac00 && c <= 0xd7a3) || (c >= 0xf900 && c <= 0xfaff) ||
    (c >= 0xfe30 && c <= 0xfe6f) || (c >= 0xff00 && c <= 0xff60) || (c >= 0x1f300 && c <= 0x1faff) || (c >= 0x20000 && c <= 0x3fffd);
  return wide ? 2 : 1;
}

export const textWidth = (text) => [...text].reduce((n, char) => n + charWidth(char), 0);

/** Shortens text that is too wide. */
export function fit(text, width) {
  if (textWidth(text) <= width) return text;
  let used = 0, out = '';
  for (const char of text) {
    if (used + charWidth(char) > width - 1) break;
    used += charWidth(char);
    out += char;
  }
  return width > 0 ? out + '…' : '';
}

export function wrap(text, width) {
  const lines = [''];
  for (const word of text.split(' ')) {
    const last = lines[lines.length - 1], next = last ? `${last} ${word}` : word;
    if (textWidth(next) <= width || !last) lines[lines.length - 1] = next;
    else lines.push(word);
  }
  return lines.map((line) => fit(line, width));
}

const ESCAPES = /\x1b(?:\[[0-?]*[ -/]*[@-~]|\][^\x07\x1b]*(?:\x07|\x1b\\)?|[PX^_][^\x1b]*(?:\x1b\\)?|[ -/]*[0-~])/g;

/** Without anything that could move the cursor, because a file can have any name. */
export const plain = (text) => text.replace(ESCAPES, '').replace(/[\x00-\x1f\x7f-\x9f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '');
