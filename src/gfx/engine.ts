import * as THREE from 'three';
import { DEPTH_GLSL, LIGHT_GLSL, NOISE_GLSL, RECT, U } from './shared';

const FSV = /* glsl */`varying vec2 vUv; void main() { vUv = position.xy * .5 + .5; gl_Position = vec4(position.xy, 0., 1.); }`;
const pass = (fragmentShader: string, uniforms: Record<string, { value: unknown }>, extra: Partial<THREE.ShaderMaterialParameters> = {}) =>
  new THREE.ShaderMaterial({ vertexShader: FSV, fragmentShader, uniforms, depthTest: false, depthWrite: false, ...extra });
const hdr = (w: number, h: number, o: THREE.RenderTargetOptions = {}) => new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false, ...o });

export interface Look {
  exposure: number; bloom: number; fogCol: THREE.Color; fogDensity: number; fogHeight: number; fogBase: number; shaft: number; haze: number; hazeCol: THREE.Color; hor: THREE.Color; low: THREE.Color;
  lift: THREE.Color; gain: THREE.Color; sat: number; contrast: number; vignette: number;
}
export type Quality = 'low' | 'medium' | 'high' | 'ultra';
const Q = { low: { dpr: 1, msaa: 2, shadow: 1536, ao: false, vol: 10 }, medium: { dpr: 1.25, msaa: 4, shadow: 2048, ao: true, vol: 14 }, high: { dpr: 1.6, msaa: 4, shadow: 3072, ao: true, vol: 20 }, ultra: { dpr: 2, msaa: 4, shadow: 4096, ao: true, vol: 28 } };

