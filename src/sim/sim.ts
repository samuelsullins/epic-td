import { hexDist, hexX, hexZ, neighbor, SQ3 } from '../core/hex';
import { RNG, clamp } from '../core/math';
import { BoardMap, buildMap, Cell, cellX, cellZ, GH, GW, idx, inB, Mission, PowerId } from './maps';
import { ENEMIES, EnemyDef, EnemyId } from './enemies';
import { levelOf, TowerId, TowerLevel, TOWERS } from './towers';
import type { ResearchState } from './research';

export const DT = 1 / 60;
const ORBIT_R = 7.5, BOARD_CX = 20.5, BOARD_CZ = 10.5;
export type Difficulty = 0 | 1 | 2;
export const DIFFS = [
  { name: 'Normal', hp: 1, credits: 1, desc: 'A fair fight.' },
  { name: 'Veteran', hp: 1.4, credits: 0.95, desc: 'Tougher enemies. You need combos.' },
  { name: 'Nightmare', hp: 1.9, credits: 0.9, desc: 'No mistakes.' },
];
export type DmgType = 'kinetic' | 'blast' | 'cold' | 'shock' | 'fire' | 'rail' | 'beam' | 'void';
/** How much each damage type takes off a shield. Tesla tears them, explosives and rails waste half their punch. */
export const SHIELD_MUL: Partial<Record<DmgType, number>> = { shock: 2.6, cold: 1.4, blast: 0.55, rail: 0.55 };
export type TargetMode = 'first' | 'last' | 'strong' | 'close';

export interface Enemy {
  id: number; type: EnemyId; def: EnemyDef; hp: number; maxHp: number; shield: number; maxShield: number; shieldT: number; shieldDead: boolean;
  alive: boolean; x: number; y: number; z: number; dir: number; age: number;
  prev: number; cell: number; next: number; t: number; off: number; hist: number[]; remain: number;
  sx: number; sz: number; ex: number; ez: number; flyD: number; flyL: number;
  chill: number; chillT: number; freezeT: number; stunT: number; burn: number; burnT: number; melt: number; meltT: number; vuln: number; vulnT: number;
  heldT: number; hx: number; hz: number; pullX: number; pullZ: number; stasis: number;
  shatterCd: number; overloadCd: number; abT: number; phase: number; burrowed: boolean; thrown: number; thermite: number; hit: number; speedNow: number; leaked: boolean; lane: number; bountyMul: number;
}
export interface Tower {
  id: number; type: TowerId; cell: number; c: number; r: number; x: number; z: number; high: boolean; level: number; L: TowerLevel;
  cd: number; aim: number; target: Enemy | null; mode: TargetMode; spent: number; kills: number; dealt: number; off: number;
  spin: number; beams: { e: Enemy; heat: number }[]; firing: number; pulses: number; age: number;
  bDmg: number; bRange: number; bRate: number; bBounty: number; range: number; dmg: number; rate: number;
}
export interface Shot {
  id: number; kind: 'shell' | 'missile' | 'orb' | 'bomblet' | 'bomb'; x: number; y: number; z: number; vx: number; vy: number; vz: number; t: number; dur: number;
  sx: number; sy: number; sz: number; tx: number; ty: number; tz: number; target: Enemy | null; tower: Tower | null; dmg: number; splash: number; pierce: number; big: boolean; dead: boolean; L: TowerLevel | null;
}
export interface Well { id: number; x: number; z: number; r: number; t: number; dur: number; tower: Tower; L: TowerLevel; tick: number; }
export interface Fire { id: number; x: number; z: number; r: number; t: number; dur: number; dps: number; tower: Tower | null; tick: number; }
export interface Bubble { id: number; x: number; z: number; r: number; t: number; dur: number; }

/** Everything visual or audible is driven from this stream; the sim never touches rendering. */
export type Ev =
  | { k: 'shot'; tower: Tower; e?: Enemy; x: number; y: number; z: number; crit?: boolean }
  | { k: 'chain'; tower: Tower; pts: number[]; big: boolean }
  | { k: 'rail'; tower: Tower; x: number; z: number; crit: boolean }
  | { k: 'pulse'; tower: Tower; freeze: boolean }
  | { k: 'dmg'; e: Enemy; n: number; type: DmgType; crit: boolean; res?: number }
  | { k: 'kill'; e: Enemy; type: DmgType; tower: Tower | null; reward: number }
  | { k: 'blast'; x: number; y: number; z: number; r: number; type: 'shell' | 'missile' | 'bomb' | 'nuke' | 'collapse' | 'thermite' | 'bomblet' }
  | { k: 'combo'; name: 'SHATTER' | 'OVERLOAD' | 'CRUSH'; x: number; y: number; z: number; r: number }
  | { k: 'spawn'; e: Enemy } | { k: 'leak'; e: Enemy; dmg: number } | { k: 'burrow'; e: Enemy; down: boolean } | { k: 'clearGround' } | { k: 'laststand' }
  | { k: 'build'; tower: Tower } | { k: 'upgrade'; tower: Tower } | { k: 'sell'; tower: Tower; refund: number }
  | { k: 'wave'; n: number; boss: EnemyId | null; bonus: number } | { k: 'waveClear'; n: number; reward: number }
  | { k: 'stomp'; e: Enemy; r: number } | { k: 'lay'; e: Enemy } | { k: 'heal'; e: Enemy; r: number } | { k: 'ward'; e: Enemy; r: number } | { k: 'phase'; e: Enemy; n: number }
  | { k: 'well'; w: Well } | { k: 'wellEnd'; w: Well } | { k: 'rift'; x: number; y: number; z: number; tx: number; ty: number; tz: number }
  | { k: 'sky'; x: number; y: number; z: number; tower: Tower } | { k: 'shieldBreak'; e: Enemy }
  | { k: 'power'; id: PowerId; x: number; z: number; dir: number } | { k: 'powerEnd'; id: PowerId } | { k: 'end'; win: boolean };

export const POWERS: Record<PowerId, { name: string; key: string; cost: number; desc: string; cd: number }> = {
  lance: { name: 'Orbital Lance', key: 'Q', cost: 45, cd: 10, desc: 'Satellite beam that follows your cursor for 5 seconds.' },
  stasis: { name: 'Stasis Field', key: 'E', cost: 35, cd: 10, desc: 'Bubble that slows everything inside to a crawl for 6 seconds.' },
  strike: { name: 'Bombing Run', key: 'R', cost: 45, cd: 12, desc: 'Drag to aim. A line of heavy bombs that hits everything.' },
  surge: { name: 'Power Surge', key: 'F', cost: 55, cd: 20, desc: 'Every tower fires twice as fast for 8 seconds.' },
};
export const POWER_ORDER: PowerId[] = ['lance', 'stasis', 'strike', 'surge'];

interface Group { type: EnemyId; count: number; gap: number; delay: number; lane: number; }
const CODES: Record<string, EnemyId> = { sk: 'skitter', dr: 'drone', ca: 'carapace', ru: 'runner', wa: 'warden', wi: 'wisp', br: 'brood', me: 'mender', bu: 'burrower', ma: 'manta', ae: 'aegis', ti: 'titan', BM: 'broodmother', LV: 'leviathan', CO: 'colossus', QU: 'queen' };
export function parseWave(s: string): Group[] {
  return s.split(',').map(p => { const m = p.trim().match(/^([a-zA-Z]{2})(\d+)\/([\d.]+)(?:\+([\d.]+))?(?::(\d))?$/); if (!m) throw new Error('bad wave: ' + p); return { type: CODES[m[1]], count: +m[2], gap: +m[3], delay: +(m[4] ?? 0), lane: +(m[5] ?? 0) }; });
}
export interface SimOpts { diff?: Difficulty; endless?: boolean; research?: ResearchState; seed?: number; }

