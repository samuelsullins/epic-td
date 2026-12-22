import { Sim, DT, Enemy } from './sim';
import { Cell, cellX, cellZ, GW, GH } from './maps';
import { levelOf, TowerId, TOWERS } from './towers';
import { ENEMIES } from './enemies';

interface Want { tower?: Sim['towers'][number]; level?: number; type?: TowerId; cell?: number }

/** Plays the game. Used for the menu's attract mode and for headless balance runs. */
export class Bot {
  t = 0; plan: TowerId[]; k = 0; want: Want | null = null;
  constructor(public sim: Sim, unlocked: TowerId[], public powers = true, public earlyCall = false, public skill = 1) {
    const base: TowerId[] = ['vulcan', 'cryo', 'mortar', 'vulcan', 'tesla', 'hydra', 'inferno', 'rail', 'helios', 'nexus', 'mortar', 'tesla', 'singularity', 'hydra', 'rail', 'helios', 'cryo', 'inferno', 'nexus', 'vulcan'];
    this.plan = base.filter(t => unlocked.includes(t));
  }

  /** path cells weighted by how many lanes use them and how thinly they are covered so far */
  routeCells(): [number, number][] {
    const s = this.sim, w = new Map<number, number>();
    for (const sp of s.map.spawns) {
      const route = s.routeFrom(sp[1] * GW + sp[0]); let cover = 0;
      for (const c of route) for (const t of s.towers) if (t.type !== 'nexus' && Math.hypot(cellX(c) - t.x, cellZ(c) - t.z) < t.range) cover += t.spent / 100;
      const k = 1 / (1 + cover / route.length);
      for (const c of route) w.set(c, (w.get(c) ?? 0) + k);
    }
    return [...w];
  }

  /** points along the straight lines flyers take, weighted like routeCells; zero weight when no flyers are coming */
  airPoints(): [number, number, number][] {
    const s = this.sim, out: [number, number, number][] = []; let soon = false;
    for (let n = s.wave; n <= Math.min(s.wave + 3, s.totalWaves); n++) if (n > 0 && s.waveGroups(n).some(g => ENEMIES[g.type].air)) soon = true;
    if (!soon) return out;
    const cx = cellX(s.map.core[1] * GW + s.map.core[0]), cz = cellZ(s.map.core[1] * GW + s.map.core[0]);
    for (const sp of s.map.spawns) {
      const x = cellX(sp[1] * GW + sp[0]), z = cellZ(sp[1] * GW + sp[0]), n = Math.ceil(Math.hypot(cx - x, cz - z) / 1.6), pts: [number, number][] = []; let cover = 0;
      for (let i = 0; i <= n; i++) { const px = x + (cx - x) * i / n, pz = z + (cz - z) * i / n; pts.push([px, pz]); for (const t of s.towers) if (TOWERS[t.type].air && t.type !== 'nexus' && t.type !== 'cryo' && Math.hypot(px - t.x, pz - t.z) < t.range) cover += t.spent / 100; }
      const k = 1.6 / (1 + cover / n); for (const q of pts) out.push([q[0], q[1], k]);
    }
    return out;
  }

