import type { DmgType } from './sim';
export type EnemyId = 'skitter' | 'drone' | 'carapace' | 'runner' | 'warden' | 'wisp' | 'brood' | 'mender' | 'burrower' | 'manta' | 'aegis' | 'titan' | 'broodmother' | 'leviathan' | 'colossus' | 'queen';
export interface EnemyDef {
  id: EnemyId; name: string; blurb: string; hp: number; speed: number; armor: number; shield: number; bounty: number; leak: number;
  radius: number; height: number; air?: boolean; boss?: boolean; scale: number; color: string; energy: number;
  /** damage multipliers by type; anything missing is 1 */
  res?: Partial<Record<DmgType, number>>;
}
const E = (d: EnemyDef) => d;
export const ENEMIES: Record<EnemyId, EnemyDef> = {
  skitter: E({ id: 'skitter', name: 'Skitter', blurb: 'Weak alone. Never alone.', hp: 30, speed: 2.3, armor: 0, shield: 0, bounty: 3, leak: 1, radius: 0.25, height: 0.35, scale: 0.42, color: '#ff4d8d', energy: 0.25, res: { blast: 1.3, fire: 1.3, rail: 0.6 } }),
  drone: E({ id: 'drone', name: 'Drone', blurb: 'The backbone of the swarm.', hp: 85, speed: 1.5, armor: 0, shield: 0, bounty: 7, leak: 1, radius: 0.38, height: 0.6, scale: 0.62, color: '#ff9b3d', energy: 0.5 }),
  carapace: E({ id: 'carapace', name: 'Carapace', blurb: 'Heavy plating stops most small rounds.', hp: 280, speed: 0.95, armor: 0.6, shield: 0, bounty: 17, leak: 2, radius: 0.52, height: 0.7, scale: 0.85, color: '#ffd23d', energy: 1, res: { fire: 1.3, kinetic: 0.8 } }),
  runner: E({ id: 'runner', name: 'Runner', blurb: 'Very fast. Slow it down.', hp: 75, speed: 3.3, armor: 0, shield: 0, bounty: 8, leak: 1, radius: 0.33, height: 0.6, scale: 0.6, color: '#4dff9d', energy: 0.5, res: { shock: 1.4, blast: 0.6 } }),
  warden: E({ id: 'warden', name: 'Warden', blurb: 'Carries a shield that recharges if left alone. Tesla breaks it fast.', hp: 130, speed: 1.3, armor: 0, shield: 190, bounty: 16, leak: 2, radius: 0.45, height: 0.8, scale: 0.75, color: '#4db8ff', energy: 1 }),
  wisp: E({ id: 'wisp', name: 'Wisp', blurb: 'Flies straight for the core, ignoring the path. Mortars cannot hit it.', hp: 70, speed: 1.75, armor: 0, shield: 0, bounty: 8, leak: 1, radius: 0.35, height: 2.1, air: true, scale: 0.6, color: '#d06bff', energy: 0.5, res: { kinetic: 1.3, shock: 1.3, rail: 0.45, blast: 0.7 } }),
  brood: E({ id: 'brood', name: 'Brood Sac', blurb: 'Bursts into 6 skitters when it dies.', hp: 260, speed: 1.1, armor: 0, shield: 0, bounty: 14, leak: 3, radius: 0.55, height: 0.8, scale: 0.9, color: '#ff5ac0', energy: 1, res: { fire: 1.5, cold: 0.6 } }),
  mender: E({ id: 'mender', name: 'Mender', blurb: 'Heals everything around it. Kill it first.', hp: 210, speed: 1.25, armor: 0, shield: 0, bounty: 20, leak: 1, radius: 0.42, height: 0.9, scale: 0.75, color: '#7dff5a', energy: 1, res: { rail: 1.5, kinetic: 1.2 } }),
  burrower: E({ id: 'burrower', name: 'Burrower', blurb: 'Digs underground, where nothing can hit it, then comes back up.', hp: 190, speed: 1.6, armor: 0.25, shield: 0, bounty: 15, leak: 2, radius: 0.42, height: 0.5, scale: 0.78, color: '#ffb35a', energy: 1, res: { shock: 1.4, fire: 0.6 } }),
  manta: E({ id: 'manta', name: 'Manta', blurb: 'Armored flyer.', hp: 460, speed: 1.05, armor: 0.3, shield: 0, bounty: 28, leak: 3, radius: 0.7, height: 2.5, air: true, scale: 1.15, color: '#5a8dff', energy: 1.5, res: { blast: 1.5, fire: 0.6, shock: 0.6 } }),
  aegis: E({ id: 'aegis', name: 'Aegis', blurb: 'Gives shields to the enemies around it every few seconds.', hp: 380, speed: 0.95, armor: 0.2, shield: 120, bounty: 30, leak: 2, radius: 0.55, height: 1, scale: 0.95, color: '#5affff', energy: 1.5, res: { kinetic: 1.4, beam: 0.6 } }),
  titan: E({ id: 'titan', name: 'Titan', blurb: 'A walking wall of armor and meat.', hp: 2100, speed: 0.72, armor: 0.5, shield: 0, bounty: 90, leak: 6, radius: 0.85, height: 1.5, scale: 1.55, color: '#ff3b3b', energy: 5, res: { rail: 1.35, beam: 1.35, shock: 0.6 } }),
  broodmother: E({ id: 'broodmother', name: 'Broodmother', blurb: 'Lays skitters as she walks.', hp: 6200, speed: 0.55, armor: 0.2, shield: 0, bounty: 300, leak: 12, radius: 1.15, height: 1.6, boss: true, scale: 2.3, color: '#ff4dd2', energy: 20, res: { fire: 1.35, cold: 0.5 } }),
  leviathan: E({ id: 'leviathan', name: 'Leviathan', blurb: 'Sky serpent. Circles overhead raining wisps, then dives on the core.', hp: 9000, speed: 0.8, armor: 0.25, shield: 0, bounty: 400, leak: 12, radius: 1.1, height: 3.1, air: true, boss: true, scale: 2.2, color: '#6b8dff', energy: 20, res: { blast: 1.3, fire: 0.6 } }),
  colossus: E({ id: 'colossus', name: 'Colossus', blurb: 'Its stomp knocks out nearby towers for a few seconds.', hp: 11000, speed: 0.5, armor: 0.5, shield: 0, bounty: 500, leak: 12, radius: 1.35, height: 2.6, boss: true, scale: 2.7, color: '#ff7a2e', energy: 20, res: { beam: 1.4, rail: 1.2, blast: 0.6 } }),
  queen: E({ id: 'queen', name: 'Hive Queen', blurb: 'The mind behind the swarm.', hp: 42000, speed: 0.4, armor: 0.35, shield: 3000, bounty: 1000, leak: 20, radius: 1.6, height: 2.6, boss: true, scale: 3.1, color: '#ff2e63', energy: 30, res: { beam: 1.2, void: 0.5, cold: 0.5 } }),
};
export const ENEMY_ORDER = Object.keys(ENEMIES) as EnemyId[];

const TYPE_TOWERS: Record<DmgType, string> = { kinetic: 'Vulcan', blast: 'Mortar and Hydra', cold: 'Cryo', shock: 'Tesla', fire: 'Inferno', rail: 'Railgun', beam: 'Helios', void: 'Singularity' };
/** Plain-language matchups for the field guide and intel cards. */
export function matchup(id: EnemyId): { weak: string[]; resist: string[] } {
  const d = ENEMIES[id], weak: string[] = [], resist: string[] = [];
  for (const [k, v] of Object.entries(d.res ?? {}) as [DmgType, number][]) { const n = k === 'blast' && d.air ? 'Hydra' : TYPE_TOWERS[k]; (v > 1 ? weak : resist).push(n); }
  if (d.shield) { if (!weak.includes('Tesla')) weak.unshift('Tesla'); if (!resist.includes('Railgun') && (d.res?.rail ?? 1) <= 1) resist.push('Railgun'); }
  if (d.armor >= 0.5) { if (!weak.includes('Railgun')) weak.push('Railgun'); if (!resist.includes('Vulcan')) resist.push('Vulcan'); }
  return { weak, resist };
}