const REACH = 1.732;
export class Sim {
  map: BoardMap; mission: Mission; diff: Difficulty; endless: boolean; rs: ResearchState; rng: RNG;
  time = 0; tick = 0; credits: number; core: number; coreMax: number; energy = 60; score = 0; kills = 0; leaks = 0; earned = 0;
  wave = 0; waveTimer = -1; spawning: { g: Group; left: number; t: number; wave: number }[] = []; liveWaves = new Map<number, number>();
  enemies: Enemy[] = []; towers: Tower[] = []; shots: Shot[] = []; wells: Well[] = []; fires: Fire[] = []; bubbles: Bubble[] = [];
  towerAt: (Tower | null)[] = new Array(GW * GH).fill(null);
  dist = new Float32Array(GW * GH); flow = new Int16Array(GW * GH);
  events: Ev[] = []; over: 0 | 1 | -1 = 0; nid = 1; mute = false;
  powerCd: Record<PowerId, number> = { lance: 0, stasis: 0, strike: 0, surge: 0 };
  lance: { x: number; z: number; tx: number; tz: number; t: number } | null = null; surgeT = 0; strike: { x: number; z: number; dir: number; i: number; t: number } | null = null;
  coreX: number; coreZ: number; coreI: number; lastCall = 0;

  constructor(m: Mission, o: SimOpts) {
    this.mission = m; this.map = buildMap(m); this.diff = o.diff ?? 0; this.endless = !!o.endless; this.rs = o.research ?? {}; this.rng = new RNG(o.seed ?? m.seed * 7 + 1);
    this.credits = Math.round(m.credits * DIFFS[this.diff].credits) + this.R('credits') * 60;
    this.coreMax = this.core = 20 + this.R('plating') * 3;
    this.coreI = idx(m.core[0], m.core[1]); this.coreX = cellX(this.coreI); this.coreZ = cellZ(this.coreI);
    this.computeFlow(null);
  }
  R(id: string) { return this.rs[id] ?? 0; }
  emit(e: Ev) { if (!this.mute) this.events.push(e); }

  // ---------- pathing ----------
  walkable(i: number) { const k = this.map.cells[i]; return i === this.coreI || k === Cell.PATH || (k === Cell.OPEN && !this.towerAt[i] && !this.rubble.has(i)); }
  /** Open ground freed while ground enemies are out stays blocked until they are gone, so a maze cannot be flipped back and forth. */
  rubble = new Set<number>();
  private get groundWar() { return this.spawning.length > 0 || this.enemies.some(e => e.alive && !e.def.air); }
  /** Dijkstra from the core. With `block`, tests a hypothetical tower and returns false if it would seal anyone in. */
  computeFlow(block: number | null): boolean {
    const n = GW * GH, dist = new Float32Array(n).fill(1e9), flow = new Int16Array(n).fill(-1), q: number[] = [this.coreI]; dist[this.coreI] = 0;
    for (let h = 0; h < q.length; h++) {
      const i = q[h], c = i % GW, r = (i / GW) | 0;
      for (let d = 0; d < 6; d++) { const [a, b] = neighbor(c, r, d); if (!inB(a, b)) continue; const j = idx(a, b); if (j === block || dist[j] < 1e9 || !this.walkable(j)) continue; dist[j] = dist[i] + 1; q.push(j); }
    }
    for (let i = 0; i < n; i++) {
      if (dist[i] >= 1e9 || i === this.coreI) continue; const c = i % GW, r = (i / GW) | 0; let best = 1e9;
      // prefer the neighbour that also sits closest to the straight line toward the core, so open fields do not zigzag
      for (let d = 0; d < 6; d++) { const [a, b] = neighbor(c, r, d); if (!inB(a, b)) continue; const j = idx(a, b); if (dist[j] !== dist[i] - 1) continue; const s = Math.hypot(cellX(j) - this.coreX, cellZ(j) - this.coreZ); if (s < best) { best = s; flow[i] = j; } }
    }
    if (block !== null) {
      for (const s of this.map.spawns) if (dist[idx(s[0], s[1])] >= 1e9) return false;
      for (const e of this.enemies) if (e.alive && !e.def.air && (dist[e.next] >= 1e9)) return false;
      return true;
    }
    this.dist = dist; this.flow = flow; return true;
  }
  routeFrom(i: number, block: number | null = null): number[] {
    const save = [this.dist, this.flow] as const; if (block !== null) { const t = this.towerAt[block]; this.towerAt[block] = {} as Tower; this.computeFlow(null); this.towerAt[block] = t; }
    const out = [i]; let c = i, g = 0; while (c !== this.coreI && this.flow[c] >= 0 && g++ < 400) { c = this.flow[c]; out.push(c); }
    this.dist = save[0]; this.flow = save[1]; return out;
  }

  // ---------- building ----------
  canBuild(i: number): '' | 'blocked' | 'occupied' | 'path' | 'seal' | 'enemy' {
    const k = this.map.cells[i]; if (this.towerAt[i]) return 'occupied';
    if (k === Cell.PATH) return 'path';
    if (k !== Cell.BUILD && k !== Cell.HIGH && k !== Cell.OPEN) return 'blocked';
    if (k === Cell.OPEN) { for (const e of this.enemies) if (e.alive && !e.def.air && (e.cell === i || e.next === i)) return 'enemy'; if (!this.computeFlow(i)) return 'seal'; }
    return '';
  }
  upCost(t: Tower, level: number) { return Math.round(levelOf(t.type, level).cost * (1 - this.R('assembly') * 0.04)); }
  options(t: Tower): number[] { return t.level < 2 ? [t.level + 1] : t.level === 2 ? [3, 4] : []; }
  sellValue(t: Tower) { return Math.round(t.spent * (this.wave === 0 || this.R('scrap') ? 1 : 0.75)); }
  build(type: TowerId, i: number): Tower | null {
    const L = levelOf(type, 0); if (this.credits < L.cost || this.canBuild(i) || this.over) return null;
    this.credits -= L.cost;
    const t: Tower = { id: this.nid++, type, cell: i, c: i % GW, r: (i / GW) | 0, x: cellX(i), z: cellZ(i), high: this.map.cells[i] === Cell.HIGH, level: 0, L, cd: 0.5, aim: Math.atan2(this.coreX - cellX(i), this.coreZ - cellZ(i)) + Math.PI, target: null, mode: 'first', spent: L.cost, kills: 0, dealt: 0, off: 0.5, spin: 0, beams: [], firing: 0, pulses: 0, age: 0, bDmg: 0, bRange: 0, bRate: 0, bBounty: 0, range: 0, dmg: 0, rate: 0 };
    this.towers.push(t); this.towerAt[i] = t; this.rubble.delete(i); this.stat.types.add(type); this.stat.peak = Math.max(this.stat.peak, this.towers.length); if (this.R('prefab') && (type === 'vulcan' || type === 'mortar' || type === 'cryo')) { t.level = 1; t.L = levelOf(type, 1); } if (this.map.cells[i] === Cell.OPEN) this.computeFlow(null); this.recalc(); this.emit({ k: 'build', tower: t }); return t;
  }
  upgrade(t: Tower, level: number): boolean {
    if (!this.options(t).includes(level) || this.over) return false; const c = this.upCost(t, level); if (this.credits < c) return false;
    this.credits -= c; t.spent += c; t.level = level; t.L = levelOf(t.type, level); t.off = Math.max(t.off, 0.45); t.beams = []; t.spin = 0; this.recalc(); this.emit({ k: 'upgrade', tower: t }); return true;
  }
  sell(t: Tower) { if (this.towerAt[t.cell] !== t || this.over) return; const v = this.sellValue(t); this.credits += v; this.towerAt[t.cell] = null; this.towers.splice(this.towers.indexOf(t), 1); if (this.map.cells[t.cell] === Cell.OPEN && this.groundWar) this.rubble.add(t.cell); if (this.map.cells[t.cell] === Cell.OPEN) this.computeFlow(null); this.recalc(); this.emit({ k: 'sell', tower: t, refund: v }); }
  dmgResearch(id: TowerId) {
    switch (id) { case 'vulcan': case 'rail': return this.R('ballistics') * 0.08; case 'mortar': case 'hydra': return this.R('ordnance') * 0.06; case 'inferno': case 'helios': return this.R('thermal') * 0.08; case 'tesla': return this.R('arc') * 0.08; default: return 0; }
  }
  recalc() {
    for (const t of this.towers) { t.bDmg = t.bRange = t.bRate = t.bBounty = 0; }
    for (const n of this.towers) if (n.type === 'nexus') for (const t of this.towers) if (t !== n && t.type !== 'nexus' && hexDist(n.c, n.r, t.c, t.r) === 1) {
      t.bDmg = Math.max(t.bDmg, n.L.buffDmg ?? 0); t.bRange = Math.max(t.bRange, n.L.buffRange ?? 0); t.bRate = Math.max(t.bRate, n.L.buffRate ?? 0); t.bBounty = Math.max(t.bBounty, n.L.bounty ?? 0);
    }
    for (const t of this.towers) { t.range = this.rangeOf(t.type, t.L, t.high, t.bRange); t.dmg = t.L.dmg * (1 + t.bDmg) * (1 + this.dmgResearch(t.type)); t.rate = t.L.rate * (1 + t.bRate); }
  }
  rangeOf(id: TowerId, L: TowerLevel, high: boolean, buff = 0) { return id === 'nexus' ? L.range : L.range * (1 + this.R('optics') * 0.03) * (high ? 1.2 : 1) * (1 + buff); }

