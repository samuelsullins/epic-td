// CPU opponents. Not geniuses — just scrappy enough to be a real fight.
import { ABILITIES, BOMBER, PIP, TOWERS, TOWER_ORDER, UNITS, UNIT_ORDER } from './config';
import { MAP } from './map';
import { PATH_LENGTH, distance, pointAt } from './path';
import type { Sim } from './sim';
import type { AbilityKind, Side, Tower, TowerKind, UnitKind, Vec, WaveEntry } from './types';

// ---------------- shared helpers ----------------

let pathSamples: Vec[] = [];
let cacheVersion = -1;
const coverCache = new Map<string, number>();

/** path samples and coverage are per-map; rebuild when the map changes */
function syncMap() {
  if (cacheVersion === MAP.version) return;
  cacheVersion = MAP.version;
  coverCache.clear();
  pathSamples = [];
  for (let d = 0; d <= PATH_LENGTH; d += 12) pathSamples.push(pointAt(d).pos);
}

/** how much road a tower at this slot with this range can see (late road counts more) */
export function slotCoverage(slot: number, range: number): number {
  syncMap();
  const key = `${slot}_${range}`;
  let c = coverCache.get(key);
  if (c === undefined) {
    c = 0;
    const s = MAP.slots[slot];
    pathSamples.forEach((p, i) => {
      if (p.x < 0) return;
      if (distance(p, s) <= range) c! += 1 + (i / pathSamples.length) * 0.6;
    });
    coverCache.set(key, c);
  }
  return c;
}

function weightedPick<T>(items: [T, number][]): T {
  const total = items.reduce((s, [, w]) => s + Math.max(0, w), 0);
  let r = Math.random() * total;
  for (const [it, w] of items) {
    r -= Math.max(0, w);
    if (r <= 0) return it;
  }
  return items[items.length - 1][0];
}

// ---------------- CPU attacker ----------------

type Plan = 'swarm' | 'armor' | 'siege' | 'sneak' | 'boss' | 'artillery';

export function aiDraftWave(budget: number, round: number, towers: Tower[]): WaveEntry[] {
  const count = (k: TowerKind) => towers.filter((t) => t.kind === k).length;
  const aoe = count('arc') + count('swarm') + count('bertha') + count('emp');
  const ciws = count('ciws');
  const snipers = count('railgun') + count('lockon') + count('bertha');

  const plans: [Plan, number][] = [
    ['swarm', aoe >= 3 ? 0.4 : 1.6],
    ['armor', 1.3 + aoe * 0.35],
    ['siege', ciws >= 2 ? 0.5 : 1.5 + towers.length * 0.05],
    ['sneak', 1],
    ['artillery', round >= 3 ? 1 + snipers * 0.3 : 0.2],
    ['boss', round >= 5 ? 1.2 + round * 0.12 : round >= 3 ? 0.6 : 0],
  ];
  const plan = weightedPick(plans);

  const weights: Record<UnitKind, number> = {
    scout: 1, brawler: 2, decoy: round >= 2 ? 0.5 : 0.2, splitter: 1, boomer: 0.8, hunter: 1, phantom: 0.8,
    heavy: round >= 2 ? 1.2 : 0.4, shield: round >= 3 ? 0.8 : 0.2, disabler: round >= 3 ? 0.5 : 0,
    laser: round >= 3 ? 0.5 : 0, offroad: round >= 3 ? 0.5 : 0, lobber: round >= 4 ? 0.4 : 0,
    juggernaut: round >= 4 ? 0.4 : 0, behemoth: 0, mite: 0,
  };
  switch (plan) {
    case 'swarm': weights.scout += 4; weights.splitter += 2; weights.brawler += 1; break;
    case 'armor': weights.heavy += 3; weights.shield += 1.5; weights.decoy += 1; weights.juggernaut += round >= 3 ? 1 : 0; break;
    case 'siege': weights.hunter += 3; weights.boomer += 2; weights.disabler += 1.5; break;
    case 'sneak': weights.phantom += 3; weights.offroad += round >= 2 ? 2 : 0; weights.scout += 1; break;
    case 'artillery': weights.lobber += 2; weights.laser += 2; weights.decoy += 1.5; weights.heavy += 1; break;
    case 'boss': weights.juggernaut += 2; weights.shield += 1.5; weights.decoy += 1; weights.heavy += 1; break;
  }
  if (ciws >= 2) { weights.hunter *= 0.3; weights.disabler *= 0.3; weights.lobber *= 0.5; }

  const picks: UnitKind[] = [];
  // mid-game, sometimes hold bricks back for a monster wave later
  const hoard = round >= 3 && round <= 7 && plan !== 'boss' && Math.random() < 0.25;
  let left = budget * (hoard ? 0.72 : 0.94 + Math.random() * 0.06);

  if (plan === 'boss' && round >= 6 && left >= UNITS.behemoth.cost + 160) {
    picks.push('behemoth');
    left -= UNITS.behemoth.cost;
  }

  const buyable = UNIT_ORDER.filter((k) => k !== 'behemoth');
  const cheapest = Math.min(...buyable.map((k) => UNITS[k].cost));
  let guard = 0;
  while (left >= cheapest && guard++ < 400) {
    const affordable = buyable.filter((k) => UNITS[k].cost <= left && weights[k] > 0);
    if (affordable.length === 0) break;
    const k = weightedPick(affordable.map((u) => [u, weights[u]] as [UnitKind, number]));
    picks.push(k);
    left -= UNITS[k].cost;
  }

  // formation: decoys soak the first volleys, armor next, supports spread through, swarm behind
  const rank = (k: UnitKind): number => {
    if (k === 'decoy') return 0.5 + Math.random() * 1.5;
    if (k === 'behemoth' || k === 'juggernaut') return 1;
    if (k === 'heavy') return 2;
    if (k === 'shield') return 2 + Math.random() * 4;
    if (k === 'scout' || k === 'splitter') return 4 + Math.random() * 2;
    return 2.5 + Math.random() * 3;
  };
  const withRank = picks.map((k) => ({ k, r: rank(k) }));
  withRank.sort((a, b) => a.r - b.r);
  return withRank.map(({ k }) => ({ kind: k }));
}

