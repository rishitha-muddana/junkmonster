// Draws the icon from the same formula as the monster in the game, and saves it
// for the page (png), Windows (ico) and Mac (icns). Run it with `npm run icon`.
import { writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { monsters } from '../src/monsters.js';

const SIZE = 1024, ANGLE = -0.42;
const { shape, colors } = monsters.chest, mood = { time: 0, mouth: 0.32, belly: 0 };
const TOP = [74, 48, 92], BOTTOM = [30, 20, 40];
const { hypot, max, min, abs, cos, sin, round } = Math;

const c = cos(ANGLE), s = sin(ANGLE), tilt = 0.16, ct = cos(tilt), st = sin(tilt);
let part = 0;
/** Distance to the monster, seen a little from above. */
const distance = (x, y0, z0) => {
  const y = y0 * ct + z0 * st, z = z0 * ct - y0 * st, parts = shape([x * c - z * s, y, x * s + z * c], mood);
  let best = 9;
  for (let i = 0; i < parts.length; i++) if (parts[i] < best) (best = parts[i]), (part = i);
  return best;
};

function pixel(px, py) {
  const u = (px + 0.5) / SIZE, v = (py + 0.5) / SIZE;
  // A square with round corners
  const r = 0.225, m = 0.03, a = max(abs(u - 0.5) - 0.5 + r + m, 0), b = max(abs(v - 0.5) - 0.5 + r + m, 0);
  const edge = max(0, min(1, (r - hypot(a, b)) * SIZE + 0.5));
  if (!edge) return [0, 0, 0, 0];
  const glow = max(0, 1 - hypot(u - 0.5, v - 0.46) * 1.7) * 0.55;
  let rgb = TOP.map((t, i) => t + (BOTTOM[i] - t) * v + glow * [120, 70, 40][i]);
  const x = (u - 0.5) * 2.32, y = (0.5 - v) * 2.32 - 0.03;
  let z = 1.8, d = 0;
  for (let step = 0; step < 90; step++) {
    d = distance(x, y, z);
    if (d < 0.0012 || z < -1.8) break;
    z -= d * 0.85;
  }
  if (d < 0.006) {
    const e = 0.004, hit = (distance(x, y, z), part), here = distance(x, y, z);
    const n = [distance(x + e, y, z) - here, distance(x, y + e, z) - here, distance(x, y, z + e) - here], length = hypot(...n) || 1;
    const lit = max(0, (n[0] * -0.5 + n[1] * 0.62 + n[2] * 0.6) / length);
    // How open the space in front of it is: corners are darker
    let open = 1;
    for (const far of [0.05, 0.12, 0.22]) open -= max(0, far - distance(x + (n[0] / length) * far, y + (n[1] / length) * far, z + (n[2] / length) * far)) * (0.09 / far) * 2.2;
    const shade = (hit === 1 ? 0.55 + lit * 0.6 : 0.34 + lit * 0.82) * max(0.4, open), shine = lit ** 24 * 0.3;
    let color = colors[hit];
    if (hit === 1) {
      // Pupils, on the eyes only
      const yy = y * ct + z * st, zz = z * ct - y * st, qx = x * c - zz * s, qz = x * s + zz * c;
      if (hypot(abs(qx) - 0.24, yy - 0.18, qz + 0.02) < 0.15 && hypot(abs(qx) - 0.225, yy - 0.17) < 0.062 && qz > 0) color = [30, 18, 30];
    }
    rgb = color.map((v) => v * shade + 255 * shine);
  }
  return [...rgb.map((v) => max(0, min(255, round(v)))), round(edge * 255)];
}

/** Makes it smaller by averaging, with see-through parts counting less. */
function shrink(from, size, to) {
  const out = Buffer.alloc(to * to * 4), step = size / to;
  for (let y = 0; y < to; y++)
    for (let x = 0; x < to; x++) {
      const sum = [0, 0, 0, 0];
      let count = 0;
      for (let j = Math.floor(y * step); j < Math.max(Math.floor(y * step) + 1, (y + 1) * step); j++)
        for (let i = Math.floor(x * step); i < Math.max(Math.floor(x * step) + 1, (x + 1) * step); i++) {
          const at = (j * size + i) * 4, alpha = from[at + 3];
          for (let k = 0; k < 3; k++) sum[k] += from[at + k] * alpha;
          sum[3] += alpha;
          count++;
        }
      for (let k = 0; k < 3; k++) out[(y * to + x) * 4 + k] = sum[3] ? sum[k] / sum[3] : 0;
      out[(y * to + x) * 4 + 3] = sum[3] / count;
    }
  return out;
}

const table = Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});
const crc = (data) => (data.reduce((sum, byte) => table[(sum ^ byte) & 255] ^ (sum >>> 8), 0xffffffff) ^ 0xffffffff) >>> 0;
const uint32 = (n) => {
  const b = Buffer.alloc(4);
  b.writeUInt32BE(n);
  return b;
};

function png(pixels, size) {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    return Buffer.concat([uint32(data.length), body, uint32(crc(body))]);
  };
  const rows = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) pixels.copy(rows, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', Buffer.concat([uint32(size), uint32(size), Buffer.from([8, 6, 0, 0, 0])])),
    chunk('IDAT', deflateSync(rows, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const big = Buffer.alloc(SIZE * SIZE * 4);
for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) big.set(pixel(x, y), (y * SIZE + x) * 4);
const at = (size) => png(size === SIZE ? big : shrink(big, SIZE, size), size);
const save = (name, data) => writeFileSync(new URL(`../assets/${name}`, import.meta.url), data);

save('icon.png', at(512));

const sizes = [16, 24, 32, 48, 64, 128, 256], images = sizes.map(at), head = Buffer.alloc(6 + 16 * sizes.length);
head.writeUInt16LE(1, 2);
head.writeUInt16LE(sizes.length, 4);
let offset = head.length;
sizes.forEach((size, i) => {
  const entry = 6 + 16 * i;
  head.set([size % 256, size % 256], entry);
  head.writeUInt16LE(1, entry + 4);
  head.writeUInt16LE(32, entry + 6);
  head.writeUInt32LE(images[i].length, entry + 8);
  head.writeUInt32LE(offset, entry + 12);
  offset += images[i].length;
});
save('icon.ico', Buffer.concat([head, ...images]));

const kinds = { ic11: 32, ic12: 64, ic07: 128, ic08: 256, ic13: 256, ic09: 512, ic14: 512, ic10: 1024 };
const parts = Object.entries(kinds).map(([kind, size]) => {
  const data = at(size);
  return Buffer.concat([Buffer.from(kind), uint32(data.length + 8), data]);
});
const body = Buffer.concat(parts);
save('icon.icns', Buffer.concat([Buffer.from('icns'), uint32(body.length + 8), body]));