  // ---------- waves ----------
  leaked: Partial<Record<EnemyId, number>> = {}; stood = false;
  /** what the mission challenges look at */
  stat = { types: new Set<TowerId>(), peak: 0, powers: 0, shatters: 0, route: 0, early: 0, bossAt: 0, bossFor: 1e9 };
  get totalWaves() { return this.endless ? Infinity : this.mission.waves.length; }
  waveGroups(n: number): Group[] {
    if (n <= this.mission.waves.length && !(this.endless && n > this.mission.waves.length)) return parseWave(this.mission.waves[n - 1]);
    const r = new RNG(n * 977 + this.mission.seed), lanes = this.map.spawns.length, out: Group[] = [];
    let budget = 60 + n * 11; const pool: [EnemyId, number, number][] = [['skitter', 0.7, 0.08], ['drone', 1.4, 0.25], ['runner', 1.7, 0.22], ['wisp', 1.7, 0.3], ['warden', 3.6, 0.45], ['carapace', 3.6, 0.5], ['brood', 3.8, 0.5], ['burrower', 3, 0.45], ['mender', 4.5, 0.9], ['manta', 6, 0.7], ['aegis', 7, 1], ['titan', 20, 1.4]];
    if (n % 5 === 0) { const bosses: EnemyId[] = ['broodmother', 'leviathan', 'colossus', 'queen'], b = bosses[(n / 5) % 4 | 0]; const cnt = 1 + Math.floor((n - this.mission.waves.length) / 20); out.push({ type: b, count: cnt, gap: 6, delay: 2, lane: r.int(0, lanes - 1) }); budget *= 0.7; }
    const kinds = r.int(2, 4); for (let i = 0; i < kinds; i++) { const p = r.pick(pool), b = budget / kinds; out.push({ type: p[0], count: Math.max(1, Math.min(160, Math.round(b / p[1]))), gap: p[2], delay: i * 3, lane: r.int(0, lanes - 1) }); }
    return out;
  }
  hpMul(n: number) {
    const w = Math.min(n, this.mission.waves.length) - 1; let h = this.mission.hp * (1 + this.mission.growth * w) * DIFFS[this.diff].hp;
    if (n > this.mission.waves.length) h *= Math.pow(1.11, n - this.mission.waves.length); return h;
  }
  get canCall() { return !this.over && this.wave < this.totalWaves && this.spawning.length === 0; }
  callBonus() { return this.wave === 0 || this.waveTimer <= 0 ? 0 : Math.ceil(this.waveTimer * (1.2 + this.wave * 0.16)); }
  callWave(): boolean {
    if (!this.canCall) return false; const bonus = this.callBonus(); if (this.wave > 0) { const sp = this.map.spawns[0]; this.stat.route = Math.max(this.stat.route, this.dist[idx(sp[0], sp[1])]); } if (bonus) { this.stat.early++; this.gain(bonus); this.energy = Math.min(100, this.energy + this.waveTimer * 0.5); }
    this.wave++; this.waveTimer = -1; const gs = this.waveGroups(this.wave); let n = 0;
    for (const g of gs) { this.spawning.push({ g, left: g.count, t: g.delay, wave: this.wave }); n += g.count; }
    const boss = gs.map(g => g.type).filter(t => ENEMIES[t].boss).pop() ?? null; this.emit({ k: 'wave', n: this.wave, boss, bonus }); return true;
  }
  gain(n: number) { this.credits += n; this.earned += n; }
  spawn(type: EnemyId, lane: number, from?: Enemy): Enemy {
    const def = ENEMIES[type], mul = this.hpMul(Math.max(1, this.wave)), sp = this.map.spawns[lane % this.map.spawns.length], ci = idx(sp[0], sp[1]);
    const e: Enemy = {
      id: this.nid++, type, def, hp: def.hp * mul, maxHp: def.hp * mul, shield: def.shield * mul, maxShield: def.shield * mul, shieldT: 0, shieldDead: false, alive: true, x: 0, y: 0, z: 0, dir: 0, age: 0,
      prev: -1, cell: ci, next: 0, t: 0, off: def.boss ? 0 : (this.rng.next() - 0.5) * (def.radius > 0.7 ? 0.15 : 0.95), hist: [], remain: 0, sx: cellX(ci), sz: cellZ(ci), ex: this.coreX, ez: this.coreZ, flyD: 0, flyL: 1,
      chill: 0, chillT: 0, freezeT: 0, stunT: 0, burn: 0, burnT: 0, melt: 0, meltT: 0, vuln: 0, vulnT: 0, heldT: 0, hx: 0, hz: 0, pullX: 0, pullZ: 0, stasis: 0, shatterCd: 0, overloadCd: 0,
      abT: 3 + this.rng.next() * 2, phase: 0, burrowed: false, thrown: 0, thermite: 0, hit: 0, speedNow: 0, leaked: false, lane, bountyMul: 1,
    };
    if (from) {
      if (def.air) { e.sx = from.x + (this.rng.next() - 0.5) * 2; e.sz = from.z + (this.rng.next() - 0.5) * 2; }
      else { e.prev = from.prev; e.cell = from.cell; e.next = from.next; e.t = clamp(from.t + (this.rng.next() - 0.5) * 0.7, 0, 0.98); e.hist = from.hist.slice(-12); }
      e.bountyMul = 0.34;
    }
    if (def.air) { const lx = e.ex - e.sx, lz = e.ez - e.sz; e.flyL = Math.max(1, Math.hypot(lx, lz)); if (type === 'leviathan') { const cx = e.ex * 0.55 + BOARD_CX * 0.45, cz = e.ez * 0.4 + BOARD_CZ * 0.6; e.flyL = Math.max(4, Math.hypot(e.sx - cx, e.sz - cz) - ORBIT_R + 3) + ORBIT_R * 6.6 + 14; } }
    else if (!from) { e.next = this.flow[ci] < 0 ? ci : this.flow[ci]; }
    this.place(e); this.enemies.push(e); if (type === 'queen') this.stat.bossAt = this.time; this.emit({ k: 'spawn', e }); return e;
  }

