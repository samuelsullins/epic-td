// Pointy-top hexes, odd-r offset coordinates, outer radius 1.
export const SQ3 = Math.sqrt(3);
export const hexX = (c: number, r: number) => SQ3 * (c + 0.5 * (r & 1));
export const hexZ = (r: number) => 1.5 * r;
const EVEN = [[1, 0], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1]];
const ODD = [[1, 0], [1, 1], [0, 1], [-1, 0], [0, -1], [1, -1]];
export const neighbor = (c: number, r: number, d: number): [number, number] => { const o = (r & 1 ? ODD : EVEN)[d]; return [c + o[0], r + o[1]]; };
export const toCube = (c: number, r: number): [number, number, number] => { const q = c - (r - (r & 1)) / 2; return [q, r, -q - r]; };
export const fromCube = (q: number, r: number): [number, number] => [q + (r - (r & 1)) / 2, r];
export const hexDist = (c1: number, r1: number, c2: number, r2: number) => { const a = toCube(c1, r1), b = toCube(c2, r2); return Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2])); };
export function cubeRound(q: number, r: number): [number, number] {
  const s = -q - r; let rq = Math.round(q), rr = Math.round(r); const rs = Math.round(s);
  const dq = Math.abs(rq - q), dr = Math.abs(rr - r), ds = Math.abs(rs - s);
  if (dq > dr && dq > ds) rq = -rr - rs; else if (dr > ds) rr = -rq - rs;
  return fromCube(rq, rr);
}
export const worldToHex = (x: number, z: number): [number, number] => cubeRound((SQ3 / 3) * x - z / 3, (2 / 3) * z);
export function hexLine(c1: number, r1: number, c2: number, r2: number): [number, number][] {
  const n = hexDist(c1, r1, c2, r2), a = toCube(c1, r1), b = toCube(c2, r2), out: [number, number][] = [];
  for (let i = 0; i <= n; i++) { const t = n ? i / n : 0; out.push(cubeRound(a[0] + (b[0] - a[0]) * t + 1e-4, a[1] + (b[1] - a[1]) * t + 1e-4)); }
  return out;
}
