import { clamp, easeInOut, easeOut, lerp, mulberry32, range } from './env';
import { addFrame } from './scroll';
import type { Content } from '../content/site';

/**
 * The company as a living map. Every block is a real thing a buyer recognises:
 * an inbox, a CRM, an account lead, an approval. Its state is a pure function of
 * the scroll position P (0..6, one unit per stage), eased so it always glides,
 * and scrolling back plays the whole story in reverse.
 *
 * Drawn the way the hero is lit: black glass with a lit edge, one weight of line,
 * and red only where something is wrong or has just been built.
 *
 * The map is a real 3D scene seen from straight above. It makes one camera move,
 * like the hero: when the AI systems are built the camera tilts to the hero's
 * isometric angle, and each system lifts out of the step it replaces onto a
 * glass layer above the company. Then the camera settles back overhead, where the
 * finished layer sits exactly on top of the steps it took over. The projection is
 * orthographic, so every plane is one affine transform of the 2D canvas.
 */

/** One family of icons: a 24 unit grid, one line weight. */
const ICONS = {
  inbox: 'M3 13h5l1.5 3h5L16 13h5M3 13l3-8h12l3 8v6H3z',
  card: 'M5 5h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zM9 9.2a1.8 1.8 0 1 1 0 3.6 1.8 1.8 0 0 1 0-3.6zM6 16.5c.5-1.4 1.7-2.1 3-2.1s2.5.7 3 2.1M15 10h3M15 14h3',
  doc: 'M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6',
  sheet: 'M4 5h16v14H4zM4 10h16M4 15h16M10 5v14',
  db: 'M5 6c0-1.7 3.1-3 7-3s7 1.3 7 3-3.1 3-7 3-7-1.3-7-3zM5 6v12c0 1.7 3.1 3 7 3s7-1.3 7-3V6M5 12c0 1.7 3.1 3 7 3s7-1.3 7-3',
  cal: 'M5 5h14a1 1 0 0 1 1 1v14H4V6a1 1 0 0 1 1-1zM4 10h16M8 3v4M16 3v4',
  invoice: 'M6 3h12v18l-2-1.4-2 1.4-2-1.4-2 1.4-2-1.4L6 21zM9 8h6M9 12h6',
  stamp: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM8.5 12.2l2.4 2.4 4.6-5',
  chart: 'M4 20h16M7 20v-6M12 20V8M17 20V10',
  chat: 'M4 5h16v11H9l-5 4zM8.5 10.5h.01M12 10.5h.01M15.5 10.5h.01',
  phone: 'M6.5 3.5l3 .6 1.2 3.8-2 1.6c1 2.2 2.8 4 5 5l1.6-2 3.8 1.2.6 3c0 1.2-1 2.1-2.2 2C10.6 18.3 5.7 13.4 4.5 5.7c-.1-1.2.8-2.2 2-2.2z',
  book: 'M12 6.5C10.5 5 8 4.5 4 4.5v14c4 0 6.5.5 8 2 1.5-1.5 4-2 8-2v-14c-4 0-6.5.5-8 2zM12 6.5v14',
  key: 'M19.5 8.5a4.5 4.5 0 1 1-9 0 4.5 4.5 0 0 1 9 0zM11.6 11.9L4 19.5M6.5 17l2.5 2.5M4 19.5l1.8 1.8',
  folder: 'M3 7a1 1 0 0 1 1-1h5l2 2.5h9a1 1 0 0 1 1 1V19H3z',
  cap: 'M2.5 9.5L12 5l9.5 4.5L12 14zM6.5 11.5V16c1.5 1.6 3.4 2.4 5.5 2.4s4-.8 5.5-2.4v-4.5M21.5 9.5V15',
  person: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 20.5c1-3.8 4-5.7 7.5-5.7s6.5 1.9 7.5 5.7',
  spark: 'M12 2.5c.9 5.6 3.9 8.6 9.5 9.5-5.6.9-8.6 3.9-9.5 9.5-.9-5.6-3.9-8.6-9.5-9.5 5.6-.9 8.6-3.9 9.5-9.5z',
  gear: 'M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM12 2.8v3M12 18.2v3M2.8 12h3M18.2 12h3M5.5 5.5l2.1 2.1M16.4 16.4l2.1 2.1M5.5 18.5l2.1-2.1M16.4 7.6l2.1-2.1',
  shield: 'M12 3l7.5 2.6v6c0 4.6-3 7.7-7.5 9.4-4.5-1.7-7.5-4.8-7.5-9.4v-6z',
  search: 'M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13zM20 20l-4.8-4.8',
} as const;
export type IconName = keyof typeof ICONS;

type Item = {
  icon: IconName;
  label: string;
  tip: string;
  person?: boolean;
  bottleneck?: number;
  quote?: string;
};

export type GraphCopy = Content['graph'];

type Node = {
  kind: 'hub' | 'item' | 'core' | 'outer';
  cluster: number;
  mx: number;
  my: number;
  cx: number;
  cy: number;
  seed: number;
  item?: Item;
  personIndex?: number;
  outerIndex?: number;
};
type Edge = { a: number; b: number; kind: 'intra' | 'ring' | 'core' | 'outer'; order: number };

export type GraphTip = { x: number; y: number; title: string; text: string; hot: boolean };

const C = {
  bone: '237,233,227',
  ash: '142,138,132',
  signal: '255,43,30',
  hot: '255,84,64',
};
const INK = '#0a0908';
const GLASS = '#131110';
const SANS = '"Inter Tight", sans-serif';
const rgba = (c: string, a: number) => `rgba(${c},${clamp(a, 0, 1).toFixed(3)})`;
type Rgb = readonly [number, number, number];
const mix = (a: Rgb, b: Rgb, k: number) =>
  `rgb(${Math.round(lerp(a[0], b[0], k))},${Math.round(lerp(a[1], b[1], k))},${Math.round(lerp(a[2], b[2], k))})`;
