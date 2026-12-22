/** Sculpts every creature and prop and packs them into public/assets-3d/models.bin. Run: npm run bake (after changing creatures.ts, props.ts or sdf.ts). */
import { writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import * as THREE from 'three';
import { BIOMES } from '../src/gfx/biomes';
import { CREATURE_KEYS, sculptCreature } from '../src/gfx/creatures';
import { propGeo } from '../src/gfx/props';
const heads: object[] = [], parts: Uint8Array[] = []; const u8 = (a: ArrayBufferView) => new Uint8Array(a.buffer, a.byteOffset, a.byteLength); const pad = () => { const n = parts.reduce((s, p) => s + p.length, 0) % 4; if (n) parts.push(new Uint8Array(4 - n)); };
const q = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 255); let tris = 0;
function put(n: string, g: THREE.BufferGeometry) {
  const P = g.attributes.position.array, N = g.attributes.normal.array, C = g.attributes.aCol.array, S = g.attributes.aSurf.array, R = g.attributes.aRig.array, I = g.index!.array, v = P.length / 3; g.computeBoundingBox(); const b = g.boundingBox!, lo = b.min.toArray(), sz = b.max.clone().sub(b.min).toArray(); tris += I.length / 3;
  heads.push({ n, v, i: I.length, lo, sz }); const pq = new Uint16Array(v * 3), rg = new Uint16Array(v * 4), nq = new Int8Array(v * 4), cq = new Uint8Array(v * 3), sq = new Uint8Array(v * 4), d = new Int32Array(I.length);
  for (let i = 0; i < v * 3; i++) { pq[i] = Math.round((P[i] - lo[i % 3]) / sz[i % 3] * 65535); cq[i] = q(Math.sqrt(Math.max(0, C[i]))); } for (let i = 0; i < v; i++) { for (let j = 0; j < 3; j++) nq[i * 4 + j] = Math.round(N[i * 3 + j] * 127); for (let j = 0; j < 4; j++) rg[i * 4 + j] = THREE.DataUtils.toHalfFloat(R[i * 4 + j]); sq[i * 4] = q(S[i * 4]); sq[i * 4 + 1] = q(S[i * 4 + 1]); sq[i * 4 + 2] = q(Math.sqrt(S[i * 4 + 2] / 16)); sq[i * 4 + 3] = q(S[i * 4 + 3]); }
  for (let i = 0; i < I.length; i++) d[i] = I[i] - (i ? I[i - 1] : 0); parts.push(u8(pq)); pad(); parts.push(u8(rg), u8(d), u8(nq), u8(cq), u8(sq)); pad();
}
for (const k of CREATURE_KEYS) put('body:' + k, sculptCreature(k));
for (const b of Object.values(BIOMES)) for (const [kind] of b.props) for (let v = 0; v < 3; v++) { const { g, hard } = propGeo(kind, v, b); if (!hard) put(`prop:${b.key}:${kind}:${v}`, g); }
let h = new TextEncoder().encode(JSON.stringify(heads)); const hp = new Uint8Array(h.length + (4 - ((h.length + 4) % 4)) % 4).fill(32); hp.set(h); h = hp; const len = new Uint8Array(new Uint32Array([h.length]).buffer); const all = Buffer.concat([len, h, ...parts]); const gz = gzipSync(all, { level: 9 }); writeFileSync('public/assets-3d/models.bin', gz); console.log(`${heads.length} meshes, ${tris} triangles, ${(all.length / 1e6).toFixed(1)} MB raw, ${(gz.length / 1e6).toFixed(2)} MB packed`);
