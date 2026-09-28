import type { AbilityDef, AbilityKind, TowerDef, TowerKind, UnitDef, UnitKind, Vec } from './types';

// ---------------- match ----------------
export const ROUNDS = 10;
export const START_LIVES = 20;
export const SPAWN_INTERVAL = 0.25; // minimum s between units; real gap scales with unit size
export const SELL_RATIO = 0.7;
export const SALVAGE_RATIO = 0.3; // destroyed towers refund this much of their cost

// World logical size (scaled to fit screen)
export const WORLD_W = 1280;
export const WORLD_H = 800;
export const PATH_WIDTH = 58;

// ---------------- economy ----------------
// Swarm economy: units are cheap and numerous. The defender gets a big starting
// bank, steady income, free between-round repairs, and bounties per kill.
// Attacker bricks bank between rounds; saving for a monster wave is legit.
export function attackerBudget(round: number): number {
  return 300 + 115 * (round - 1) + 7 * (round - 1) * (round - 1);
}
export const LEAK_REWARD = 10; // bricks per life dealt, paid next round
export const SHUTOUT_PITY = 80; // attacker bonus if a wave dealt 0 damage

export const DEF_START_BRICKS = 950;
export function defenderIncome(round: number): number {
  return 220 + 44 * (round - 1);
}
// catch-up valve for a bleeding defender
export function defenderCatchUp(lives: number): number {
  if (lives <= 5) return 180;
  if (lives <= 10) return 100;
  return 0;
}

// kill streaks: kills landing within COMBO_WINDOW of each other chain up
export const COMBO_WINDOW = 1.1;
export function comboBonus(combo: number): number {
  if (combo >= 15) return 3;
  if (combo >= 8) return 2;
  if (combo >= 3) return 1;
  return 0;
}

// ---------------- combat powers ----------------
// Each side fills a 3-pip power meter during the wave and spends pips on
// abilities. Both players act at once — the wave is a live brawl.
export const PIP = 100;
export const MAX_CHARGE = 300;
export const WAVE_START_CHARGE = 100;
export const CHARGE = {
  defPassive: 4, // per second
  defPerBounty: 2.2, // per brick of bounty earned
  atkPassive: 5,
  atkPerTowerKill: 55,
  atkPerLeak: 25, // per life dealt
  atkPerLoss: 0.8, // per brick of bounty the defender earns (spite)
};

export const ABILITIES: Record<AbilityKind, AbilityDef> = {
  nitro: { kind: 'nitro', side: 'atk', name: 'NITRO', pips: 1, desc: 'Every tank floors it for a few seconds.' },
  blackout: { kind: 'blackout', side: 'atk', name: 'BLACKOUT', pips: 2, desc: 'Cut the power — every tower goes dark.' },
  carpet: { kind: 'carpet', side: 'atk', name: 'CARPET BOMB', pips: 3, targeted: true, desc: 'Call a bomber down on a row of towers.' },
  overclock: { kind: 'overclock', side: 'def', name: 'OVERCLOCK', pips: 1, desc: 'All towers fire twice as fast for a bit.' },
  deepfreeze: { kind: 'deepfreeze', side: 'def', name: 'DEEP FREEZE', pips: 2, desc: 'Ice every tank on the board solid.' },
  orbital: { kind: 'orbital', side: 'def', name: 'ORBITAL', pips: 3, targeted: true, desc: 'A laser from space. Point and delete.' },
};
export const ATK_ABILITIES: AbilityKind[] = ['nitro', 'blackout', 'carpet'];
export const DEF_ABILITIES: AbilityKind[] = ['overclock', 'deepfreeze', 'orbital'];

export const NITRO = { dur: 3.5, mult: 1.9 };
export const BLACKOUT = { dur: 2.2 };
export const OVERCLOCK = { dur: 5, mult: 2 };
export const DEEPFREEZE = { dur: 2.2 };
export const ORBITAL = { delay: 0.9, damage: 520, radius: 100 };
// the bomber flies left→right; each bomb lands when the plane has passed its x
export const BOMBER = { speed: 900, startX: -140, fall: 0.35, bombs: 6, spacing: 46, damage: 85, radius: 62 };

