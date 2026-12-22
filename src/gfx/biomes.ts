import type { BiomeId } from '../sim/maps';
export type Prop = 'rock' | 'spire' | 'crystal' | 'shard' | 'shroom' | 'frond' | 'tusk' | 'egg' | 'wreck' | 'column' | 'pipe';
export interface Biome {
  key?: string;
  ground: number; ground2: number; pad: number; rock: number; rock2: number; accent: number; accentE: number; rough: number; snow?: number; metalPad?: number;
  sun: [number, number, number]; sunCol: number; sunI: number; skyTop: number; skyHor: number; skyLow: number; env: number; stars: number; aurora?: number; nebula?: number; planet?: { dir: [number, number, number]; r: number; c1: number; c2: number; ring?: number }; clouds: number;
  fog: number; fogD: number; fogH: number; fogBase: number; shaft: number;
  liquid?: { kind: 'water' | 'lava' | 'goo' | 'ice'; level: number; a: number; b: number; e: number; wave: number };
  props: [Prop, number, number][]; propCol: number; propGlow: number; clutter: 'pebble' | 'grass' | 'shard' | 'none'; clutterCol: number; clutterGlow: number;
  weather: 'dust' | 'spore' | 'snow' | 'ember' | 'glint' | 'rain' | 'debris' | 'drip'; weatherCol: number; lightning?: boolean;
  lift: number; gain: number; sat: number; contrast: number; exposure: number; outer: number; relief: number; hemi: [number, number, number]; haze: number; hazeCol: number;
}
export const BIOMES: Record<BiomeId, Biome> = {
  desert: {
    ground: 0x6b5a50, ground2: 0x4c4043, pad: 0xd6b084, rock: 0x94604c, rock2: 0x6c443e, accent: 0xff7a30, accentE: 0, rough: 0.92,
    sun: [-0.62, 0.42, 0.42], sunCol: 0xffdcb0, sunI: 4.4, skyTop: 0x2a3a5c, skyHor: 0xf09a5a, skyLow: 0x7a4434, env: 0.75, stars: 0.25, planet: { dir: [0.5, 0.35, -0.8], r: 0.26, c1: 0xd8a07a, c2: 0x7a4a5a, ring: 0xe8c8a0 }, clouds: 0.35,
    fog: 0x6a3a2a, fogD: 0.009, fogH: 3.2, fogBase: -0.5, shaft: 0.42, props: [['rock', 0.28, 1], ['spire', 0.35, 1.1]], propCol: 0x8a5a48, propGlow: 0xff8040, clutter: 'pebble', clutterCol: 0x9a6040, clutterGlow: 0,
    weather: 'dust', weatherCol: 0xffc090, lift: 0x020103, gain: 0xfff6ee, sat: 1.1, contrast: 1.1, exposure: 0.95, outer: 1, relief: 1.2, hemi: [0x86a8e0, 0x8a5a40, 1.15], haze: 0.11, hazeCol: 0x54302a,
  },
  jungle: {
    ground: 0x7a6684, ground2: 0x54486a, pad: 0x4e7a58, rock: 0x3e5058, rock2: 0x24303e, accent: 0x30ffc0, accentE: 1.1, rough: 0.8,
    sun: [0.45, 0.62, -0.5], sunCol: 0xa8c8ff, sunI: 3.2, skyTop: 0x040a1c, skyHor: 0x12444a, skyLow: 0x061418, env: 0.75, stars: 0.9, nebula: 0x204a70, planet: { dir: [-0.5, 0.45, -0.75], r: 0.2, c1: 0x9ad0e0, c2: 0x2a5a80 }, clouds: 0.3,
    fog: 0x0c2e34, fogD: 0.018, fogH: 1.7, fogBase: -0.6, shaft: 0.55, liquid: { kind: 'goo', level: -0.62, a: 0x04302e, b: 0x18c8a0, e: 0.55, wave: 0.5 }, props: [['shroom', 0.5, 1], ['frond', 0.45, 1], ['rock', 0.35, 0.8]], propCol: 0x3a4a6a, propGlow: 0x40ffd0, clutter: 'grass', clutterCol: 0x1c6a50, clutterGlow: 0x127050,
    weather: 'spore', weatherCol: 0x80ffd8, lift: 0x000204, gain: 0xf4fff8, sat: 1.12, contrast: 1.1, exposure: 1.25, outer: 0.4, relief: 1, hemi: [0x5a90c0, 0x1c4a44, 1.1], haze: 0.12, hazeCol: 0x061c24,
  },
  ice: {
    ground: 0x50688a, ground2: 0x3a4c6c, pad: 0xd2dfec, rock: 0x6c84a4, rock2: 0x40526e, accent: 0x60d0ff, accentE: 0.35, rough: 0.55, snow: 1,
    sun: [0.68, 0.36, 0.42], sunCol: 0xffc8a8, sunI: 3.7, skyTop: 0x081432, skyHor: 0x6a80b0, skyLow: 0x30405a, env: 0.62, stars: 0.9, aurora: 0x40ffb0, clouds: 0.15,
    fog: 0x3c5478, fogD: 0.01, fogH: 2.6, fogBase: -0.6, shaft: 0.4, liquid: { kind: 'ice', level: -0.8, a: 0x103050, b: 0x70b8e0, e: 0, wave: 0.05 }, props: [['shard', 0.7, 1.1], ['rock', 0.5, 1]], propCol: 0x8ab8dc, propGlow: 0x70d8ff, clutter: 'shard', clutterCol: 0xb0dcf4, clutterGlow: 0,
    weather: 'snow', weatherCol: 0xffffff, lift: 0x000206, gain: 0xf4faff, sat: 1.1, contrast: 1.1, exposure: 0.82, outer: 0.7, relief: 1.2, hemi: [0x88a8f0, 0x5a78a0, 0.8], haze: 0.09, hazeCol: 0x2c4468,
  },
  lava: {
    ground: 0x6e605e, ground2: 0x4c4244, pad: 0x8a7c78, rock: 0x4c4042, rock2: 0x2c2528, accent: 0xff5010, accentE: 2.6, rough: 0.75,
    sun: [-0.5, 0.55, -0.4], sunCol: 0xffc8a0, sunI: 3.2, skyTop: 0x120808, skyHor: 0x8a2a10, skyLow: 0x3a1008, env: 0.62, stars: 0.1, clouds: 0.95,
    fog: 0x42160a, fogD: 0.014, fogH: 2.4, fogBase: -0.8, shaft: 0.42, liquid: { kind: 'lava', level: -0.55, a: 0x1a0604, b: 0xff5a10, e: 1.35, wave: 0.25 }, props: [['spire', 0.65, 1.1], ['rock', 0.6, 1], ['column', 0.4, 1]], propCol: 0x2e2628, propGlow: 0xff5a18, clutter: 'pebble', clutterCol: 0x2a2224, clutterGlow: 0,
    weather: 'ember', weatherCol: 0xff8a40, lift: 0x040001, gain: 0xfff4ec, sat: 1.12, contrast: 1.12, exposure: 1.1, outer: 0.3, relief: 1.5, hemi: [0x7a88b0, 0x8a3018, 1.0], haze: 0.11, hazeCol: 0x2c0e0a,
  },
  crystal: {
    ground: 0x5a5a86, ground2: 0x403e68, pad: 0xd8cadc, rock: 0x6c5c94, rock2: 0x443c6c, accent: 0x60d8ff, accentE: 0.6, rough: 0.5,
    sun: [0.55, 0.4, 0.55], sunCol: 0xffe0c8, sunI: 3.6, skyTop: 0x1a1450, skyHor: 0xf08aa8, skyLow: 0x5a3a70, env: 0.72, stars: 0.5, nebula: 0x7a3a90, planet: { dir: [-0.55, 0.32, -0.77], r: 0.36, c1: 0xf0b8c8, c2: 0x8a4a9a, ring: 0xffd8e8 }, clouds: 0.3,
    fog: 0x4a3464, fogD: 0.009, fogH: 2.6, fogBase: -0.6, shaft: 0.42, liquid: { kind: 'water', level: -0.42, a: 0x2a2458, b: 0xc890d8, e: 0, wave: 0.12 }, props: [['crystal', 0.95, 1.15], ['rock', 0.3, 0.8]], propCol: 0x7a5ae0, propGlow: 0x8a70ff, clutter: 'shard', clutterCol: 0xc890ff, clutterGlow: 0x9040e0,
    weather: 'glint', weatherCol: 0xffd0ff, lift: 0x020004, gain: 0xfff6fc, sat: 1.08, contrast: 1.08, exposure: 0.88, outer: 0.25, relief: 0.8, hemi: [0x90b0f0, 0x705a90, 0.95], haze: 0.09, hazeCol: 0x46386c,
  },
  storm: {
    ground: 0x3e4648, ground2: 0x2c3438, pad: 0x7e8a88, rock: 0x4e5c60, rock2: 0x2c383c, accent: 0xb8ff30, accentE: 0.8, rough: 0.35, metalPad: 0.7,
    sun: [0.4, 0.7, 0.35], sunCol: 0xa8c8d8, sunI: 2.8, skyTop: 0x0c1418, skyHor: 0x3c5458, skyLow: 0x1c2c2c, env: 0.85, stars: 0, clouds: 1,
    fog: 0x1c3032, fogD: 0.02, fogH: 3.4, fogBase: -0.8, shaft: 0.35, liquid: { kind: 'goo', level: -0.85, a: 0x0c2418, b: 0x7ac020, e: 0.35, wave: 1.3 }, props: [['pipe', 0.45, 1], ['rock', 0.6, 1.1], ['column', 0.35, 1]], propCol: 0x46545a, propGlow: 0xc0ff40, clutter: 'pebble', clutterCol: 0x3a464a, clutterGlow: 0,
    weather: 'rain', weatherCol: 0xb0d8e8, lightning: true, lift: 0x000202, gain: 0xf2fdfb, sat: 1.1, contrast: 1.12, exposure: 1.2, outer: 0.2, relief: 1, hemi: [0x90b0c0, 0x3c5040, 1.0], haze: 0.11, hazeCol: 0x142426,
  },
  orbit: {
    ground: 0x5a4634, ground2: 0x3c3030, pad: 0x9aa2ae, rock: 0x646270, rock2: 0x3a3a48, accent: 0x50a0ff, accentE: 0.9, rough: 0.6, metalPad: 0.8,
    sun: [-0.7, 0.4, 0.2], sunCol: 0xfff0e0, sunI: 4.2, skyTop: 0x02030a, skyHor: 0x080a1c, skyLow: 0x02030a, env: 0.5, stars: 1.6, nebula: 0x5030a0, planet: { dir: [-0.36, -0.44, -0.82], r: 0.2, c1: 0xb8d0e8, c2: 0x174a8a }, clouds: 0,
    fog: 0x0a0c20, fogD: 0, fogH: 2, fogBase: -1, shaft: 0.2, props: [['wreck', 0.7, 1], ['rock', 0.5, 0.9], ['pipe', 0.35, 1]], propCol: 0x7a7c88, propGlow: 0x60a8ff, clutter: 'pebble', clutterCol: 0x4a4a54, clutterGlow: 0,
    weather: 'debris', weatherCol: 0xc0d0ff, lift: 0x000004, gain: 0xfafcff, sat: 1.1, contrast: 1.1, exposure: 0.92, outer: 0, relief: 1, hemi: [0x5070c0, 0x30305a, 0.8], haze: 0, hazeCol: 0x0a0c20,
  },
  hive: {
    ground: 0x4a2c3c, ground2: 0x301c2c, pad: 0x9a6a62, rock: 0x6a3444, rock2: 0x3c1c2c, accent: 0xff2a50, accentE: 1.7, rough: 0.62,
    sun: [0.3, 0.72, -0.45], sunCol: 0xffd0b0, sunI: 3.2, skyTop: 0x10040a, skyHor: 0x5a1428, skyLow: 0x200810, env: 0.65, stars: 0, nebula: 0x801030, clouds: 0.8,
    fog: 0x3a0c1a, fogD: 0.017, fogH: 2.3, fogBase: -0.6, shaft: 0.5, liquid: { kind: 'goo', level: -0.6, a: 0x2a0610, b: 0xe0a020, e: 0.5, wave: 0.35 }, props: [['tusk', 0.8, 1.1], ['egg', 0.45, 1], ['rock', 0.2, 0.8]], propCol: 0x7a3a44, propGlow: 0xff5030, clutter: 'grass', clutterCol: 0x7a2038, clutterGlow: 0xff3050,
    weather: 'drip', weatherCol: 0xff9060, lift: 0x040001, gain: 0xfff2f0, sat: 1.1, contrast: 1.1, exposure: 1.15, outer: 0.6, relief: 1.3, hemi: [0x8a80c0, 0x702838, 0.9], haze: 0.11, hazeCol: 0x220812,
  },
};
for (const k in BIOMES) BIOMES[k as BiomeId].key = k;