  bestCell(type: TowerId): number {
    const s = this.sim, L = levelOf(type, 0), route = this.routeCells(), air = TOWERS[type].air ? this.airPoints() : [], min = TOWERS[type].minRange ?? 0;
    const nexuses = s.towers.filter(t => t.type === 'nexus');
    let best = -1, bs = -1;
    for (let i = 0; i < GW * GH; i++) {
      const k = s.map.cells[i];
      if (s.towerAt[i] || (k !== Cell.BUILD && k !== Cell.HIGH && k !== Cell.OPEN)) continue;
      const x = cellX(i), z = cellZ(i);
      let v = 0;
      if (type === 'nexus') {
        for (const t of s.towers) if (t.type !== 'nexus' && t.bDmg === 0 && Math.hypot(t.x - x, t.z - z) < 1.9) v += t.spent / 100;
      } else {
        const range = s.rangeOf(type, L, k === Cell.HIGH);
        for (const [c, w] of route) { const d = Math.hypot(cellX(c) - x, cellZ(c) - z); if (d < range && d > min) v += w; }
        for (const [ax, az, w] of air) if (Math.hypot(ax - x, az - z) < range) v += w;
        if (nexuses.some(t => Math.hypot(t.x - x, t.z - z) < 1.9)) v += 3;
        v += s.rng.next() * 0.5;
      }
      if (this.skill < 1) v *= 1 - s.rng.next() * (1 - this.skill);
      if (v <= bs) continue;
      if (k === Cell.OPEN) {
        if (s.canBuild(i)) continue;
        const sp = s.map.spawns[0], from = sp[1] * GW + sp[0];
        v += (s.routeFrom(from, i).length - 1 - s.dist[from]) * 4;
      }
      if (v > bs) { bs = v; best = i; }
    }
    return best;
  }

  step() {
    const s = this.sim;
    this.t -= DT;
    if (this.t > 0 || s.over) return;
    this.t = 0.4;
    if (!this.want) this.decide();
    const w = this.want as Want | null;
    if (w) {
      if (w.tower) {
        if (!s.towers.includes(w.tower)) this.want = null;
        else if (s.credits >= s.upCost(w.tower, w.level!)) { s.upgrade(w.tower, w.level!); this.want = null; }
      } else if (s.credits >= levelOf(w.type!, 0).cost) { s.build(w.type!, w.cell!); this.want = null; }
    }
    if (this.powers) this.usePowers();
    if (s.canCall && this.earlyCall && s.enemies.length < 4 && s.wave > 0) s.callWave();
    if (s.wave === 0 && (s.time > 12 || s.credits < 100)) s.callWave();
  }

  decide() {
    const s = this.sim, n = s.towers.length, target = 3 + s.wave * 0.9, ups = s.towers.filter(t => s.options(t).length);
    const reach = s.credits + 60 + s.wave * 25, cheap = ups.filter(t => s.upCost(t, s.options(t)[0]) <= reach);
    if (n < target || !cheap.length) {
      let type = this.plan[this.k++ % this.plan.length]; for (let i = 0; i < 6 && levelOf(type, 0).cost > reach; i++) type = this.plan[this.k++ % this.plan.length];
      const cell = this.bestCell(type);
      if (cell >= 0) this.want = { type, cell };
      return;
    }
    const worth = (t: Sim['towers'][number]) => (t.dealt + 1) / t.spent / s.upCost(t, s.options(t)[0]);
    cheap.sort((a, b) => worth(b) - worth(a));
    const o = s.options(cheap[0]);
    this.want = { tower: cheap[0], level: o[(cheap[0].id + n) % o.length] };
  }

  cluster(r: number): [Enemy, number] | null {
    let best: Enemy | null = null, bs = 0;
    for (const e of this.sim.enemies) {
      if (!e.alive || e.burrowed) continue;
      let v = 0;
      for (const o of this.sim.enemies) if (o.alive && (o.x - e.x) ** 2 + (o.z - e.z) ** 2 < r * r) v += o.hp + o.shield;
      v *= 1 + 6 / (2 + e.remain);
      if (v > bs) { bs = v; best = e; }
    }
    return best ? [best, bs] : null;
  }

  usePowers() {
    const s = this.sim;
    if (s.lance) { const c = this.cluster(1.5); if (c) { s.lance.tx = c[0].x; s.lance.tz = c[0].z; } }
    if (s.energy < 55) return;
    const c = this.cluster(2);
    if (!c || c[1] < 700 * s.powerScale()) return;
    const e = c[0], r = s.rng.next();
    if (r < 0.4) s.usePower('lance', e.x, e.z);
    else if (r < 0.65) { const p = s.predict(e, 0.9); s.usePower('strike', p[0], p[1], e.dir); }
    else if (r < 0.8) s.usePower('stasis', e.x, e.z);
    else s.usePower('surge');
  }
}
