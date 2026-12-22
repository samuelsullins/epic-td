import { hexDist, hexLine, hexX, hexZ, neighbor } from '../core/hex';
import { RNG, noise2 } from '../core/math';
import type { TowerId } from './towers';
import type { Sim } from './sim';

export const GW = 24, GH = 15;
export const enum Cell { VOID, PATH, OPEN, BUILD, HIGH, ROCK, APRON }
export type BiomeId = 'desert' | 'jungle' | 'ice' | 'lava' | 'crystal' | 'storm' | 'orbit' | 'hive';

export interface Mission {
  id: string; name: string; biome: BiomeId; brief: string; tip: string; seed: number;
  core: [number, number]; paths: [number, number][][];
  open?: [number, number, number, number][];          // c0,r0,c1,r1 rectangles that are both walkable and buildable
  high?: [number, number, number][];                  // c,r,radius
  voids?: [number, number, number][];
  rockiness?: number;
  feat: { text: string; ok: (s: Sim) => boolean };
  credits: number; hp: number; growth: number; unlock?: TowerId; power?: PowerId; waves: string[];
}
export type PowerId = 'lance' | 'stasis' | 'strike' | 'surge';

// Wave shorthand: <enemy><count>/<seconds between>+<start delay>:<lane>
export const MISSIONS: Mission[] = [
  {
    id: 'landfall', name: 'Landfall', biome: 'desert', seed: 11, core: [21, 4],
    brief: 'The colony ship is down and the reactor is running. Something under the dunes heard it land.',
    feat: { text: 'Win with 7 towers or fewer', ok: s => s.stat.peak <= 7 },
    tip: 'High ground gives a tower 20% more range.',
    paths: [[[0, 3], [8, 3], [8, 11], [15, 11], [15, 4], [21, 4]]],
    high: [[11, 6, 1], [5, 7, 0], [18, 8, 0]],
    credits: 420, hp: 1, growth: 0.2, unlock: 'tesla', power: 'stasis',
    waves: [
      'sk8/.7', 'sk12/.45', 'dr8/1', 'sk16/.3, dr5/1.2+4', 'dr14/.75', 'ru8/.8, sk14/.3+5',
      'ca4/2.2, dr8/.9+4', 'sk36/.18, ru6/1+5', 'ca7/1.6, dr14/.6+3', 'dr12/.5, ti1/1+6, sk24/.25+9',
    ],
  },
  {
    id: 'glowmire', name: 'Glowmire', biome: 'jungle', seed: 23, core: [21, 10],
    brief: 'Everything in this swamp glows. Some of it is looking at you.',
    feat: { text: 'Win without building a Vulcan', ok: s => !s.stat.types.has('vulcan') },
    tip: 'Flyers skip the path and head straight for the core. Keep something near it that can shoot up.',
    paths: [[[0, 2], [6, 2], [6, 7], [12, 7], [12, 3], [18, 3], [18, 10], [21, 10]], [[0, 12], [9, 12], [9, 8]]],
    high: [[9, 4, 1], [15, 6, 1], [13, 10, 0]],
    credits: 480, hp: 1.2, growth: 0.19, unlock: 'inferno', power: 'strike',
    waves: [
      'dr8/.9', 'sk18/.35, sk10/.4+4:1', 'wi7/1.1', 'dr10/.7, ru8/.7+3:1', 'br4/2, sk12/.3+4:1', 'ca6/1.6, wi8/.8+4',
      'sk40/.16, dr10/.7+3:1', 'br7/1.4:1, ru12/.5+5', 'wi18/.5, ca6/1.4+2:1', 'dr24/.4, br6/1.2+4:1', 'ca9/1.1, wi14/.6+4, sk30/.2+8:1', 'BM1/1, dr16/.8+6:1, wi10/.8+16',
    ],
  },
  {
    id: 'whiteout', name: 'Whiteout', biome: 'ice', seed: 37, core: [12, 8],
    brief: 'The only fuel cache for a thousand kilometers is sitting in the middle of a glacier.',
    feat: { text: 'Shatter 45 chilled enemies', ok: s => s.stat.shatters >= 45 },
    tip: 'Chilled enemies take a Shatter hit from mortars, missiles and rails. It splashes too.',
    paths: [[[0, 1], [21, 1], [21, 12], [3, 12], [3, 5], [16, 5], [16, 8], [12, 8]], [[23, 6], [21, 6]]],
    high: [[8, 3, 0], [18, 3, 1], [6, 8, 1], [18, 9, 0]],
    credits: 560, hp: 1.3, growth: 0.1, unlock: 'hydra', power: 'surge',
    waves: [
      'dr12/.7', 'ru10/.6, sk14/.3+3:1', 'wa5/1.6', 'ca7/1.3, dr10/.6+3:1', 'wi8/.9, wa6/1.3+3', 'sk50/.14, ru10/.6+4:1',
      'wa9/1.1, dr10/.6+4:1', 'ti1/1, dr18/.5+3', 'br9/1, wi11/.7+4', 'wa10/.9:1, ca9/1.1+2', 'ru30/.28, sk40/.15+4:1', 'ti2/5, wa10/.9+4:1',
      'wi20/.45, br10/.9+3, ca10/1+5:1', 'ti3/4, wa14/.7+3:1, ru20/.4+12',
    ],
  },
  {
    id: 'caldera', name: 'Caldera', biome: 'lava', seed: 41, core: [22, 7],
    brief: 'A flat shelf of cooling basalt between two lava lakes. No path to speak of. You get to make one.',
    feat: { text: 'Build a maze at least 34 hexes long', ok: s => s.stat.route >= 34 },
    tip: 'You can build on open ground here. The swarm walks around your towers, so build them a maze.',
    paths: [[[0, 7], [5, 7]], [[18, 7], [22, 7]]],
    open: [[5, 2, 18, 12]], high: [[2, 4, 0], [2, 10, 0], [20, 4, 0], [20, 10, 0]], rockiness: 0.07,
    credits: 700, hp: 1.5, growth: 0.105, unlock: 'rail',
    waves: [
      'dr14/.6', 'sk30/.2, ru8/.6+4', 'bu7/1.1', 'ca9/1.1, me2/2+3', 'wi16/.5, bu6/1+3', 'dr26/.35, me3/2+3', 'wa10/.9, ru14/.4+4',
      'ti2/4, me3/1.5+2', 'bu16/.6, sk40/.15+3', 'br12/.8, wi18/.4+4', 'ca16/.7, me5/1.4+2', 'ru36/.22, wa10/.8+4', 'ti4/3, me5/1.5+3, wi20/.4+8',
      'CO1/1, dr24/.6+6, me2/3+10, ru16/.5+24',
    ],
  },
  {
    id: 'prism', name: 'Prism Flats', biome: 'crystal', seed: 53, core: [22, 4],
    brief: 'Salt and crystal to the horizon. The wind makes the ground sing, and it brings mantas.',
    feat: { text: 'Win without using powers', ok: s => s.stat.powers === 0 },
    tip: 'The swarm takes shortcuts across the open ground. Plug them with towers to force the long way round.',
    paths: [[[0, 11], [5, 11], [5, 3], [12, 3], [12, 11], [18, 11], [18, 4], [22, 4]]],
    open: [[6, 7, 11, 7], [13, 7, 17, 7]], high: [[8, 5, 0], [9, 9, 1], [15, 5, 1], [15, 9, 0], [20, 7, 0]],
    credits: 760, hp: 1.75, growth: 0.11, unlock: 'helios',
    waves: [
      'dr18/.5, ru8/.5+4', 'ma4/2', 'wa12/.8, sk30/.2+3', 'ca12/.9, wi14/.5+3', 'ma6/1.4, bu10/.8+2', 'ti3/3, me4/1.5+2', 'sk80/.1, ru20/.35+3',
      'br14/.7, ma6/1.2+4', 'wa20/.55, me5/1.2+2', 'ti5/2.4, wi24/.35+3', 'ma12/.9, ru30/.25+4', 'ca24/.5, me6/1.2+3, bu14/.6+6', 'sk100/.08, br14/.6+3',
      'ti6/2, wa18/.5+3, ma8/1+8', 'LV1/1, ma6/2+8, wi30/.4+14, ru24/.4+20',
    ],
  },
  {
    id: 'stormbreak', name: 'Stormbreak', biome: 'storm', seed: 67, core: [22, 7],
    brief: 'A mining rig in an acid sea, in a storm that has not stopped for four hundred years.',
    feat: { text: 'Win with only 3 types of tower', ok: s => s.stat.types.size <= 3 },
    tip: 'Two lanes. The strip of ground between them covers both.',
    paths: [[[0, 1], [7, 1], [7, 6], [13, 6], [13, 1], [19, 1], [19, 7], [22, 7]], [[0, 13], [7, 13], [7, 9], [13, 9], [13, 13], [19, 13], [19, 8]]],
    high: [[10, 3, 1], [10, 11, 1], [16, 7, 1], [16, 4, 0], [16, 10, 0]],
    credits: 950, hp: 2, growth: 0.13, unlock: 'nexus',
    waves: [
      'dr16/.5, dr16/.5:1', 'wa8/.9, ru14/.4+2:1', 'ae3/2, ca10/.9+1', 'wi20/.4, br8/.9+2:1', 'ti1/3, ti2/5+1:1, dr18/.5+4', 'ae4/1.6:1, dr26/.35+1:1, sk40/.15+3', 'ma6/1.5, bu7/1+2:1',
      'ca14/.7, ae3/1.8+1, me3/1.6+2', 'ru36/.2, ru36/.2:1', 'ti5/2.2, me6/1.2+2, wa16/.5+2:1', 'br20/.5, ma10/.9+3', 'ae6/1.3, ca20/.5+1, wa20/.5+2:1',
      'sk120/.07, sk80/.1:1, wi30/.3+4', 'ti7/1.8, ae6/1.4+2, me6/1.2+2', 'ma18/.7, ru40/.2+3:1', 'CO1/1, ae5/2+3, BM1/1+4:1, wi30/.35+12, ca20/.6+18',
    ],
  },
  {
    id: 'graveyard', name: 'Graveyard Orbit', biome: 'orbit', seed: 71, core: [12, 10],
    brief: 'What is left of the escort fleet. The reactor down here still works, so they are coming for it.',
    feat: { text: 'Call 10 waves early', ok: s => s.stat.early >= 10 },
    tip: 'Three short lanes. A Nexus in the right spot is worth three towers.',
    paths: [[[0, 3], [6, 3], [6, 9], [10, 11], [12, 10]], [[23, 3], [17, 3], [17, 9], [14, 11], [12, 10]], [[12, 0], [12, 2], [9, 2], [9, 5], [14, 5], [14, 7], [12, 8], [12, 10]]],
    high: [[11, 7, 0], [3, 6, 1], [20, 6, 1], [15, 1, 0]], voids: [[1, 11, 2], [22, 12, 2], [5, 0, 1], [20, 0, 1]],
    credits: 1650, hp: 2.05, growth: 0.125, unlock: 'singularity',
    waves: [
      'dr16/.5, dr16/.5:1', 'wa10/.7:2, sk40/.15', 'ma5/1.7, ru18/.4:1', 'ti1/1, ti1/1+4:1, me4/1.5+2:2, dr16/.5+2', 'bu6/1.3, br6/1.2:1, wi12/.6+2:2', 'ae4/1.6, ca16/.6+1, wa14/.6:1', 'sk90/.09, sk90/.09:1',
      'ti4/2, ae4/1.5+1, ma10/.9+2:1', 'ru32/.26, ru32/.26:1, me5/1.4:2', 'br18/.5:2, ca20/.5, wi30/.3+2', 'ti5/2:2, wa20/.5, ae5/1.4:1', 'ma20/.6, bu24/.4:1', 'LV1/1, dr40/.3, dr40/.3:1',
      'ti8/1.5, ti8/1.5:1, me8/1+2, me8/1+2:1', 'sk160/.05, br24/.4:1, ma14/.8:2', 'LV1/1, LV1/1+10:1, ae6/1.6:2, ti6/2+4, ti6/2+4:1',
    ],
  },
  {
    id: 'hive', name: 'The Hive', biome: 'hive', seed: 83, core: [22, 8],
    brief: 'You followed them home. Plant the reactor in the middle of the nest, and wait for the Queen to notice.',
    feat: { text: 'Kill the Queen within 150 seconds', ok: s => s.stat.bossFor <= 150 },
    tip: 'Everything you have. Save a full energy bar for the last wave.',
    paths: [[[0, 2], [4, 2], [4, 7]], [[0, 12], [4, 12], [4, 7]], [[4, 7], [6, 7]], [[15, 7], [17, 7], [17, 2], [21, 2], [21, 5], [22, 8]]],
    open: [[6, 3, 15, 11]], high: [[2, 5, 0], [2, 9, 0], [19, 5, 1], [19, 9, 0]], rockiness: 0.06,
    credits: 1500, hp: 2.8, growth: 0.18,
    waves: [
      'dr20/.4, dr20/.4:1', 'wa14/.6, ru20/.3:1', 'ca14/.7, me5/1.3+1, sk50/.12:1', 'ma12/.9, bu14/.6:1', 'ti4/2, ae4/1.5+1:1', 'br18/.5, wi30/.3:1', 'BM1/1, sk60/.12:1', 'wa24/.45, me8/1:1, ae5/1.3+1',
      'ru50/.15, ru50/.15:1', 'ti8/1.4, me8/1:1', 'ma24/.5, wi40/.25+2:1', 'ca36/.35, ae8/1:1', 'CO1/1, bu24/.4:1, me6/1+2', 'sk200/.04, br24/.4:1', 'ti10/1.2, wa30/.35:1, ae8/1.1+1', 'LV1/1, ma14/.8+4:1, ru30/.25+6',
      'CO1/1, BM1/1+8:1, me5/1.5+5', 'ti16/.9, ae10/1:1, ru60/.15+4', 'sk200/.04, ma30/.4:1, ca30/.4+3', 'QU1/1, ti8/3+8:1, ae8/2+10, wi40/.4+20:1, ti8/3+40, me8/2+42:1',
    ],
  },
];
export const missionById = (id: string) => MISSIONS.find(m => m.id === id)!;