// ---------------- units ----------------
// All tanks roll at the same speed: the wave IS the formation.
export const UNITS: Record<UnitKind, UnitDef> = {
  scout: {
    kind: 'scout', name: 'Scout', tag: 'SWARM', cost: 10, hp: 70, speed: 60,
    leakDamage: 1, bounty: 3, radius: 13,
    desc: 'Cheap and fast. Buy forty.',
    attack: { damage: 2, range: 115, cooldown: 0.75, volley: 1, projectile: 'bullet' },
  },
  brawler: {
    kind: 'brawler', name: 'Brawler', tag: 'CORE', cost: 18, hp: 190, speed: 60,
    leakDamage: 1, bounty: 6, radius: 16,
    desc: 'The workhorse. Honest armor, honest cannon.',
    attack: { damage: 4.5, range: 135, cooldown: 1.1, volley: 1, projectile: 'bullet' },
  },
  splitter: {
    kind: 'splitter', name: 'Splitter', tag: 'SWARM', cost: 32, hp: 260, speed: 60,
    leakDamage: 1, bounty: 7, radius: 17,
    splitInto: { kind: 'mite', count: 3 },
    desc: 'Cracks open into three angry mites.',
  },
  mite: {
    kind: 'mite', name: 'Mite', tag: '', cost: 0, hp: 55, speed: 60,
    leakDamage: 1, bounty: 2, radius: 10, hidden: true,
    desc: 'A splitter’s grudge, in triplicate.',
  },
  boomer: {
    kind: 'boomer', name: 'Boomer', tag: 'SIEGE', cost: 26, hp: 170, speed: 60,
    leakDamage: 1, bounty: 8, radius: 15,
    deathBlast: { radius: 150, damage: 150 },
    desc: 'Kill it and it takes the neighborhood with it.',
  },
  hunter: {
    kind: 'hunter', name: 'Hunter', tag: 'SIEGE', cost: 30, hp: 150, speed: 60,
    leakDamage: 1, bounty: 10, radius: 16,
    desc: 'Long-range missiles that crack towers open.',
    attack: { damage: 17, range: 185, cooldown: 2.25, volley: 1, projectile: 'missile' },
  },
  phantom: {
    kind: 'phantom', name: 'Phantom', tag: 'SNEAK', cost: 36, hp: 200, speed: 60,
    leakDamage: 1, bounty: 8, radius: 15,
    phase: { visibleT: 2.2, hiddenT: 1.4 },
    desc: 'Blinks invisible. Towers can’t aim at nothing.',
  },
  heavy: {
    kind: 'heavy', name: 'Heavy', tag: 'ARMOR', cost: 38, hp: 540, speed: 60,
    leakDamage: 2, bounty: 13, radius: 19,
    desc: 'A slab of armor with a real cannon.',
    attack: { damage: 7.5, range: 145, cooldown: 1.4, volley: 1, projectile: 'bullet' },
  },
  shield: {
    kind: 'shield', name: 'Aegis', tag: 'SUPPORT', cost: 50, hp: 300, speed: 60,
    leakDamage: 2, bounty: 15, radius: 17,
    aura: { radius: 95, damageMult: 0.7, hps: 8 },
    desc: 'Bubble shield + field repairs for everyone nearby.',
    attack: { damage: 3, range: 130, cooldown: 1.2, volley: 1, projectile: 'bullet' },
  },
  disabler: {
    kind: 'disabler', name: 'Hexer', tag: 'SIEGE', cost: 48, hp: 240, speed: 60,
    leakDamage: 1, bounty: 12, radius: 16,
    desc: 'Curse missiles black a tower out cold.',
    attack: { type: 'disable', damage: 0, range: 200, cooldown: 5, duration: 2.5, volley: 1, projectile: 'missile' },
  },
  offroad: {
    kind: 'offroad', name: 'Mudslinger', tag: 'SNEAK', cost: 60, hp: 340, speed: 60,
    leakDamage: 2, bounty: 14, radius: 17, offroad: true,
    desc: 'Ignores the road. Drives straight at your base.',
    attack: { damage: 3, range: 120, cooldown: 1.2, volley: 1, projectile: 'bullet' },
  },
  juggernaut: {
    kind: 'juggernaut', name: 'Juggernaut', tag: 'BOSS', cost: 90, hp: 1200, speed: 60,
    leakDamage: 3, bounty: 28, radius: 22, boss: 'mini',
    desc: 'Mini-boss. Twin autocannons, far too much armor.',
    attack: { damage: 6, range: 150, cooldown: 0.5, volley: 2, projectile: 'bullet' },
  },
  behemoth: {
    kind: 'behemoth', name: 'BEHEMOTH', tag: 'BOSS', cost: 380, hp: 6500, speed: 60,
    leakDamage: 10, bounty: 100, radius: 34, boss: 'big', slowResist: 0.4,
    desc: 'The end of the world on treads.',
    attack: { damage: 8, range: 190, cooldown: 0.8, volley: 1, projectile: 'missile' },
    attack2: { damage: 45, range: 220, cooldown: 4, volley: 1, projectile: 'missile' },
    intercept: { range: 170, cooldown: 3.5 },
  },
};

