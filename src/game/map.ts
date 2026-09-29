// Procedural maps.
// The road is a self-avoiding walk on a coarse 7×4 lattice, so every segment is
// axis-aligned and parallel runs are always at least one lane apart — wide enough
// for a row of pads between them. Path length is held near a target so wave
// timing (and balance) stays consistent from map to map. Pads are then placed
// greedily to spread coverage along the whole road.
import { seededRng } from './sketch';
import type { Vec } from './types';

export interface Decor { kind: 'pine' | 'bush' | 'rock' | 'sun'; x: number; y: number; s: number }

export interface GameMap {
  seed: number;
  version: number;
  path: Vec[];
  base: Vec;
  slots: Vec[];
  decor: Decor[];
}

const W = 1280;
const H = 800;
const COLS = 7;
const ROWS = 4;
const MIN_STEPS = 13;
const MAX_STEPS = 17;
const TARGET_LEN = 2750;
const PAD_CLEAR = 64; // pad center ↔ road center
const PAD_SEP = 86; // pad center ↔ pad center
const TARGET_PADS = 22;
const MIN_PADS = 18;

type Node = [number, number];

export const MAP: GameMap = { seed: 0, version: 0, path: [], base: { x: 0, y: 0 }, slots: [], decor: [] };

export function randomSeed(): number {
  return Math.floor(Math.random() * 90000) + 10000;
}

export function generateMap(seed: number): GameMap {
  const rnd = seededRng(seed * 2654435761);
  const jit = (a: number) => (rnd() - 0.5) * 2 * a;
  const xs = Array.from({ length: COLS }, (_, i) => 110 + i * 165 + (i === 0 || i === COLS - 1 ? 0 : jit(12)));
  const ys = Array.from({ length: ROWS }, (_, j) => 140 + j * 170 + jit(10));

  for (let tries = 0; tries < 60; tries++) {
    // collect a handful of valid walks, keep the most interesting one
    let best: { nodes: Node[]; score: number } | null = null;
    let found = 0;
    for (let attempt = 0; attempt < 3000 && found < 24; attempt++) {
      const nodes = walk(rnd);
      if (!nodes) continue;
      found++;
      const s = scoreWalk(nodes, xs, ys) + rnd() * 1.5;
      if (!best || s > best.score) best = { nodes, score: s };
    }
    if (!best) continue;

    const path = toPolyline(best.nodes, xs, ys);
    const base = { x: 1200, y: path[path.length - 1].y };
    const slots = placePads(path, base);
    if (slots.length < MIN_PADS) continue;
    const decor = placeDecor(path, base, slots, rnd);
    return { seed, version: 0, path, base, slots, decor };
  }
  // should never happen, but never ship a broken board
  return generateMap(seed + 1);
}

function walk(rnd: () => number): Node[] | null {
  const start: Node = [0, Math.floor(rnd() * ROWS)];
  const nodes: Node[] = [start];
  const seen = new Set<string>([`${start[0]},${start[1]}`]);
  let dir: Node = [1, 0];
  let run = 0;
  for (;;) {
    const [c, r] = nodes[nodes.length - 1];
    const steps = nodes.length - 1;
    if (c === COLS - 1 && steps >= MIN_STEPS) return nodes;
    if (steps >= MAX_STEPS) return null;
    const opts: { d: Node; w: number }[] = [];
    for (const d of [[1, 0], [-1, 0], [0, 1], [0, -1]] as Node[]) {
      const nc = c + d[0];
      const nr = r + d[1];
      if (nc < 0 || nc >= COLS || nr < 0 || nr >= ROWS) continue;
      if (seen.has(`${nc},${nr}`)) continue;
      // don't reach the last column early unless we can still wander back
      if (nc === COLS - 1 && steps + 1 < MIN_STEPS - 3) continue;
      let w = d[0] === 1 ? 1 : d[0] === -1 ? 0.5 : 1;
      if (d[0] === dir[0] && d[1] === dir[1]) w *= run < 2 ? 1.5 : run < 3 ? 0.5 : 0.08;
      opts.push({ d, w });
    }
    if (opts.length === 0) return null;
    let pick = rnd() * opts.reduce((s, o) => s + o.w, 0);
    let chosen = opts[0].d;
    for (const o of opts) { pick -= o.w; if (pick <= 0) { chosen = o.d; break; } }
    run = chosen[0] === dir[0] && chosen[1] === dir[1] ? run + 1 : 1;
    dir = chosen;
    const next: Node = [c + chosen[0], r + chosen[1]];
    nodes.push(next);
    seen.add(`${next[0]},${next[1]}`);
  }
}

function scoreWalk(nodes: Node[], xs: number[], ys: number[]): number {
  let len = 0;
  let turns = 0;
  for (let i = 1; i < nodes.length; i++) {
    len += Math.abs(xs[nodes[i][0]] - xs[nodes[i - 1][0]]) + Math.abs(ys[nodes[i][1]] - ys[nodes[i - 1][1]]);
    if (i >= 2) {
      const a = [nodes[i - 1][0] - nodes[i - 2][0], nodes[i - 1][1] - nodes[i - 2][1]];
      const b = [nodes[i][0] - nodes[i - 1][0], nodes[i][1] - nodes[i - 1][1]];
      if (a[0] !== b[0] || a[1] !== b[1]) turns++;
    }
  }
  len += 170 + 85; // entry from off-screen + run into the base
  const rows = new Set(nodes.map((n) => n[1])).size;
  const cols = new Set(nodes.map((n) => n[0])).size;
  return -Math.abs(len - TARGET_LEN) / 90 - Math.abs(turns - 8) * 0.7 + rows * 0.8 + cols * 0.3;
}

