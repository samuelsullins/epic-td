import { buildMap, MISSIONS } from '../sim/maps';
import { BIOMES } from './biomes';
import { field } from './terrain';
/** Builds every map's terrain off the main thread, most urgent first. */
onmessage = (e: MessageEvent<string[]>) => { for (const id of e.data) { const m = MISSIONS.find(x => x.id === id)!; const f = field(buildMap(m), BIOMES[m.biome]); (postMessage as (m: unknown, t: Transferable[]) => void)({ id, f }, [f.H.buffer, f.T.buffer, f.N.buffer]); } };