  // ---------- movement ----------
  private bez(e: Enemy, out: { x: number; z: number; dx: number; dz: number; len: number }, t = e.t, prev = e.prev, cell = e.cell, next = e.next) {
    const cx = cellX(cell), cz = cellZ(cell), nx = cellX(next), nz = cellZ(next);
    const bx = (cx + nx) / 2, bz = (cz + nz) / 2; let ax: number, az: number;
    if (prev < 0) { ax = cx - (bx - cx); az = cz - (bz - cz); } else { ax = (cx + cellX(prev)) / 2; az = (cz + cellZ(prev)) / 2; }
    const u = 1 - t; out.x = u * u * ax + 2 * u * t * cx + t * t * bx; out.z = u * u * az + 2 * u * t * cz + t * t * bz;
    out.dx = 2 * u * (cx - ax) + 2 * t * (bx - cx); out.dz = 2 * u * (cz - az) + 2 * t * (bz - cz);
    const l = Math.hypot(out.dx, out.dz) || 1; out.dx /= l; out.dz /= l;
    out.len = (Math.hypot(bx - ax, bz - az) + REACH) / 2;
  }
  private tmp = { x: 0, z: 0, dx: 0, dz: 0, len: 1 };
  /** Leviathan flight: sweep in, circle over the board, then dive on the core. Constant-ish speed along s. */
  private orbit(e: Enemy, s: number): [number, number] {
    const R = ORBIT_R, cx = e.ex * 0.55 + BOARD_CX * 0.45, cz = e.ez * 0.4 + BOARD_CZ * 0.6, d0 = Math.hypot(e.sx - cx, e.sz - cz), L1 = Math.max(4, d0 - R + 3), a0 = Math.atan2(e.sz - cz, e.sx - cx), sg = e.sz < cz ? 1 : -1;
    const u = Math.min(1, s / L1), r = d0 + (R - d0) * u * u * (3 - 2 * u), th = a0 + sg * (L1 / (2 * R) * u * u + Math.max(0, s - L1) / R), k = clamp((s - (e.flyL - 14)) / 14, 0, 1), q = k * k * (3 - 2 * k), x = cx + Math.cos(th) * r, z = cz + Math.sin(th) * r * 0.8;
    return [x + (e.ex - x) * q, z + (e.ez - z) * q];
  }
  place(e: Enemy) {
    const o = this.tmp;
    if (e.type === 'leviathan') {
      const px = e.x, pz = e.z, [x, z] = this.orbit(e, e.flyD); e.x = x + e.pullX; e.z = z + e.pullZ; e.y = e.def.height + Math.sin(e.age * 1.3 + e.id) * 0.25; const dx = e.x - px, dz = e.z - pz;
      if (e.age > 0.05) { if (dx * dx + dz * dz > 1e-7) e.dir = Math.atan2(dx, dz); } else e.dir = Math.atan2(e.ex - e.sx, e.ez - e.sz);
      e.remain = (e.flyL - e.flyD) / REACH;
    } else if (e.def.air) {
      const f = e.flyD / e.flyL, lx = (e.ex - e.sx) / e.flyL, lz = (e.ez - e.sz) / e.flyL, end = Math.min(1, (1 - f) * 4), amp = 1.1 * Math.min(1, f * 5) * end;
      const w = Math.sin(e.flyD * 0.8 + e.id), side = w * amp + e.off * 2.4 * end, px = e.x, pz = e.z;
      e.x = e.sx + lx * e.flyD - lz * side + e.pullX; e.z = e.sz + lz * e.flyD + lx * side + e.pullZ; e.y = e.def.height + Math.sin(e.age * 2 + e.id) * 0.15;
      if (e.age > 0.05) { const dx = e.x - px, dz = e.z - pz; if (dx * dx + dz * dz > 1e-7) e.dir = Math.atan2(dx, dz); } else e.dir = Math.atan2(lx, lz);
      e.remain = (e.flyL - e.flyD) / REACH;
    } else {
      this.bez(e, o); e.x = o.x - o.dz * e.off + e.pullX; e.z = o.z + o.dx * e.off + e.pullZ; e.y = 0; e.dir = Math.atan2(o.dx, o.dz); e.remain = this.dist[e.cell] - e.t;
    }
  }
  advance(e: Enemy, d: number) {
    if (e.def.air) { e.flyD += d; if (e.flyD >= e.flyL - 1.3) this.leak(e); return; }
    let guard = 0; while (d > 0 && guard++ < 6) {
      this.bez(e, this.tmp); const left = (1 - e.t) * this.tmp.len; if (d < left) { e.t += d / this.tmp.len; return; }
      d -= left; e.hist.push(e.cell); if (e.hist.length > 40) e.hist.shift(); e.prev = e.cell; e.cell = e.next; e.t = 0;
      if (e.cell === this.coreI || this.dist[e.cell] <= 0.5) { this.leak(e); return; } e.next = this.flow[e.cell] >= 0 ? this.flow[e.cell] : e.cell;
    }
  }
  predict(e: Enemy, sec: number): [number, number] {
    let d = e.speedNow * sec; if (e.type === 'leviathan') return this.orbit(e, Math.min(e.flyL, e.flyD + d)); if (e.def.air) { const lx = (e.ex - e.sx) / e.flyL, lz = (e.ez - e.sz) / e.flyL; return [e.x + lx * d, e.z + lz * d]; }
    let { t, prev, cell, next } = e, g = 0; const o = this.tmp;
    while (g++ < 12) { this.bez(e, o, t, prev, cell, next); const left = (1 - t) * o.len; if (d < left) { t += d / o.len; break; } d -= left; prev = cell; cell = next; t = 0; if (cell === this.coreI) break; next = this.flow[cell] >= 0 ? this.flow[cell] : cell; }
    this.bez(e, o, t, prev, cell, next); return [o.x - o.dz * e.off, o.z + o.dx * e.off];
  }
  leak(e: Enemy) {
    if (!e.alive) return; e.alive = false; e.leaked = true; const dmg = Math.min(e.def.leak, this.core); this.core -= dmg; this.leaks++; this.emit({ k: 'leak', e, dmg }); this.leaked[e.type] = (this.leaked[e.type] ?? 0) + 1;
    if (this.R('laststand') && !this.stood && this.core > 0 && this.core <= this.coreMax / 2) { this.stood = true; for (const o of this.enemies) if (o.alive) { o.freezeT = Math.max(o.freezeT, 5); o.chill = Math.max(o.chill, 0.4); o.chillT = 8; } this.emit({ k: 'laststand' }); }
    if (this.core <= 0 && !this.over) { this.over = -1; this.emit({ k: 'end', win: false }); }
  }
  /** Every throw on the same enemy goes half as far as the last. Bosses are too heavy to throw. */
  throwBack(e: Enemy, cells: number): boolean {
    cells = e.def.boss ? 0 : Math.floor(cells / 2 ** e.thrown); if (cells < 1) return false; e.thrown++;
    if (e.def.air) { e.flyD = Math.max(0, e.flyD - cells * REACH); return true; }
    const n = Math.min(cells, e.hist.length); if (!n) { e.t = 0; return true; }
    const at = e.hist[e.hist.length - n]; e.hist.length -= n; e.cell = at; e.prev = e.hist.length ? e.hist[e.hist.length - 1] : -1; e.t = 0; e.next = this.flow[at] >= 0 ? this.flow[at] : at; return true;
  }