/** The sides of the blocks: glass darkens towards the floor. */
const SIDE: readonly [Rgb, Rgb] = [
  [6, 5, 5],
  [24, 21, 20],
];
const SIDE_RED: readonly [Rgb, Rgb] = [
  [70, 8, 4],
  [150, 18, 9],
];
const mixRgb = (a: Rgb, b: Rgb, k: number): Rgb => [lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)];
/** The hero's camera angle: true isometric, about 54.7 degrees from overhead. */
const ISO = Math.atan(Math.SQRT2);

function glowSprite(color: string) {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, `rgba(${color},0.6)`);
  grad.addColorStop(0.4, `rgba(${color},0.14)`);
  grad.addColorStop(1, `rgba(${color},0)`);
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  return c;
}

export class OrgGraph {
  private copy: GraphCopy;
  private depts: { name: string; items: Item[] }[];
  private outerItems: { icon: IconName; label: string }[];
  private ctx: CanvasRenderingContext2D;
  private canvas: HTMLCanvasElement;
  private nodes: Node[] = [];
  private edges: Edge[] = [];
  private Pt = 0;
  private P = 0;
  private w = 1;
  private h = 1;
  private dpr = 1;
  private off: (() => void) | null = null;
  private Pv = 0;
  private running = false;
  private t0 = performance.now();
  private last = 0;
  private persons = 0;
  private reduced: boolean;
  private paths = Object.fromEntries(Object.entries(ICONS).map(([k, d]) => [k, new Path2D(d)])) as Record<IconName, Path2D>;
  private glowRed = glowSprite(C.signal);
  /** Where each block and each built system ended up on screen, for the pointer. */
  private xy: (readonly [number, number])[] = [];
  private agentXY: (readonly [number, number])[] = [];
  private lean = 0;
  private cam = { ca: 1, sa: 0, cp: 1, sp: 0, ox: 0, oy: 0 };
  onFrame?: (P: number) => void;

  constructor(canvas: HTMLCanvasElement, reduced: boolean, copy: GraphCopy) {
    this.copy = copy;
    this.depts = copy.depts.map((d) => ({ name: d.name, items: d.items as Item[] }));
    this.outerItems = copy.next as { icon: IconName; label: string }[];
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    this.reduced = reduced;
    this.build();
    // Icons are vectors now, but the labels and numbers still wait for the font.
    document.fonts?.ready.then(() => this.paint());
  }

  private build() {
    const rnd = mulberry32(11);
    const nodes: Node[] = [];
    const edges: Edge[] = [];
    const hubs: number[] = [];
    const R = 0.62;
    let person = 0;
    let order = 0;

    // Before anyone has mapped it the company is scattered, but nothing sits on top of anything else.
    const taken: [number, number][] = [];
    const place = () => {
      let best: [number, number] = [0, 0];
      let far = -1;
      for (let tries = 0; tries < 80; tries++) {
        const c: [number, number] = [(rnd() * 2 - 1) * 1.02, (rnd() * 2 - 1) * 0.84];
        const d = taken.reduce((m, q) => Math.min(m, Math.hypot(c[0] - q[0], c[1] - q[1])), 9);
        if (d > far) {
          far = d;
          best = c;
        }
        if (d > 0.34) break;
      }
      taken.push(best);
      return best;
    };

    this.depts.forEach((d, c) => {
      const ang = -Math.PI / 2 + (c / this.depts.length) * Math.PI * 2;
      const hx = Math.cos(ang) * R;
      const hy = Math.sin(ang) * R * 0.9;
      const hub = nodes.length;
      hubs.push(hub);
      nodes.push({ kind: 'hub', cluster: c, mx: hx, my: hy, cx: hx, cy: hy, seed: rnd() });
      d.items.forEach((item, k) => {
        const a = ang + Math.PI / 4 + (k * Math.PI) / 2;
        const rr = 0.232;
        const [cx, cy] = place();
        const n: Node = {
          kind: 'item',
          cluster: c,
          mx: hx + Math.cos(a) * rr,
          my: hy + Math.sin(a) * rr * 0.96,
          cx,
          cy,
          seed: rnd(),
          item,
        };
        if (item.person) n.personIndex = person++;
        const idx = nodes.length;
        nodes.push(n);
        edges.push({ a: hub, b: idx, kind: 'intra', order: order++ });
      });
    });
    this.persons = person;

    for (let c = 0; c < this.depts.length; c++) {
      edges.push({ a: hubs[c], b: hubs[(c + 1) % this.depts.length], kind: 'ring', order: order++ });
    }

    const core = nodes.length;
    nodes.push({ kind: 'core', cluster: -1, mx: 0, my: 0, cx: 0, cy: 0, seed: 0.5 });
    hubs.forEach((h) => edges.push({ a: core, b: h, kind: 'core', order: order++ }));
    nodes.forEach((n, i) => {
      if (n.item?.bottleneck !== undefined) edges.push({ a: core, b: i, kind: 'core', order: order++ });
    });

    this.outerItems.forEach((_, i) => {
      const ang = -Math.PI / 2 + ((i + 0.5) / this.outerItems.length) * Math.PI * 2;
      const idx = nodes.length;
      nodes.push({
        kind: 'outer',
        cluster: -1,
        mx: Math.cos(ang) * 1.14,
        my: Math.sin(ang) * 1.0,
        cx: 0,
        cy: 0,
        seed: rnd(),
        outerIndex: i,
      });
      const nearest = Math.round(((i + 0.5) / this.outerItems.length) * this.depts.length) % this.depts.length;
      edges.push({ a: hubs[nearest], b: idx, kind: 'outer', order: order++ });
    });

    this.nodes = nodes;
    this.edges = edges;
  }

  resize() {
    const r = this.canvas.getBoundingClientRect();
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.w = Math.max(1, r.width);
    this.h = Math.max(1, r.height);
    this.canvas.width = Math.round(this.w * this.dpr);
    this.canvas.height = Math.round(this.h * this.dpr);
    this.paint();
  }

  setProgress(P: number) {
    this.Pt = P;
    if (this.reduced) this.P = P;
    if (!this.running) this.paint();
  }

