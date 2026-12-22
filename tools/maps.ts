import { MISSIONS, buildMap, GW, GH, idx } from '../src/sim/maps';
import { Sim } from '../src/sim/sim';
const CH = [' ', '#', '~', '.', '^', 'x', 'o'];
for (const m of MISSIONS) { const b = buildMap(m); const s = new Sim(m, {}); console.log('\n' + m.name, 'spawns', b.spawns.map(p => p + ' len ' + s.dist[idx(p[0], p[1])]).join(' | '));
  const cnt: any = {}; for (let r = 0; r < GH; r++) { let l = r & 1 ? ' ' : ''; for (let c = 0; c < GW; c++) { const k = b.cells[idx(c, r)]; cnt[CH[k]] = (cnt[CH[k]] || 0) + 1; l += (b.spawns.some(p => p[0] === c && p[1] === r) ? 'S' : c === b.core[0] && r === b.core[1] ? 'C' : CH[k]) + ' '; } console.log(l); } console.log(JSON.stringify(cnt)); }