  // ---------- damage ----------
  hurt(e: Enemy, dmg: number, type: DmgType, pierce: number, src: Tower | null, crit = false): number {
    if (!e.alive || e.burrowed) return 0;
    const res = e.def.res?.[type] ?? 1; dmg *= res;
    if (type === 'blast' && e.heldT > 0) { dmg *= 1.4; if (dmg > 30 && this.rng.next() < 0.35) this.emit({ k: 'combo', name: 'CRUSH', x: e.x, y: e.y + e.def.height, z: e.z, r: 1 }); }
    if (e.vulnT > 0) dmg *= 1 + e.vuln;
    const chilled = e.chillT > 0 || e.freezeT > 0;
    if ((type === 'blast' || type === 'rail') && chilled && e.shatterCd <= 0 && dmg >= 20) {
      e.shatterCd = 1.4; this.stat.shatters++; const s = dmg * (e.freezeT > 0 ? 1 : 0.55) * (1 + this.R('cryogenics') * 0.25); if (!e.def.boss) e.freezeT = 0; this.emit({ k: 'combo', name: 'SHATTER', x: e.x, y: e.y + e.def.height * 0.5, z: e.z, r: 1.7 });
      this.area(e.x, e.z, 1.7, s, 'cold', 0.8, src, this.R('coldsnap') ? o => this.chill(o, 0.4, 2) : null, true); if (!e.alive) return dmg;
    }
    if (type === 'shock' && e.burnT > 0 && e.overloadCd <= 0) {
      e.overloadCd = 1.6; const s = dmg * 0.6 + e.burn * e.burnT * 1.2; e.burnT = 0; this.emit({ k: 'combo', name: 'OVERLOAD', x: e.x, y: e.y + e.def.height * 0.5, z: e.z, r: 1.8 });
      this.area(e.x, e.z, 1.8, s, 'fire', 0.6, src, null, true); if (!e.alive) return dmg;
    }
    e.hit = 1; e.shieldT = 0; let left = dmg;
    if (e.shield > 0) {
      const m = SHIELD_MUL[type] ?? 1, abs = Math.min(e.shield, left * m); e.shield -= abs; left -= abs / m; this.credit(src, abs / m);
      if (e.shield <= 0.01) { e.shield = 0; this.emit({ k: 'shieldBreak', e }); } if (left <= 0.01) { this.emit({ k: 'dmg', e, n: dmg, type, crit }); return dmg; }
    }
    const armor = e.def.armor * (1 - (e.burnT > 0 && e.meltT > 0 ? e.melt : 0)) * (1 - pierce); left *= 1 - armor;
    e.hp -= left; this.credit(src, Math.min(left, left + e.hp)); this.emit({ k: 'dmg', e, n: left, type, crit, res });
    if (e.hp <= 0) this.kill(e, type, src); return left;
  }
  private credit(t: Tower | null, n: number) { if (t) t.dealt += Math.max(0, n); this.score += 0; }
  kill(e: Enemy, type: DmgType, src: Tower | null) {
    if (!e.alive) return; e.alive = false; this.kills++; if (src) src.kills++;
    const reward = Math.max(e.bountyMul < 1 ? (this.rng.next() < 0.5 ? 1 : 0) : 1, Math.round(e.def.bounty * e.bountyMul * (1 + this.R('salvage') * 0.04) * (1 + (src?.bBounty ?? 0)) * (this.endless && this.wave > this.mission.waves.length ? 0.6 : 1)));
    this.gain(reward); this.score += Math.round(e.def.bounty * 10 * (1 + this.wave * 0.1)); this.energy = Math.min(100, this.energy + e.def.energy * (e.bountyMul < 1 ? 0.4 : 1));
    if (this.lance && this.R('siphon') && (e.x - this.lance.x) ** 2 + (e.z - this.lance.z) ** 2 < 5) this.energy = Math.min(100, this.energy + 2);
    if (e.type === 'queen') this.stat.bossFor = this.time - this.stat.bossAt;
    this.emit({ k: 'kill', e, type, tower: src, reward });
    if (e.thermite > 0 && e.burnT > 0) { this.emit({ k: 'blast', x: e.x, y: e.y + 0.3, z: e.z, r: 1.7, type: 'thermite' }); this.area(e.x, e.z, 1.7, Math.min(e.maxHp * 0.25, e.thermite * 1.6), 'fire', 0.7, src, null, true); }
    if (e.type === 'brood') for (let i = 0; i < 6; i++) this.spawn('skitter', e.lane, e);
  }
  area(x: number, z: number, r: number, dmg: number, type: DmgType, pierce: number, src: Tower | null, fn?: ((e: Enemy) => void) | null, flat = false, airToo = true) {
    for (let i = 0, n = this.enemies.length; i < n; i++) {
      const e = this.enemies[i]; if (!e.alive || e.burrowed || (!airToo && e.def.air)) continue; const d = Math.hypot(e.x - x, e.z - z) - e.def.radius; if (d > r) continue;
      const f = flat ? 1 : 1 - 0.5 * clamp(d / r); this.hurt(e, dmg * f, type, pierce, src); if (fn && e.alive) fn(e);
    }
  }
  chill(e: Enemy, amt: number, dur: number) { if (e.def.boss) amt *= 0.5; if (amt >= e.chill || e.chillT <= 0) e.chill = amt; e.chillT = Math.max(e.chillT, dur * (1 + this.R('cryogenics') * 0.2)); }
  ignite(e: Enemy, dps: number, dur: number, melt: number, src: Tower | null) {
    if (dps >= e.burn || e.burnT <= 0) { e.burn = dps; e.burnSrc = src; } if (melt >= e.melt || e.meltT <= 0) { e.melt = melt; e.meltT = dur; } e.burnT = Math.max(e.burnT, dur);
  }

  // ---------- targeting ----------
  inRange(t: Tower, e: Enemy, r = t.range) { const d = TOWERS[t.type]; if (!e.alive || e.burrowed || (e.def.air ? !d.air : !d.ground)) return false; const dx = e.x - t.x, dz = e.z - t.z, q = dx * dx + dz * dz, R = r + e.def.radius * 0.5; return q <= R * R && (!d.minRange || q >= d.minRange * d.minRange); }
  pick(t: Tower, mode = t.mode, skip?: (e: Enemy) => boolean): Enemy | null {
    let best: Enemy | null = null, bs = -1e12; for (const e of this.enemies) { if (!this.inRange(t, e) || (skip && skip(e))) continue; let s: number; switch (mode) { case 'first': s = -e.remain; break; case 'last': s = e.remain; break; case 'strong': s = e.hp + e.shield - e.remain * 0.01; break; default: s = -((e.x - t.x) ** 2 + (e.z - t.z) ** 2); } if (s > bs) { bs = s; best = e; } } return best;
  }

