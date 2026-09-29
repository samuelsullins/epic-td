import { MAP, generateMap, randomSeed, type GameMap } from './map';
import type { Vec } from './types';

// Precomputed cumulative segment lengths for O(segments) position lookup.
let segs: { a: Vec; b: Vec; len: number; start: number }[] = [];

export let PATH_LENGTH = 0;

/** swap in a new map; everything path-derived is rebuilt */
export function applyMap(m: GameMap) {
  const version = MAP.version + 1;
  Object.assign(MAP, m, { version });
  segs = [];
  let total = 0;
  for (let i = 0; i < MAP.path.length - 1; i++) {
    const a = MAP.path[i];
    const b = MAP.path[i + 1];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    segs.push({ a, b, len, start: total });
    total += len;
  }
  PATH_LENGTH = total;
}

applyMap(generateMap(randomSeed()));

export function pointAt(dist: number): { pos: Vec; angle: number } {
  if (dist <= 0) {
    const s = segs[0];
    return { pos: { ...s.a }, angle: Math.atan2(s.b.y - s.a.y, s.b.x - s.a.x) };
  }
  for (const s of segs) {
    if (dist <= s.start + s.len) {
      const t = (dist - s.start) / s.len;
      return {
        pos: { x: s.a.x + (s.b.x - s.a.x) * t, y: s.a.y + (s.b.y - s.a.y) * t },
        angle: Math.atan2(s.b.y - s.a.y, s.b.x - s.a.x),
      };
    }
  }
  const last = segs[segs.length - 1];
  return { pos: { ...last.b }, angle: Math.atan2(last.b.y - last.a.y, last.b.x - last.a.x) };
}

export function dist2(a: Vec, b: Vec): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return dx * dx + dy * dy;
}

export function distance(a: Vec, b: Vec): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}
