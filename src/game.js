// The two screens: the start, and the rooms where you feed the monsters.
import { monsters } from './monsters.js';
import { WIDTH_PER_ROW, fit, mouthAt, paint, plain, textWidth, view, wrap } from './render.js';
import { Screen } from './screen.js';
import { size } from './words.js';

const WHITE = [246, 242, 233], SOFT = [168, 160, 158], DIM = [88, 80, 88], PLATE = [44, 37, 46], DARK = [12, 10, 13];
const GOLD = [255, 211, 107], BAD = [255, 125, 110];
const BITE = 0.5; // seconds a letter flies
const GAP = 0.035; // seconds between letters
const CHEW = 1;

/** A monster on the screen that can look around, open its mouth, chew and sleep. */
class Actor {
  constructor(name) {
    Object.assign(this, { monster: monsters[name], angle: -0.35, mouth: 0, belly: 0, chewing: 0, crumbs: [] });
  }

  draw(canvas, left, top, height, { time, dt, still, open = 0, facing = null, belly = 0, asleep = false }) {
    const width = Math.round(height * WIDTH_PER_ROW), ease = (from, to, speed) => from + (to - from) * (still ? 1 : Math.min(1, dt * speed));
    this.chewing = Math.max(0, this.chewing - dt);
    const sway = still ? -0.3 : -0.1 + Math.sin(time * (asleep ? 0.35 : 0.8)) * (asleep ? 0.25 : 0.65);
    this.angle = ease(this.angle, facing ?? sway, facing === null ? 3 : 7);
    this.mouth = ease(this.mouth, this.chewing ? (still ? 0 : 0.5 + 0.5 * Math.sin(time * 22)) : open, this.chewing ? 30 : 12);
    this.belly = ease(this.belly, belly, 3);

    // Look only near where it was, and everywhere now and then.
    const near = this.near?.width === width && this.near.age++ % 12 ? this.near : undefined;
    const mood = { time: still ? 0 : time * (asleep ? 0.4 : 1), mouth: this.mouth, belly: this.belly };
    const cells = view(this.monster, width, height, { angle: this.angle, mood, within: near });
    const seen = { width, age: near ? near.age : 1, x0: width, x1: 0, y0: height, y1: 0 };
    for (const c of cells) {
      seen.x0 = Math.min(seen.x0, c.x - 4);
      seen.x1 = Math.max(seen.x1, c.x + 4);
      seen.y0 = Math.min(seen.y0, c.y - 4);
      seen.y1 = Math.max(seen.y1, c.y + 4);
    }
    this.near = seen;
    paint(canvas, this.monster, cells, left, top, asleep ? 0.55 : 1);

    const mouth = mouthAt(this.monster, width, height, this.angle);
    this.mouthX = left + mouth.x;
    this.mouthY = top + mouth.y;
    if (this.chewing && !still && Math.random() < 0.5)
      this.crumbs.push({ x: this.mouthX, y: this.mouthY + 1, vx: (Math.random() - 0.5) * 16, vy: -3 - Math.random() * 4, char: '.*,\'`'[Math.floor(Math.random() * 5)] });
    this.crumbs = this.crumbs.filter((c) => c.y < top + height);
    for (const c of this.crumbs) {
      c.vy += dt * 30;
      c.x += c.vx * dt;
      c.y += c.vy * dt;
      canvas.put(c.x, c.y, c.char, GOLD);
    }
    if (asleep && !still)
      for (let i = 0; i < 3; i++) {
        const t = (time * 0.5 + i / 3) % 1;
        canvas.put(left + width * 0.68 + t * 6, top + height * 0.28 - t * 6, i === 2 ? 'Z' : 'z', t > 0.75 ? DIM : SOFT);
      }
  }
}

export class Start extends Screen {
  constructor(options) {
    super(options);
    this.actor = new Actor('chest');
  }

  key(key) {
    if (key === 'enter') this.leave('real');
    else if (key === 'p') this.leave('practice');
    else if (key === 'q' || key === 'escape' || key === 'ctrl-c') this.leave('quit');
  }

  paint(canvas, dt) {
    const lines = [
      ['JUNK MONSTER', GOLD, true],
      ['Feed your junk to a hungry monster.', WHITE, true],
      ['It always asks first, and files only go to the trash.', SOFT],
      [''],
      ['Enter   look for junk on this computer', WHITE],
      ['P       practice with made-up files', WHITE],
      ['Q       quit', WHITE],
    ];
    const height = Math.min(26, canvas.height - lines.length - 3, Math.floor((canvas.width - 2) / WIDTH_PER_ROW)), wide = canvas.width >= 60;
    let y = 1;
    if (height >= 9) {
      const width = Math.round(height * WIDTH_PER_ROW), bite = (this.time * 0.45) % 1;
      this.actor.draw(canvas, Math.floor((canvas.width - width) / 2), 0, height, { time: this.time, dt, still: this.still, asleep: this.resting, open: bite > 0.7 && !this.resting ? 1 : 0 });
      y = height;
    }
    for (const [text, color, bold] of lines) {
      const left = Math.max(1, Math.floor((canvas.width - (wide && y > 3 && /^(Enter|P |Q )/.test(text) ? 38 : textWidth(text))) / 2));
      canvas.put(left, y++, fit(text, canvas.width - 2), color, undefined, bold);
    }
  }
}

