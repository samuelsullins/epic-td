import type { EnemyId } from './sim/enemies';
import { Bot } from './sim/bot';
import { MISSIONS } from './sim/maps';
import { TOWER_ORDER } from './sim/towers';
import type { Game } from './game';
/** dev-only staging: jump into any mission with a battle already running */
export function stage(g: Game, m: number, seconds = 90, credits = 0, diff: 0 | 1 | 2 = 0) { g.dev = true; g.allOpen = true; g.startMission(MISSIONS[m], diff, false); g.rig.stop(); g.frame(0.001); const s = g.sim; s.credits += credits; s.mute = true; const b = new Bot(s, TOWER_ORDER, true); for (let i = 0; i < seconds * 60 && !s.over; i++) { b.step(); s.step(); } s.mute = false; s.events.length = 0; g.bot = new Bot(s, TOWER_ORDER, true); return { wave: s.wave, core: s.core, towers: s.towers.length, over: s.over }; }
/** line up creatures or towers on the board for a portrait */
export function parade(g: Game, ids: EnemyId[], m = 0, x0 = 16, z0 = 10, gap = 2, yaw = 0.5) { stage(g, m, 0, 0); g.bot = null; const s = g.sim; ids.forEach((id, i) => { const e = s.spawn(id, 0); e.x = x0 + i * gap; e.z = z0; e.y = e.def.air ? 1.6 : 0.55; e.dir = yaw; }); s.events.length = 0; for (let i = 0; i < 40; i++) { g.view.snapshot(); for (const e of s.enemies) { const v = g.view.evOf(e); v.yaw = yaw; v.born = 2; v.anim += 0.1; } } g.paused = true; document.body.classList.add('clean'); }
