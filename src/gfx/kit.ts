import * as THREE from 'three';
import { TAU } from '../core/math';
export interface Mat { c: number; m: number; r: number; e?: number; d?: number; }
export const M = {
  hull: { c: 0xd8d2c4, m: 0.25, r: 0.48, d: 1 }, dark: { c: 0x2a2d33, m: 0.7, r: 0.42, d: 0.8 }, steel: { c: 0x8d949e, m: 0.95, r: 0.3, d: 0.7 }, gun: { c: 0x3a3f48, m: 0.95, r: 0.26, d: 0.5 },
  orange: { c: 0xe8641a, m: 0.2, r: 0.45, d: 1 }, brass: { c: 0xc99a4b, m: 1, r: 0.25, d: 0.4 }, rubber: { c: 0x15171b, m: 0, r: 0.85, d: 0.2 }, white: { c: 0xf1eee6, m: 0.1, r: 0.4, d: 0.9 }, copper: { c: 0xc8693a, m: 1, r: 0.28, d: 0.3 },
};
export const glow = (c: number, e = 3): Mat => ({ c, m: 0, r: 0.4, e, d: 0 });
const col = new THREE.Color(), v = new THREE.Vector3(), nm = new THREE.Matrix3();

/** Collects primitives with baked surface data into one geometry. */
export class Kit {
  pos: number[] = []; nor: number[] = []; col: number[] = []; surf: number[] = []; private st: THREE.Matrix4[] = []; mx = new THREE.Matrix4();
  push() { this.st.push(this.mx.clone()); return this; } pop() { this.mx = this.st.pop()!; return this; }
  at(x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, s = 1) { this.mx.multiply(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')), new THREE.Vector3(s, s, s))); return this; }
  /** run `f` n times spaced around Y */
  ring(n: number, f: (i: number) => void, off = 0) { for (let i = 0; i < n; i++) { this.push().at(0, 0, 0, 0, off + (i / n) * TAU, 0); f(i); this.pop(); } return this; }
  geo(g: THREE.BufferGeometry, m: Mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
    const l = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')), new THREE.Vector3(sx, sy, sz)), t = this.mx.clone().multiply(l); nm.getNormalMatrix(t);
    const q = g.index ? g.toNonIndexed() : g, p = q.attributes.position, n = q.attributes.normal; col.set(m.c); const flip = t.determinant() < 0;
    for (let i = 0; i < p.count; i++) { const j = flip ? i - (i % 3) + [0, 2, 1][i % 3] : i; v.fromBufferAttribute(p, j).applyMatrix4(t); this.pos.push(v.x, v.y, v.z); v.fromBufferAttribute(n, j).applyMatrix3(nm).normalize(); this.nor.push(v.x, v.y, v.z); this.col.push(col.r, col.g, col.b); this.surf.push(m.m, m.r, m.e ?? 0, m.d ?? 0.5); } return this;
  }
  /** chamfered box centred on x,z with its base at y */
  box(w: number, h: number, d: number, m: Mat, x = 0, y = 0, z = 0, b = 0.03, rx = 0, ry = 0, rz = 0, taper = 1) { return this.geo(chamfer(w, h, d, Math.min(b, w * 0.45, h * 0.45, d * 0.45), taper), m, x, y + h / 2, z, rx, ry, rz); }
  /** bevelled cylinder / prism from r0 (bottom) to r1 (top) */
  cyl(r0: number, r1: number, h: number, seg: number, m: Mat, x = 0, y = 0, z = 0, b = 0.025, rx = 0, ry = 0, rz = 0) { b = Math.min(b, h * 0.45); return this.geo(lathe([[0, 0], [r0 - b, 0], [r0, b], [r1, h - b], [r1 - b, h], [0, h]], seg), m, x, y, z, rx, ry, rz); }
  lathe(p: [number, number][], seg: number, m: Mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) { return this.geo(lathe(p, seg), m, x, y, z, rx, ry, rz); }
  /** cylinder pointing along +Z */
  barrel(r0: number, r1: number, len: number, m: Mat, x = 0, y = 0, z = 0, seg = 14, b = 0.015) { return this.cyl(r0, r1, len, seg, m, x, y, z, b, Math.PI / 2); }
  torus(R: number, r: number, m: Mat, x = 0, y = 0, z = 0, rx = Math.PI / 2, ry = 0, seg = 28, arc = TAU) { return this.geo(new THREE.TorusGeometry(R, r, 8, seg, arc), m, x, y, z, rx, ry); }
  ball(r: number, m: Mat, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1) { return this.geo(new THREE.SphereGeometry(r, 18, 12), m, x, y, z, 0, 0, 0, sx, sy, sz); }
  tube(pts: number[][], r: number, m: Mat, seg = 16) { return this.geo(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(p[0], p[1], p[2]))), seg, r, 7), m); }
  build(): THREE.BufferGeometry { const g = new THREE.BufferGeometry(), f = (a: number[], n: number) => new THREE.BufferAttribute(new Float32Array(a), n); g.setAttribute('position', f(this.pos, 3)); g.setAttribute('normal', f(this.nor, 3)); g.setAttribute('aCol', f(this.col, 3)); g.setAttribute('aSurf', f(this.surf, 4)); g.setAttribute('aRig', new THREE.BufferAttribute(new Float32Array(this.pos.length / 3 * 4), 4)); return g; }
}
function flat(tri: number[][]): THREE.BufferGeometry { const p: number[] = [], n: number[] = [], a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(); for (let i = 0; i < tri.length; i += 3) { a.fromArray(tri[i]); b.fromArray(tri[i + 1]); c.fromArray(tri[i + 2]); const m = b.clone().sub(a).cross(c.clone().sub(a)); if (m.lengthSq() < 1e-14) continue; m.normalize(); for (const q of [a, b, c]) { p.push(q.x, q.y, q.z); n.push(m.x, m.y, m.z); } } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)); return g; }
function chamfer(w: number, h: number, d: number, b: number, taper: number) {
  const X = w / 2, Y = h / 2, Z = d / 2, tri: number[][] = []; const T = (p: number[]) => { const k = p[1] > 0 ? taper : 1; return [p[0] * k, p[1], p[2] * k]; };
  const quad = (a: number[], b2: number[], c: number[], e: number[], out: number[]) => { a = T(a); b2 = T(b2); c = T(c); e = T(e); const n = new THREE.Vector3().subVectors(new THREE.Vector3(...b2), new THREE.Vector3(...a)).cross(new THREE.Vector3().subVectors(new THREE.Vector3(...c), new THREE.Vector3(...a))); if (n.dot(new THREE.Vector3(...out)) >= 0) tri.push(a, b2, c, a, c, e); else tri.push(a, c, b2, a, e, c); };
  const D = [X, Y, Z]; const P = (ax: number, s: number, u: number, uu: number, w2: number, ww: number) => { const p = [0, 0, 0]; p[ax] = s * D[ax]; p[u] = uu * (D[u] - b); p[w2] = ww * (D[w2] - b); return p; };
  for (let ax = 0; ax < 3; ax++) { const u = (ax + 1) % 3, q = (ax + 2) % 3; for (const s of [-1, 1]) { const o = [0, 0, 0]; o[ax] = s; quad(P(ax, s, u, -1, q, -1), P(ax, s, u, 1, q, -1), P(ax, s, u, 1, q, 1), P(ax, s, u, -1, q, 1), o); for (const t of [-1, 1]) { const o2 = [0, 0, 0]; o2[ax] = s; o2[u] = t; quad(P(ax, s, u, t, q, -1), P(ax, s, u, t, q, 1), P(u, t, q, 1, ax, s), P(u, t, q, -1, ax, s), o2); } } }
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) { let a = T(P(0, sx, 1, sy, 2, sz)), c = T(P(1, sy, 2, sz, 0, sx)), e = T(P(2, sz, 0, sx, 1, sy)); if (sx * sy * sz < 0) [c, e] = [e, c]; tri.push(a, c, e); } return flat(tri);
}
function lathe(pr: [number, number][], seg: number) {
  const smooth = seg > 9, p: number[] = [], n: number[] = []; const add = (r: number, y: number, a: number, nx: number, ny: number) => { p.push(Math.sin(a) * r, y, Math.cos(a) * r); n.push(Math.sin(a) * nx, ny, Math.cos(a) * nx); };
  for (let i = 0; i < pr.length - 1; i++) { const [r0, y0] = pr[i], [r1, y1] = pr[i + 1], dx = r1 - r0, dy = y1 - y0, l = Math.hypot(dx, dy) || 1, nr = dy / l, ny = -dx / l;
    for (let s = 0; s < seg; s++) { const a = (s / seg) * TAU, b = ((s + 1) / seg) * TAU, m = (a + b) / 2, q = (r: number, y: number, t: number) => { if (smooth) add(r, y, t, nr, ny); else { p.push(Math.sin(t) * r, y, Math.cos(t) * r); const f = 1; n.push(Math.sin(m) * nr * f, ny, Math.cos(m) * nr * f); } }; if (r0 > 1e-5) { q(r0, y0, a); q(r0, y0, b); q(r1, y1, b); } if (r1 > 1e-5) { q(r0, y0, a); q(r1, y1, b); q(r1, y1, a); } } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)); return g;
}