export class Game extends Screen {
  constructor({ rooms, practice = false, ...options }) {
    super(options);
    this.practice = practice;
    this.here = 0;
    this.message = this.question = null;
    this.rooms = rooms.map((room) => ({ ...room, list: null, at: 0, actor: new Actor(room.monster), flying: [], pops: [], swallowed: 0 }));
    this.rooms.forEach(async (room) => {
      try {
        room.list = await room.items;
        room.said = await room.note?.();
      } catch {
        room.list = [];
        room.failed = true;
      }
    });
  }

  get room() {
    return this.rooms[this.here];
  }
  get item() {
    return this.room.list?.[this.room.at];
  }
  get lively() {
    return this.room.flying.length > 0 || this.room.actor.chewing > 0;
  }
  get working() {
    return this.rooms.some((room) => !room.list || room.list.some((item) => item.state === 'busy'));
  }

  // -- playing ----------------------------------------------------------------

  key(key) {
    if (key === 'ctrl-c' || key === 'q') return this.leave();
    if (this.question) {
      if (key === 'y' && performance.now() - this.question.since > 350) this.feed(); // not before there was time to read it
      else if (key === 'n' || key === 'escape') this.question = null;
      return;
    }
    const act = {
      left: () => this.go(this.here - 1), right: () => this.go(this.here + 1), tab: () => this.go(this.here + 1),
      up: () => this.choose(-1), down: () => this.choose(1),
      f: () => this.ask(), enter: () => this.ask(), k: () => this.keep(), u: () => this.spit(), o: () => this.show(),
      1: () => this.go(0), 2: () => this.go(1), 3: () => this.go(2),
    }[key];
    act?.();
  }

  go(to) {
    this.here = (to + this.rooms.length) % this.rooms.length;
    this.question = this.message = null;
  }

  choose(step) {
    const { list } = this.room;
    if (!list?.length) return;
    this.room.at = (this.room.at + step + list.length) % list.length;
    this.question = this.message = null;
  }

  /** On to the next thing that isn't decided yet. */
  onward() {
    const { list, at } = this.room;
    for (let i = 1; i <= list.length; i++)
      if (!list[(at + i) % list.length].state) return void (this.room.at = (at + i) % list.length);
  }

  ask() {
    const { item, room } = this;
    if (!item || item.state) return;
    this.message = null;
    this.question = { item, room, text: `Feed ${item.name} to the ${room.monster}?`, more: room.ask(item), since: performance.now() };
  }

  async feed() {
    const { item, room } = this.question;
    this.question = null;
    item.state = 'busy';
    try {
      const said = await room.feed(item);
      item.state = 'eaten';
      this.fly(room, item, true);
      this.message = { text: `Nom nom. ${said}${room.spit ? ' U spits it back out.' : ''}`, color: GOLD };
      if (this.item === item) this.onward();
    } catch (error) {
      item.state = undefined;
      this.message = { text: `Yuck! ${item.name} stays: ${error.message}.`, color: BAD };
    }
  }

  keep() {
    const { item } = this;
    if (!item || item.state) return;
    item.state = 'kept';
    this.message = { text: `You kept ${item.name}.`, color: SOFT };
    this.onward();
  }

  /** Takes back the chosen thing, or else the last one that was eaten. */
  async spit() {
    const { room } = this, last = [...(room.list || [])].filter((i) => i.state === 'eaten').sort((a, b) => b.eatenAt - a.eatenAt)[0];
    const item = this.item?.state ? this.item : last;
    if (!item) return;
    if (item.state === 'kept') return void ((item.state = undefined), (this.message = null));
    if (item.state !== 'eaten') return;
    if (!room.spit) return void (this.message = { text: "A closed program can't be spat out. You can open it again yourself.", color: SOFT });
    item.state = 'busy';
    try {
      const said = await room.spit(item);
      item.state = undefined;
      room.at = room.list.indexOf(item);
      this.fly(room, item, false);
      this.message = { text: said, color: GOLD };
    } catch (error) {
      item.state = 'eaten';
      this.message = { text: `Sorry, ${error.message}.`, color: BAD };
    }
  }

