export type Vec = { x: number; y: number };

export type UnitKind =
  | 'scout'
  | 'brawler'
  | 'heavy'
  | 'hunter'
  | 'boomer'
  | 'splitter'
  | 'mite'
  | 'shield'
  | 'phantom'
  | 'disabler'
  | 'offroad'
  | 'juggernaut'
  | 'behemoth'
  | 'decoy'
  | 'laser'
  | 'lobber';

export type TowerKind =
  | 'gun' | 'swarm' | 'arc' | 'railgun' | 'hive' | 'emp' | 'lockon' | 'bertha' | 'ciws' | 'bastion';

export type Side = 'atk' | 'def';
export type AbilityKind = 'nitro' | 'blackout' | 'carpet' | 'overclock' | 'deepfreeze' | 'orbital';
export type GameMode = 'pvp' | 'soloDef' | 'soloAtk';

export interface AttackSpec {
  type?: 'disable';
  damage: number;
  range: number;
  cooldown: number; // s
  duration?: number; // s of disable on tower
  volley: number; // shots per volley
  projectile: 'bullet' | 'missile' | 'bigmissile'; // bullets can't be intercepted by CIWS
  splash?: number; // big missiles: also hit neighboring towers
}

export interface UnitDef {
  kind: UnitKind;
  name: string;
  cost: number;
  hp: number;
  speed: number; // px/s along path
  leakDamage: number;
  bounty: number;
  radius: number;
  desc: string;
  tag: string; // one-word role shown on the card
  boss?: 'mini' | 'big';
  attack?: AttackSpec;
  attack2?: AttackSpec; // behemoth: second weapon system
  aura?: { radius: number; damageMult: number; hps: number }; // aegis: shield + field repairs
  slowResist?: number; // 0..1
  deathBlast?: { radius: number; damage: number }; // boomer: hurts towers when killed
  splitInto?: { kind: UnitKind; count: number }; // splitter
  intercept?: { range: number; cooldown: number }; // behemoth: downs defender missiles
  phase?: { visibleT: number; hiddenT: number }; // phantom: pulses untargetable
  offroad?: boolean; // ignores the path, drives straight for the base
  hidden?: boolean; // spawn-only units (mites) — not purchasable
  taunt?: boolean; // decoy: towers must shoot it first
  lockon?: { range: number; dps: number }; // optic: burns one tower until it's gone
}

export interface TowerLevel {
  cost: number; // cost to reach this level (L1 = build cost)
  hp: number; // tower durability (upgrading heals to the new max)
  range: number;
  damage: number;
  cooldown: number; // s between shots/volleys
  splash?: number;
  volley?: number; // missiles per volley (swarm)
  slowPct?: number; // emp
  slowDur?: number;
  freezeDur?: number; // emp L2+: pulse also flash-freezes
  interceptPerSec?: number; // ciws
  shieldMult?: number; // bastion: damage multiplier for towers in range
  heal?: number; // bastion: hp/s restored to nearby towers
  drones?: number; // hive
  stings?: number; // hive
  chains?: number; // arc
  chainRange?: number; // arc
  dps?: number; // lockon
  pierce?: number; // railgun: tanks skewered per shot
}

export interface TowerDef {
  kind: TowerKind;
  name: string;
  short: string;
  desc: string;
  tag: string;
  levels: TowerLevel[]; // length 3
}

export interface AbilityDef {
  kind: AbilityKind;
  side: Side;
  name: string;
  desc: string;
  pips: number;
  targeted?: boolean;
}

// ---- wave drafting ----
export interface WaveEntry {
  kind: UnitKind;
}

// ---- live entities (sim) ----

export interface Tank {
  id: number;
  kind: UnitKind;
  hp: number;
  maxHp: number;
  dist: number; // distance along path (offroad: progress proxy)
  pos: Vec;
  angle: number;
  turretAngle: number;
  slow: { mult: number; t: number };
  attackCd: number;
  attackCd2: number;
  interceptCd: number;
  phaseT: number;
  ghosted: boolean;
  freezeT: number;
  offStart?: number;
  lockTower?: number; // optic's victim
  flash: number; // damage flash timer
  dead: boolean;
  leaked: boolean;
}

export interface Tower {
  id: number;
  kind: TowerKind;
  level: number; // 1..3
  slot: number;
  hp: number;
  maxHp: number;
  pos: Vec;
  cooldown: number;
  angle: number;
  disableT: number; // hexed / blacked out
  recoil: number;
  invested: number; // bricks spent (for sell)
  dronesOut: number;
  rechargeT: number;
  lockTank?: number;
  hitFlash: number;
}

export type ProjectileKind =
  | 'bullet'
  | 'missile'
  | 'bigmissile'
  | 'tankmissile'
  | 'tankbigmissile'
  | 'tankbullet'
  | 'interceptor'
  | 'tankinterceptor'
  | 'drone';

export interface Projectile {
  id: number;
  kind: ProjectileKind;
  pos: Vec;
  vel: Vec;
  speed: number;
  turnRate: number;
  targetTank?: number;
  targetTower?: number;
  targetProjectile?: number;
  damage: number;
  splash?: number;
  effect?: { type: 'disable'; duration: number };
  src?: number; // tower id that fired it
  life: number;
  dead: boolean;
  wobblePhase?: number;
  stingsLeft?: number;
  droneState?: 'hunt' | 'return';
  homeTower?: number;
  stingCd?: number;
}

export interface Strike {
  pos: Vec;
  t: number; // seconds until impact
  damage: number;
  radius: number;
  vs: 'tanks' | 'towers';
  big: boolean;
}

export type SimEvent =
  | { type: 'explosion'; pos: Vec; size: number }
  | { type: 'shockwave'; pos: Vec; radius: number }
  | { type: 'muzzle'; pos: Vec; angle: number; tower: TowerKind }
  | { type: 'intercept'; pos: Vec }
  | { type: 'kill'; pos: Vec; bounty: number; kind: UnitKind; angle: number }
  | { type: 'leak'; damage: number; kind: UnitKind }
  | { type: 'pulse'; pos: Vec; radius: number; freeze: boolean }
  | { type: 'zap'; points: Vec[] }
  | { type: 'rail'; from: Vec; to: Vec }
  | { type: 'bigHit'; pos: Vec; damage: number; onTower: boolean }
  | { type: 'towerHit'; towerId: number }
  | { type: 'towerDestroyed'; pos: Vec; towerId: number; kind: TowerKind; salvage: number }
  | { type: 'spawn'; kind: UnitKind }
  | { type: 'ability'; side: Side; ability: AbilityKind; pos?: Vec }
  | { type: 'bomber'; y: number; xs: number[] }
  | { type: 'orbitalWarn'; pos: Vec; radius: number; delay: number }
  | { type: 'strike'; pos: Vec; radius: number; big: boolean }
  | { type: 'waveEnd' }
  | { type: 'sfx'; name: string };

export type Phase =
  | 'title'
  | 'roundIntro'
  | 'defendBuild'
  | 'handoffToAttacker'
  | 'waveBuild'
  | 'handoffToCombat'
  | 'countdown'
  | 'combat'
  | 'summary'
  | 'gameOver';