  start() {
    if (this.running || this.reduced) {
      this.paint();
      return;
    }
    this.running = true;
    this.last = performance.now();
    this.off = addFrame((now) => {
      const h = Math.max(1, Math.min(64, now - this.last)) / 1000;
      this.last = now;
      // critically damped: stages ease in and out without sudden speed changes
      const omega = 13;
      const d = this.P - this.Pt;
      const t = (this.Pv + omega * d) * h;
      const e = Math.exp(-omega * h);
      this.P = this.Pt + (d + t) * e;
      this.Pv = (this.Pv - omega * t) * e;
      this.draw(now);
    });
  }

  stop() {
    this.running = false;
    this.off?.();
    this.off = null;
  }

  private paint() {
    this.draw(performance.now());
  }

  private get narrow() {
    return this.w < 560;
  }
  private scaleBase() {
    return Math.min(this.w * (this.narrow ? 0.4 : 0.455), this.h * (this.narrow ? 0.44 : 0.51));
  }
  private get tile() {
    return this.narrow ? 26 : Math.max(36, Math.min(44, this.scaleBase() * 0.12));
  }
  /** The map sits a little high, leaving the bottom of the figure to the legend. */
  private get lift() {
    return this.narrow ? 26 : 28;
  }

  /** A node's place on the company floor, in pixels from the middle of the map. */
  private pos(n: Node, m: number, t: number, zoom: number) {
    const drift = 1 - m;
    const dx = Math.sin(t * 0.35 + n.seed * 20) * 0.03 * drift;
    const dy = Math.cos(t * 0.3 + n.seed * 31) * 0.03 * drift;
    const x = n.kind === 'item' ? lerp(n.cx + dx, n.mx, m) : n.mx;
    const y = n.kind === 'item' ? lerp(n.cy + dy, n.my, m) : n.my;
    const s = this.scaleBase() * zoom;
    return [x * s, y * s] as const;
  }

  /**
   * Orthographic camera: turn by `yaw` around the vertical, then tip by `pitch`
   * away from looking straight down. At zero it is the flat map, pixel for pixel.
   */
  private setCam(yaw: number, pitch: number, shift: number) {
    this.cam = {
      ca: Math.cos(yaw),
      sa: Math.sin(yaw),
      cp: Math.cos(pitch),
      sp: Math.sin(pitch),
      ox: this.w / 2,
      oy: this.h / 2 - this.lift + shift,
    };
  }

  /** A point in the scene (z is height above the company floor) to the screen. */
  private proj(X: number, Y: number, Z: number) {
    const { ca, sa, cp, sp, ox, oy } = this.cam;
    return [ox + X * ca - Y * sa, oy + (X * sa + Y * ca) * cp - Z * sp] as const;
  }

  /** How near the viewer a floor point is, for drawing back to front. */
  private near(X: number, Y: number) {
    return X * this.cam.sa + Y * this.cam.ca;
  }

  /** Draw in the coordinates of a horizontal plane at height Z. */
  private plane(Z: number) {
    const { ca, sa, cp, sp, ox, oy } = this.cam;
    const d = this.dpr;
    this.ctx.setTransform(d * ca, d * sa * cp, -d * sa, d * ca * cp, d * ox, d * (oy - Z * sp));
  }

  private screen() {
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
  }

  /**
   * A block of black glass standing at height Z: its sides first, shaded darker
   * towards the floor, then its lit top. Seen from above the sides vanish and it
   * is exactly the flat tile.
   */
  private block(
    X: number,
    Y: number,
    Z: number,
    T: number,
    round: boolean,
    height: number,
    top: string,
    side: readonly [Rgb, Rgb],
    edge: string,
    edgeA: number,
    width = 1,
  ) {
    const ctx = this.ctx;
    const tall = height * this.cam.sp;
    if (tall > 0.35) {
      const steps = Math.max(2, Math.ceil(tall / 1.1));
      for (let i = 0; i < steps; i++) {
        const k = i / (steps - 1);
        this.plane(Z + height * k);
        ctx.beginPath();
        if (round) ctx.arc(X, Y, T / 2, 0, Math.PI * 2);
        else ctx.roundRect(X - T / 2, Y - T / 2, T, T, T * 0.3);
        ctx.fillStyle = mix(side[0], side[1], k);
        ctx.fill();
        if (i === 0) {
          // the foot of the block catches the floor light
          ctx.strokeStyle = rgba(edge, edgeA * 0.22);
          ctx.lineWidth = width;
          ctx.stroke();
        }
      }
    }
    this.plane(Z + height);
    this.glass(X, Y, T, round, top, edge, edgeA, width);
  }

  private glow(x: number, y: number, r: number, a: number) {
    if (a <= 0.003) return;
    const ctx = this.ctx;
    ctx.globalAlpha = clamp(a);
    ctx.globalCompositeOperation = 'lighter';
    ctx.drawImage(this.glowRed, x - r, y - r, r * 2, r * 2);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
  }

  private icon(name: IconName, x: number, y: number, size: number, a: number, color = C.bone) {
    if (a <= 0.003) return;
    const ctx = this.ctx;
    const k = size / 24;
    ctx.save();
    ctx.translate(x - size / 2, y - size / 2);
    ctx.scale(k, k);
    ctx.globalAlpha = clamp(a);
    if (name === 'spark') {
      ctx.fillStyle = `rgb(${color})`;
      ctx.fill(this.paths.spark);
    } else {
      ctx.strokeStyle = `rgb(${color})`;
      ctx.lineWidth = 1.25 / k;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.stroke(this.paths[name]);
    }
    ctx.restore();
  }

  /** Black glass, lit from above. */
  private glass(x: number, y: number, T: number, round: boolean, fill: string, edge: string, a: number, width = 1) {
    const ctx = this.ctx;
    ctx.beginPath();
    if (round) ctx.arc(x, y, T / 2, 0, Math.PI * 2);
    else ctx.roundRect(x - T / 2, y - T / 2, T, T, T * 0.3);
    ctx.fillStyle = fill;
    ctx.fill();
    const g = ctx.createLinearGradient(0, y - T / 2, 0, y + T / 2);
    g.addColorStop(0, rgba(edge, a));
    g.addColorStop(1, rgba(edge, a * 0.32));
    ctx.strokeStyle = g;
    ctx.lineWidth = width;
    ctx.stroke();
  }

