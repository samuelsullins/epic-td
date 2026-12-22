import * as THREE from 'three';
/** Sculpted meshes are generated once by tools/bake.ts, then packed: positions 16 bit, normals 8 bit, delta-coded indices, gzip. */
interface Head { n: string; v: number; i: number; lo: number[]; sz: number[]; }
const store = new Map<string, THREE.BufferGeometry>();
export async function loadBaked(url: string, onPart: (f: number) => void) {
  const res = await fetch(url); if (!res.ok || !res.body) return; const buf = await new Response(res.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer(); const dv = new DataView(buf), hl = dv.getUint32(0, true), heads = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, hl))) as Head[]; let o = 4 + hl; o += (4 - (o % 4)) % 4;
  heads.forEach((h, q) => {
    const pq = new Uint16Array(buf, o, h.v * 3); o += h.v * 6; o += (4 - (o % 4)) % 4; const rg = new Uint16Array(buf, o, h.v * 4); o += h.v * 8; const dl = new Int32Array(buf, o, h.i); o += h.i * 4; const nq = new Int8Array(buf, o, h.v * 4); o += h.v * 4; const cq = new Uint8Array(buf, o, h.v * 3); o += h.v * 3; const sq = new Uint8Array(buf, o, h.v * 4); o += h.v * 4; o += (4 - (o % 4)) % 4;
    const P = new Float32Array(h.v * 3), C = new Float32Array(h.v * 3), S = new Float32Array(h.v * 4), I = new (h.v < 65536 ? Uint16Array : Uint32Array)(h.i); for (let i = 0; i < h.v * 3; i++) { P[i] = h.lo[i % 3] + pq[i] / 65535 * h.sz[i % 3]; const c = cq[i] / 255; C[i] = c * c; } for (let i = 0; i < h.v; i++) { S[i * 4] = sq[i * 4] / 255; S[i * 4 + 1] = sq[i * 4 + 1] / 255; const e = sq[i * 4 + 2] / 255; S[i * 4 + 2] = e * e * 16; S[i * 4 + 3] = sq[i * 4 + 3] / 255; } let a = 0; for (let i = 0; i < h.i; i++) I[i] = a += dl[i];
    const g = new THREE.BufferGeometry(); g.setIndex(new THREE.BufferAttribute(I, 1)); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nq, 4, true)); g.setAttribute('aCol', new THREE.BufferAttribute(C, 3)); g.setAttribute('aSurf', new THREE.BufferAttribute(S, 4)); g.setAttribute('aRig', new THREE.BufferAttribute(Float32Array.from(rg, v => THREE.DataUtils.fromHalfFloat(v)), 4)); store.set(h.n, g); onPart((q + 1) / heads.length);
  });
}
export const bakedGeo = (k: string) => store.get(k);
export const baked = (k: string) => { const g = store.get(k); return g ? { g: g.clone(), hard: false } : undefined; };