function toPolyline(nodes: Node[], xs: number[], ys: number[]): Vec[] {
  const pts: Vec[] = [{ x: -60, y: ys[nodes[0][1]] }];
  for (let i = 0; i < nodes.length; i++) {
    const p = { x: xs[nodes[i][0]], y: ys[nodes[i][1]] };
    const prev = nodes[i - 1];
    const next = nodes[i + 1];
    // keep only corners (plus the first node, where the entry lane may turn)
    if (!prev || !next || (next[0] - nodes[i][0]) !== (nodes[i][0] - prev[0]) || (next[1] - nodes[i][1]) !== (nodes[i][1] - prev[1])) {
      pts.push(p);
    }
  }
  pts.push({ x: 1185, y: pts[pts.length - 1].y });
  // drop collinear points created at the entry/exit
  const out: Vec[] = [pts[0]];
  for (let i = 1; i < pts.length - 1; i++) {
    const a = out[out.length - 1];
    const b = pts[i];
    const c = pts[i + 1];
    const collinear = (a.x === b.x && b.x === c.x) || (a.y === b.y && b.y === c.y);
    if (!collinear) out.push(b);
  }
  out.push(pts[pts.length - 1]);
  return out;
}

function segDist(p: Vec, a: Vec, b: Vec): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l2 = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
  return Math.hypot(p.x - (a.x + dx * t), p.y - (a.y + dy * t));
}

export function distToPath(p: Vec, path: Vec[]): number {
  let d = Infinity;
  for (let i = 0; i < path.length - 1; i++) d = Math.min(d, segDist(p, path[i], path[i + 1]));
  return d;
}

function samplePath(path: Vec[], step: number): Vec[] {
  const out: Vec[] = [];
  for (let i = 0; i < path.length - 1; i++) {
    const a = path[i];
    const b = path[i + 1];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    for (let d = 0; d < len; d += step) {
      const p = { x: a.x + ((b.x - a.x) * d) / len, y: a.y + ((b.y - a.y) * d) / len };
      if (p.x >= 0) out.push(p);
    }
  }
  return out;
}

function nearBase(p: Vec, base: Vec, pad: number): boolean {
  return Math.abs(p.x - base.x) < 58 + pad && Math.abs(p.y - base.y) < 58 + pad;
}

/** greedy pads: each pick favors road that existing pads don't already watch */
function placePads(path: Vec[], base: Vec): Vec[] {
  const samples = samplePath(path, 14);
  const cands: { p: Vec; near: number[]; dist: number }[] = [];
  for (let y = 46; y <= H - 46; y += 16) {
    for (let x = 46; x <= W - 46; x += 16) {
      const p = { x, y };
      const d = distToPath(p, path);
      if (d < PAD_CLEAR || d > 220) continue;
      if (nearBase(p, base, 42)) continue;
      const near: number[] = [];
      samples.forEach((s, i) => { if (Math.hypot(s.x - x, s.y - y) <= 150) near.push(i); });
      if (near.length < 6) continue;
      cands.push({ p, near, dist: d });
    }
  }
  const watch = new Float32Array(samples.length);
  const pads: Vec[] = [];
  while (pads.length < TARGET_PADS) {
    let best = -1;
    let bestScore = 0;
    cands.forEach((c, i) => {
      for (const q of pads) if (Math.hypot(q.x - c.p.x, q.y - c.p.y) < PAD_SEP) return;
      let s = 0;
      for (const k of c.near) s += 1 / Math.pow(1 + watch[k], 1.6);
      s *= c.dist < 110 ? 1 : 0.8; // snug pockets beat open field
      if (s > bestScore) { bestScore = s; best = i; }
    });
    if (best < 0 || bestScore < 2) break;
    const c = cands[best];
    pads.push({ x: c.p.x, y: c.p.y });
    for (const k of c.near) watch[k] += 1;
  }
  return pads;
}

function placeDecor(path: Vec[], base: Vec, slots: Vec[], rnd: () => number): Decor[] {
  const out: Decor[] = [];
  const clear = (p: Vec, r: number) =>
    distToPath(p, path) > 44 + r && !nearBase(p, base, 20 + r) && slots.every((s) => Math.hypot(s.x - p.x, s.y - p.y) > 44 + r)
    && out.every((d) => Math.hypot(d.x - p.x, d.y - p.y) > 42 + r);
  // a sun in whichever top corner is free
  for (const p of [{ x: 1200, y: 70 }, { x: 80, y: 70 }, { x: 640, y: 60 }]) {
    if (clear(p, 36)) { out.push({ kind: 'sun', x: p.x, y: p.y, s: 1 }); break; }
  }
  for (let i = 0; i < 400 && out.length < 18; i++) {
    const p = { x: 30 + rnd() * (W - 60), y: 30 + rnd() * (H - 60) };
    if (!clear(p, 12)) continue;
    const r = rnd();
    const kind = r < 0.5 ? 'pine' : r < 0.78 ? 'bush' : 'rock';
    out.push({ kind, x: p.x, y: p.y, s: 0.75 + rnd() * 0.45 });
    // pines like company
    if (kind === 'pine') {
      for (let k = 0; k < 2; k++) {
        const q = { x: p.x + (rnd() - 0.5) * 70, y: p.y + (rnd() - 0.5) * 40 };
        if (clear(q, 8)) out.push({ kind: 'pine', x: q.x, y: q.y, s: 0.7 + rnd() * 0.4 });
      }
    }
  }
  return out;
}
