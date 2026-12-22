import { hexDist, hexX, hexZ, worldToHex } from '../core/hex';
import { clamp, fbm2, lerp, noise2, ridge2, smooth } from '../core/math';
import { BoardMap, Cell, GH, GW, idx, inB } from '../sim/maps';
import type { Biome } from './biomes';
void GW; void GH;
export const X0 = -20, Z0 = -18, WX = 82, WZ = 58, STEP = 0.14;
export const CELL_Y = [-3, 0, 0, 0.55, 1.5, 1.6, 0.3];
/** height, surface weights (path, build, rock, cavity) and packed normal for one map */
export interface Field { nx: number; nz: number; H: Float32Array; T: Uint8Array; N: Int8Array; }
/** Pure function so it can run in a worker. */
export function field(map: BoardMap, b: Biome): Field {
  const seed = map.mission.seed;
  const outer = (x: number, z: number) => { const n = fbm2(x * 0.09 + map.mission.seed, z * 0.09, 4), dx = Math.max(-1 - x, x - 42.5, 0), dz = Math.max(-1 - z, z - 22, 0), d = Math.hypot(dx, dz); return { n, d }; }
  const rockH = (c: number, r: number) => { const s = map.mission.seed, n = noise2(c * 1.7 + s, r * 1.9 - s); return 0.75 + n * n * 1.9 * b.relief; }
  const cellH = (c: number, r: number, x: number, z: number): number => {
    if (inB(c, r)) { const k = map.cells[idx(c, r)]; if (k === Cell.ROCK) return rockH(c, r); return CELL_Y[k]; }
    const o = outer(x, z); if (b.outer === 0) return -9 - o.d * 2; const island = o.n + (b.outer - 0.5) * 0.45 - o.d * 0.006; const lo = z > 22 ? 0.5 : 1; return lerp(-2.4, 0.4 + Math.max(0, island - 0.46) * 8 * b.relief * lo * smooth(-2, 12, o.d), smooth(0.36, 0.52, island));
  }
    const nx = Math.ceil(WX / STEP), nz = Math.ceil(WZ / STEP), H = new Float32Array(nx * nz), T = new Uint8Array(nx * nz * 4);
    const nb: [number, number][] = [];
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const x = X0 + i * STEP, z = Z0 + j * STEP; const wx = (noise2(x * 0.9 + seed, z * 0.9) - 0.5) * 0.42 + (noise2(x * 3.1, z * 3.1 + seed) - 0.5) * 0.12, wz = (noise2(x * 0.9 - 40, z * 0.9 + seed) - 0.5) * 0.42 + (noise2(x * 3.1 + 9, z * 3.1 - seed) - 0.5) * 0.12, px = x + wx, pz = z + wz, [hc, hr] = worldToHex(px, pz);
      let ws = 0, h = 0, pa = 0, bu = 0, ro = 0; nb.length = 0; for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) if (hexDist(hc, hr, hc + dc, hr + dr) <= 1) nb.push([hc + dc, hr + dr]);
      for (const [c, r] of nb) { const dx = px - hexX(c, r), dz = pz - hexZ(r), w = Math.exp(-(dx * dx + dz * dz) * 7); ws += w; h += w * cellH(c, r, x, z); const k = inB(c, r) ? map.cells[idx(c, r)] : Cell.ROCK; if (k === Cell.PATH || k === Cell.OPEN) pa += w; else if (k === Cell.BUILD || k === Cell.APRON) bu += w; else if (k === Cell.HIGH) { bu += w; } else ro += w; }
      h /= ws; pa /= ws; bu /= ws; ro /= ws; const steep = ro; h += (ridge2(x * 0.42 + seed, z * 0.42, 4) - 0.5) * 1.5 * b.relief * steep * smooth(-1.5, 0.6, h) + (fbm2(x * 1.7, z * 1.7 + seed, 3) - 0.5) * (0.1 + steep * 0.35 + pa * 0.05);
      if (b.outer === 0) { const o = outer(x, z); if (o.d > 0) h -= o.d * 2.5; } const k = j * nx + i; H[k] = h; T[k * 4] = pa * 255; T[k * 4 + 1] = bu * 255; T[k * 4 + 2] = ro * 255;
    }
    const N = new Int8Array(nx * nz * 4), at = (i: number, j: number) => H[clamp(j, 0, nz - 1) * nx + clamp(i, 0, nx - 1)];
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const k = j * nx + i, x = at(i - 1, j) - at(i + 1, j), y = 2 * STEP, z = at(i, j - 1) - at(i, j + 1), l = 127 / Math.hypot(x, y, z); N[k * 4] = x * l; N[k * 4 + 1] = y * l; N[k * 4 + 2] = z * l; T[k * 4 + 3] = 127.5 + 127.5 * clamp(((at(i - 3, j) + at(i + 3, j) + at(i, j - 3) + at(i, j + 3)) / 4 - H[k]) * 1.6, -1, 1); }
  return { nx, nz, H, T, N };
}