  /** Text on a small patch of the background, so a line can pass behind it and never through it. */
  private caption(text: string, x: number, y: number, font: string, color: string) {
    const ctx = this.ctx;
    ctx.font = font;
    const tw = ctx.measureText(text).width;
    ctx.fillStyle = 'rgba(10,9,8,0.84)';
    ctx.fillRect(x - tw / 2 - 3, y - 11, tw + 6, 15);
    ctx.textAlign = 'center';
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
    ctx.textAlign = 'start';
  }

  private curve(ax: number, ay: number, bx: number, by: number, bend: number) {
    return [(ax + bx) / 2 + (by - ay) * bend, (ay + by) / 2 - (bx - ax) * bend] as const;
  }

  private wrap(text: string, font: string, max: number) {
    const ctx = this.ctx;
    ctx.font = font;
    const lines: string[] = [];
    let line = '';
    text.split(' ').forEach((word) => {
      const next = line ? `${line} ${word}` : word;
      if (ctx.measureText(next).width > max && line) {
        lines.push(line);
        line = word;
      } else line = next;
    });
    if (line) lines.push(line);
    return lines;
  }

  private draw(now: number) {
    const ctx = this.ctx;
    const t = (now - this.t0) / 1000;
    const P = this.P;
    const { w, h, narrow } = this;
    this.screen();
    ctx.clearRect(0, 0, w, h);

    const appear = easeOut(range(P, 0.02, 0.55));
    const consult = 1 - range(P, 0.85, 1.25);
    const m = easeInOut(range(P, 1.05, 1.85));
    const scanOn = range(P, 0.98, 1.1) * (1 - range(P, 1.8, 1.95));
    const scanX = lerp(-0.05, 1.05, range(P, 1.0, 1.9));
    const edgesIn = range(P, 1.55, 2.05);
    const deptA = range(P, 1.5, 1.9);
    const diag = easeInOut(range(P, 2.02, 2.45));
    // The build. Each system appears on the step it replaces and lifts into a
    // layer of its own; the step underneath cools as its pile of work clears.
    const fix = easeInOut(range(P, 3.02, 3.4));
    const rise = easeInOut(range(P, 3.14, 3.72));
    const drain = range(P, 3.3, 3.86);
    const calm = easeInOut(range(P, 3.45, 3.92));
    const diagOn = diag * (1 - calm);
    const findA = range(P, 2.25, 2.6) * (1 - range(P, 3.0, 3.22));
    const coreA = easeOut(range(P, 3.3, 3.75));
    const coreEdges = range(P, 3.4, 4.0);
    const agentA = range(P, 3.42, 3.8) * (1 - range(P, 4.1, 4.35));
    const enable = range(P, 4.02, 4.85);
    const trainedA = range(P, 4.55, 4.85) * (1 - range(P, 5.05, 5.25));
    const scale = easeInOut(range(P, 5.02, 5.8));
    const zoom = lerp(1, 0.82, scale);
    const flowSpeed = lerp(0.1, 0.34, fix) + scale * 0.14;
    const flowA = (0.22 + 0.78 * range(P, 3.3, 3.8)) * edgesIn;
    const labelA = range(m, 0.55, 1) * appear * (1 - 0.5 * diagOn);

    // The one camera move: tip to the hero's isometric angle while the systems
    // are built, turn a little to see round them, then settle back overhead.
    const settle = easeInOut(range(P, 4.0, 4.62));
    const lean = this.reduced ? 0 : easeInOut(range(P, 2.95, 3.52)) * (1 - settle);
    const turn = this.reduced ? 0 : easeInOut(range(P, 2.95, 4.05)) * (1 - settle);
    this.lean = lean;

    const T = this.tile;
    const S = this.scaleBase() * zoom;
    const H = S * (narrow ? 0.4 : 0.47);
    const pitch = (narrow ? 0.74 : ISO) * lean;
    this.setCam((narrow ? 0.22 : 0.36) * turn, pitch, H * Math.sin(pitch) * 0.42);
    const { cp } = this.cam;
    const zt = T * 0.2;
    const za = lerp(zt, H, rise);
    const agentH = T * 0.24 * fix;
    // while the layer is up, the floor recedes a little, the way depth does
    const sink = lean * rise;
    const fd = 1 - 0.32 * sink;

    const pl = this.nodes.map((n) => this.pos(n, m, t, zoom));
    const bnode: number[] = [];
    this.nodes.forEach((n, i) => {
      if (n.item?.bottleneck !== undefined) bnode[n.item.bottleneck] = i;
    });
    this.xy = pl.map(([X, Y], i) => this.proj(X, Y, this.nodes[i].kind === 'core' ? za : zt));
    this.agentXY = bnode.map((i) => this.proj(pl[i][0], pl[i][1], za + agentH));

    this.onFrame?.(P);

    // the floor the company stands on, lit from the layer above it
    if (lean > 0.01) {
      this.plane(0);
      ctx.beginPath();
      ctx.arc(0, 0, S * 0.97, 0, Math.PI * 2);
      ctx.strokeStyle = rgba(C.bone, 0.07 * lean);
      ctx.lineWidth = 1;
      ctx.stroke();
      this.glow(0, 0, S * 0.85, 0.2 * lean * coreA);
    }

    // consult: listening, outward from the middle of the company
    if (consult > 0.01) {
      this.plane(0);
      for (let i = 0; i < 3; i++) {
        const k = (((t * 0.14 + i / 3) % 1) + 1) % 1;
        ctx.beginPath();
        ctx.arc(0, 0, k * S * 1.3, 0, Math.PI * 2);
        ctx.strokeStyle = rgba(C.bone, (1 - k) * 0.07 * consult * appear);
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    }

    // the connections, and the work moving along them
    const edgeDim = lerp(1, 0.3, diagOn);
    const drawEdge = (e: Edge, idx: number) => {
      let reveal: number;
      let base: number;
      let color = C.bone;
      const toLayer = e.kind === 'core' && this.nodes[e.b].item?.bottleneck !== undefined;
      if (e.kind === 'core') {
        reveal = range(coreEdges, (idx % 8) * 0.05, (idx % 8) * 0.05 + 0.6);
        base = toLayer ? 0.42 : lerp(0.42, 0.24, lean);
        color = C.hot;
      } else if (e.kind === 'outer') {
        reveal = range(scale, 0.15 + ((idx * 0.618) % 1) * 0.4, 0.55 + ((idx * 0.618) % 1) * 0.4);
        base = 0.16;
      } else {
        reveal = range(edgesIn, (e.order / this.edges.length) * 0.4, (e.order / this.edges.length) * 0.4 + 0.6);
        base = e.kind === 'intra' ? 0.2 : 0.13;
      }
      if (reveal <= 0) return;
      const [ax, ay] = pl[e.a];
      const [bx, by] = pl[e.b];
      // The layer's own wiring runs across the layer; its links to each team
      // run down to the floor, leaving it level and dropping like a cable.
      const az = e.kind === 'core' ? za : 0;
      const bz = toLayer ? za : 0;
      const cz = e.kind === 'core' ? za * (toLayer ? 1 : 0.94) : 0;
      const bend = e.kind === 'intra' ? 0.04 : e.kind === 'core' ? 0.08 : 0.14;
      const [cx, cy] = this.curve(ax, ay, bx, by, bend);
      const q = (u: number) => {
        const v = 1 - u;
        return this.proj(
          v * v * ax + 2 * v * u * cx + u * u * bx,
          v * v * ay + 2 * v * u * cy + u * u * by,
          v * v * az + 2 * v * u * cz + u * u * bz,
        );
      };
      const touches =
        e.kind !== 'core' && (this.nodes[e.b].item?.bottleneck !== undefined || this.nodes[e.a].item?.bottleneck !== undefined);

      ctx.beginPath();
      const [sx, sy] = q(0);
      ctx.moveTo(sx, sy);
      const steps = 22;
      for (let s = 1; s <= steps; s++) {
        const [px, py] = q((s / steps) * reveal);
        ctx.lineTo(px, py);
      }
      const a = base * (e.kind === 'core' ? 1 : edgeDim * fd) * appear;
      ctx.strokeStyle = touches && diagOn > 0 ? rgba(C.signal, a + diagOn * 0.34) : rgba(color, a);
      ctx.lineWidth = 1;
      ctx.stroke();

      if (reveal >= 1 && flowA > 0.02) {
        const count = e.kind === 'core' ? 2 : 1;
        for (let k = 0; k < count; k++) {
          let ph = (((t * flowSpeed * (0.8 + (idx % 5) * 0.12) + k / count + idx * 0.137) % 1) + 1) % 1;
          let col = e.kind === 'core' ? C.hot : C.bone;
          let pa = flowA * (e.kind === 'core' ? (toLayer ? 1 : lerp(1, 0.7, lean)) : 0.62 * fd);
          if (touches && diagOn > 0) {
            const toward = this.nodes[e.b].item?.bottleneck !== undefined;
            const pile = 1 - Math.pow(1 - ph, 0.2 + 2.6 * (1 - diagOn));
            ph = toward ? lerp(ph, pile * 0.9, diagOn) : lerp(ph, (1 - pile) * 0.9, diagOn);
            col = C.signal;
            pa = Math.max(pa, 0.8 * diagOn);
          }
          // a short streak of light, the same thing that runs around the staircase
          const len = e.kind === 'core' ? 0.2 : 0.15;
          const segs = 6;
          ctx.lineWidth = e.kind === 'core' ? 1.5 : 1.25;
          ctx.lineCap = 'round';
          for (let s = 0; s < segs; s++) {
            const u0 = clamp(ph - (len * (s + 1)) / segs);
            const u1 = clamp(ph - (len * s) / segs);
            if (u1 <= u0) continue;
            const [x0, y0] = q(u0);
            const [x1, y1] = q(u1);
            ctx.strokeStyle = rgba(col, pa * (1 - s / segs));
            ctx.beginPath();
            ctx.moveTo(x0, y0);
            ctx.lineTo(x1, y1);
            ctx.stroke();
          }
          ctx.lineCap = 'butt';
        }
      }
    };
    this.screen();
    this.edges.forEach((e, idx) => {
      if (e.kind !== 'core') drawEdge(e, idx);
    });

    // audit: one clean line passes over the company
    if (scanOn > 0.01) {
      const x = scanX * w;
      const g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, rgba(C.hot, 0));
      g.addColorStop(0.5, rgba(C.hot, 0.85 * scanOn));
      g.addColorStop(1, rgba(C.hot, 0));
      ctx.fillStyle = g;
      ctx.fillRect(x, 0, 1, h);
    }

    // the company's blocks, back to front
    const floor = this.nodes
      .map((_, i) => i)
      .filter((i) => this.nodes[i].kind === 'item' || this.nodes[i].kind === 'outer')
      .sort((i, j) => this.near(pl[i][0], pl[i][1]) - this.near(pl[j][0], pl[j][1]));

    floor.forEach((i) => {
      const n = this.nodes[i];
      const [X, Y] = pl[i];

      if (n.kind === 'outer') {
        const a = range(scale, 0.2 + (n.outerIndex! / 8) * 0.5, 0.42 + (n.outerIndex! / 8) * 0.5);
        if (a <= 0) return;
        const ot = T * 0.84;
        ctx.globalAlpha = a;
        this.block(X, Y, 0, ot, false, zt, GLASS, SIDE, C.bone, 0.26);
        ctx.globalAlpha = 1;
        this.icon(this.outerItems[n.outerIndex!].icon, X, Y, ot * 0.5, a * 0.8);
        return;
      }

      const item = n.item!;
      const b = item.bottleneck;
      const isB = b !== undefined;
      const a = appear;
      const lit =
        n.personIndex !== undefined
          ? range(enable, (n.personIndex / this.persons) * 0.72, (n.personIndex / this.persons) * 0.72 + 0.28)
          : 0;

      if (isB && diagOn > 0) {
        this.plane(0);
        this.glow(X, Y, T * 1.6, 0.24 * diagOn);
        const ph = ((t * 0.5) % 1 + 1) % 1;
        ctx.beginPath();
        if (item.person) ctx.arc(X, Y, T / 2 + ph * T * 0.5, 0, Math.PI * 2);
        else ctx.roundRect(X - T / 2 - ph * T * 0.5, Y - T / 2 - ph * T * 0.5, T + ph * T, T + ph * T, T * 0.3 + ph * T * 0.5);
        ctx.strokeStyle = rgba(C.signal, (1 - ph) * 0.4 * diagOn);
        ctx.lineWidth = 1;
        ctx.stroke();
      }

      // The queue: the work waiting at this step. Overhead it reads as a meter;
      // from the side it is what it is, a pile, and it clears from the top.
      if (isB && diag > 0) {
        const away = n.mx >= -0.05 ? -1 : 1;
        const rows = narrow ? 6 : 9;
        const bw = narrow ? 8 : 12;
        const gap = narrow ? 4 : 4.4;
        const bx = X + away * (T / 2 + (narrow ? 6 : 9)) + (away < 0 ? -bw : 0);
        const deep = lerp(narrow ? 2 : 2.4, bw * 0.9, lean);
        for (let k = 0; k < rows; k++) {
          const off = ((rows - 1 - k) / rows) * 0.7;
          const show = range(diag, k * 0.07, k * 0.07 + 0.3) * (1 - range(drain, off, off + 0.3));
          if (show <= 0) continue;
          this.plane(k * gap * 0.9 * lean);
          const y0 = Y + T / 2 - 2 - k * gap * (1 - lean) - deep * lean * 0.5;
          ctx.fillStyle = rgba(C.signal, show * lerp(0.45, 0.95, k / rows));
          ctx.fillRect(bx, y0, bw, deep);
          if (lean > 0.05) {
            ctx.strokeStyle = `rgba(10,9,8,${(0.7 * lean * show).toFixed(3)})`;
            ctx.lineWidth = 0.9;
            ctx.strokeRect(bx, y0, bw, deep);
          }
        }
      }

      if (lit > 0 && lit < 1) {
        this.plane(0);
        ctx.beginPath();
        ctx.arc(X, Y, T / 2 + lit * T * 0.6, 0, Math.PI * 2);
        ctx.strokeStyle = rgba(C.bone, (1 - lit) * 0.5);
        ctx.lineWidth = 1;
        ctx.stroke();
      }

      let edge = C.bone;
      let edgeA = 0.34 + 0.08 * m;
      if (isB && diagOn > 0) {
        edge = C.signal;
        edgeA = lerp(edgeA, 1, diagOn);
      }
      if (lit > 0) edgeA = lerp(edgeA, 0.95, lit);
      if (!isB) edgeA *= fd;
      ctx.globalAlpha = a;
      this.block(X, Y, 0, T, !!item.person, zt, GLASS, SIDE, edge, edgeA, isB && diagOn > 0.05 ? 1.25 : 1);
      ctx.globalAlpha = 1;
      if (isB && fix > 0) this.glow(X, Y, T * 1.1, 0.22 * rise * lean);
      const iconColor = isB && diagOn > 0.4 ? C.hot : C.bone;
      this.icon(item.icon, X, Y, T * 0.5, a * lerp(0.62, 0.92, Math.max(lit, m)) * (isB ? 1 : fd), iconColor);
    });

    // What each block is, upright so it always reads. Where a system on the
    // raised layer stands in front of a label, the label gives way.
    this.screen();
    const cover: [number, number, number, number][] = [];
    if (sink > 0.02) {
      const r = (narrow ? 20 : 30) * coreA;
      const [cx, cy] = this.proj(0, 0, za);
      if (coreA > 0) cover.push([cx - Math.max(r, 52), cy - r * cp - T * 0.3, cx + Math.max(r, 52), cy + r * cp + (narrow ? 20 : 27)]);
      if (fix > 0)
        bnode.forEach((i) => {
          const [ax, ay] = this.proj(pl[i][0], pl[i][1], za);
          cover.push([ax - T * 0.75, ay - T * 0.5 * cp - agentH - 12, ax + T * 0.75, ay + T * 0.5 * cp + 4]);
        });
    }
    const label = (text: string, x: number, y: number, font: string, color: string, alpha: number) => {
      if (cover.length) {
        ctx.font = font;
        const half = ctx.measureText(text).width / 2 + 3;
        if (cover.some(([l, t, r, b]) => x + half > l && x - half < r && y + 4 > t && y - 11 < b)) alpha *= 1 - sink;
      }
      if (alpha > 0.01) this.caption(text, x, y, font, rgba(color, alpha));
    };
    this.nodes.forEach((n, i) => {
      const [X, Y] = pl[i];
      if (n.kind === 'hub') {
        if (deptA <= 0) return;
        const [x, y] = this.proj(X, Y, 0);
        label(this.depts[n.cluster].name, x, y + 4, `600 ${narrow ? 9.5 : 12.5}px ${SANS}`, C.bone, deptA);
        return;
      }
      if (narrow || (n.kind !== 'item' && n.kind !== 'outer')) return;
      const [x, y] = this.proj(X, Y, 0);
      if (n.kind === 'outer') {
        const a = range(scale, 0.2 + (n.outerIndex! / 8) * 0.5, 0.42 + (n.outerIndex! / 8) * 0.5);
        if (a > 0) label(this.outerItems[n.outerIndex!].label, x, y + T * 0.42 + 15, `500 11px ${SANS}`, C.ash, a);
        return;
      }
      if (labelA <= 0.02) return;
      const item = n.item!;
      const isB = item.bottleneck !== undefined;
      const lit = n.personIndex !== undefined ? range(enable, (n.personIndex / this.persons) * 0.72, (n.personIndex / this.persons) * 0.72 + 0.28) : 0;
      const strong = (isB && (diagOn > 0.3 || fix > 0.3)) || lit > 0.5;
      label(item.label, x, y + (T / 2) * cp * (1 + 0.16 * lean) + 15, `500 11px ${SANS}`, strong ? C.bone : C.ash, strong ? 1 : labelA * 1.15 * (1 - 0.72 * lean));
    });

    // who has been trained
    this.nodes.forEach((n, i) => {
      if (n.kind !== 'item') return;
      const [X, Y] = pl[i];
      if (n.personIndex === undefined) return;
      const lit = range(enable, (n.personIndex / this.persons) * 0.72, (n.personIndex / this.persons) * 0.72 + 0.28);
      if (lit < 0.98) return;
      const [bx, by] = this.proj(X + T * 0.36, Y - T * 0.36, zt);
      ctx.beginPath();
      ctx.arc(bx, by, narrow ? 5 : 6.5, 0, Math.PI * 2);
      ctx.fillStyle = '#ede9e3';
      ctx.fill();
      ctx.beginPath();
      const r = narrow ? 2.2 : 2.9;
      ctx.moveTo(bx - r, by);
      ctx.lineTo(bx - r * 0.25, by + r * 0.75);
      ctx.lineTo(bx + r, by - r * 0.7);
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1.3;
      ctx.stroke();
    });

    // light from each system down to the step it took over, carrying the work
    if (fix > 0 && lean > 0.01 && za - zt > 1) {
      bnode.forEach((i) => {
        const [X, Y] = pl[i];
        const [x0, y0] = this.proj(X, Y, zt);
        const [x1, y1] = this.proj(X, Y, za);
        const a = fix * lean;
        const g = ctx.createLinearGradient(x0, y0, x1, y1);
        g.addColorStop(0, rgba(C.signal, 0.85 * a));
        g.addColorStop(1, rgba(C.signal, 0.25 * a));
        ctx.strokeStyle = g;
        ctx.lineWidth = 1.25;
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.lineTo(x1, y1);
        ctx.stroke();
        ctx.lineCap = 'round';
        for (let k = 0; k < 2; k++) {
          const ph = (((t * 0.55 + k / 2 + i * 0.31) % 1) + 1) % 1;
          const u1 = 1 - ph;
          const u0 = clamp(u1 + 0.22);
          ctx.strokeStyle = rgba(C.hot, a * (1 - ph * 0.6));
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(lerp(x0, x1, u0), lerp(y0, y1, u0));
          ctx.lineTo(lerp(x0, x1, u1), lerp(y0, y1, u1));
          ctx.stroke();
        }
        ctx.lineCap = 'butt';
      });
    }

    // the layer's links down to every team
    this.edges.forEach((e, idx) => {
      if (e.kind === 'core' && this.nodes[e.b].kind === 'hub') drawEdge(e, idx);
    });

    // the AI layer itself: a sheet of glass over the whole company
    const sheetA = lean * easeOut(rise);
    if (sheetA > 0.01) {
      const R = S * 0.97;
      this.plane(za - 3);
      ctx.beginPath();
      ctx.arc(0, 0, R, 0, Math.PI * 2);
      ctx.strokeStyle = rgba(C.bone, 0.08 * sheetA);
      ctx.lineWidth = 1;
      ctx.stroke();
      this.plane(za);
      ctx.beginPath();
      ctx.arc(0, 0, R, 0, Math.PI * 2);
      const g = ctx.createRadialGradient(0, 0, 0, 0, 0, R);
      g.addColorStop(0, rgba(C.signal, 0.09 * sheetA));
      g.addColorStop(0.55, rgba(C.bone, 0.025 * sheetA));
      g.addColorStop(1, rgba(C.bone, 0.045 * sheetA));
      ctx.fillStyle = g;
      ctx.fill();
      ctx.strokeStyle = rgba(C.bone, 0.24 * sheetA);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, R * 0.9, 0, Math.PI * 2);
      ctx.strokeStyle = rgba(C.bone, 0.05 * sheetA);
      ctx.stroke();
    }

