import * as THREE from 'three';
/** World rectangle covered by the light field and decal maps: minX, minZ, sizeX, sizeZ */
export const RECT = new THREE.Vector4(-9, -10, 60, 42);
/** Uniforms shared by every material in the game (same object references, updated once per frame). */
export const U = {
  uTime: { value: 0 }, uLight: { value: null as THREE.Texture | null }, uRect: { value: RECT }, uDecal: { value: null as THREE.Texture | null }, uHeat: { value: null as THREE.Texture | null },
  uNoise: { value: null as THREE.Texture | null }, uDepth: { value: null as THREE.Texture | null }, uRes: { value: new THREE.Vector2(1, 1) }, uNearFar: { value: new THREE.Vector2(0.5, 400) },
  uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSunCol: { value: new THREE.Color(1, 1, 1) }, uAmb: { value: new THREE.Color(0.2, 0.2, 0.3) }, uFogCol: { value: new THREE.Color(0.1, 0.1, 0.15) }, uCam: { value: new THREE.Vector3() },
};
export const LIGHT_GLSL = /* glsl */`
uniform sampler2D uLight; uniform vec4 uRect;
vec3 fieldLight(vec3 wp, vec3 wn) {
  vec2 uv = (wp.xz - uRect.xy) / uRect.zw; vec2 e = vec2(0.012, 0.0);
  vec3 c = texture2D(uLight, uv).rgb;
  float a = dot(texture2D(uLight, uv + e.xy).rgb, vec3(.33)), b = dot(texture2D(uLight, uv - e.xy).rgb, vec3(.33)), d = dot(texture2D(uLight, uv + e.yx).rgb, vec3(.33)), f = dot(texture2D(uLight, uv - e.yx).rgb, vec3(.33));
  vec3 dir = normalize(vec3(a - b, 0.45 * (a + b + d + f) * .25 + .02, d - f));
  return c * (0.35 + 0.95 * max(0., dot(wn, dir))) * exp(-max(0., wp.y - 1.2) * .35);
}`;
export const DEPTH_GLSL = /* glsl */`
uniform sampler2D uDepth; uniform vec2 uRes; uniform vec2 uNearFar;
float linZ(float d) { float n = uNearFar.x, f = uNearFar.y; return n * f / (f - d * (f - n)); }
float sceneZ() { return linZ(texture2D(uDepth, gl_FragCoord.xy / uRes).r); }
float fragZ() { return linZ(gl_FragCoord.z); }
float softFade(float k) { return clamp((sceneZ() - fragZ()) / k, 0., 1.); }`;
export const NOISE_GLSL = /* glsl */`
float hash1(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float hash3(vec3 p) { p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float vnoise(vec3 x) { vec3 i = floor(x), f = fract(x); f = f * f * (3. - 2. * f);
  return mix(mix(mix(hash3(i), hash3(i + vec3(1,0,0)), f.x), mix(hash3(i + vec3(0,1,0)), hash3(i + vec3(1,1,0)), f.x), f.y), mix(mix(hash3(i + vec3(0,0,1)), hash3(i + vec3(1,0,1)), f.x), mix(hash3(i + vec3(0,1,1)), hash3(i + vec3(1,1,1)), f.x), f.y), f.z); }
float fbm3(vec3 p) { float a = .5, s = 0.; for (int i = 0; i < 5; i++) { s += a * vnoise(p); p = p * 2.03 + 11.7; a *= .5; } return s; }`;