export interface BoardMap { w: number; h: number; cells: Uint8Array; spawns: [number, number][]; core: [number, number]; mission: Mission; onPath: Uint8Array; }
export const idx = (c: number, r: number) => r * GW + c;
export const inB = (c: number, r: number) => c >= 0 && r >= 0 && c < GW && r < GH;

export function buildMap(m: Mission): BoardMap {
  const cells = new Uint8Array(GW * GH).fill(Cell.ROCK), onPath = new Uint8Array(GW * GH), rng = new RNG(m.seed);
  const path: [number, number][] = [];
  for (const p of m.paths) for (let i = 0; i < p.length - 1; i++) for (const c of hexLine(p[i][0], p[i][1], p[i + 1][0], p[i + 1][1])) path.push(c);
  const openAt = (c: number, r: number) => m.open?.some(o => c >= o[0] && c <= o[2] && r >= o[1] && r <= o[3]);
  for (let r = 0; r < GH; r++) for (let c = 0; c < GW; c++) {
    let d = 99; for (const p of path) d = Math.min(d, hexDist(c, r, p[0], p[1]));
    if (m.open) for (const o of m.open) d = Math.min(d, Math.max(o[0] - c, c - o[2], o[1] - r, r - o[3], 0) + 0.5);
    const n = noise2(c * 0.55 + m.seed, r * 0.55 + m.seed * 3);
    const edge = Math.min(c, GW - 1 - c, r, GH - 1 - r);
    let k = d <= 1 ? Cell.BUILD : d <= 2 ? (n < 0.68 ? Cell.BUILD : Cell.ROCK) : d <= 3 ? (n < 0.42 ? Cell.BUILD : Cell.ROCK) : (n < 0.45 ? Cell.VOID : Cell.ROCK);
    if (k === Cell.BUILD && d >= 1 && rng.next() < 0.07) k = Cell.ROCK;
    if (edge === 0 && k === Cell.BUILD && d > 1) k = Cell.ROCK;
    cells[idx(c, r)] = k;
  }
  for (const [vc, vr, rad] of m.voids ?? []) for (let r = 0; r < GH; r++) for (let c = 0; c < GW; c++) if (hexDist(c, r, vc, vr) <= rad) cells[idx(c, r)] = Cell.VOID;
  for (const [hc, hr, rad] of m.high ?? []) for (let r = 0; r < GH; r++) for (let c = 0; c < GW; c++) if (hexDist(c, r, hc, hr) <= rad) cells[idx(c, r)] = Cell.HIGH;
  for (let r = 0; r < GH; r++) for (let c = 0; c < GW; c++) if (openAt(c, r)) cells[idx(c, r)] = Cell.OPEN;
  if (m.rockiness) for (let r = 0; r < GH; r++) for (let c = 0; c < GW; c++) if (openAt(c, r) && r !== 7 && rng.next() < m.rockiness) cells[idx(c, r)] = Cell.ROCK;
  for (let d = 0; d < 6; d++) { const [c, r] = neighbor(m.core[0], m.core[1], d); if (inB(c, r)) cells[idx(c, r)] = Cell.APRON; }
  for (const [c, r] of path) { if (!openAt(c, r)) cells[idx(c, r)] = Cell.PATH; onPath[idx(c, r)] = 1; }
  const spawns = m.paths.filter(p => p[0][0] === 0 || p[0][0] === GW - 1 || p[0][1] === 0 || p[0][1] === GH - 1).map(p => p[0]);
  return { w: GW, h: GH, cells, spawns, core: m.core, mission: m, onPath };
}
export const cellX = (i: number) => hexX(i % GW, (i / GW) | 0);
export const cellZ = (i: number) => hexZ((i / GW) | 0);