  async show() {
    const { item, room } = this;
    if (!item || !room.show || item.state === 'eaten') return;
    try {
      await room.show(item);
      this.message = { text: 'Opening its folder...', color: SOFT };
    } catch (error) {
      this.message = { text: `Sorry, ${error.message}.`, color: BAD };
    }
  }

  /** The letters of its name fly into the mouth, or out of it. */
  fly(room, item, inwards) {
    item.eatenAt = this.time;
    const text = [...plain(item.name)].slice(0, 28);
    room.flying.push({ item, text, inwards, since: this.still ? -99 : 0, color: room.color });
    if (!inwards) room.swallowed -= item.size;
  }

  eaten(unit) {
    const rooms = this.rooms.filter((room) => room.unit === unit);
    return rooms.reduce((sum, room) => sum + (room.list || []).reduce((n, i) => n + (i.state === 'eaten' ? i.size : 0), 0), 0);
  }

  // -- drawing ------------------------------------------------------------------

  paint(canvas, dt) {
    const { width: cols, height: rows } = canvas;
    if (cols < 40 || rows < 16) return canvas.put(1, 1, fit('Please make this window bigger.', cols - 2), WHITE);
    this.paintTop(canvas);
    const wide = cols >= 72 && rows >= 22, split = wide ? Math.floor(cols * (cols > 110 ? 0.5 : 0.45)) : 0;
    this.paintPanel(canvas, split + 2, cols - split - 4);
    if (wide) this.paintMonster(canvas, split, dt);
    else for (const room of this.rooms) while (room.flying.length) this.land(room);
  }

  paintTop(canvas) {
    const eaten = `Eaten: ${size(this.eaten('disk'))}   Memory freed: ${size(this.eaten('memory'))}`;
    canvas.put(1, 0, 'Junk Monster', WHITE, undefined, true);
    if (this.practice) canvas.put(15, 0, 'practice, nothing is real', SOFT);
    if (canvas.width > (this.practice ? 42 : 15) + eaten.length) canvas.put(canvas.width - eaten.length - 1, 0, eaten, GOLD);
    let x = 1;
    this.rooms.forEach((room, i) => {
      const done = room.list && room.list.every((it) => it.state && it.state !== 'busy');
      const label = ` ${i + 1} ${canvas.width >= 66 ? room.title : room.title.split(' ')[0]}${done ? ' ✓' : ''} `;
      if (i !== this.here) canvas.put(x, 1, label, SOFT, PLATE);
      else canvas.put(x, 1, this.depth === 'none' ? `[${label.slice(1, -1)}]` : label, DARK, WHITE, true);
      x += label.length + 1;
    });
  }

  paintMonster(canvas, wide, dt) {
    const { room } = this, { actor, list } = room, area = canvas.height - 5;
    const height = Math.min(area, Math.floor((wide - 2) / WIDTH_PER_ROW), 38), width = Math.round(height * WIDTH_PER_ROW);
    const left = Math.floor((wide - width) / 2) + 1, top = 3 + Math.floor((area - height) / 2);
    const total = (list || []).reduce((n, i) => n + (i.state === 'kept' ? 0 : i.size), 0);
    const asleep = !!list && list.every((i) => i.state && i.state !== 'busy') && !room.flying.length && !actor.chewing;
    canvas.put(left + 2, top + height, '─'.repeat(Math.max(0, width - 4)), DIM);
    actor.draw(canvas, left, top, height, {
      time: this.time, dt, still: this.still, asleep: asleep || this.resting, belly: total ? Math.min(1, room.swallowed / total) : 0,
      open: room.flying.length || this.question ? 1 : 0, facing: room.flying.length || this.question ? 0.45 : null,
    });

    // The letters between the list and the mouth
    for (const flight of [...room.flying]) {
      flight.since += dt;
      const { text, inwards, since } = flight, from = flight.item.spot || { x: wide + 4, y: canvas.height / 2 };
      text.forEach((char, i) => {
        const t = (since - i * GAP) / BITE;
        if (t <= 0 || t >= 1) return;
        const way = inwards ? t * t * (3 - 2 * t) : 1 - t * t * (3 - 2 * t), x = from.x + i + (actor.mouthX - from.x - i) * way;
        canvas.put(x, from.y + (actor.mouthY - from.y) * way - Math.sin(t * Math.PI) * 4, char, flight.color, undefined, true);
      });
      if (since < 0 || since > BITE + text.length * GAP) this.land(room, flight);
    }
    room.pops = room.pops.filter((pop) => (pop.life -= dt) > 0);
    for (const pop of room.pops) canvas.put(actor.mouthX - pop.text.length / 2, Math.max(2, top + height * 0.12 - (1.4 - pop.life) * 2), pop.text, WHITE, this.depth === 'none' ? undefined : DARK, true);
    if (asleep && list.length) {
      const text = room.swallowed > 0 ? ' Full and happy ' : ' Asleep, still hungry ';
      canvas.put(left + (width - text.length) / 2, top + height, text, room.swallowed > 0 ? GOLD : SOFT, undefined, true);
    }
  }

