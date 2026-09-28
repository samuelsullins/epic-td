// CPU opponents. Not geniuses — just scrappy enough to be a real fight.
import { ABILITIES, PIP, SLOTS, TOWERS, TOWER_ORDER, UNITS, UNIT_ORDER } from './config';
import { PATH_LENGTH, distance, pointAt } from './path';
import type { Sim } from './sim';
import type { AbilityKind, Side, Tower, TowerKind, UnitKind, Vec, WaveEntry } from './types';

// ---------------- shared helpers ----------------

const pathSamples: Vec[] = [];
for (let d = 0; d <= PATH_LENGTH; d += 12) pathSamples.push(pointAt(d).pos);

/** how much road a tower at this slot with this range can see (late road counts more) */
const coverCache = new Map<string, number>();
export function slotCoverage(slot: number, range: number): number {
  const key = `${slot}_${range}`;
  let c = coverCache.get(key);
  if (c === undefined) {
    c = 0;
    const s = SLOTS[slot];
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

type Plan = 'swarm' | 'armor' | 'siege' | 'sneak' | 'boss';

export function aiDraftWave(budget: number, round: number, towers: Tower[]): WaveEntry[] {
  const count = (k: TowerKind) => towers.filter((t) => t.kind === k).length;
  const aoe = count('arc') + count('swarm') + count('bertha') + count('emp');
  const ciws = count('ciws');
  const clustered = towers.length;

  const plans: [Plan, number][] = [
    ['swarm', aoe >= 3 ? 0.5 : 2],
    ['armor', 1.5 + aoe * 0.4],
    ['siege', ciws >= 2 ? 0.6 : 1.6 + clustered * 0.05],
    ['sneak', 1.1],
    ['boss', round >= 5 ? 1.2 + round * 0.1 : round >= 3 ? 0.6 : 0],
  ];
  const plan = weightedPick(plans);

  const weights: Record<UnitKind, number> = {
    scout: 1, brawler: 2, splitter: 1, boomer: 0.8, hunter: 1, phantom: 0.8,
    heavy: round >= 2 ? 1.2 : 0.4, shield: round >= 3 ? 0.7 : 0.2, disabler: round >= 3 ? 0.5 : 0,
    offroad: round >= 3 ? 0.5 : 0, juggernaut: round >= 4 ? 0.4 : 0, behemoth: 0, mite: 0,
  };
  switch (plan) {
    case 'swarm': weights.scout += 4; weights.splitter += 2; weights.brawler += 1; break;
    case 'armor': weights.heavy += 3; weights.shield += 1.5; weights.juggernaut += round >= 3 ? 1 : 0; break;
    case 'siege': weights.hunter += 3; weights.boomer += 2; weights.disabler += 1.5; break;
    case 'sneak': weights.phantom += 3; weights.offroad += round >= 2 ? 2 : 0; weights.scout += 1; break;
    case 'boss': weights.juggernaut += 2; weights.shield += 1.5; weights.heavy += 1; break;
  }
  if (ciws >= 2) { weights.hunter *= 0.3; weights.disabler *= 0.3; }

  const picks: UnitKind[] = [];
  let left = budget * (0.9 + Math.random() * 0.1);

  // headliner boss when the plan (and the bank) allow it
  if (plan === 'boss' && round >= 7 && left >= UNITS.behemoth.cost + 150) {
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

  // formation: tough stuff up front, supports mid-column, swarm behind
  const rank = (k: UnitKind): number => {
    if (k === 'behemoth' || k === 'juggernaut') return 1;
    if (k === 'heavy') return 2;
    if (k === 'shield') return 3 + Math.random() * 3;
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

  const free = SLOTS.map((_, i) => i).filter((i) => !sim.towerAt(i));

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
          c = towers.filter((t) => distance(t.pos, SLOTS[s]) <= TOWERS.bastion.levels[0].range).length * 20;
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
    // early: go wide. later: go tall, unless the board is sparse
    const wide = towers.length < 5 + round * 0.8;
    return wide || Math.random() < 0.35 ? build : upgrade;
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

  // attacker
  if (sim.towers.length === 0) return null;
  const inFight = live.filter((t) => sim.towers.some((tw) => distance(tw.pos, t.pos) < 170)).length;
  if (pips >= 3) {
    const cluster = densest(sim.towers.map((t) => t.pos), 110);
    if (cluster && cluster.n >= 2) return { kind: 'carpet', pos: { ...cluster.pos } };
  }
  if (pips >= 2 && inFight >= 6 && Math.random() < 0.01) return { kind: 'blackout' };
  if (pips >= 1 && live.length >= 6 && Math.random() < 0.004) return { kind: 'nitro' };
  return null;
}