  // ---------- main step ----------
  step() {
    if (this.over === -1) { this.time += DT; return; }
    this.time += DT; this.tick++;
    this.energy = Math.min(100, this.energy + DT * 1.0 * (1 + this.R('capacitors') * 0.15) * (this.wave ? 1 : 0)); for (const k in this.powerCd) this.powerCd[k as PowerId] = Math.max(0, this.powerCd[k as PowerId] - DT);
    // spawns
    for (let i = this.spawning.length - 1; i >= 0; i--) { const s = this.spawning[i]; s.t -= DT; while (s.t <= 0 && s.left > 0) { this.spawn(s.g.type, s.g.lane); s.left--; s.t += s.g.gap; } if (s.left <= 0) this.spawning.splice(i, 1); }
    if (this.wave > 0 && this.spawning.length === 0 && this.wave < this.totalWaves) {
      if (this.waveTimer < 0) this.waveTimer = 24; else { const quiet = this.enemies.length === 0; this.waveTimer -= DT * (quiet ? 1.6 : 1); if (this.waveTimer <= 0) { this.waveTimer = 0; this.callWave(); } }
    }
    // enemies
    for (const b of this.bubbles) b.t += DT; this.bubbles = this.bubbles.filter(b => b.t < b.dur);
    for (let i = 0; i < this.enemies.length; i++) { const e = this.enemies[i]; if (e.alive) this.stepEnemy(e); }
    this.stepWells(); this.stepFires(); this.stepPowers();
    const surge = this.surgeT > 0 ? 2 : 1; if (this.surgeT > 0) { this.surgeT -= DT; if (this.surgeT <= 0) this.emit({ k: 'powerEnd', id: 'surge' }); }
    for (const t of this.towers) this.stepTower(t, DT * surge);
    for (const s of this.shots) this.stepShot(s); this.shots = this.shots.filter(s => !s.dead);
    if (this.enemies.some(e => !e.alive)) this.enemies = this.enemies.filter(e => e.alive);
    if (this.rubble.size && !this.groundWar) { this.rubble.clear(); this.computeFlow(null); this.emit({ k: 'clearGround' }); }
    // wave clear bookkeeping
    if (!this.over && this.wave > this.lastCall && this.spawning.length === 0 && this.enemies.length === 0) {
      this.lastCall = this.wave; let reward = 40 + this.wave * 12; for (const t of this.towers) reward += t.L.income ?? 0; this.gain(reward); this.emit({ k: 'waveClear', n: this.wave, reward });
      if (this.wave >= this.totalWaves) { this.over = 1; this.score += this.core * 250; this.emit({ k: 'end', win: true }); }
    }
  }
  private stepEnemy(e: Enemy) {
    e.age += DT; e.shieldT += DT; e.shatterCd -= DT; e.overloadCd -= DT; e.hit = Math.max(0, e.hit - DT * 6);
    if (e.chillT > 0) e.chillT -= DT; if (e.freezeT > 0) e.freezeT -= DT; if (e.stunT > 0) e.stunT -= DT; if (e.vulnT > 0) e.vulnT -= DT; if (e.heldT > 0) e.heldT -= DT;
    if (e.meltT > 0) e.meltT -= DT; if (e.burnT > 0) { e.burnT -= DT; if (this.tick % 15 === e.id % 15) { const s = e.burnSrc ?? null, h = e.hit; e.shieldT -= 0; this.hurt(e, e.burn * 0.25, 'fire', 0.6, s); e.hit = Math.max(h, 0.25); if (!e.alive) return; } }
    if (e.maxShield > 0 && !e.shieldDead && e.shieldT > 3.5 && e.shield < e.maxShield && e.def.shield) e.shield = Math.min(e.maxShield, e.shield + e.maxShield * 0.25 * DT);
    let sp = e.def.speed * (1 - (e.chillT > 0 ? e.chill : 0));
    e.stasis = 0; for (const b of this.bubbles) if ((e.x - b.x) ** 2 + (e.z - b.z) ** 2 < b.r * b.r) e.stasis = 1; if (e.stasis) sp *= e.def.boss ? 0.4 : 0.12;
    if (e.freezeT > 0) sp *= e.def.boss ? 0.45 : 0; if (e.stunT > 0) sp *= e.def.boss ? 0.6 : 0; if (e.heldT > 0) sp *= e.def.boss ? 0.5 : 0.06; if (e.burrowed) sp = e.def.speed * 1.25;
    if (e.type === 'runner' && e.hp < e.maxHp * 0.6) sp *= 1.2;
    const pk = 1 - Math.exp(-(e.heldT > 0 ? 5 : 3) * DT); let wx = 0, wz = 0; if (e.heldT > 0 && !e.def.boss) { const bx = e.x - e.pullX, bz = e.z - e.pullZ; wx = (e.hx - bx) * 0.82; wz = (e.hz - bz) * 0.82; } e.pullX += (wx - e.pullX) * pk; e.pullZ += (wz - e.pullZ) * pk;
    e.speedNow = sp; this.advance(e, sp * DT); if (!e.alive) return; this.place(e);
    this.ability(e);
  }
  private ability(e: Enemy) {
    const off = e.freezeT > 0 || e.stunT > 0; if (off) return; e.abT -= DT * (e.stasis ? 0.2 : 1);
    switch (e.type) {
      case 'mender': if (e.abT <= 0) { e.abT = 1.6; this.emit({ k: 'heal', e, r: 2.7 }); for (const o of this.enemies) if (o.alive && o !== e && (o.x - e.x) ** 2 + (o.z - e.z) ** 2 < 7.3) o.hp = Math.min(o.maxHp, o.hp + Math.min(o.maxHp * (o.def.boss ? 0.004 : 0.09), 70 * this.hpMul(this.wave))); } break;
      case 'aegis': if (e.abT <= 0) { e.abT = 5; this.emit({ k: 'ward', e, r: 3 }); for (const o of this.enemies) if (o.alive && o !== e && !o.shieldDead && (o.x - e.x) ** 2 + (o.z - e.z) ** 2 < 9) { const s = Math.min(o.maxHp * 0.35, 140 * this.hpMul(this.wave)); o.shield = Math.max(o.shield, s); o.maxShield = Math.max(o.maxShield, s); } } break;
      case 'burrower': if (e.abT <= 0) { e.burrowed = !e.burrowed; e.abT = e.burrowed ? 1.5 : 4.5; this.emit({ k: 'burrow', e, down: e.burrowed }); } break;
      case 'broodmother': if (e.abT <= 0) { e.abT = 4.2; this.emit({ k: 'lay', e }); for (let i = 0; i < 5; i++) this.spawn('skitter', e.lane, e); } break;
      case 'leviathan': if (e.abT <= 0) { e.abT = 6; this.emit({ k: 'lay', e }); for (let i = 0; i < 3; i++) this.spawn('wisp', e.lane, e); } break;
      case 'colossus': if (e.abT <= 0) { e.abT = 7; this.stomp(e, 3.6, 3); } break;
      case 'queen': {
        const f = e.hp / e.maxHp, ph = f < 0.33 ? 2 : f < 0.66 ? 1 : 0; if (ph > e.phase) { e.phase = ph; e.shield = e.maxShield * 1.5; e.maxShield = e.shield; this.emit({ k: 'phase', e, n: ph }); this.stomp(e, 7, 3.5); for (let i = 0; i < 4 + ph * 3; i++) this.spawn(i % 3 ? 'drone' : 'warden', e.lane, e); }
        if (e.abT <= 0) { e.abT = 5 - ph; if (this.rng.next() < 0.5) this.stomp(e, 4, 2.5); else { this.emit({ k: 'lay', e }); for (let i = 0; i < 7; i++) this.spawn(ph && i < 2 ? 'wisp' : 'skitter', e.lane, e); } } break;
      }
    }
  }
  private stomp(e: Enemy, r: number, dur: number) { this.emit({ k: 'stomp', e, r }); for (const t of this.towers) if ((t.x - e.x) ** 2 + (t.z - e.z) ** 2 < r * r) { t.off = Math.max(t.off, dur); t.beams = []; } }

