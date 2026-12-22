// Headless balance runs: npx tsx tools/balance.ts <missions|all> <difficulties> <seeds> <skill 0..1> [endless]
import { MISSIONS } from '../src/sim/maps';
import { Sim, Difficulty } from '../src/sim/sim';
import { Bot } from '../src/sim/bot';
import { TowerId } from '../src/sim/towers';

const only = process.argv[2]?.split(',') ?? ['all'];
const diffs = (process.argv[3] ?? '0,1,2').split(',').map(Number);
const seeds = +(process.argv[4] ?? 3), skill = +(process.argv[5] ?? 1), endless = process.argv[6] === 'endless';
const unlocked: TowerId[] = ['vulcan', 'mortar', 'cryo'];

for (const m of MISSIONS) {
  if (only.includes('all') || only.includes(m.id)) for (const diff of diffs) {
    const rows: string[] = [], agg: Record<string, [number, number]> = {};
    let ms = 0, ticks = 0, left = MISSIONS.indexOf(m) * 3;
    const research: Record<string, number> = {};
    for (const id of ['credits', 'ballistics', 'ordnance', 'salvage', 'optics', 'assembly', 'capacitors'])
      for (let l = 1; l <= 3; l++) if (left >= l) { research[id] = l; left -= l; }
    for (let s = 0; s < seeds; s++) {
      const sim = new Sim(m, { diff: diff as Difficulty, seed: s * 31 + 5, research, endless });
      const bot = new Bot(sim, unlocked, true, false, skill), coreBy: string[] = [], leaks: Record<string, number> = {};
      let lw = 0; const t0 = performance.now();
      while (!sim.over && sim.time < (endless ? 6000 : 2400)) {
        bot.step(); sim.step(); ticks++; for (const ev of sim.events) if (ev.k === 'leak') { const k = `${ev.e.type}@${sim.wave}`; leaks[k] = (leaks[k] ?? 0) + 1; } sim.events.length = 0;
        if (sim.wave !== lw) { lw = sim.wave; coreBy.push(String(sim.core)); }
      }
      ms += performance.now() - t0;
      for (const t of sim.towers) { const a = (agg[t.type] ??= [0, 0]); a[0] += t.dealt; a[1] += t.spent; }
      rows.push(`${sim.over === 1 ? 'WIN ' : 'LOSE'} core ${sim.core} w${sim.wave} t${Math.round(sim.time)}s towers ${sim.towers.length} left$${Math.round(sim.credits)} earned ${sim.earned} [${coreBy.join(' ')}] leaks: ${Object.entries(leaks).map(([k, v]) => k + 'x' + v).join(' ')}`);
    }
    console.log(`\n${m.name} D${diff}  (${(ms / ticks * 1000).toFixed(1)}us/tick)`);
    rows.forEach(r => console.log('  ' + r));
    console.log('  dmg/credit: ' + Object.entries(agg).map(([k, v]) => k + ' ' + (v[0] / v[1]).toFixed(0)).join(', '));
  }
  if (m.unlock) unlocked.push(m.unlock);
}
