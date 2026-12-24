// The monsters. Each one is a formula that says how far a point is from its
// surface, so it stays smooth at any size. x is right, y is up and z is
// towards you, from about -1.2 to 1.2.

const { hypot, sin, cos, abs, min, max } = Math;

// -- simple shapes ------------------------------------------------------------

const ball = (p, x, y, z, r) => hypot(p[0] - x, p[1] - y, p[2] - z) - r;

const egg = (p, x, y, z, w, h, d) => (hypot((p[0] - x) / w, (p[1] - y) / h, (p[2] - z) / d) - 1) * min(w, h, d);

/** A box with round edges. */
const box = (p, x, y, z, w, h, d, r) => {
  const a = abs(p[0] - x) - w, b = abs(p[1] - y) - h, c = abs(p[2] - z) - d;
  return hypot(max(a, 0), max(b, 0), max(c, 0)) + min(max(a, b, c), 0) - r;
};

/** A round stick between two points, which can get thinner towards the end. */
const stick = (p, from, to, r, end = r) => {
  const x = p[0] - from[0], y = p[1] - from[1], z = p[2] - from[2];
  const a = to[0] - from[0], b = to[1] - from[1], c = to[2] - from[2];
  const along = max(0, min(1, (x * a + y * b + z * c) / (a * a + b * b + c * c)));
  return hypot(x - a * along, y - b * along, z - c * along) - r - (end - r) * along;
};

/** The point as seen by something that is tilted around a hinge. */
const hinge = (p, y, z, angle) => {
  const c = cos(angle), s = sin(angle), b = p[1] - y, d = p[2] - z;
  return [p[0], b * c - d * s, b * s + d * c];
};

/** Both sides at once. */
const mirror = (p) => [abs(p[0]), p[1], p[2]];

const scaled = (shape, k) => (p, mood) => shape([p[0] / k, p[1] / k, p[2] / k], mood).map((d) => d * k);

// -- the monsters ---------------------------------------------------------------
// Each returns the distance to its parts, in the order of its colors.
// `time` is in seconds, `mouth` goes from shut (0) to wide open (1) and
// `belly` from empty (0) to full (1).

function ogre(p, { mouth, belly }) {
  const m = mirror(p), fat = 1 + 0.17 * belly;
  const skin = min(
    egg(p, 0, -0.22, 0.02, 0.6 * fat, 0.52 * (1 + 0.06 * belly), 0.46 * fat),
    egg(p, 0, 0.48, 0.12, 0.33, 0.3, 0.3),
    box(p, 0, 0.33 - 0.07 * mouth, 0.3, 0.2, 0.06 + 0.05 * mouth, 0.12, 0.06),
    stick(m, [0.52, 0.1, 0.05], [0.8, -0.38, 0.2], 0.17, 0.13),
    stick(m, [0.26, -0.6, 0], [0.3, -1, 0.08], 0.19, 0.16),
    stick(m, [0.3, 0.52, 0.05], [0.48, 0.6, 0], 0.07, 0.03),
  );
  const eyesAndTusks = min(ball(m, 0.13, 0.56, 0.38, 0.062), stick(m, [0.15, 0.36 - 0.12 * mouth, 0.44], [0.16, 0.52 - 0.1 * mouth, 0.5], 0.045, 0.012));
  const belt = box(p, 0, -0.62, 0.04, 0.42 * fat, 0.09, 0.34 * fat, 0.06);
  const throat = mouth < 0.05 ? 9 : box(p, 0, 0.29 - 0.07 * mouth, 0.45, 0.13, 0.11 * mouth, 0.02, 0.04);
  const x = p[0] - 0.93;
  const fork = min(
    stick(p, [0.8, -0.5, 0.2], [0.93, 0.32, 0.26], 0.05, 0.04),
    box(p, 0.94, 0.4, 0.265, 0.12, 0.02, 0.02, 0.03),
    stick([abs(abs(x) - 0.06) + 0.93, p[1], p[2]], [0.99, 0.42, 0.265], [0.99, 0.72, 0.28], 0.028, 0.02),
  );
  return [skin, eyesAndTusks, belt, throat, fork];
}