  private stepTower(t: Tower, dt: number) {
    t.age += DT; t.firing = Math.max(0, t.firing - DT); if (t.off > 0) { t.off -= DT; return; } if (t.type === 'nexus') return;
    const L = t.L; t.cd -= dt;
    switch (t.type) {
      case 'cryo': {
        if (t.cd > 0) return; let any = false; for (const e of this.enemies) if (this.inRange(t, e)) { any = true; break; } if (!any) { t.cd = 0.05; return; }
        t.cd = 1 / t.rate; t.pulses++; const fr = !!L.freeze && t.pulses % 5 === 0; t.firing = 0.4; this.emit({ k: 'pulse', tower: t, freeze: fr });
        for (let i = 0, n = this.enemies.length; i < n; i++) { const e = this.enemies[i]; if (!this.inRange(t, e)) continue; this.hurt(e, t.dmg, 'cold', 1, t); if (!e.alive) continue; this.chill(e, L.slow!, 1.8); if (fr) e.freezeT = Math.max(e.freezeT, L.freeze! * (e.def.boss ? 0.4 : 1)); if (L.vuln) { e.vuln = L.vuln; e.vulnT = 1.8; } } return;
      }
      case 'helios': return this.stepBeams(t, dt);
      case 'inferno': {
        if (!t.target || !this.inRange(t, t.target)) t.target = this.pick(t); const e = t.target; if (!e) return; t.aim = Math.atan2(e.x - t.x, e.z - t.z); t.firing = 0.12; if (t.cd > 0) return; t.cd += 0.1; if (t.cd < 0) t.cd = 0;
        for (let i = 0, n = this.enemies.length; i < n; i++) { const o = this.enemies[i]; if (!this.inRange(t, o, t.range + 0.4)) continue; let a = Math.atan2(o.x - t.x, o.z - t.z) - t.aim; a = Math.atan2(Math.sin(a), Math.cos(a)); const d = Math.hypot(o.x - t.x, o.z - t.z); if (Math.abs(a) > 0.36 + o.def.radius / Math.max(0.6, d) * 0.7) continue; this.ignite(o, L.burn! * (1 + t.bDmg), 3, L.melt!, t); if (L.splash) o.thermite = t.dmg; this.hurt(o, t.dmg * 0.1, 'fire', L.pierce!, t); }
        if (L.count && this.tick % 30 < 6 && this.fires.filter(f => f.tower === t).length < 5) { const d = t.range * (0.55 + this.rng.next() * 0.4); this.fires.push({ id: this.nid++, x: t.x + Math.sin(t.aim) * d, z: t.z + Math.cos(t.aim) * d, r: 0.95, t: 0, dur: 3.2, dps: t.dmg * 0.35, tower: t, tick: 0 }); } return;
      }
      case 'vulcan': {
        if (!t.target || !this.inRange(t, t.target)) t.target = this.pick(t); const e = t.target; t.spin = clamp(t.spin + (e ? DT / 2.5 : -DT / 1.5)); if (!e) { t.cd = Math.max(0, t.cd); return; } t.aim = Math.atan2(e.x - t.x, e.z - t.z); t.firing = 0.15;
        let g = 0; while (t.cd <= 0 && g++ < 4) { t.cd += 1 / (t.rate * (L.spin ? 1 + (L.spin - 1) * t.spin : 1)); this.emit({ k: 'shot', tower: t, e, x: e.x, y: e.y + e.def.height * (e.def.air ? 0 : 0.5), z: e.z }); if (L.hits) this.line(t, e, t.range * 1.05, 0.3, t.dmg, 'kinetic', 1, L.hits, false); else this.hurt(e, t.dmg, 'kinetic', L.pierce ?? 0, t); if (!e.alive) { t.target = null; break; } } return;
      }
    }
    if (t.cd > 0) return;
    const mode: TargetMode = L.name === 'Sledgehammer' ? 'strong' : t.mode, e = this.pick(t, mode); t.target = e; if (!e) { t.cd = 0.05; return; } t.cd = 1 / t.rate; t.aim = Math.atan2(e.x - t.x, e.z - t.z); t.firing = 0.3; const y0 = t.high ? 2.4 : 1.6;
    switch (t.type) {
      case 'mortar': {
        const dur = L.burn ? 1.7 : 1.05, [px, pz] = this.predict(e, dur); this.emit({ k: 'shot', tower: t, e, x: px, y: 0, z: pz });
        this.shot({ kind: 'shell', x: t.x, y: y0, z: t.z, tx: px, ty: 0.1, tz: pz, dur, dmg: t.dmg, splash: L.splash! * (1 + this.R('ordnance') * 0.08), pierce: L.pierce!, tower: t, L, big: !!L.burn }); break;
      }
      case 'tesla': {
        const pts = [t.x, y0 + 0.5, t.z], hit = new Set<Enemy>(); let cur: Enemy | null = e, d = t.dmg, n = L.chains! + this.R('arc');
        while (cur && n-- > 0) { hit.add(cur); pts.push(cur.x, cur.y + cur.def.height * (cur.def.air ? 0 : 0.5), cur.z); if (L.stun) { cur.stunT = Math.max(cur.stunT, L.stun * (cur.def.boss ? 0.35 : 1)); if (cur.maxShield) { cur.shield = 0; cur.shieldDead = true; } } const from: Enemy = cur; this.hurt(cur, d, 'shock', L.pierce!, t); d *= 0.86; let bd = 2.6 * 2.6; cur = null; for (const o of this.enemies) if (o.alive && !o.burrowed && !hit.has(o)) { const q = (o.x - from.x) ** 2 + (o.z - from.z) ** 2; if (q < bd) { bd = q; cur = o; } } }
        this.emit({ k: 'chain', tower: t, pts, big: !!L.stun }); if (L.chains! >= 12) { t.pulses++; if (t.pulses % 3 === 0) { const s = this.pick(t, 'strong'); if (s) { this.emit({ k: 'sky', x: s.x, y: s.y, z: s.z, tower: t }); this.area(s.x, s.z, 1.5, t.dmg * 2.2, 'shock', 0.6, t); } } } break;
      }
      case 'hydra': {
        const n = L.count!, targets: Enemy[] = []; if (L.name === 'Sledgehammer') { targets.push(e); } else { const all = this.enemies.filter(o => this.inRange(t, o)).sort((a, b) => a.remain - b.remain); if (t.mode === 'strong') all.sort((a, b) => b.hp - a.hp); targets.push(...all.slice(0, n)); }
        this.emit({ k: 'shot', tower: t, e, x: e.x, y: e.y, z: e.z });
        for (let i = 0; i < n; i++) { const a = t.aim + (i - (n - 1) / 2) * (2.2 / n) + (this.rng.next() - 0.5) * 0.4, o = targets[i % targets.length]; const s = this.shot({ kind: 'missile', x: t.x + Math.cos(t.aim) * 0.25 * (i % 2 ? 1 : -1), y: y0, z: t.z - Math.sin(t.aim) * 0.25 * (i % 2 ? 1 : -1), tx: o.x, ty: o.y, tz: o.z, dur: 6, dmg: t.dmg, splash: L.splash! * (1 + this.R('ordnance') * 0.08), pierce: L.pierce!, tower: t, L, big: L.count! <= 2 }); s.target = o; s.t = -i * (n > 8 ? 0.04 : 0.09); s.vx = Math.sin(a) * 2.4; s.vz = Math.cos(a) * 2.4; s.vy = 5.5 + this.rng.next() * 1.5; } break;
      }
      case 'rail': {
        const crit = !!L.crit && this.rng.next() < L.crit, len = t.range * 1.12; this.emit({ k: 'rail', tower: t, x: t.x + Math.sin(t.aim) * len, z: t.z + Math.cos(t.aim) * len, crit }); this.line(t, e, len, 0.42, t.dmg * (crit ? 3 : 1), 'rail', 1, 99, crit); break;
      }
      case 'singularity': {
        const [px, pz] = this.predict(e, 0.8); this.emit({ k: 'shot', tower: t, e, x: px, y: 0.6, z: pz }); this.shot({ kind: 'orb', x: t.x, y: y0 + 0.6, z: t.z, tx: px, ty: 0.9, tz: pz, dur: 0.8, dmg: t.dmg, splash: 0, pierce: 1, tower: t, L, big: false }); break;
      }
    }
  }
  private line(t: Tower, e: Enemy, len: number, w: number, dmg: number, type: DmgType, pierce: number, max: number, crit: boolean) {
    const dx = Math.sin(t.aim), dz = Math.cos(t.aim), hits: [number, Enemy][] = []; for (const o of this.enemies) { if (!o.alive || o.burrowed) continue; const ox = o.x - t.x, oz = o.z - t.z, a = ox * dx + oz * dz; if (a < 0 || a > len + o.def.radius) continue; if (Math.abs(ox * dz - oz * dx) < w + o.def.radius) hits.push([a, o]); }
    hits.sort((a, b) => a[0] - b[0]); const ex = t.L.execute; for (let i = 0; i < Math.min(max, hits.length); i++) { const o = hits[i][1], c = ex && o.hp < o.maxHp * 0.5; this.hurt(o, dmg * (c ? ex! : 1), type, pierce, t, crit || !!c); }
  }
  private stepBeams(t: Tower, dt: number) {
    const L = t.L, n = L.beams!; t.beams = t.beams.filter(b => this.inRange(t, b.e, t.range * 1.08));
    while (t.beams.length < n) { const e = this.pick(t, t.mode, o => t.beams.some(b => b.e === o)); if (!e) break; t.beams.push({ e, heat: 0 }); }
    if (!t.beams.length) { t.cd = Math.max(0, t.cd); return; } t.aim = Math.atan2(t.beams[0].e.x - t.x, t.beams[0].e.z - t.z); t.firing = 0.12; for (const b of t.beams) b.heat = Math.min(1, b.heat + dt / (L.ramp! > 4 ? 5 : 3));
    if (t.cd <= 0) { t.cd = 0.1; for (const b of t.beams) { const m = 1 + (L.ramp! - 1) * b.heat; this.ignite(b.e, L.burn!, 1.5, 0.1, t); this.hurt(b.e, t.dmg * m * 0.1, 'beam', L.pierce!, t); } }
  }

