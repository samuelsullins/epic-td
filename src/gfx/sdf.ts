import * as THREE from 'three';
import { noise3 } from '../core/math';
/** Sculpting with signed distance fields: smooth-blended blobs, polygonised with surface nets. */
type V3 = [number, number, number];
interface Prim { f: (x: number, y: number, z: number) => number; k: number; c: [number, number, number]; e: number; m: number; r: number; rig: (x: number, y: number, z: number) => [number, number, number, number]; lo: V3; hi: V3; sub?: boolean; }
const srgb = (h: number): [number, number, number] => { const c = new THREE.Color(h); return [c.r, c.g, c.b]; };
export interface PO { c: number; k?: number; e?: number; m?: number; r?: number; rig?: [number, number, number, number]; sub?: boolean; }
export class Sculpt {
  prims: Prim[] = []; bump = 0; bumpF = 5; mirror = false;
  private add(f: Prim['f'], lo: V3, hi: V3, o: PO, rig?: Prim['rig']) { const R = o.rig ?? [0, 0, 0, 0]; const p: Prim = { f, k: o.k ?? 0.1, c: srgb(o.c), e: o.e ?? 0, m: o.m ?? 0.1, r: o.r ?? 0.42, rig: rig ?? (() => R), lo, hi, sub: o.sub }; this.prims.push(p); return p; }
  /** ellipsoid */
  blob(x: number, y: number, z: number, rx: number, ry: number, rz: number, o: PO) { const mr = Math.min(rx, ry, rz); this.add((a, b, c) => { const u = (a - x) / rx, v = (b - y) / ry, w = (c - z) / rz, k0 = Math.sqrt(u * u + v * v + w * w), p = (a - x) / (rx * rx), q = (b - y) / (ry * ry), s = (c - z) / (rz * rz), k1 = Math.sqrt(p * p + q * q + s * s); return k1 < 1e-6 ? -mr : k0 * (k0 - 1) / k1; }, [x - rx, y - ry, z - rz], [x + rx, y + ry, z + rz], o); return this; }
  /** tapered capsule */
  limb(a: V3, b: V3, r0: number, r1: number, o: PO, rig?: Prim['rig']) { const d: V3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], dd = d[0] ** 2 + d[1] ** 2 + d[2] ** 2, R = Math.max(r0, r1); this.add((x, y, z) => { const px = x - a[0], py = y - a[1], pz = z - a[2]; let t = (px * d[0] + py * d[1] + pz * d[2]) / dd; t = t < 0 ? 0 : t > 1 ? 1 : t; const u = px - d[0] * t, v = py - d[1] * t, w = pz - d[2] * t; return Math.sqrt(u * u + v * v + w * w) - (r0 + (r1 - r0) * t); }, [Math.min(a[0], b[0]) - R, Math.min(a[1], b[1]) - R, Math.min(a[2], b[2]) - R], [Math.max(a[0], b[0]) + R, Math.max(a[1], b[1]) + R, Math.max(a[2], b[2]) + R], o, rig); return this; }
  path(p: V3[], r: number[], o: PO, rig?: Prim['rig']) { for (let i = 0; i < p.length - 1; i++) this.limb(p[i], p[i + 1], r[i], r[i + 1], o, rig); return this; }
  /** both sides at once */
  sym(f: (s: 1 | -1) => void) { f(1); f(-1); return this; }
  /** leg from hip through knee to foot; swings from the hip, `phase` staggers the gait */
  leg(hip: V3, knee: V3, foot: V3, r: number, phase: number, o: PO) { const top = hip[1], rig = (_x: number, y: number, _z: number): [number, number, number, number] => { const lat = Math.hypot(_x - hip[0], _z - hip[2]), tot = Math.hypot(foot[0] - hip[0], foot[2] - hip[2]) + 1e-3; const w = Math.min(1, Math.max(0, lat / tot * 0.8 + Math.max(0, (top - y) / Math.max(0.1, top - foot[1])) * 0.35 - 0.1)); return [phase, w, 0, 0]; }; this.path([hip, knee, foot], [r, r * 0.8, r * 0.22], { k: 0.05, ...o }, rig); return this; }

  dist(x: number, y: number, z: number): number { let d = 1e3; for (const p of this.prims) { const v = p.f(x, y, z); if (p.sub) { const h = Math.max(p.k - Math.abs(-v - d), 0) / p.k; d = Math.max(d, -v) + h * h * p.k * 0.25; continue; } if (v > d + p.k) continue; const h = Math.max(p.k - Math.abs(d - v), 0) / p.k; d = Math.min(d, v) - h * h * p.k * 0.25; } if (this.bump && d < 0.3) d += (noise3(x * this.bumpF + 50, y * this.bumpF + 50, z * this.bumpF + 50) - 0.5) * this.bump; return d; }

  build(cell: number): THREE.BufferGeometry {
    const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (const p of this.prims) if (!p.sub) for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], p.lo[i]); hi[i] = Math.max(hi[i], p.hi[i]); } const pad = cell * 2.5 + this.bump; const o = lo.map(v => v - pad), n = lo.map((v, i) => Math.ceil((hi[i] - v + pad * 2) / cell) + 1);
    const [nx, ny, nz] = n, F = new Float32Array(nx * ny * nz).fill(1), ID = (x: number, y: number, z: number) => x + nx * (y + ny * z), B = 5, diag = cell * B * 0.87 + 0.02;
    for (let z = 0; z < nz; z += B) for (let y = 0; y < ny; y += B) for (let x = 0; x < nx; x += B) { const c = this.dist(o[0] + (x + B / 2) * cell, o[1] + (y + B / 2) * cell, o[2] + (z + B / 2) * cell); if (Math.abs(c) > diag * 1.35 + this.bump) { if (c < 0) for (let k = z; k < Math.min(nz, z + B); k++) for (let j = y; j < Math.min(ny, y + B); j++) for (let i = x; i < Math.min(nx, x + B); i++) F[ID(i, j, k)] = -1; continue; } for (let k = z; k < Math.min(nz, z + B); k++) for (let j = y; j < Math.min(ny, y + B); j++) for (let i = x; i < Math.min(nx, x + B); i++) F[ID(i, j, k)] = this.dist(o[0] + i * cell, o[1] + j * cell, o[2] + k * cell); }
    const vid = new Int32Array(nx * ny * nz).fill(-1), P: number[] = [], idx: number[] = [];
    for (let z = 0; z < nz - 1; z++) for (let y = 0; y < ny - 1; y++) for (let x = 0; x < nx - 1; x++) {
      let mask = 0; const c: number[] = []; for (let i = 0; i < 8; i++) { const v = F[ID(x + (i & 1), y + ((i >> 1) & 1), z + (i >> 2))]; c.push(v); if (v < 0) mask |= 1 << i; } if (mask === 0 || mask === 255) continue;
      let sx = 0, sy = 0, sz = 0, m = 0; const E = (a: number, b: number) => { const u = c[a], v = c[b]; if (u < 0 === v < 0) return; const t = u / (u - v); sx += (a & 1) + ((b & 1) - (a & 1)) * t; sy += ((a >> 1) & 1) + (((b >> 1) & 1) - ((a >> 1) & 1)) * t; sz += (a >> 2) + ((b >> 2) - (a >> 2)) * t; m++; };
      E(0, 1); E(2, 3); E(4, 5); E(6, 7); E(0, 2); E(1, 3); E(4, 6); E(5, 7); E(0, 4); E(1, 5); E(2, 6); E(3, 7); vid[ID(x, y, z)] = P.length / 3; P.push(o[0] + (x + sx / m) * cell, o[1] + (y + sy / m) * cell, o[2] + (z + sz / m) * cell);
    }
    const quad = (a: number, b: number, c: number, d: number, flip: boolean) => { if (a < 0 || b < 0 || c < 0 || d < 0) return; if (flip) idx.push(a, c, b, a, d, c); else idx.push(a, b, c, a, c, d); };
    for (let z = 1; z < nz - 1; z++) for (let y = 1; y < ny - 1; y++) for (let x = 1; x < nx - 1; x++) { const a = F[ID(x, y, z)] < 0; if (a !== F[ID(x + 1, y, z)] < 0) quad(vid[ID(x, y - 1, z - 1)], vid[ID(x, y, z - 1)], vid[ID(x, y, z)], vid[ID(x, y - 1, z)], !a); if (a !== F[ID(x, y + 1, z)] < 0) quad(vid[ID(x - 1, y, z - 1)], vid[ID(x - 1, y, z)], vid[ID(x, y, z)], vid[ID(x, y, z - 1)], !a); if (a !== F[ID(x, y, z + 1)] < 0) quad(vid[ID(x - 1, y - 1, z)], vid[ID(x, y - 1, z)], vid[ID(x, y, z)], vid[ID(x - 1, y, z)], !a); }
    const nv = P.length / 3, N = new Float32Array(nv * 3), C = new Float32Array(nv * 3), S = new Float32Array(nv * 4), G = new Float32Array(nv * 4), h = cell * 0.6;
    for (let i = 0; i < nv; i++) {
      let x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2]; let gx = 0, gy = 0, gz = 0; for (let it = 0; it < 2; it++) { gx = this.dist(x + h, y, z) - this.dist(x - h, y, z); gy = this.dist(x, y + h, z) - this.dist(x, y - h, z); gz = this.dist(x, y, z + h) - this.dist(x, y, z - h); const l = Math.hypot(gx, gy, gz) || 1; gx /= l; gy /= l; gz /= l; if (it === 0) { const d = Math.max(-cell, Math.min(cell, this.dist(x, y, z))) * 0.8; x -= gx * d; y -= gy * d; z -= gz * d; } }
      P[i * 3] = x; P[i * 3 + 1] = y; P[i * 3 + 2] = z; N.set([gx, gy, gz], i * 3);
      // baked occlusion from the field itself
      let ao = 1; for (let s = 1; s <= 4; s++) { const t = s * 0.055; ao -= Math.max(0, t - this.dist(x + gx * t, y + gy * t, z + gz * t)) * 2.6 / s; } ao = Math.max(0.22, Math.min(1, ao));
      let w = 0; const a = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0]; for (const p of this.prims) { if (p.sub) continue; const d = p.f(x, y, z); if (d > 0.35) continue; const q = Math.exp(-Math.max(d, -0.02) * 46); w += q; const g = p.rig(x, y, z); a[0] += p.c[0] * q; a[1] += p.c[1] * q; a[2] += p.c[2] * q; a[3] += p.m * q; a[4] += p.r * q; a[5] += p.e * q; for (let j = 0; j < 4; j++) a[6 + j] += g[j] * q; } w = w || 1;
      const lit = a[5] / w > 0.4 ? 1 : ao; C.set([a[0] / w * lit, a[1] / w * lit, a[2] / w * lit], i * 3); S.set([a[3] / w, a[4] / w, a[5] / w, 1], i * 4); G.set([a[6] / w, a[7] / w, a[8] / w, a[9] / w], i * 4);
    }
    const g = new THREE.BufferGeometry(); g.setIndex(idx); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(P), 3)); g.setAttribute('normal', new THREE.BufferAttribute(N, 3)); g.setAttribute('aCol', new THREE.BufferAttribute(C, 3)); g.setAttribute('aSurf', new THREE.BufferAttribute(S, 4)); g.setAttribute('aRig', new THREE.BufferAttribute(G, 4)); return g;
  }
}