function chest(p, { time, mouth, belly }) {
  const lid = hinge(p, -0.02, -0.42, 0.46 + 0.08 * sin(time * 2.4) + 0.5 * mouth);
  const wood = min(box(p, 0, -0.5, 0, 0.66 + 0.05 * belly, 0.34, 0.4 + 0.05 * belly, 0.05), box(lid, 0, 0.16, 0.42, 0.66, 0.1, 0.4, 0.07));
  let teeth = 9;
  for (let i = -2; i <= 2; i++)
    teeth = min(
      teeth,
      stick(p, [i * 0.27, -0.12, 0.4], [i * 0.27, 0.12, 0.42], 0.07, 0.015),
      stick(lid, [i * 0.27 + 0.02, 0.02, 0.8], [i * 0.27 + 0.02, -0.2, 0.8], 0.07, 0.015),
    );
  const eyes = ball(mirror(p), 0.24, 0.18, -0.02, 0.13);
  const tongue = stick(p, [0, -0.14, 0.2], [0.16, -0.42, 0.78], 0.13, 0.1);
  const m = mirror(p), l = mirror(lid);
  const gold = min(box(m, 0.42, -0.5, 0, 0.05, 0.35, 0.41 + 0.05 * belly, 0.06), box(l, 0.42, 0.16, 0.42, 0.05, 0.12, 0.41, 0.07));
  return [wood, min(teeth, eyes), tongue, gold];
}

function dragon(p, { time, mouth, belly }) {
  const m = mirror(p), flap = 0.14 * sin(time * 3), fat = 1 + 0.2 * belly;
  const sheet = abs(p[1] - 0.34 - (m[0] - 0.3) * (0.62 + flap) + 0.5 * max(0, m[0] - 0.82)) * 0.7 - 0.025;
  const wing = max(sheet, box(m, 0.78, 0.4, -0.22, 0.52, 0.9, 0.24 - 0.16 * max(0, m[0] - 0.5), 0.02));
  const skin = min(
    egg(p, 0, -0.28, -0.05, 0.38 * fat, 0.44, 0.42 * fat),
    stick(p, [0, 0, 0.1], [0, 0.5, 0.22], 0.19, 0.14),
    egg(p, 0, 0.64, 0.32, 0.22, 0.19, 0.26),
    box(p, 0, 0.59, 0.62, 0.1, 0.035, 0.14, 0.05),
    box(p, 0, 0.5 - 0.17 * mouth, 0.55, 0.085, 0.015, 0.13, 0.035),
    stick(m, [0.12, 0.76, 0.16], [0.24, 1.05, -0.04], 0.06, 0.02),
    wing,
    stick(p, [0, -0.5, -0.35], [0.5, -0.66, -0.6], 0.15, 0.08),
    stick(p, [0.5, -0.66, -0.6], [0.86, -0.52, -0.3], 0.08, 0.03),
    stick(m, [0.24, -0.45, 0.2], [0.32, -0.72, 0.34], 0.12, 0.1),
  );
  const eyesAndTeeth = min(ball(m, 0.13, 0.72, 0.48, 0.055), stick(m, [0.09, 0.54, 0.74], [0.09, 0.45, 0.75], 0.03, 0.008));
  const front = egg(p, 0, -0.24, 0.12, 0.27 * fat, 0.36, 0.34 * fat);
  const gold = min(egg(p, 0, -1, 0.05, 0.92, 0.2 + 0.1 * belly, 0.68), ball(p, 0.5, -0.82, 0.3, 0.1 + 0.05 * belly), ball(p, -0.42, -0.8, 0.42, 0.12 + 0.05 * belly));
  const throat = mouth < 0.05 ? 9 : box(p, 0, 0.54 - 0.085 * mouth, 0.56, 0.08, 0.07 * mouth, 0.13, 0.01);
  return [skin, eyesAndTeeth, front, gold, throat];
}

const DARK = [96, 22, 30];

/**
 * colors: one for each part. glow: parts that keep their color in shadow.
 * mouth: where the food goes.
 */
export const monsters = {
  ogre: {
    shape: scaled(ogre, 0.95), glow: [1], mouth: [0, 0.27, 0.45],
    colors: [[143, 212, 90], [255, 250, 225], [156, 104, 58], DARK, [214, 220, 230]],
  },
  chest: {
    shape: chest, glow: [1], mouth: [0, 0.05, 0.35],
    colors: [[186, 116, 60], [255, 248, 226], [232, 84, 112], [240, 196, 84]],
  },
  dragon: {
    shape: scaled(dragon, 0.9), glow: [1], mouth: [0, 0.44, 0.62],
    colors: [[240, 84, 70], [255, 238, 150], [250, 180, 110], [255, 210, 80], DARK],
  },
};