  // ---------- projectiles, wells, fires ----------
  shot(o: Partial<Shot> & Pick<Shot, 'kind' | 'x' | 'y' | 'z' | 'tx' | 'ty' | 'tz' | 'dur' | 'dmg' | 'splash' | 'pierce'>): Shot { const s: Shot = { id: this.nid++, vx: 0, vy: 0, vz: 0, t: 0, sx: o.x, sy: o.y, sz: o.z, target: null, tower: null, big: false, dead: false, L: null, ...o }; this.shots.push(s); return s; }
  private stepShot(s: Shot) {
    s.t += DT; if (s.t < 0) return;
    if (s.kind === 'missile') {
      let e = s.target; if (!e || !e.alive || e.burrowed) { let bd = 40; e = null; for (const o of this.enemies) if (o.alive && !o.burrowed) { const q = (o.x - s.x) ** 2 + (o.z - s.z) ** 2; if (q < bd) { bd = q; e = o; } } s.target = e; }
      if (e) { s.tx = e.x; s.ty = e.y + (e.def.air ? 0 : e.def.height * 0.4); s.tz = e.z; }
      const dx = s.tx - s.x, dy = s.ty - s.y, dz = s.tz - s.z, d = Math.hypot(dx, dy, dz) || 1, sp = Math.min(s.big ? 11 : 13, 5 + s.t * 9), k = clamp((s.t - 0.25) * 5) * (4 + s.t * 7) * DT;
      s.vx += (dx / d * sp - s.vx) * Math.min(1, k); s.vy += (dy / d * sp - s.vy) * Math.min(1, k); s.vz += (dz / d * sp - s.vz) * Math.min(1, k); s.x += s.vx * DT; s.y = Math.max(0.12, s.y + s.vy * DT); s.z += s.vz * DT;
      if (d < 0.45 || s.t > s.dur) { s.dead = true; this.emit({ k: 'blast', x: s.x, y: s.y, z: s.z, r: s.splash * (s.big ? 1.3 : 1), type: 'missile' }); this.area(s.x, s.z, s.splash, s.dmg, 'blast', s.pierce, s.tower); } return;
    }
    const f = Math.min(1, s.t / s.dur), arc = s.kind === 'orb' ? 1.2 : s.kind === 'shell' ? (s.big ? 9 : 4.2) : s.kind === 'bomb' ? 0 : 1.6, px = s.x, py = s.y, pz = s.z;
    s.x = s.sx + (s.tx - s.sx) * f; s.z = s.sz + (s.tz - s.sz) * f; s.y = s.sy + (s.ty - s.sy) * (s.kind === 'bomb' ? f * f : f) + arc * 4 * f * (1 - f); s.vx = (s.x - px) / DT; s.vy = (s.y - py) / DT; s.vz = (s.z - pz) / DT;
    if (f < 1) return; s.dead = true;
    if (s.kind === 'orb') { const L = s.L!, w: Well = { id: this.nid++, x: s.x, z: s.z, r: L.well!, t: 0, dur: L.hold!, tower: s.tower!, L, tick: 0 }; this.wells.push(w); this.emit({ k: 'well', w }); return; }
    const type = s.kind === 'bomb' ? 'bomb' : s.kind === 'bomblet' ? 'bomblet' : s.big ? 'nuke' : 'shell'; this.emit({ k: 'blast', x: s.x, y: 0.1, z: s.z, r: s.splash, type }); this.area(s.x, s.z, s.splash, s.dmg, 'blast', s.pierce, s.tower, s.big && s.L?.burn ? e => this.ignite(e, s.L!.burn!, 4, 0.2, s.tower) : null, false, s.kind === 'bomb');
    if (s.big && s.L?.burn) this.fires.push({ id: this.nid++, x: s.x, z: s.z, r: s.splash * 0.75, t: 0, dur: 5, dps: s.L.burn, tower: s.tower, tick: 0 });
    if (s.kind === 'shell' && s.L?.count) for (let i = 0; i < s.L.count; i++) { const a = (i / s.L.count) * Math.PI * 2 + this.rng.next(), d = 0.7 + this.rng.next() * 1.3; this.shot({ kind: 'bomblet', x: s.x, y: 0.3, z: s.z, tx: s.x + Math.cos(a) * d, ty: 0.1, tz: s.z + Math.sin(a) * d, dur: 0.35 + this.rng.next() * 0.35, dmg: s.dmg * 0.5, splash: 1.1, pierce: s.pierce, tower: s.tower }); }
  }
  private stepWells() {
    for (const w of this.wells) {
      w.t += DT; w.tick -= DT; const tick = w.tick <= 0; if (tick) w.tick = 0.2;
      for (let i = 0, n = this.enemies.length; i < n; i++) { const e = this.enemies[i]; if (!e.alive || e.burrowed) continue; const bx = e.x - w.x, bz = e.z - w.z; if (e.heldT <= 0 && bx * bx + bz * bz > (w.r + e.def.radius * 0.5) ** 2) continue; if (e.heldT > 0 && (e.hx !== w.x || e.hz !== w.z)) continue; e.heldT = 0.12; e.hx = w.x; e.hz = w.z; if (tick) this.hurt(e, w.tower.dmg * 0.2, 'void', 1, w.tower); }
      if (w.t >= w.dur) {
        if (w.L.collapse) { this.emit({ k: 'blast', x: w.x, y: 0.8, z: w.z, r: w.r, type: 'collapse' }); this.area(w.x, w.z, w.r, w.L.collapse * (1 + w.tower.bDmg), 'void', 1, w.tower); }
        if (w.L.back) for (const e of this.enemies) if (e.alive && e.heldT > 0 && e.hx === w.x && e.hz === w.z) { const x = e.x, z = e.z; if (!this.throwBack(e, w.L.back)) continue; e.pullX = e.pullZ = 0; e.heldT = 0; this.place(e); this.emit({ k: 'rift', x, y: e.y + 0.4, z, tx: e.x, ty: e.y + 0.4, tz: e.z }); }
        this.emit({ k: 'wellEnd', w });
      }
    } this.wells = this.wells.filter(w => w.t < w.dur);
  }
  private stepFires() { for (const f of this.fires) { f.t += DT; f.tick -= DT; if (f.tick <= 0) { f.tick = 0.25; for (let i = 0, n = this.enemies.length; i < n; i++) { const e = this.enemies[i]; if (e.alive && !e.def.air && !e.burrowed && (e.x - f.x) ** 2 + (e.z - f.z) ** 2 < (f.r + e.def.radius) ** 2) { this.ignite(e, f.dps * 0.5, 1.5, 0.15, f.tower); this.hurt(e, f.dps * 0.25, 'fire', 0.5, f.tower); } } } } this.fires = this.fires.filter(f => f.t < f.dur); }

  // ---------- commander powers ----------
  canPower(id: PowerId) { return !this.over && this.energy >= POWERS[id].cost && this.powerCd[id] <= 0 && !(id === 'lance' && this.lance); }
  powerScale() { return this.mission.hp * (1 + this.mission.growth * Math.max(0, Math.min(this.wave, this.mission.waves.length) - 1)) * (this.wave > this.mission.waves.length ? Math.pow(1.07, this.wave - this.mission.waves.length) : 1); }
  usePower(id: PowerId, x = 0, z = 0, dir = 0): boolean {
    if (!this.canPower(id)) return false; this.energy -= POWERS[id].cost; this.stat.powers++; this.powerCd[id] = POWERS[id].cd; this.emit({ k: 'power', id, x, z, dir });
    if (id === 'lance') this.lance = { x, z, tx: x, tz: z, t: 5 + this.R('focus') * 0.5 }; else if (id === 'stasis') this.bubbles.push({ id: this.nid++, x, z, r: 3.6, t: 0, dur: 6 + this.R('dilation') }); else if (id === 'surge') this.surgeT = 8; else this.strike = { x, z, dir, i: 0, t: 0.9 }; return true;
  }
  private stepPowers() {
    const L = this.lance; if (L) { L.t -= DT; const dx = L.tx - L.x, dz = L.tz - L.z, d = Math.hypot(dx, dz), m = Math.min(d, 9 * DT); if (d > 1e-4) { L.x += dx / d * m; L.z += dz / d * m; } if (this.tick % 6 === 0) this.area(L.x, L.z, 1.35, 34 * this.powerScale() * (1 + this.R('focus') * 0.15), 'beam', 0.8, null, e => this.ignite(e, 15 * this.powerScale(), 2, 0.3, null)); if (L.t <= 0) { this.lance = null; this.emit({ k: 'powerEnd', id: 'lance' }); } }
    const s = this.strike; if (s) { s.t -= DT; while (s.t <= 0 && s.i < 12) { const f = (s.i - 5.5) * 1.15, j = (s.i % 2 ? 0.45 : -0.45), x = s.x + Math.sin(s.dir) * f + Math.cos(s.dir) * j, z = s.z + Math.cos(s.dir) * f - Math.sin(s.dir) * j; this.shot({ kind: 'bomb', x: x - Math.sin(s.dir) * 3, y: 9, z: z - Math.cos(s.dir) * 3, tx: x, ty: 0.1, tz: z, dur: 0.6, dmg: 190 * this.powerScale() * (1 + this.R('payload') * 0.25), splash: 1.9, pierce: 0.7 }); s.i++; s.t += 0.075; } if (s.i >= 12) this.strike = null; }
  }
}
export interface Enemy { burnSrc?: Tower | null }
export { SQ3, hexX, hexZ };