    // the layer's own wiring
    this.screen();
    this.edges.forEach((e, idx) => {
      if (e.kind === 'core' && this.nodes[e.b].kind !== 'hub') drawEdge(e, idx);
    });

    // the systems on the layer, back to front
    const coreIdx = this.nodes.findIndex((n) => n.kind === 'core');
    const top = [coreIdx, ...bnode].sort((i, j) => this.near(pl[i][0], pl[i][1]) - this.near(pl[j][0], pl[j][1]));
    top.forEach((i) => {
      const n = this.nodes[i];
      const [X, Y] = pl[i];
      if (n.kind === 'core') {
        if (coreA <= 0) return;
        const r = (narrow ? 20 : 30) * coreA;
        this.plane(za);
        this.glow(X, Y, r * 2.8, 0.3 * coreA);
        this.block(X, Y, za, r * 2, true, T * 0.26 * coreA, '#120e0d', SIDE, C.hot, coreA, 1.25);
        this.icon('spark', X, Y, r * 1.05, coreA, C.hot);
        return;
      }
      if (fix <= 0) return;
      const item = n.item!;
      const edgeA = lerp(0.34 + 0.08 * m, 1, diagOn);
      this.plane(za);
      this.glow(X, Y, T * 1.5, 0.3 * fix);
      const sideK = fix;
      const side = [mixRgb(SIDE[0], SIDE_RED[0], sideK), mixRgb(SIDE[1], SIDE_RED[1], sideK)] as const;
      this.block(X, Y, za, T, false, agentH, mix([19, 17, 16], [224, 25, 12], fix), side, C.hot, edgeA, 1.25);
      this.icon(item.icon, X, Y, T * 0.5, 1 - fix, diagOn > 0.4 ? C.hot : C.bone);
      this.icon('spark', X, Y, T * 0.55, fix);
    });

