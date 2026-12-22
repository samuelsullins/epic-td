export type TowerId = 'vulcan' | 'mortar' | 'cryo' | 'tesla' | 'inferno' | 'hydra' | 'rail' | 'helios' | 'nexus' | 'singularity';
export interface TowerLevel {
  name: string; cost: number; blurb: string;
  dmg: number; rate: number; range: number;           // damage per hit (or per second for beams/flames), shots per second
  splash?: number; pierce?: number; slow?: number; chains?: number; burn?: number; melt?: number; stun?: number;
  count?: number; freeze?: number; ramp?: number; vuln?: number; beams?: number; hits?: number; hold?: number; well?: number;
  buffDmg?: number; buffRange?: number; buffRate?: number; income?: number; bounty?: number; spin?: number; crit?: number; execute?: number; back?: number; collapse?: number;
}
export interface TowerDef { id: TowerId; name: string; role: string; air: boolean; ground: boolean; minRange?: number; color: string; levels: [TowerLevel, TowerLevel, TowerLevel]; forks: [TowerLevel, TowerLevel]; }

export const TOWERS: Record<TowerId, TowerDef> = {
  vulcan: {
    id: 'vulcan', name: 'Vulcan', role: 'Rapid fire', air: true, ground: true, color: '#ffc14d',
    levels: [
      { name: 'Vulcan', cost: 100, blurb: 'Cheap rapid-fire gun. Hits air and ground. Weak against armor.', dmg: 9, rate: 5, range: 4.9 },
      { name: 'Vulcan II', cost: 90, blurb: 'Heavier rounds.', dmg: 18, rate: 5.5, range: 5.2 },
      { name: 'Vulcan III', cost: 180, blurb: 'Twin barrels.', dmg: 29, rate: 6.5, range: 5.5, pierce: 0.2 },
    ],
    forks: [
      { name: 'Hurricane', cost: 480, blurb: 'Six barrels that spin up to triple fire rate while firing.', dmg: 28, rate: 8, range: 5.7, spin: 3, pierce: 0.2 },
      { name: 'Sabot', cost: 480, blurb: 'Rounds ignore all armor and punch through 3 enemies.', dmg: 68, rate: 5.5, range: 6.6, pierce: 1, hits: 3 },
    ],
  },
  mortar: {
    id: 'mortar', name: 'Mortar', role: 'Area blast', air: false, ground: true, minRange: 1.8, color: '#ff8a3d',
    levels: [
      { name: 'Mortar', cost: 160, blurb: 'Lobs shells into crowds. Ground only. Shatters chilled enemies.', dmg: 55, rate: 0.5, range: 7.2, splash: 1.7, pierce: 0.5 },
      { name: 'Mortar II', cost: 140, blurb: 'Bigger shells.', dmg: 112, rate: 0.55, range: 7.6, splash: 1.85, pierce: 0.5 },
      { name: 'Mortar III', cost: 260, blurb: 'Faster loader.', dmg: 211, rate: 0.62, range: 8, splash: 2, pierce: 0.5 },
    ],
    forks: [
      { name: 'Hailstorm', cost: 580, blurb: 'Shells burst into 7 bomblets that carpet the area.', dmg: 154, rate: 0.7, range: 8.4, splash: 1.7, count: 7, pierce: 0.5 },
      { name: 'Doomsday', cost: 680, blurb: 'One tactical warhead. Huge blast that sets the ground on fire.', dmg: 1155, rate: 0.2, range: 10, splash: 3.3, burn: 90, pierce: 0.7 },
    ],
  },
  cryo: {
    id: 'cryo', name: 'Cryo', role: 'Slow', air: true, ground: true, color: '#7fdcff',
    levels: [
      { name: 'Cryo', cost: 130, blurb: 'Pulses of cold slow everything nearby. Chilled enemies can be shattered by explosives.', dmg: 7, rate: 1.1, range: 3.3, slow: 0.3, pierce: 1 },
      { name: 'Cryo II', cost: 110, blurb: 'Colder pulses.', dmg: 18, rate: 1.2, range: 3.6, slow: 0.4, pierce: 1 },
      { name: 'Cryo III', cost: 200, blurb: 'Even colder.', dmg: 36, rate: 1.3, range: 3.9, slow: 0.48, pierce: 1 },
    ],
    forks: [
      { name: 'Absolute Zero', cost: 450, blurb: 'Every 5th pulse freezes everything in range solid.', dmg: 50, rate: 1.4, range: 4.2, slow: 0.5, freeze: 1.5, pierce: 1 },
      { name: 'Permafrost', cost: 450, blurb: 'Deep chill. Chilled enemies take 30% more damage from every source.', dmg: 44, rate: 1.4, range: 4.6, slow: 0.6, vuln: 0.3, pierce: 1 },
    ],
  },
  tesla: {
    id: 'tesla', name: 'Tesla', role: 'Chain lightning', air: true, ground: true, color: '#9d8bff',
    levels: [
      { name: 'Tesla', cost: 190, blurb: 'Lightning jumps between enemies. Tears through shields. Overloads burning targets.', dmg: 32, rate: 1.1, range: 4.1, chains: 3, pierce: 0.4 },
      { name: 'Tesla II', cost: 160, blurb: 'Longer arcs.', dmg: 64, rate: 1.15, range: 4.4, chains: 4, pierce: 0.4 },
      { name: 'Tesla III', cost: 280, blurb: 'Hotter arcs.', dmg: 113, rate: 1.25, range: 4.7, chains: 5, pierce: 0.4 },
    ],
    forks: [
      { name: 'Stormcaller', cost: 620, blurb: 'Bolts jump 12 times and call lightning from the sky.', dmg: 138, rate: 1.4, range: 5.2, chains: 12, pierce: 0.5 },
      { name: 'Ion Coil', cost: 620, blurb: 'Massive bolt that stuns for 0.7 s and burns out shields for good.', dmg: 363, rate: 0.9, range: 5.2, chains: 3, stun: 0.7, pierce: 0.6 },
    ],
  },
  inferno: {
    id: 'inferno', name: 'Inferno', role: 'Close-range fire', air: true, ground: true, color: '#ff5a26',
    levels: [
      { name: 'Inferno', cost: 180, blurb: 'Short-range flamethrower. Burning enemies lose armor.', dmg: 60, rate: 10, range: 3.1, burn: 18, melt: 0.2, pierce: 0.3 },
      { name: 'Inferno II', cost: 160, blurb: 'Hotter mix.', dmg: 124, rate: 10, range: 3.3, burn: 32, melt: 0.28, pierce: 0.3 },
      { name: 'Inferno III', cost: 280, blurb: 'Pressurized.', dmg: 230, rate: 10, range: 3.5, burn: 55, melt: 0.35, pierce: 0.4 },
    ],
    forks: [
      { name: 'Dragonfire', cost: 600, blurb: 'Longer jet that leaves the ground burning behind it.', dmg: 363, rate: 10, range: 4.6, burn: 90, melt: 0.35, count: 1, pierce: 0.5 },
      { name: 'Thermite', cost: 600, blurb: 'Strips 70% of armor. Burning enemies explode when they die.', dmg: 418, rate: 10, range: 3.7, burn: 140, melt: 0.7, splash: 1.7, pierce: 0.8 },
    ],
  },
  hydra: {
    id: 'hydra', name: 'Hydra', role: 'Homing missiles', air: true, ground: true, color: '#ff6f91',
    levels: [
      { name: 'Hydra', cost: 230, blurb: 'Salvo of 4 homing missiles. Great range, great against flyers.', dmg: 30, rate: 0.42, range: 7.8, count: 4, splash: 0.9, pierce: 0.4 },
      { name: 'Hydra II', cost: 200, blurb: '5 missiles.', dmg: 50, rate: 0.45, range: 8.2, count: 5, splash: 0.95, pierce: 0.4 },
      { name: 'Hydra III', cost: 340, blurb: '6 missiles.', dmg: 78, rate: 0.5, range: 8.6, count: 6, splash: 1, pierce: 0.4 },
    ],
    forks: [
      { name: 'Locust', cost: 700, blurb: 'Fires 16 micro-missiles that spread out over every target.', dmg: 64, rate: 0.5, range: 9.2, count: 16, splash: 0.9, pierce: 0.4 },
      { name: 'Sledgehammer', cost: 700, blurb: 'Two bunker-busters that hunt the strongest enemy.', dmg: 593, rate: 0.38, range: 10.5, count: 2, splash: 1.5, pierce: 0.9 },
    ],
  },
  rail: {
    id: 'rail', name: 'Railgun', role: 'Long-range pierce', air: true, ground: true, color: '#5ef2c2',
    levels: [
      { name: 'Railgun', cost: 270, blurb: 'Slug passes through every enemy in a line. Ignores armor. Shatters chilled enemies.', dmg: 130, rate: 0.38, range: 9.5, pierce: 1 },
      { name: 'Railgun II', cost: 230, blurb: 'Longer rails.', dmg: 262, rate: 0.4, range: 10, pierce: 1 },
      { name: 'Railgun III', cost: 380, blurb: 'Overdriven.', dmg: 468, rate: 0.43, range: 10.5, pierce: 1 },
    ],
    forks: [
      { name: 'Longinus', cost: 780, blurb: 'Reaches across most of the map. 30% chance to hit for triple damage.', dmg: 670, rate: 0.46, range: 15, crit: 0.3, pierce: 1 },
      { name: 'Executioner', cost: 780, blurb: 'Deals 2.5x damage to anything under half health.', dmg: 689, rate: 0.55, range: 10.5, execute: 2.5, pierce: 1 },
    ],
  },
  helios: {
    id: 'helios', name: 'Helios', role: 'Ramping beam', air: true, ground: true, color: '#ffe66b',
    levels: [
      { name: 'Helios', cost: 300, blurb: 'Beam that gets stronger the longer it holds a target, up to 4x. Melts bosses.', dmg: 47, rate: 10, range: 5.2, ramp: 4, beams: 1, burn: 10, pierce: 0.5 },
      { name: 'Helios II', cost: 260, blurb: 'Brighter beam.', dmg: 97, rate: 10, range: 5.5, ramp: 4, beams: 1, burn: 18, pierce: 0.5 },
      { name: 'Helios III', cost: 420, blurb: 'Blinding.', dmg: 179, rate: 10, range: 5.8, ramp: 4, beams: 1, burn: 30, pierce: 0.6 },
    ],
    forks: [
      { name: 'Prism', cost: 850, blurb: 'Splits into 4 beams, each on its own target.', dmg: 185, rate: 10, range: 6.3, ramp: 4, beams: 4, burn: 40, pierce: 0.6 },
      { name: 'Supernova', cost: 850, blurb: 'One beam that ramps to 12x. Nothing big survives it.', dmg: 190, rate: 10, range: 6.3, ramp: 12, beams: 1, burn: 60, pierce: 1 },
    ],
  },
  nexus: {
    id: 'nexus', name: 'Nexus', role: 'Support', air: false, ground: false, color: '#6bffea',
    levels: [
      { name: 'Nexus', cost: 220, blurb: 'Boosts the towers right next to it. Boosts from several Nexuses do not stack.', dmg: 0, rate: 0, range: 1.95, buffDmg: 0.2, buffRange: 0.05 },
      { name: 'Nexus II', cost: 180, blurb: 'Stronger boost.', dmg: 0, rate: 0, range: 1.95, buffDmg: 0.3, buffRange: 0.1 },
      { name: 'Nexus III', cost: 300, blurb: 'Stronger still.', dmg: 0, rate: 0, range: 1.95, buffDmg: 0.4, buffRange: 0.15 },
    ],
    forks: [
      { name: 'Overclock', cost: 650, blurb: 'Neighbors also fire 40% faster.', dmg: 0, rate: 0, range: 1.95, buffDmg: 0.45, buffRange: 0.15, buffRate: 0.4 },
      { name: 'Refinery', cost: 500, blurb: 'Neighbors earn 50% more per kill. Pays 70 credits every wave.', dmg: 0, rate: 0, range: 1.95, buffDmg: 0.4, buffRange: 0.15, bounty: 0.5, income: 70 },
    ],
  },
  singularity: {
    id: 'singularity', name: 'Singularity', role: 'Gravity well', air: true, ground: true, color: '#c86bff',
    levels: [
      { name: 'Singularity', cost: 420, blurb: 'Opens a gravity well that drags enemies in and holds them. Explosives hit held enemies 40% harder.', dmg: 45, rate: 0.14, range: 6.5, well: 1.9, hold: 2.2, pierce: 1 },
      { name: 'Singularity II', cost: 320, blurb: 'Longer hold.', dmg: 94, rate: 0.15, range: 6.9, well: 2.1, hold: 2.6, pierce: 1 },
      { name: 'Singularity III', cost: 480, blurb: 'Wider well.', dmg: 179, rate: 0.16, range: 7.2, well: 2.4, hold: 2.9, pierce: 1 },
    ],
    forks: [
      { name: 'Event Horizon', cost: 1000, blurb: 'Giant black hole that collapses in a massive explosion.', dmg: 242, rate: 0.15, range: 7.8, well: 3.1, hold: 3.1, collapse: 1400, pierce: 1 },
      { name: 'Rift Gate', cost: 1000, blurb: 'Throws everything it catches a long way back down the path.', dmg: 187, rate: 0.16, range: 7.8, well: 2.5, hold: 1.9, back: 9, pierce: 1 },
    ],
  },
};
export const TOWER_ORDER: TowerId[] = ['vulcan', 'mortar', 'cryo', 'tesla', 'inferno', 'hydra', 'rail', 'helios', 'nexus', 'singularity'];
/** level: 0,1,2 = base levels, 3 = fork A, 4 = fork B */
export const levelOf = (id: TowerId, level: number): TowerLevel => level < 3 ? TOWERS[id].levels[level] : TOWERS[id].forks[level - 3];