export class Engine {
  r: THREE.WebGLRenderer; scene = new THREE.Scene(); fx = new THREE.Scene(); distort = new THREE.Scene(); lightScene = new THREE.Scene(); decalScene = new THREE.Scene(); heatScene = new THREE.Scene();
  cam = new THREE.PerspectiveCamera(38, 1, 0.5, 400); topCam: THREE.OrthographicCamera; sun = new THREE.DirectionalLight(0xffffff, 3);
  w = 1; h = 1; quality: Quality = 'high'; scale = 1; frame = 0;
  look: Look = { exposure: 1, bloom: 1, fogCol: new THREE.Color(0.1, 0.1, 0.15), fogDensity: 0.02, fogHeight: 4, fogBase: 0, shaft: 1, haze: 0.05, hazeCol: new THREE.Color(), hor: new THREE.Color(), low: new THREE.Color(), lift: new THREE.Color(0, 0, 0), gain: new THREE.Color(1, 1, 1), sat: 1.1, contrast: 1.05, vignette: 1 };
  // transient screen effects, driven by the FX layer
  aberration = 0; flash = new THREE.Color(0, 0, 0); hurt = 0; dof = 0; focus = 30; fade = 0; desat = 0; slowmo = 0;
  private quad: THREE.Mesh; private qs = new THREE.Scene(); private qc = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private sceneRT!: THREE.WebGLRenderTarget; private fxRT!: THREE.WebGLRenderTarget; private aoA!: THREE.WebGLRenderTarget; private aoB!: THREE.WebGLRenderTarget; private volA!: THREE.WebGLRenderTarget; private volB!: THREE.WebGLRenderTarget;
  private distRT!: THREE.WebGLRenderTarget; private bloom: THREE.WebGLRenderTarget[] = [];
  lightRT = hdr(480, 336); decalRT = new THREE.WebGLRenderTarget(2400, 1680, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, type: THREE.HalfFloatType }); heatRT = hdr(600, 420);
  private m: Record<string, THREE.ShaderMaterial> = {}; private invVP = new THREE.Matrix4(); private shadowU = { value: null as THREE.Texture | null }; private shadowM = { value: new THREE.Matrix4() };
  private fadeDecal: THREE.ShaderMaterial; private fadeHeat: THREE.ShaderMaterial;

  hemi = new THREE.HemisphereLight(0xffffff, 0x888888, 1);
  constructor(canvas: HTMLCanvasElement) {
    this.r = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false, depth: false });
    this.r.toneMapping = THREE.NoToneMapping; this.r.outputColorSpace = THREE.LinearSRGBColorSpace; this.r.autoClear = false; this.r.shadowMap.enabled = true; this.r.shadowMap.type = THREE.PCFShadowMap; this.r.info.autoReset = false;
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), undefined); this.quad.frustumCulled = false; this.qs.add(this.quad);
    const cx = RECT.x + RECT.z / 2, cz = RECT.y + RECT.w / 2; this.topCam = new THREE.OrthographicCamera(-RECT.z / 2, RECT.z / 2, RECT.w / 2, -RECT.w / 2, 0.1, 200); this.topCam.position.set(cx, 100, cz); this.topCam.up.set(0, 0, 1); this.topCam.lookAt(cx, 0, cz); this.topCam.updateMatrixWorld();
    // lookAt from above with +Z up mirrors X, flip it back so texture u runs with +x
    this.topCam.projectionMatrix.elements[0] *= -1; this.topCam.projectionMatrixInverse.copy(this.topCam.projectionMatrix).invert(); this.topCam.updateProjectionMatrix = () => {};
    const s = this.sun; s.castShadow = true; const c = s.shadow.camera; c.left = -30; c.right = 30; c.top = 24; c.bottom = -24; c.near = 1; c.far = 110; s.shadow.bias = -0.0006; s.shadow.normalBias = 0.035; s.shadow.radius = 1.6; this.scene.add(s, s.target); s.target.position.set(20.5, 0, 10.5); this.scene.add(this.hemi);
    U.uLight.value = this.lightRT.texture; U.uDecal.value = this.decalRT.texture; U.uHeat.value = this.heatRT.texture;
    this.makeNoise(); this.makePasses();
    this.fadeDecal = pass(`uniform float k; void main() { gl_FragColor = vec4(k); }`, { k: { value: 1 } }, { blending: THREE.CustomBlending, blendSrc: THREE.ZeroFactor, blendDst: THREE.SrcColorFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.SrcAlphaFactor });
    this.fadeHeat = this.fadeDecal.clone(); this.clearDecals();
  }
  clearDecals() { for (const rt of [this.decalRT, this.heatRT, this.lightRT]) { this.r.setRenderTarget(rt); this.r.setClearColor(0, 0); this.r.clear(true, false, false); } this.r.setRenderTarget(null); }

  private makeNoise() {
    const rt = new THREE.WebGLRenderTarget(1024, 1024, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, anisotropy: 8 });
    // R fbm, G cell cracks, B fine grain, A ridged
    const mat = pass(/* glsl */`varying vec2 vUv;
      float h(vec2 p, float per) { p = mod(p, per); vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
      vec2 h22(vec2 p, float per) { return vec2(h(p, per), h(p + 71.7, per)); }
      vec2 h2w(vec2 p, float per) { p = mod(p, per); vec3 q = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973)); q += dot(q, q.yzx + 33.33); return fract((q.xx + q.yz) * q.zy); }
      float n(vec2 p, float per) { vec2 i = floor(p), f = fract(p); f = f*f*f*(f*(f*6.-15.)+10.); return mix(mix(h(i, per), h(i + vec2(1,0), per), f.x), mix(h(i + vec2(0,1), per), h(i + vec2(1,1), per), f.x), f.y); }
      float fbm(vec2 p, float per) { float a = .5, s = 0.; for (int i = 0; i < 7; i++) { s += a * n(p, per); p *= 2.; per *= 2.; a *= .5; } return s; }
      float ridge(vec2 p, float per) { float a = .5, s = 0.; for (int i = 0; i < 6; i++) { s += a * (1. - abs(n(p, per) * 2. - 1.)); p *= 2.; per *= 2.; a *= .5; } return s; }
      float crack(vec2 p, float per) { vec2 i = floor(p), f = fract(p); float a = 9., b = 9.; for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 g = vec2(x, y), o = h2w(i + g, per); float d = length(g + o - f); if (d < a) { b = a; a = d; } else if (d < b) b = d; } return b - a; }
      void main() { vec2 w = vec2(fbm(vUv * 8. + 3., 8.), fbm(vUv * 8. + 9., 8.)) - .5; vec2 u = vUv + w * .06;
        gl_FragColor = vec4(fbm(vUv * 8., 8.), smoothstep(0., .5, crack(u * 9., 9.)) * .6 + .4 * smoothstep(0., .45, crack(u * 27., 27.)), fbm(vUv * 64., 64.) * .6 + .4 * h(floor(vUv * 1024.), 1024.), ridge(vUv * 6., 6.)); }`, {});
    this.quad.material = mat; this.r.setRenderTarget(rt); this.r.render(this.qs, this.qc); this.r.setRenderTarget(null); U.uNoise.value = rt.texture; mat.dispose();
  }

  private makePasses() {
    const V = (x = 0, y = 0) => ({ value: new THREE.Vector2(x, y) }), T = () => ({ value: null as THREE.Texture | null }), F = (v = 0) => ({ value: v });
    this.m.ao = pass(/* glsl */`varying vec2 vUv; ${DEPTH_GLSL} uniform vec4 uProj; uniform float uFrame;
      vec3 vp(vec2 uv) { float z = linZ(texture2D(uDepth, uv).r); return vec3((uv * 2. - 1.) * uProj.xy * z, -z); }
      void main() { vec3 p = vp(vUv); if (-p.z > 150.) { gl_FragColor = vec4(1., -p.z, 0., 1.); return; } vec2 px = 1.5 / uRes;
        vec3 r = vp(vUv + vec2(px.x, 0.)), l = vp(vUv - vec2(px.x, 0.)), u = vp(vUv + vec2(0., px.y)), d = vp(vUv - vec2(0., px.y));
        vec3 dx = abs(r.z - p.z) < abs(l.z - p.z) ? r - p : p - l, dy = abs(u.z - p.z) < abs(d.z - p.z) ? u - p : p - d; vec3 n = normalize(cross(dx, dy));
        float ign = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))), occ = 0., R = .85; float sr = R / (uProj.y * -p.z) * .5;
        for (int i = 0; i < 14; i++) { float t = (float(i) + ign) / 14., a = 6.2831 * (t * 4.6 + ign); vec2 o = vec2(cos(a), sin(a)) * sr * mix(.08, 1., t); o.x *= uRes.y / uRes.x; vec3 v = vp(vUv + o) - p; float vv = dot(v, v), vn = dot(v, n) - .012 - .0012 * -p.z; float f = max(0., R * R - vv); occ += f * f * f * max(0., vn / (vv + .004)); }
        occ = max(0., 1. - occ * 2.6 / (R * R * R * R * R * R) / 14. * R); gl_FragColor = vec4(pow(occ, 1.35), -p.z, 0., 1.); }`, { uDepth: U.uDepth, uRes: U.uRes, uNearFar: U.uNearFar, uProj: { value: new THREE.Vector4() }, uFrame: F() });
    this.m.aoBlur = pass(/* glsl */`varying vec2 vUv; uniform sampler2D t; uniform vec2 d; void main() { vec4 c = texture2D(t, vUv); float s = c.r, w = 1.; for (int i = -3; i <= 3; i++) { if (i == 0) continue; vec4 q = texture2D(t, vUv + d * float(i)); float k = exp(-abs(q.g - c.g) * 5.) * exp(-float(i * i) * .12); s += q.r * k; w += k; } gl_FragColor = vec4(s / w, c.g, 0., 1.); }`, { t: T(), d: V() });
    this.m.vol = pass(/* glsl */`precision highp sampler2DShadow; varying vec2 vUv; ${DEPTH_GLSL} ${LIGHT_GLSL} uniform sampler2DShadow uShadow; uniform mat4 uShadowM, uInvVP; uniform vec3 uCam, uSunCol, uSunDir, uFogCol; uniform vec4 uFog; uniform float uFrame, uTime; uniform sampler2D uNoise; uniform float uSteps, uHaze; uniform vec3 uHazeCol, uHor, uLow;
      float hg(float c, float g) { float k = 1. - g * g; return k / (12.566 * pow(1. + g * g - 2. * g * c, 1.5)); }
      void main() { float d = texture2D(uDepth, vUv).r; vec4 wp = uInvVP * vec4(vUv * 2. - 1., d * 2. - 1., 1.); wp /= wp.w; vec3 rd = wp.xyz - uCam; float L = length(rd); rd /= L; float maxD = min(L, 130.);
        // only march the slab that contains fog
        float top = uFog.z + uFog.y * 3.2, t0 = 0., t1 = maxD; if (uCam.y > top) { if (rd.y >= -.001) t1 = 0.; else t0 = min(maxD, (top - uCam.y) / rd.y); }
        float ign = fract(52.9829189 * fract(dot(gl_FragCoord.xy + 5.588 * mod(uFrame, 8.), vec2(.06711056, .00583715)))); float st = (t1 - t0) / uSteps; vec3 acc = vec3(0.); float tr = 1.; float ph = mix(hg(dot(rd, uSunDir), .55), .08, .45) * 9.;
        for (float i = 0.; i < uSteps; i++) { if (st <= 0.) break; vec3 p = uCam + rd * (t0 + (i + ign) * st); float n = texture2D(uNoise, p.xz * .021 + vec2(uTime * .006, uTime * .004) + p.y * .02).r * texture2D(uNoise, p.xz * .06 - uTime * .009).r * 3.2;
          float den = uFog.x * exp(-max(0., p.y - uFog.z) / uFog.y) * (.25 + n); vec4 sc = uShadowM * vec4(p, 1.); vec3 s = sc.xyz / sc.w; float sh = 1.; if (all(greaterThan(s.xy, vec2(0.))) && all(lessThan(s.xy, vec2(1.))) && s.z < 1.) sh = texture(uShadow, vec3(s.xy, s.z - .002));
          vec2 luv = (p.xz - uRect.xy) / uRect.zw; vec3 fl = texture2D(uLight, luv).rgb * exp(-abs(p.y - .9) * .75);
          vec3 li = uFogCol + uSunCol * sh * ph * uFog.w + fl * .55; float e = exp(-den * st); acc += tr * (1. - e) * li; tr *= e; }
        vec2 oq = max(max(vec2(-2.5, -2.) - wp.xz, wp.xz - vec2(44., 23.)), vec2(0.)); float far = 1. - exp(-max(0., L - 62.) * .016 * step(.0001, uFog.x)) * exp(-length(oq) * uHaze); float vh = rd.y; vec3 hzc = mix(mix(uHor, uLow, smoothstep(0., -.35, vh)), uHazeCol, smoothstep(-.1, -.42, vh)); acc = mix(acc, hzc, far * (d < 1. ? 1. : 0.) * tr); tr *= 1. - far * (d < 1. ? 1. : 0.); gl_FragColor = vec4(acc, tr); }`,
      { uDepth: U.uDepth, uRes: U.uRes, uNearFar: U.uNearFar, uLight: U.uLight, uRect: U.uRect, uShadow: this.shadowU, uShadowM: this.shadowM, uInvVP: { value: this.invVP }, uCam: U.uCam, uSunCol: U.uSunCol, uSunDir: U.uSunDir, uFogCol: U.uFogCol, uFog: { value: new THREE.Vector4() }, uFrame: F(), uTime: U.uTime, uNoise: U.uNoise, uSteps: F(20), uHaze: F(0.05), uHazeCol: { value: new THREE.Color() }, uHor: { value: new THREE.Color() }, uLow: { value: new THREE.Color() } });
    this.m.volBlur = pass(/* glsl */`varying vec2 vUv; uniform sampler2D t; uniform vec2 d; ${DEPTH_GLSL} void main() { float z = linZ(texture2D(uDepth, vUv).r); vec4 s = texture2D(t, vUv); float w = 1.; for (int i = -4; i <= 4; i++) { if (i == 0) continue; vec2 u = vUv + d * float(i); float q = linZ(texture2D(uDepth, u).r); float k = exp(-float(i * i) * .09) * exp(-abs(q - z) * .6); s += texture2D(t, u) * k; w += k; } gl_FragColor = s / w; }`, { t: T(), d: V(), uDepth: U.uDepth, uRes: U.uRes, uNearFar: U.uNearFar });
    this.m.resolve = pass(/* glsl */`varying vec2 vUv; uniform sampler2D tS, tAO, tV; uniform float uAO; void main() { vec4 c = texture2D(tS, vUv); if (!(dot(c.rgb, vec3(1.)) < 1e6)) c.rgb = vec3(0.); float ao = mix(1., texture2D(tAO, vUv).r, uAO); float l = dot(c.rgb, vec3(.3, .5, .2)); ao = mix(ao, 1., smoothstep(1., 3., l)); vec4 v = texture2D(tV, vUv); gl_FragColor = vec4(min(c.rgb, vec3(60.)) * ao * v.a + v.rgb, 1.); }`, { tS: T(), tAO: T(), tV: T(), uAO: F(1) });
    this.m.down = pass(/* glsl */`varying vec2 vUv; uniform sampler2D t; uniform vec2 px; uniform float first; vec3 s(vec2 o) { vec3 c = texture2D(t, vUv + o * px).rgb; if (first > .5) { float l = max(c.r, max(c.g, c.b)); c *= max(0., l - 1.) / max(l, .001) * smoothstep(1., 2.2, l) * .9 + .035; c /= 1. + dot(c, vec3(.3)) * .06; } return c; }
      void main() { vec3 e = s(vec2(0.)); vec3 r = e * .125; r += (s(vec2(-1,1)) + s(vec2(1,1)) + s(vec2(-1,-1)) + s(vec2(1,-1))) * .125; r += (s(vec2(-2,2)) + s(vec2(2,2)) + s(vec2(-2,-2)) + s(vec2(2,-2))) * .03125; r += (s(vec2(0,2)) + s(vec2(-2,0)) + s(vec2(2,0)) + s(vec2(0,-2))) * .0625; gl_FragColor = vec4(max(r, vec3(0.)), 1.); }`, { t: T(), px: V(), first: F() });
    this.m.up = pass(/* glsl */`varying vec2 vUv; uniform sampler2D t; uniform vec2 px; uniform float k; void main() { vec3 c = texture2D(t, vUv).rgb * 4.; c += (texture2D(t, vUv + vec2(px.x, 0.)).rgb + texture2D(t, vUv - vec2(px.x, 0.)).rgb + texture2D(t, vUv + vec2(0., px.y)).rgb + texture2D(t, vUv - vec2(0., px.y)).rgb) * 2.; c += texture2D(t, vUv + px).rgb + texture2D(t, vUv - px).rgb + texture2D(t, vUv + vec2(px.x, -px.y)).rgb + texture2D(t, vUv + vec2(-px.x, px.y)).rgb; gl_FragColor = vec4(c / 16. * k, 1.); }`, { t: T(), px: V(), k: F(1) }, { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor });
    this.m.final = pass(/* glsl */`varying vec2 vUv; uniform sampler2D t, tB, tD; ${DEPTH_GLSL} uniform float uBloom, uExp, uAb, uVig, uSat, uCon, uTime, uHurt, uDof, uFocus, uFade, uDesat, uSlow; uniform vec3 uLift, uGain, uFlash;
      vec3 aces(vec3 v) { v = mat3(.59719, .07600, .02840, .35458, .90834, .13383, .04823, .01566, .83777) * v; vec3 a = v * (v + .0245786) - .000090537, b = v * (.983729 * v + .4329510) + .238081; return clamp(mat3(1.60475, -.10208, -.00327, -.53108, 1.10813, -.07276, -.07367, -.00605, 1.07602) * (a / b), 0., 1.); }
      float h(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233)) + uTime) * 43758.5453); }
      void main() { vec2 q = vUv - .5; vec4 ds = texture2D(tD, vUv); ds.xy *= min(1., .035 / max(length(ds.xy), 1e-5)); vec2 uv = vUv + ds.xy; float ab = (.0011 + uAb * .012) * dot(q, q) * 3. + min(length(ds.xy) * .05, .0022); vec2 dir = normalize(q + 1e-5) * ab; vec3 c;
        c = vec3(texture2D(t, uv - dir).r, texture2D(t, uv).g, texture2D(t, uv + dir).b);
        if (uDof > .01) { float z = linZ(texture2D(uDepth, uv).r); float coc = clamp(abs(z - uFocus) / uFocus * 1.6 - .12, 0., 1.) * uDof; if (coc > .02) { vec3 s = c; float w = 1.; float a0 = h(gl_FragCoord.xy) * 6.28; for (int i = 1; i < 28; i++) { float r = sqrt(float(i) / 28.), a = float(i) * 2.39996 + a0; vec2 o = vec2(cos(a), sin(a) * uRes.x / uRes.y) * r * coc * .011; vec3 k = min(texture2D(t, uv + o).rgb, vec3(14.)); float z2 = linZ(texture2D(uDepth, uv + o).r); float wt = z2 < z - 2. ? clamp(abs(z2 - uFocus) / uFocus * 1.6 - .12, 0., 1.) : 1.; s += k * wt; w += wt; } c = s / w; } }
        vec3 b = texture2D(tB, uv).rgb; c += b * uBloom; c = c * uExp + uFlash; float v = 1. - dot(q * vec2(.9, 1.1), q * vec2(.9, 1.1)) * 1.15 * uVig; c *= mix(1., v * v, .85); c = max(vec3(0.), c * uGain + uLift);
        c = aces(c * 1.55); c = mix(c * 12.92, 1.055 * pow(max(c, vec3(1e-5)), vec3(1. / 2.4)) - .055, step(.0031308, c)); float l = dot(c, vec3(.2126, .7152, .0722)); c = mix(vec3(l), c, uSat * (1. - uDesat * .75)); c = clamp((c - .4) * uCon + .4, 0., 1.); float eh = smoothstep(.25, .8, length(q * vec2(1.15, 1.25))); c = mix(c, c * vec3(1.1, .16, .14) + vec3(.35, .0, .015) * eh, eh * uHurt); c = mix(c, c * vec3(.75, .95, 1.2) + vec3(0., .012, .035) * eh, uSlow);
        c += (h(gl_FragCoord.xy) - .5) * .022; gl_FragColor = vec4(c * (1. - uFade), 1.); }`,
      { t: T(), tB: T(), tD: T(), uDepth: U.uDepth, uRes: U.uRes, uNearFar: U.uNearFar, uBloom: F(), uExp: F(1), uAb: F(), uVig: F(1), uSat: F(1), uCon: F(1), uTime: U.uTime, uHurt: F(), uDof: F(), uFocus: F(30), uFade: F(), uDesat: F(), uSlow: F(), uLift: { value: new THREE.Color() }, uGain: { value: new THREE.Color() }, uFlash: { value: new THREE.Color() } });
  }

  setQuality(q: Quality) { this.quality = q; const s = Q[q].shadow; if (this.sun.shadow.mapSize.x !== s) { this.sun.shadow.mapSize.set(s, s); this.sun.shadow.map?.dispose(); this.sun.shadow.map = null as never; } this.resize(true); }
  resize(force = false) {
    const cw = innerWidth, ch = innerHeight, pr = Math.min(devicePixelRatio, Q[this.quality].dpr) * this.scale, w = Math.max(64, Math.round(cw * pr)), h = Math.max(64, Math.round(ch * pr));
    if (!force && w === this.w && h === this.h) return; this.w = w; this.h = h; this.r.setPixelRatio(1); this.r.setSize(w, h, false); this.cam.aspect = w / h; this.cam.updateProjectionMatrix(); U.uRes.value.set(w, h);
    for (const t of [this.sceneRT, this.fxRT, this.aoA, this.aoB, this.volA, this.volB, this.distRT, ...this.bloom]) { t?.depthTexture?.dispose(); t?.dispose(); }
    const dt = new THREE.DepthTexture(w, h, THREE.UnsignedIntType); dt.minFilter = dt.magFilter = THREE.NearestFilter; this.sceneRT = hdr(w, h, { samples: Q[this.quality].msaa, depthBuffer: true, depthTexture: dt }); U.uDepth.value = dt; this.fxRT = hdr(w, h);
    const hw = w >> 1, hh = h >> 1; this.aoA = hdr(hw, hh); this.aoB = hdr(hw, hh); this.volA = hdr(hw, hh); this.volB = hdr(hw, hh); this.distRT = hdr(w >> 2, h >> 2);
    this.bloom = []; let bw = hw, bh = hh; for (let i = 0; i < 7 && bh > 6; i++) { this.bloom.push(hdr(bw, bh)); bw >>= 1; bh >>= 1; }
  }
  private blit(mat: THREE.ShaderMaterial, rt: THREE.WebGLRenderTarget | null) { this.quad.material = mat; this.r.setRenderTarget(rt); this.r.render(this.qs, this.qc); }

  render(dt: number) {
    const r = this.r, L = this.look, q = Q[this.quality]; this.frame++; r.info.reset(); this.cam.updateMatrixWorld(); U.uCam.value.setFromMatrixPosition(this.cam.matrixWorld); U.uNearFar.value.set(this.cam.near, this.cam.far);
    // top-down light field: one additive sprite per light source, hundreds are fine
    r.setClearColor(0, 0); r.setRenderTarget(this.lightRT); r.clear(true, false, false); r.render(this.lightScene, this.topCam);
    // persistent battlefield stains and fast-cooling heat
    if (this.decalScene.userData.dirty || this.frame % 60 === 0) { if (this.frame % 60 === 0) { this.fadeDecal.uniforms.k.value = 0.985; this.blit(this.fadeDecal, this.decalRT); } r.setRenderTarget(this.decalRT); r.render(this.decalScene, this.topCam); this.decalScene.userData.dirty = false; }
    this.fadeHeat.uniforms.k.value = Math.exp(-dt * 0.55); this.blit(this.fadeHeat, this.heatRT); r.render(this.heatScene, this.topCam);
    r.setRenderTarget(this.sceneRT); r.setClearColor(0, 1); r.clear(true, true, false); r.render(this.scene, this.cam);
    const sm = this.sun.shadow.map; if (sm) { this.shadowU.value = sm.depthTexture; this.shadowM.value.copy(this.sun.shadow.matrix); }
    this.invVP.multiplyMatrices(this.cam.projectionMatrix, this.cam.matrixWorldInverse).invert();
    if (q.ao) { const p = this.cam.projectionMatrix.elements; this.m.ao.uniforms.uProj.value.set(1 / p[0], 1 / p[5], 0, 0); this.blit(this.m.ao, this.aoA); const b = this.m.aoBlur.uniforms; b.t.value = this.aoA.texture; b.d.value.set(1.4 / this.aoA.width, 0); this.blit(this.m.aoBlur, this.aoB); b.t.value = this.aoB.texture; b.d.value.set(0, 1.4 / this.aoA.height); this.blit(this.m.aoBlur, this.aoA); }
    if (sm) { const u = this.m.vol.uniforms; U.uFogCol.value.copy(L.fogCol); u.uFog.value.set(L.fogDensity, L.fogHeight, L.fogBase, L.shaft); u.uHaze.value = L.haze; u.uHazeCol.value.copy(L.hazeCol); u.uHor.value.copy(L.hor); u.uLow.value.copy(L.low); u.uFrame.value = this.frame; u.uSteps.value = q.vol; this.blit(this.m.vol, this.volA); const b = this.m.volBlur.uniforms; b.t.value = this.volA.texture; b.d.value.set(1.2 / this.volA.width, 0); this.blit(this.m.volBlur, this.volB); b.t.value = this.volB.texture; b.d.value.set(0, 1.2 / this.volA.height); this.blit(this.m.volBlur, this.volA); }
    const u = this.m.resolve.uniforms; u.tS.value = this.sceneRT.texture; u.tAO.value = this.aoA.texture; u.tV.value = this.volA.texture; u.uAO.value = q.ao ? 1 : 0; this.blit(this.m.resolve, this.fxRT); r.render(this.fx, this.cam);
    r.setClearColor(0, 0); r.setRenderTarget(this.distRT); r.clear(true, false, false); U.uRes.value.set(this.distRT.width, this.distRT.height); r.render(this.distort, this.cam); U.uRes.value.set(this.w, this.h);
    const d = this.m.down.uniforms; let src = this.fxRT; this.bloom.forEach((b, i) => { d.t.value = src.texture; d.px.value.set(1 / src.width, 1 / src.height); d.first.value = i ? 0 : 1; this.blit(this.m.down, b); src = b; });
    const up = this.m.up.uniforms; for (let i = this.bloom.length - 1; i > 0; i--) { up.t.value = this.bloom[i].texture; up.px.value.set(1 / this.bloom[i].width, 1 / this.bloom[i].height); up.k.value = 0.92; this.blit(this.m.up, this.bloom[i - 1]); }
    const f = this.m.final.uniforms; f.t.value = this.fxRT.texture; f.tB.value = this.bloom[0].texture; f.tD.value = this.distRT.texture; f.uBloom.value = L.bloom * 0.24; f.uExp.value = L.exposure; f.uAb.value = this.aberration; f.uVig.value = L.vignette; f.uSat.value = L.sat; f.uCon.value = L.contrast; f.uHurt.value = this.hurt; f.uDof.value = this.dof; f.uFocus.value = this.focus; f.uFade.value = this.fade; f.uDesat.value = this.desat; f.uSlow.value = this.slowmo; f.uLift.value.copy(L.lift); f.uGain.value.copy(L.gain); f.uFlash.value.copy(this.flash);
    this.blit(this.m.final, null);
  }
}