    this.screen();
    if (coreA > 0) {
      const r = (narrow ? 20 : 30) * coreA;
      const [x, y] = this.proj(0, 0, za);
      this.caption(this.copy.core, x, y + r * cp + (narrow ? 15 : 21), `600 ${narrow ? 10 : 12.5}px ${SANS}`, rgba(C.bone, coreA));
    }
    // the numbers that tie the problem steps, then the systems, to the legend
    if (findA > 0) {
      bnode.forEach((i, b) => {
        const [X, Y] = pl[i];
        this.badge(...this.proj(X + T * 0.46, Y - T * 0.46, zt), b + 1, false, findA);
      });
    }
    if (agentA > 0) {
      bnode.forEach((i, b) => {
        const [X, Y] = pl[i];
        this.badge(...this.proj(X + T * 0.46, Y - T * 0.46, za + agentH), b + 1, true, agentA);
      });
    }

    // consult: what people tell us, in their own words
    this.nodes.forEach((n, i) => {
      const q = n.item?.quote;
      if (!q) return;
      const k = n.personIndex!;
      const qa = range(P, 0.1 + k * 0.17, 0.28 + k * 0.17) * (1 - range(P, 0.9, 1.1));
      if (qa <= 0) return;
      const [x, y] = this.proj(pl[i][0], pl[i][1], 0);
      ctx.font = `italic ${narrow ? 14 : 19}px "Instrument Serif", Georgia, serif`;
      const tw = ctx.measureText(q).width;
      const tx = Math.max(6, Math.min(w - tw - 6, x - tw / 2));
      const ty = Math.max(20, y - T / 2 - 12 - (1 - qa) * 6);
      ctx.fillStyle = rgba(C.bone, qa);
      ctx.fillText(q, tx, ty);
    });