// ---------------- CPU defender ----------------

export interface DefenderMemory {
  sawMissiles: number; // missile units seen last wave
  sawSwarm: number;
  sawArmor: number;
}

export function newDefenderMemory(): DefenderMemory {
  return { sawMissiles: 0, sawSwarm: 0, sawArmor: 0 };
}

export function rememberWave(mem: DefenderMemory, wave: WaveEntry[]) {
  mem.sawMissiles = wave.filter((e) => e.kind === 'hunter' || e.kind === 'disabler' || e.kind === 'behemoth').length;
  mem.sawSwarm = wave.filter((e) => e.kind === 'scout' || e.kind === 'splitter').length;
  mem.sawArmor = wave.filter((e) => e.kind === 'heavy' || e.kind === 'juggernaut' || e.kind === 'behemoth').length;
}

type Action =
  | { type: 'build'; slot: number; kind: TowerKind; cost: number }
  | { type: 'upgrade'; towerId: number; cost: number }
  | { type: 'repair'; towerId: number; cost: number };

/** one spending decision; caller applies it and may call again */
/** road within tank-gun reach of a pad: how much fire a tower there will eat */
function slotExposure(slot: number): number {
  return slotCoverage(slot, 150);
}

/** one spending decision; `reserve` is held back for repairs (repairs may dip into it) */
export function aiDefenderChoice(
  sim: Sim, bricks: number, reserve: number, round: number, mem: DefenderMemory, repairCost: (t: Tower) => number,
): Action | null {
  const towers = sim.towers;
  const count = (k: TowerKind) => towers.filter((t) => t.kind === k).length;

  // triage: patch the most hurt tower first
  let worst: Tower | null = null;
  for (const t of towers) {
    if (t.hp / t.maxHp < 0.55 && (!worst || t.hp / t.maxHp < worst.hp / worst.maxHp)) worst = t;
  }
  if (worst) {
    const c = repairCost(worst);
    if (c <= bricks) return { type: 'repair', towerId: worst.id, cost: c };
  }
  bricks -= reserve;
  if (bricks <= 0) return null;

  const free = MAP.slots.map((_, i) => i).filter((i) => !sim.towerAt(i));

  const kindWeight = (k: TowerKind): number => {
    let w: number;
    switch (k) {
      case 'gun': w = round <= 2 ? 3 : 1.4; break;
      case 'arc': w = 1.6 + mem.sawSwarm * 0.05; break;
      case 'swarm': w = 1.6; break;
      case 'railgun': w = 1.3 + mem.sawArmor * 0.15; break;
      case 'hive': w = 1.1; break;
      case 'emp': w = count('emp') >= 2 ? 0 : 0.9; break;
      case 'lockon': w = round >= 3 ? 0.9 + mem.sawArmor * 0.2 : 0.2; break;
      case 'bertha': w = round >= 3 ? 1 + mem.sawSwarm * 0.03 : 0.2; break;
      case 'ciws': w = count('ciws') >= 3 ? 0 : mem.sawMissiles >= 3 ? 2.2 : 0.1; break;
      case 'bastion': w = round >= 3 && count('bastion') < 2 ? 1.2 + towers.length * 0.05 : 0; break;
    }
    return w / (1 + count(k) * 0.35); // spread the portfolio
  };

  // candidate: build
  let build: Action | null = null;
  if (free.length > 0) {
    const affordable = TOWER_ORDER.filter((k) => TOWERS[k].levels[0].cost <= bricks && kindWeight(k) > 0);
    if (affordable.length > 0) {
      const kind = weightedPick(affordable.map((k) => [k, kindWeight(k)] as [TowerKind, number]));
      const range = TOWERS[kind].levels[0].range;
      // long-range towers sit back out of cannon reach; brawlers can take the front
      const shy = range >= 200 ? 0.6 : kind === 'bastion' ? -0.2 : 0.15;
      let best = -1;
      let bestSlot = -1;
      for (const s of free) {
        let c = slotCoverage(s, Math.min(range, 260)) - slotExposure(s) * shy;
        if (kind === 'bastion') {
          // domes go where the towers are
          c = towers.filter((t) => distance(t.pos, MAP.slots[s]) <= TOWERS.bastion.levels[0].range).length * 20;
        }
        c *= 0.85 + Math.random() * 0.3;
        if (c > best) { best = c; bestSlot = s; }
      }
      if (bestSlot >= 0 && best > 4) build = { type: 'build', slot: bestSlot, kind, cost: TOWERS[kind].levels[0].cost };
    }
  }

  // candidate: upgrade the best-placed tower that can still grow
  let upgrade: Action | null = null;
  let bestVal = -1;
  for (const t of towers) {
    if (t.level >= 3) continue;
    const cost = TOWERS[t.kind].levels[t.level].cost;
    if (cost > bricks) continue;
    const val = slotCoverage(t.slot, Math.min(TOWERS[t.kind].levels[t.level - 1].range, 260)) / cost;
    if (val > bestVal) { bestVal = val; upgrade = { type: 'upgrade', towerId: t.id, cost }; }
  }

  if (build && upgrade) {
    // a few towers first, then mostly tall: upgrades buy hp and damage per pad
    const wide = towers.length < 4 + round * 0.5;
    return wide || Math.random() < 0.25 ? build : upgrade;
  }
  return build ?? upgrade;
}