export const UNIT_ORDER: UnitKind[] = [
  'scout', 'brawler', 'splitter', 'boomer', 'hunter', 'phantom',
  'heavy', 'shield', 'disabler', 'offroad', 'juggernaut', 'behemoth',
];

// ---------------- towers ----------------
export const TOWERS: Record<TowerKind, TowerDef> = {
  gun: {
    kind: 'gun', name: 'Gun Turret', short: 'GUN', tag: 'RAPID',
    desc: 'Cheap, fast, reliable. The bread and butter.',
    levels: [
      { cost: 70, hp: 240, range: 120, damage: 9, cooldown: 0.22 },
      { cost: 60, hp: 300, range: 130, damage: 14, cooldown: 0.2 },
      { cost: 110, hp: 360, range: 140, damage: 21, cooldown: 0.175 },
    ],
  },
  swarm: {
    kind: 'swarm', name: 'Swarm Pod', short: 'SWARM', tag: 'MISSILES',
    desc: 'Volleys of little homing missiles. Beautiful chaos.',
    levels: [
      { cost: 150, hp: 280, range: 170, damage: 11, cooldown: 1.6, volley: 6 },
      { cost: 110, hp: 340, range: 180, damage: 13, cooldown: 1.3, volley: 8 },
      { cost: 190, hp: 400, range: 195, damage: 16, cooldown: 1.0, volley: 10 },
    ],
  },
  arc: {
    kind: 'arc', name: 'Arc Coil', short: 'ARC', tag: 'CHAIN',
    desc: 'Chain lightning that jumps tank to tank.',
    levels: [
      { cost: 180, hp: 260, range: 135, damage: 16, cooldown: 1.0, chains: 3, chainRange: 95 },
      { cost: 140, hp: 320, range: 150, damage: 23, cooldown: 0.95, chains: 4, chainRange: 100 },
      { cost: 220, hp: 380, range: 165, damage: 32, cooldown: 0.9, chains: 5, chainRange: 110 },
    ],
  },
  railgun: {
    kind: 'railgun', name: 'Railgun', short: 'RAIL', tag: 'PIERCE',
    desc: 'Hypersonic slug that skewers a whole line of tanks.',
    levels: [
      { cost: 170, hp: 260, range: 240, damage: 80, cooldown: 1.9, pierce: 3 },
      { cost: 130, hp: 320, range: 255, damage: 125, cooldown: 1.7, pierce: 4 },
      { cost: 220, hp: 380, range: 275, damage: 190, cooldown: 1.5, pierce: 6 },
    ],
  },
  hive: {
    kind: 'hive', name: 'Beehive', short: 'HIVE', tag: 'DRONES',
    desc: 'A box of angry drones. Sting, sting, recharge.',
    levels: [
      { cost: 160, hp: 280, range: 165, damage: 9, cooldown: 0.27, drones: 3, stings: 4 },
      { cost: 120, hp: 340, range: 180, damage: 12, cooldown: 0.25, drones: 4, stings: 4 },
      { cost: 190, hp: 400, range: 195, damage: 15, cooldown: 0.23, drones: 5, stings: 5 },
    ],
  },
  emp: {
    kind: 'emp', name: 'Cryo Coil', short: 'CRYO', tag: 'SLOW',
    desc: 'Chilling pulses slow everything. Upgrades flash-freeze.',
    levels: [
      { cost: 130, hp: 260, range: 110, damage: 0, cooldown: 1.85, slowPct: 0.4, slowDur: 1.6 },
      { cost: 100, hp: 320, range: 122, damage: 0, cooldown: 1.75, slowPct: 0.5, slowDur: 2.0, freezeDur: 0.35 },
      { cost: 170, hp: 380, range: 134, damage: 0, cooldown: 1.6, slowPct: 0.6, slowDur: 2.4, freezeDur: 0.7 },
    ],
  },
  lockon: {
    kind: 'lockon', name: 'Death Ray', short: 'LASER', tag: 'BOSS KILLER',
    desc: 'Locks one tank and burns until it melts. Huge reach.',
    levels: [
      { cost: 220, hp: 260, range: 420, damage: 0, cooldown: 99, dps: 30 },
      { cost: 170, hp: 320, range: 460, damage: 0, cooldown: 99, dps: 46 },
      { cost: 260, hp: 380, range: 500, damage: 0, cooldown: 99, dps: 68 },
    ],
  },
  bertha: {
    kind: 'bertha', name: 'Big Bertha', short: 'BERTHA', tag: 'SPLASH',
    desc: 'One colossal missile. Felt in your chest.',
    levels: [
      { cost: 280, hp: 360, range: 260, damage: 120, cooldown: 3.3, splash: 80 },
      { cost: 210, hp: 430, range: 280, damage: 190, cooldown: 3.05, splash: 90 },
      { cost: 340, hp: 500, range: 300, damage: 290, cooldown: 2.8, splash: 100 },
    ],
  },
  ciws: {
    kind: 'ciws', name: 'Point Defense', short: 'CIWS', tag: 'ANTI-MISSILE',
    desc: 'Shoots enemy missiles out of the sky.',
    levels: [
      { cost: 140, hp: 300, range: 150, damage: 4, cooldown: 0.27, interceptPerSec: 6 },
      { cost: 100, hp: 360, range: 165, damage: 7, cooldown: 0.23, interceptPerSec: 9 },
      { cost: 170, hp: 420, range: 180, damage: 10, cooldown: 0.2, interceptPerSec: 12 },
    ],
  },
  bastion: {
    kind: 'bastion', name: 'Bastion', short: 'BASTION', tag: 'SUPPORT',
    desc: 'Shield dome + repair crew for nearby towers.',
    levels: [
      { cost: 150, hp: 420, range: 180, damage: 0, cooldown: 99, shieldMult: 0.7, heal: 5 },
      { cost: 110, hp: 520, range: 210, damage: 0, cooldown: 99, shieldMult: 0.6, heal: 8 },
      { cost: 170, hp: 620, range: 240, damage: 0, cooldown: 99, shieldMult: 0.5, heal: 11 },
    ],
  },
};