    // the legend: what we found, then what we built, always in the same place
    const legend = (rows: { title: string; body?: string }[], alpha: number, solid: boolean) => {
      if (alpha <= 0) return;
      ctx.globalAlpha = alpha;
      const tFont = `500 ${narrow ? 10.5 : 13}px ${SANS}`;
      const bFont = `400 ${narrow ? 9.5 : 11.5}px ${SANS}`;
      if (narrow) {
        rows.forEach((r, i) => {
          const y = h - 42 + i * 15;
          ctx.beginPath();
          ctx.arc(11, y - 3.5, 6, 0, Math.PI * 2);
          ctx.fillStyle = solid ? '#ede9e3' : '#ff2b1e';
          ctx.fill();
          ctx.fillStyle = solid ? INK : '#fff';
          ctx.font = `600 8px ${SANS}`;
          ctx.textAlign = 'center';
          ctx.fillText(String(i + 1), 11, y - 0.6);
          ctx.textAlign = 'start';
          ctx.fillStyle = rgba(C.bone, 1);
          ctx.font = tFont;
          ctx.fillText(r.title, 23, y);
        });
      } else {
        const gap = 18;
        const col = (w - gap * 2) / 3;
        rows.forEach((r, i) => {
          const x = i * (col + gap);
          const y = h - 56;
          ctx.beginPath();
          ctx.arc(x + 8, y - 4.5, 8, 0, Math.PI * 2);
          ctx.fillStyle = solid ? '#ede9e3' : '#ff2b1e';
          ctx.fill();
          ctx.fillStyle = solid ? INK : '#fff';
          ctx.font = `600 10px ${SANS}`;
          ctx.textAlign = 'center';
          ctx.fillText(String(i + 1), x + 8, y - 1);
          ctx.textAlign = 'start';
          ctx.fillStyle = rgba(C.bone, 1);
          let ly = y;
          this.wrap(r.title, tFont, col - 26).slice(0, 2).forEach((l) => {
            ctx.font = tFont;
            ctx.fillText(l, x + 24, ly);
            ly += 17;
          });
          if (r.body) {
            ctx.fillStyle = rgba(C.ash, 1);
            this.wrap(r.body, bFont, col - 26).slice(0, 2).forEach((l) => {
              ctx.font = bFont;
              ctx.fillText(l, x + 24, ly);
              ly += 15;
            });
          }
        });
      }
      ctx.globalAlpha = 1;
    };
    legend(this.copy.findings.map((title) => ({ title })), findA, false);
    legend(this.copy.agents.map((g) => ({ title: g.name, body: g.job })), agentA, true);