// ---------------- CPU combat powers ----------------

function densest(points: Vec[], radius: number): { pos: Vec; n: number } | null {
  let best: { pos: Vec; n: number } | null = null;
  for (const p of points) {
    let n = 0;
    for (const q of points) if (distance(p, q) <= radius) n++;
    if (!best || n > best.n) best = { pos: p, n };
  }
  return best;
}

/** best line for a carpet bomb: the most tower value under the six blasts */
function carpetTarget(sim: Sim): { pos: Vec; value: number } | null {
  let best: { pos: Vec; value: number } | null = null;
  const span = (BOMBER.bombs - 1) * BOMBER.spacing;
  for (const anchor of sim.towers) {
    for (const off of [-span / 2, -span / 4, 0, span / 4, span / 2]) {
      const pos = { x: anchor.pos.x + off, y: anchor.pos.y };
      let value = 0;
      for (const tw of sim.towers) {
        if (Math.abs(tw.pos.y - pos.y) > BOMBER.radius + 18) continue;
        for (let i = 0; i < BOMBER.bombs; i++) {
          const bx = pos.x + (i - (BOMBER.bombs - 1) / 2) * BOMBER.spacing;
          if (Math.hypot(tw.pos.x - bx, tw.pos.y - pos.y) <= BOMBER.radius + 18) value += tw.invested * (1.3 - tw.hp / tw.maxHp);
        }
      }
      if (!best || value > best.value) best = { pos, value };
    }
  }
  return best;
}

export function aiUseAbilities(sim: Sim, side: Side): { kind: AbilityKind; pos?: Vec } | null {
  const pips = Math.floor(sim.charge[side] / PIP);
  if (pips < 1 || !sim.waveActive) return null;
  const live = sim.tanks.filter((t) => !t.dead);

  if (side === 'def') {
    if (live.length === 0) return null;
    const bossy = live.find((t) => UNITS[t.kind].boss);
    if (pips >= ABILITIES.orbital.pips) {
      const target = bossy ? { pos: bossy.pos, n: 3 } : densest(live.map((t) => t.pos), 90);
      if (target && target.n >= 3) return { kind: 'orbital', pos: { ...target.pos } };
    }
    const danger = live.some((t) => t.dist > PATH_LENGTH * 0.88);
    if (pips >= 2 && danger && Math.random() < 0.02) return { kind: 'deepfreeze' };
    if (pips >= 1 && live.length >= 8 && Math.random() < 0.004) return { kind: 'overclock' };
    return null;
  }

  // attacker: bomb the richest row, black out when the column is under the guns,
  // nitro once the lead tanks are closing on the base
  if (live.length === 0 || sim.towers.length === 0) return null;
  const inFight = live.filter((t) => sim.towers.some((tw) => distance(tw.pos, t.pos) < 170)).length;
  if (pips >= 3) {
    const c = carpetTarget(sim);
    if (c && c.value > 200) return { kind: 'carpet', pos: c.pos };
  }
  if (pips >= 2 && inFight >= Math.max(5, live.length * 0.45) && sim.charge.atk < 290) return { kind: 'blackout' };
  const lead = Math.max(...live.map((t) => t.dist));
  if (pips >= 1 && sim.nitroT <= 0 && lead > PATH_LENGTH * 0.65 && sim.charge.atk < 200) return { kind: 'nitro' };
  return null;
}
