import * as THREE from 'three';
import { LIGHT_GLSL, U } from './shared';

/** Immediate-mode instancing: call `add` for everything you want this frame, then `flush`. */
export class Batch {
  mesh: THREE.Mesh; n = 0; private cap: number; private m: THREE.InstancedBufferAttribute[] = []; private a!: THREE.InstancedBufferAttribute; private b!: THREE.InstancedBufferAttribute; private g: THREE.InstancedBufferGeometry;
  constructor(geo: THREE.BufferGeometry, mat: THREE.Material, depth: THREE.Material | null, cap = 32) {
    this.g = new THREE.InstancedBufferGeometry(); this.g.index = geo.index; for (const k in geo.attributes) this.g.setAttribute(k, geo.attributes[k]); this.cap = cap; this.alloc();
    this.mesh = new THREE.Mesh(this.g, mat); this.mesh.frustumCulled = false; this.mesh.castShadow = !!depth; this.mesh.receiveShadow = true; if (depth) this.mesh.customDepthMaterial = depth; this.g.instanceCount = 0; this.mesh.visible = false;
  }
  private alloc() { const mk = () => { const x = new THREE.InstancedBufferAttribute(new Float32Array(this.cap * 4), 4); x.setUsage(THREE.DynamicDrawUsage); return x; }; const old = [...this.m, this.a, this.b]; this.m = [mk(), mk(), mk()]; this.a = mk(); this.b = mk(); [...this.m, this.a, this.b].forEach((x, i) => { if (old[i]) (x.array as Float32Array).set(old[i].array as Float32Array); }); this.g.setAttribute('iM0', this.m[0]); this.g.setAttribute('iM1', this.m[1]); this.g.setAttribute('iM2', this.m[2]); this.g.setAttribute('iA', this.a); this.g.setAttribute('iB', this.b); }
  /** a = flash, frost, burn, dissolve / build; b = animation time, animation amount, seed, glow */
  add(e: ArrayLike<number>, a0 = 0, a1 = 0, a2 = 0, a3 = 0, b0 = 0, b1 = 0, b2 = 0, b3 = 1) {
    if (this.n >= this.cap) { this.cap *= 2; this.g.dispose(); this.alloc(); } const i = this.n++ * 4, [x, y, z] = [this.m[0].array, this.m[1].array, this.m[2].array];
    x[i] = e[0]; x[i + 1] = e[4]; x[i + 2] = e[8]; x[i + 3] = e[12]; y[i] = e[1]; y[i + 1] = e[5]; y[i + 2] = e[9]; y[i + 3] = e[13]; z[i] = e[2]; z[i + 1] = e[6]; z[i + 2] = e[10]; z[i + 3] = e[14];
    const A = this.a.array, B = this.b.array; A[i] = a0; A[i + 1] = a1; A[i + 2] = a2; A[i + 3] = a3; B[i] = b0; B[i + 1] = b1; B[i + 2] = b2; B[i + 3] = b3;
  }
  flush() { this.g.instanceCount = this.n; this.mesh.visible = this.n > 0; if (this.n) for (const x of [...this.m, this.a, this.b]) { x.clearUpdateRanges(); x.addUpdateRange(0, this.n * 4); x.needsUpdate = true; } this.n = 0; }
}

const INST_V = /* glsl */`
attribute vec4 iM0, iM1, iM2, iA, iB; attribute vec4 aRig; attribute vec4 aSurf; attribute vec3 aCol;
varying vec4 vA, vB, vSurf; varying vec3 vCol, vObj, vWP; uniform float uTime;
vec3 rig(vec3 p, vec4 r, vec4 b) {
  float t = b.x, k = b.y;
  // legs: r.x phase, r.y weight 0 at the hip to 1 at the foot
  float s = sin(t + r.x), c = cos(t + r.x); p.z += s * r.y * .32 * k; p.y += max(0., c) * r.y * .26 * k;
  // wings flap, body undulates toward the tail
  p.y += r.z * sin(t * 1.0 - abs(p.x) * 1.3) * .55 * abs(p.x) * max(k, .35); p.x += r.w * sin(t * .8 + p.z * 2.4) * .16; p.y += r.w * cos(t * .6 + p.z * 1.7) * .05;
  p.y += sin(t * 2.) * .025 * k * (1. - r.y); return p; }`;