    if (trainedA > 0) {
      ctx.font = `500 ${narrow ? 10 : 12.5}px ${SANS}`;
      ctx.textAlign = 'center';
      ctx.fillStyle = rgba(C.bone, trainedA);
      ctx.fillText(this.copy.trained, w / 2, h - 30);
      ctx.textAlign = 'start';
    }
  }

  /** A numbered disc that ties a block to the legend. */
  private badge(x: number, y: number, n: number, solid: boolean, a: number) {
    const ctx = this.ctx;
    const narrow = this.narrow;
    ctx.globalAlpha = a;
    ctx.beginPath();
    ctx.arc(x, y, narrow ? 6.5 : 8, 0, Math.PI * 2);
    ctx.fillStyle = solid ? '#ede9e3' : '#ff2b1e';
    ctx.fill();
    ctx.fillStyle = solid ? INK : '#fff';
    ctx.font = `600 ${narrow ? 8.5 : 10}px ${SANS}`;
    ctx.textAlign = 'center';
    ctx.fillText(String(n), x, y + (narrow ? 3 : 3.5));
    ctx.textAlign = 'start';
    ctx.globalAlpha = 1;
  }

  /** What is under the pointer, in plain language. */
  hit(mx: number, my: number): GraphTip | null {
    const P = this.P;
    if (P < 0.3 || !this.xy.length) return null;
    const T = this.tile;
    const near = ([x, y]: readonly [number, number]) => Math.abs(mx - x) <= T * 0.62 && Math.abs(my - y) <= T * 0.62;
    const fix = easeInOut(range(P, 3.02, 3.4));
    const calm = easeInOut(range(P, 3.45, 3.92));
    const diag = easeInOut(range(P, 2.02, 2.45)) * (1 - calm);
    const lifted = this.lean > 0.2;
    const agentTip = (b: number, [x, y]: readonly [number, number]) => ({
      x,
      y: y - T / 2,
      title: this.copy.agents[b].name,
      text: this.copy.agents[b].job,
      hot: true,
    });
    if (fix > 0.5 && lifted) {
      for (let b = 0; b < this.agentXY.length; b++) if (near(this.agentXY[b])) return agentTip(b, this.agentXY[b]);
    }
    for (let i = 0; i < this.nodes.length; i++) {
      const n = this.nodes[i];
      if (n.kind !== 'item' || !near(this.xy[i])) continue;
      const [x, y] = this.xy[i];
      const item = n.item!;
      const b = item.bottleneck;
      if (b !== undefined && fix > 0.5 && !lifted) return agentTip(b, this.xy[i]);
      if (b !== undefined && diag > 0.5) return { x, y: y - T / 2, title: item.label, text: this.copy.findings[b], hot: true };
      return { x, y: y - T / 2, title: item.label, text: item.tip, hot: false };
    }
    return null;
  }
}