  land(room, flight = room.flying[0]) {
    room.flying.splice(room.flying.indexOf(flight), 1);
    if (!flight.inwards) return;
    room.swallowed += flight.item.size;
    room.actor.chewing = this.still ? 0 : CHEW;
    room.pops.push({ text: ` +${size(flight.item.size)} `, life: 1.4 });
  }

  paintPanel(canvas, x, width) {
    const { room, item } = this, { list } = room, bottom = canvas.height - 1;
    let y = 3;
    const write = (text, color, bold) => wrap(text, width).forEach((line) => canvas.put(x, y++, line, color, undefined, bold));
    write(room.title, room.color, true);
    write(room.about, WHITE);
    y++;
    if (!list?.length) {
      if (list) {
        write(room.failed ? "Something went wrong while looking, so I'm leaving this room alone." : room.empty, SOFT);
        if (room.said) write(room.said, SOFT);
      } else write(`${room.status?.() || 'Looking around'}${'.'.repeat(this.still ? 3 : 1 + (Math.floor(this.time * 3) % 3))}`, SOFT);
      canvas.put(1, bottom, fit('← → rooms   Q quit', canvas.width - 2), SOFT);
      return;
    }

    // How full it is
    const sum = (state) => list.reduce((n, i) => n + ((i.state === 'busy' ? undefined : i.state) === state ? i.size : 0), 0);
    const eaten = sum('eaten'), left = sum(undefined), full = Math.round((width * room.actor.belly * (eaten + left)) / Math.max(1, eaten + left));
    const [bar, rest] = this.depth === 'none' ? ['#', '-'] : ['█', '█'];
    canvas.put(x, y, rest.repeat(width), PLATE);
    canvas.put(x, y++, bar.repeat(Math.max(0, Math.min(width, full))), room.color);
    canvas.put(x, y++, fit(left ? `Ate ${size(eaten)}, ${size(left)} left on the menu` : `Ate ${size(eaten)}, nothing left on the menu`, width), SOFT);
    y++;

    // What it asks or says goes at the bottom, and the menu gets the room in between.
    const say = [];
    if (this.question) {
      for (const line of wrap(this.question.text, width)) say.push([line, WHITE, true]);
      for (const line of wrap(this.question.more, width)) say.push([line, SOFT]);
      say.push(['Y yes    N no', room.color, true]);
    } else if (item?.state === 'busy') say.push([room.busy, SOFT]);
    else if (this.message) for (const line of wrap(this.message.text, width).slice(0, 4)) say.push([line, this.message.color, true]);
    else if (room.said) for (const line of wrap(room.said, width)) say.push([line, SOFT]);
    const until = bottom - 1 - Math.max(2, say.length), fits = Math.max(1, Math.floor((until - y) / 2));
    const first = Math.max(0, Math.min(room.at - Math.floor(fits / 2), list.length - fits));
    list.slice(first, first + fits).forEach((entry, i) => {
      const chosen = first + i === room.at, over = entry.state === 'eaten' || entry.state === 'kept', back = chosen && this.depth !== 'none' ? PLATE : undefined;
      const right = entry.state === 'eaten' ? room.done : entry.state === 'kept' ? 'kept' : size(entry.size);
      if (chosen) for (const row of [y, y + 1]) canvas.put(x, row, ' '.repeat(width), WHITE, back);
      canvas.put(x, y, chosen ? '›' : ' ', room.color, back, true);
      canvas.put(x + 2, y, fit(plain(entry.name), width - right.length - 3), over ? DIM : WHITE, back, chosen);
      canvas.put(x + width - right.length, y, right, over ? DIM : room.color, back, chosen);
      canvas.put(x + 2, y + 1, fit(plain(entry.detail), width - 2), over ? DIM : SOFT, back);
      entry.spot = { x: x + 2, y };
      y += 2;
    });
    const more = list.length - first - fits;
    if (more > 0 && y < until) canvas.put(x + 2, y, `and ${more} more`, DIM);
    say.forEach(([line, color, bold], i) => canvas.put(x, bottom - 1 - say.length + i, line, color, undefined, bold));

    const keys = this.question ? '' : ['F feed   K keep', room.spit && 'U spit out   O open folder', '↑ ↓ choose   ← → rooms   Q quit'].filter(Boolean).join('   ');
    canvas.put(1, bottom, canvas.width >= textWidth(keys) + 2 ? keys : fit('F feed  K keep  U undo  ↑↓ choose  ←→ rooms  Q quit', canvas.width - 2), SOFT);
  }
}
