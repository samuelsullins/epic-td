import { RESEARCH, ResearchState } from './sim/research';
import { MISSIONS } from './sim/maps';
import type { TowerId } from './sim/towers';
import type { PowerId } from './sim/maps';
export interface Save { v: 1; clear: Record<string, [number, number, number]>; research: ResearchState; endless: Record<string, number>; seen: string[]; feats: string[]; hints: boolean; set: { ui: number; master: number; sfx: number; music: number; quality: 'auto' | 'low' | 'medium' | 'high' | 'ultra'; shake: boolean; numbers: boolean; flash: boolean }; }
const KEY = 'hivebreak-save';
const fresh = (): Save => ({ v: 1, clear: {}, research: {}, endless: {}, seen: [], feats: [], hints: true, set: { ui: 1, master: 0.8, sfx: 0.9, music: 0.6, quality: 'auto', shake: !matchMedia('(prefers-reduced-motion: reduce)').matches, numbers: true, flash: true } });
/** Keep whatever is usable from a stored save; anything malformed falls back to its default. */
function clean(s: any): Save {
  const f = fresh(), obj = (v: any): Record<string, any> => v && typeof v === 'object' && !Array.isArray(v) ? v : {}, num = (v: any, d = 0, hi = 1e9) => typeof v === 'number' && isFinite(v) ? Math.max(0, Math.min(hi, v)) : d;
  s = obj(s);
  for (const [k, v] of Object.entries(obj(s.clear))) if (Array.isArray(v)) f.clear[k] = [num(v[0], 0, 3), num(v[1], 0, 3), num(v[2], 0, 3)];
  for (const n of RESEARCH) { const v = num(obj(s.research)[n.id], 0, n.max); if (v) f.research[n.id] = Math.floor(v); }
  for (const [k, v] of Object.entries(obj(s.endless))) f.endless[k] = num(v);
  for (const k of ['seen', 'feats'] as const) if (Array.isArray(s[k])) f[k] = s[k].filter((x: any) => typeof x === 'string');
  if (typeof s.hints === 'boolean') f.hints = s.hints;
  const t = obj(s.set), d = f.set; d.master = num(t.master, d.master, 1); d.sfx = num(t.sfx, d.sfx, 1); d.music = num(t.music, d.music, 1); d.ui = Math.max(0.8, num(t.ui, d.ui, 1.4));
  if (['auto', 'low', 'medium', 'high', 'ultra'].includes(t.quality)) d.quality = t.quality;
  for (const k of ['shake', 'numbers', 'flash'] as const) if (typeof t[k] === 'boolean') d[k] = t[k];
  return f;
}
export const save: Save = (() => { try { return clean(JSON.parse(localStorage.getItem(KEY) ?? '')); } catch { return fresh(); } })();
export const store = () => { try { localStorage.setItem(KEY, JSON.stringify(save)); } catch { /* private mode */ } };
export const wipe = () => { const s = save.set; Object.assign(save, fresh(), { set: s }); store(); };
/** stars per mission: up to 3 on Normal, plus 1 each for Veteran, Nightmare and the mission challenge */
export const starsOf = (id: string) => { const c = save.clear[id]; return c ? c[0] + (c[1] ? 1 : 0) + (c[2] ? 1 : 0) + (save.feats.includes(id) ? 1 : 0) : 0; };
export const starsTotal = () => MISSIONS.reduce((a, m) => a + starsOf(m.id), 0);
export const starsSpent = () => RESEARCH.reduce((a, n) => a + n.cost.slice(0, save.research[n.id] ?? 0).reduce((x, y) => x + y, 0), 0);
export const cleared = (id: string) => { const c = save.clear[id]; return !!c && (c[0] > 0 || c[1] > 0 || c[2] > 0); };
export const missionOpen = (i: number) => i === 0 || cleared(MISSIONS[i - 1].id);
export const towersOpen = (): TowerId[] => ['vulcan', 'mortar', 'cryo', ...MISSIONS.filter(m => m.unlock && cleared(m.id)).map(m => m.unlock!)] as TowerId[];
export const powersOpen = (): PowerId[] => ['lance', ...MISSIONS.filter(m => m.power && cleared(m.id)).map(m => m.power!)] as PowerId[];
