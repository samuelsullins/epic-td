import * as THREE from 'three';
import { clamp, damp, noise2, TAU } from '../core/math';
export interface Shot3 { x: number; y: number; z: number; dist: number; yaw: number; pitch: number; }
/** Orbit camera with smoothed goals, trauma shake and cinematic overrides. */
export class CamRig {
  g: Shot3 = { x: 20.5, y: 0, z: 11.6, dist: 36, yaw: 0, pitch: 0.96 }; c: Shot3 = { ...this.g }; home: Shot3 = { ...this.g }; time = 0; fov = 38; cine: { t: number; dur: number; f: (t: number) => Partial<Shot3>; done?: () => void } | null = null; free = true; stiffness = 9;
  constructor(public cam: THREE.PerspectiveCamera) {}
  fit() { const a = this.cam.aspect; this.home.dist = clamp(36 * Math.max(1, 1.7 / a), 34, 74); }
  reset(snap = false) { this.fit(); this.g = { ...this.home }; if (snap) this.c = { ...this.g }; }
  pan(dx: number, dz: number) { const s = Math.sin(this.g.yaw), c = Math.cos(this.g.yaw); this.g.x = clamp(this.g.x + dx * c + dz * s, 0, 41); this.g.z = clamp(this.g.z - dx * s + dz * c, 0, 23); }
  zoom(f: number, ax?: number, az?: number) { const o = this.g.dist; this.g.dist = clamp(o * f, 9, this.home.dist * 1.25); if (ax !== undefined && az !== undefined && f < 1) { const k = 1 - this.g.dist / o; this.g.x += (ax - this.g.x) * k; this.g.z += (az - this.g.z) * k; } if (f > 1) { const k = clamp((this.g.dist - this.home.dist * 0.7) / (this.home.dist * 0.3)) * 0.35; this.g.x += (this.home.x - this.g.x) * k; this.g.z += (this.home.z - this.g.z) * k; } }
  orbit(dy: number, dp: number) { this.g.yaw += dy; this.g.pitch = clamp(this.g.pitch + dp, 0.28, 1.42); }
  play(dur: number, f: (t: number) => Partial<Shot3>, done?: () => void) { this.cine = { t: 0, dur, f, done }; }
  stop() { const c = this.cine; this.cine = null; c?.done?.(); }
  update(dt: number, trauma: number, punch: number) {
    this.time += dt; if (this.cine) { const q = this.cine; q.t += dt; Object.assign(this.c, { ...this.c, ...q.f(clamp(q.t / q.dur)) }); if (q.t >= q.dur) this.stop(); } else { const k = this.stiffness; for (const n of ['x', 'y', 'z', 'dist', 'pitch'] as const) this.c[n] = damp(this.c[n], this.g[n], k, dt); let d = (this.g.yaw - this.c.yaw) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; this.c.yaw += d * (1 - Math.exp(-k * dt)); }
    const s = this.c, cp = Math.cos(s.pitch), sp = Math.sin(s.pitch), cam = this.cam; cam.position.set(s.x + Math.sin(s.yaw) * cp * s.dist, s.y + sp * s.dist, s.z + Math.cos(s.yaw) * cp * s.dist); cam.lookAt(s.x, s.y, s.z);
    const t2 = trauma * trauma, t = this.time * 26, amp = t2 * (0.25 + s.dist * 0.016); if (t2 > 0.0005) { cam.translateX((noise2(t, 1) - 0.5) * 2 * amp); cam.translateY((noise2(t, 9) - 0.5) * 2 * amp); cam.rotateZ((noise2(t, 17) - 0.5) * t2 * 0.07); }
    const fov = this.fov * (1 - punch * 0.05); if (Math.abs(cam.fov - fov) > 0.01) { cam.fov = fov; cam.updateProjectionMatrix(); } cam.updateMatrixWorld();
  }
}