export const TOWER_ORDER: TowerKind[] = [
  'gun', 'swarm', 'arc', 'railgun', 'hive', 'emp', 'lockon', 'bertha', 'ciws', 'bastion',
];

// ---------------- map ----------------
// Switchback path, left to right. Start off-screen left, base off right.
export const PATH_POINTS: Vec[] = [
  { x: -60, y: 170 },
  { x: 235, y: 170 },
  { x: 235, y: 470 },
  { x: 560, y: 470 },
  { x: 560, y: 170 },
  { x: 935, y: 170 },
  { x: 935, y: 430 },
  { x: 705, y: 430 },
  { x: 705, y: 645 },
  { x: 1185, y: 645 },
];

export const BASE_POS: Vec = { x: 1200, y: 645 };

// Tower slot pads. Hand-placed for interesting coverage overlaps.
export const SLOTS: Vec[] = [
  { x: 120, y: 85 },
  { x: 150, y: 262 },
  { x: 62, y: 320 },
  { x: 318, y: 262 },
  { x: 318, y: 388 },
  { x: 470, y: 388 },
  { x: 470, y: 252 },
  { x: 645, y: 252 },
  { x: 645, y: 88 },
  { x: 810, y: 88 },
  { x: 855, y: 252 },
  { x: 1030, y: 255 },
  { x: 820, y: 345 },
  { x: 820, y: 520 },
  { x: 618, y: 518 },
  { x: 380, y: 560 },
  { x: 600, y: 730 },
  { x: 905, y: 735 },
  { x: 1055, y: 735 },
  { x: 1100, y: 545 },
  { x: 1030, y: 430 },
  { x: 230, y: 600 },
];

export const SLOT_SIZE = 62;

// orange — explosions, life loss, defeat
export const ACCENT = 0xf2742b;