const APPLY_N = /* glsl */`
vec3 iN = mix(normal, normal, 1.); mat3 iR = mat3(iM0.x, iM1.x, iM2.x, iM0.y, iM1.y, iM2.y, iM0.z, iM1.z, iM2.z); vec3 objectNormal = normalize(iR * iN);`;
const APPLY_P = /* glsl */`
vec3 pp = position; vA = iA; vB = iB; vSurf = aSurf; vCol = aCol; vObj = position;
#ifdef RIG
pp = rig(pp, aRig, iB);
#endif
vec3 transformed = vec3(dot(iM0, vec4(pp, 1.)), dot(iM1, vec4(pp, 1.)), dot(iM2, vec4(pp, 1.))); vWP = transformed;`;

export interface SurfOpts { rig?: boolean; organic?: boolean; }
/** Standard PBR material driven by per-vertex surface data (aSurf = metal, rough, emissive, detail) and per-instance state. */
export function surfaceMaterial(o: SurfOpts): [THREE.MeshStandardMaterial, THREE.MeshDepthMaterial] {
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 1, roughness: 1 }); const defs = (s: { defines?: Record<string, unknown> }) => { s.defines ??= {}; if (o.rig) s.defines.RIG = 1; if (o.organic) s.defines.ORGANIC = 1; };
  mat.onBeforeCompile = s => {
    defs(s); Object.assign(s.uniforms, { uTime: U.uTime, uLight: U.uLight, uRect: U.uRect, uNoise: U.uNoise, uFlashCol: { value: new THREE.Color(1, 1, 1) } });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\n' + INST_V).replace('#include <beginnormal_vertex>', APPLY_N).replace('#include <begin_vertex>', APPLY_P);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec4 vA, vB, vSurf; varying vec3 vCol, vObj, vWP; uniform float uTime; uniform sampler2D uNoise; ${LIGHT_GLSL}
      vec4 tri(vec3 p, vec3 n, float s) { n = abs(n); n /= n.x + n.y + n.z; return texture2D(uNoise, p.zy * s) * n.x + texture2D(uNoise, p.xz * s) * n.y + texture2D(uNoise, p.xy * s) * n.z; }`)
      .replace('#include <color_fragment>', /* glsl */`
      vec3 oN = normalize(cross(dFdx(vObj), dFdy(vObj))); vec4 nz = tri(vObj + vB.z, oN, ORG_SCALE); vec4 nz2 = tri(vObj + vB.z, oN, ORG_SCALE * 3.7);
      float diss = vA.w; float dn = nz.r * .7 + nz2.b * .3;
      #ifdef ORGANIC
        if (diss > 0. && dn < diss * 1.05 - .02) discard;
        diffuseColor.rgb = vCol * (.62 + .75 * nz.g * nz2.g) * mix(.75, 1.15, nz2.r); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.55, .8, 1.), vA.y * .75 * smoothstep(.25, .6, nz.r + vA.y * .35)); diffuseColor.rgb *= 1. - vA.z * .45;
      #else
        float lines = smoothstep(.0, .22, nz.g); float wear = smoothstep(.52, .72, nz2.r + nz.r * .25 - .1);
        diffuseColor.rgb = vCol * mix(1., mix(.72, 1.06, lines), vSurf.w) * mix(.86, 1.1, nz2.b); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.42, .4, .38), wear * .35 * vSurf.w); diffuseColor.rgb *= mix(.62, 1., smoothstep(-.02, .45, vObj.y));
        if (diss > 0.) { float cut = diss; float hy = vWP.y * .42 + (nz.r - .5) * .12; if (hy > cut) { vec2 g = abs(fract(vObj.xy * 9. + vObj.z * 5.) - .5); if (max(g.x, g.y) < .43) discard; } }
      #endif`.replace(/ORG_SCALE/g, o.organic ? '.34' : '.42'))
      .replace('#include <roughnessmap_fragment>', o.organic ? 'float roughnessFactor = clamp(vSurf.y * .8 + .2 + (nz2.r - .5) * .55 + (1. - nz.g) * .15 - vA.y * .3, .1, 1.);' : 'float roughnessFactor = clamp(vSurf.y + (nz2.r - .5) * .35 * vSurf.w + wear * .1 * vSurf.w, .06, 1.);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vSurf.x;')
      .replace('#include <emissivemap_fragment>', /* glsl */`
      { vec3 ec = vCol * vSurf.z * vB.w;
      #ifdef ORGANIC
        ec *= .8 + .35 * sin(uTime * 4. + vB.z * 9. + vObj.z * 5.); ec *= 1. - vA.y * .7;
        vec3 vv = normalize(cameraPosition - vWP); float fr = pow(1. - max(0., dot(normalize(cross(dFdx(vWP), dFdy(vWP))), vv)), 3.); ec += fr * (vCol * .5 + vec3(.09, .1, .13)) * (1. - diss);
        ec += vec3(1., .33, .05) * vA.z * (smoothstep(.45, .75, nz.r + .18 * sin(uTime * 9. + vObj.y * 7.)) * 2.6 + .12); ec += vec3(.25, .6, 1.) * vA.y * .12;
        if (diss > 0.) ec += vec3(1., .5, .18) * smoothstep(.09, 0., dn - diss * 1.05 + .02) * 9.;
      #else
        if (diss > 0.) { float hy = vWP.y * .42 + (nz.r - .5) * .12; ec += vec3(1., .55, .16) * (smoothstep(.07, 0., abs(hy - diss)) * 7. + step(diss, hy) * .9); }
        ec += vec3(.3, .75, 1.) * vA.y * .4; if (vA.z > 0.) { float sl = .6 + .4 * sin(vWP.y * 60. - uTime * 9.); ec += (vA.z > 1.5 ? vec3(1.6, .16, .06) : vec3(1.1, .62, .22)) * sl * .55; diffuseColor.rgb *= .6; }
      #endif
      ec += vec3(1., .96, .9) * vA.x * 1.6; totalEmissiveRadiance = ec; }`)
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n reflectedLight.directDiffuse += fieldLight(vWP, inverseTransformDirection(normal, viewMatrix)) * mix(diffuseColor.rgb, vec3(.35), vSurf.x * .5);');
  };
  const inner = mat.onBeforeCompile; if (o.organic) mat.onBeforeCompile = (s, r) => { inner(s, r); s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_maps>', `{ vec3 sp = -vViewPosition, sx = dFdx(sp), sy = dFdy(sp); float hh = (nz.g * .55 + nz2.g * .3 + nz2.r * .35 + nz.a * .4); vec2 dH = vec2(dFdx(hh), dFdy(hh)) * .055 * clamp(length(vWP - cameraPosition) * -.02 + 1.3, .35, 1.); vec3 r1 = cross(sy, normal), r2 = cross(normal, sx); float dt = dot(sx, r1); vec3 gr = sign(dt) * (dH.x * r1 + dH.y * r2); vec3 nn = abs(dt) * normal - gr; float ln = dot(nn, nn); if (abs(dt) > 1e-12 && ln > 1e-24) normal = nn / sqrt(ln); }`); };
  mat.customProgramCacheKey = () => 'surf' + !!o.rig + !!o.organic;
  const depth = new THREE.MeshDepthMaterial(); depth.onBeforeCompile = s => { defs(s); s.uniforms.uTime = U.uTime; s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\n' + INST_V).replace('#include <begin_vertex>', APPLY_P); }; depth.customProgramCacheKey = () => 'surfd' + !!o.rig;
  return [mat, depth];
}
