import { create } from 'zustand';
import {
  ABILITIES, COMBO_WINDOW, ROUNDS, START_LIVES, TOWERS, UNITS,
  attackerBudget, comboBonus, defenderCatchUp, defenderIncome, DEF_START_BRICKS, LEAK_REWARD, SELL_RATIO,
  SHUTOUT_PITY,
} from '../game/config';
import { Renderer } from '../game/renderer';
import { Sim } from '../game/sim';
import { MAP, generateMap, randomSeed } from '../game/map';
import { applyMap } from '../game/path';
import { setMusicIntensity, sfx } from '../game/audio';
import {
  aiDefenderChoice, aiDraftWave, aiUseAbilities, newDefenderMemory, rememberWave,
} from '../game/ai';
import type {
  AbilityKind, GameMode, Phase, Side, Tower, TowerKind, UnitKind, Vec, WaveEntry,
} from '../game/types';

export const sim = new Sim();
export const renderer = new Renderer();

export type Selection =
  | { kind: 'slot'; slot: number }
  | { kind: 'tower'; towerId: number; slot: number }
  | null;

export interface MvpData { kind: TowerKind; damage: number; kills: number }

export interface SummaryData {
  round: number;
  livesLost: number;
  bountyEarned: number;
  attackerReward: number;
  pity: boolean;
  kills: number;
  bestCombo: number;
  towersLost: number;
  mvp: MvpData | null;
}

export interface MatchStats {
  kills: number;
  towersLost: number;
  bestCombo: number;
  bricksEarned: number;
  dmgByKind: Partial<Record<TowerKind, number>>;
}

export interface Banner { id: number; text: string; sub?: string; tone: 'atk' | 'def' | 'ink' | 'boss' }

export const COUNTDOWN_GO_MS = 1800;

interface GameState {
  mode: GameMode;
  phase: Phase;
  round: number;
  lives: number;
  defBricks: number;
  atkBricks: number;
  draft: WaveEntry[];

  speed: number;
  paused: boolean;
  waveSize: number;
  tanksRemaining: number;
  countdownAt: number;

  livesLostThisWave: number;
  bountyThisWave: number;
  killsThisWave: number;
  bestComboThisWave: number;
  combo: number;
  lastSummary: SummaryData | null;
  match: MatchStats;

  charge: Record<Side, number>;
  armed: { side: Side; kind: AbilityKind } | null;
  banner: Banner | null;

  selection: Selection;
  winner: 'attacker' | 'defender' | null;
  mapSeed: number;

  // actions
  startMatch: (mode?: GameMode) => void;
  rerollMap: () => void;
  quitToTitle: () => void;
  beginRound: () => void;
  continueFromIntro: () => void;
  defenderReady: () => void;
  attackerArrived: () => void;
  addUnit: (k: UnitKind, n?: number) => void;
  removeUnit: (index: number) => void;
  clearDraft: () => void;
  launchWave: () => void;
  startCountdown: () => void;
  beginCombat: () => void;
  onFrame: (deltaMS: number) => void;
  setSpeed: (s: number) => void;
  setPaused: (p: boolean) => void;
  buildTower: (slot: number, kind: TowerKind) => void;
  upgradeTower: (towerId: number) => void;
  repairTower: (towerId: number) => void;
  sellTower: (towerId: number) => void;
  setSelection: (s: Selection) => void;
  useAbility: (side: Side, kind: AbilityKind) => void;
  cancelArmed: () => void;
  nextRound: () => void;
}

export function repairCost(hp: number, maxHp: number, invested: number): number {
  return Math.max(5, Math.ceil((1 - hp / maxHp) * invested * 0.5));
}

export function humanSides(mode: GameMode): Side[] {
  return mode === 'pvp' ? ['atk', 'def'] : mode === 'soloDef' ? ['def'] : ['atk'];
}

// ---------------- module-level timing state ----------------
let pendingEnd: { kind: 'defeat' } | { kind: 'wave'; summary: SummaryData } | null = null;
let pendingAt = 0;
let hitstopUntil = 0;
let slowmoUntil = 0;
let slowmoScale = 1;
let combatClock = 0; // sim-time seconds since wave start
let lastKillAt = -99;
let cpuThinkAcc = 0;
let heartbeatAcc = 0;
let bannerId = 1;
let bannerTimer: number | null = null;
let cpuMem = newDefenderMemory();

function hitstop(ms: number) {
  hitstopUntil = Math.max(hitstopUntil, performance.now() + ms);
}
function slowmo(scale: number, ms: number) {
  slowmoScale = Math.min(scale, performance.now() < slowmoUntil ? slowmoScale : 1);
  slowmoUntil = Math.max(slowmoUntil, performance.now() + ms);
}

function draftCost(draft: WaveEntry[]): number {
  return draft.reduce((s, e) => s + UNITS[e.kind].cost, 0);
}

function showBanner(text: string, tone: Banner['tone'], sub?: string, ms = 1400) {
  const b: Banner = { id: bannerId++, text, sub, tone };
  useGame.setState({ banner: b });
  if (bannerTimer !== null) window.clearTimeout(bannerTimer);
  bannerTimer = window.setTimeout(() => {
    if (useGame.getState().banner?.id === b.id) useGame.setState({ banner: null });
  }, ms);
}

function updateRangePreview(state: { phase: Phase; selection: Selection }) {
  if (state.phase === 'defendBuild' || state.phase === 'waveBuild') {
    renderer.setRangePreview(
      sim.towers.map((t) => ({ pos: t.pos, range: TOWERS[t.kind].levels[t.level - 1].range })),
    );
  } else if (state.selection?.kind === 'tower') {
    const t = sim.towers.find((x) => x.id === (state.selection as { towerId: number }).towerId);
    renderer.setRangePreview(t ? [{ pos: t.pos, range: TOWERS[t.kind].levels[t.level - 1].range }] : []);
  } else if (state.selection?.kind === 'slot') {
    renderer.setRangePreview([{ pos: MAP.slots[state.selection.slot], range: 170 }]);
  } else {
    renderer.setRangePreview([]);
  }
}

function emptyMatch(): MatchStats {
  return { kills: 0, towersLost: 0, bestCombo: 0, bricksEarned: 0, dmgByKind: {} };
}

/** CPU defender: spend down the bank (or just the surplus mid-wave) */
function cpuDefenderSpend(reserve: number, maxActions: number) {
  const st = useGame.getState();
  let bricks = st.defBricks;
  const rc = (t: Tower) => repairCost(t.hp, t.maxHp, t.invested);
  for (let i = 0; i < maxActions; i++) {
    const a = aiDefenderChoice(sim, bricks, reserve, st.round, cpuMem, rc);
    if (!a) break;
    if (a.type === 'build') sim.buildTower(a.slot, a.kind);
    else if (a.type === 'upgrade') sim.upgradeTower(a.towerId);
    else sim.repairTower(a.towerId);
    bricks -= a.cost;
  }
  useGame.setState({ defBricks: bricks });
}

const CPU_MIDWAVE_RESERVE = 90;
/** the CPU defender plays a little dumber than a person, so it gets a stipend */
const CPU_DEF_BONUS = 1.1;
/** the CPU attacker in Solo: Defend drafts with a little extra */
const CPU_ATK_BONUS = 1.1;
function defMult(mode: GameMode) { return mode === 'soloAtk' ? CPU_DEF_BONUS : 1; }
function cpuBuildReserve(round: number) { return 40 + round * 14; }

function grantAttackerBudget() {
  const { round, lastSummary, mode } = useGame.getState();
  let budget = attackerBudget(round);
  if (lastSummary) {
    budget += lastSummary.livesLost * LEAK_REWARD;
    if (lastSummary.pity) budget += SHUTOUT_PITY;
  }
  if (mode === 'soloDef') budget = Math.round(budget * CPU_ATK_BONUS);
  useGame.setState((s) => ({ atkBricks: s.atkBricks + budget }));
}

function musicFor(phase: Phase): number {
  if (phase === 'combat') return sim.tanks.some((t) => UNITS[t.kind].boss === 'big' || UNITS[t.kind].boss === 'mini') ? 3 : 2;
  if (phase === 'countdown') return 2;
  if (phase === 'gameOver') return 0;
  return 1;
}

const CALLOUTS: [number, string][] = [
  [5, 'RAMPAGE!'], [10, 'UNSTOPPABLE!'], [15, 'MASSACRE!'], [25, 'OBLITERATED!'], [40, 'GODLIKE!'],
];

export const useGame = create<GameState>((set, get) => ({
  mode: 'pvp',
  phase: 'title',
  round: 1,
  lives: START_LIVES,
  defBricks: DEF_START_BRICKS,
  atkBricks: 0,
  draft: [],
  speed: 1,
  paused: false,
  waveSize: 0,
  tanksRemaining: 0,
  countdownAt: 0,
  livesLostThisWave: 0,
  bountyThisWave: 0,
  killsThisWave: 0,
  bestComboThisWave: 0,
  combo: 0,
  lastSummary: null,
  match: emptyMatch(),
  charge: { atk: 0, def: 0 },
  armed: null,
  banner: null,
  selection: null,
  winner: null,
  mapSeed: MAP.seed,

  rerollMap: () => {
    applyMap(generateMap(randomSeed()));
    sim.reset();
    renderer.resetBoard();
    set({ mapSeed: MAP.seed });
    sfx('ui');
  },

  startMatch: (mode) => {
    sim.reset();
    renderer.resetBoard();
    pendingEnd = null;
    cpuMem = newDefenderMemory();
    const m = mode ?? get().mode;
    set({
      mode: m,
      round: 1, lives: START_LIVES, defBricks: Math.round(DEF_START_BRICKS * defMult(m)), atkBricks: 0,
      draft: [], winner: null, lastSummary: null, match: emptyMatch(),
      selection: null, speed: 1, paused: false, armed: null, banner: null,
    });
    get().beginRound();
  },

  quitToTitle: () => {
    applyMap(generateMap(randomSeed()));
    sim.reset();
    renderer.resetBoard();
    set({ mapSeed: MAP.seed });
    pendingEnd = null;
    set({ phase: 'title', paused: false, selection: null, armed: null, banner: null });
    setMusicIntensity(1);
  },

  beginRound: () => {
    const { round, lives, mode } = get();
    const income = round === 1 ? 0 : Math.round((defenderIncome(round) + defenderCatchUp(lives)) * defMult(mode));
    set((s) => ({
      phase: 'roundIntro',
      defBricks: s.defBricks + income,
      livesLostThisWave: 0,
      bountyThisWave: 0,
      killsThisWave: 0,
      bestComboThisWave: 0,
      selection: null,
      armed: null,
    }));
    sfx('stamp');
  },

  continueFromIntro: () => {
    const { mode } = get();
    if (mode === 'soloAtk') {
      cpuDefenderSpend(cpuBuildReserve(get().round), 40);
      grantAttackerBudget();
      set({ phase: 'waveBuild', draft: [] });
    } else {
      set({ phase: 'defendBuild' });
    }
    updateRangePreview(get());
    sfx('ui');
  },

  defenderReady: () => {
    const { mode } = get();
    set({ selection: null });
    if (mode === 'soloDef') {
      grantAttackerBudget();
      const st = get();
      set({ draft: aiDraftWave(st.atkBricks, st.round, sim.towers) });
      get().startCountdown();
      return;
    }
    set({ phase: 'handoffToAttacker' });
    updateRangePreview(get());
    sfx('ui');
  },

  attackerArrived: () => {
    grantAttackerBudget();
    set({ phase: 'waveBuild', draft: [] });
    updateRangePreview(get());
    sfx('ui');
  },

  addUnit: (k, n = 1) => {
    const { draft, atkBricks } = get();
    const def = UNITS[k];
    let spent = draftCost(draft);
    const add: WaveEntry[] = [];
    for (let i = 0; i < n; i++) {
      if (spent + def.cost > atkBricks) break;
      spent += def.cost;
      add.push({ kind: k });
    }
    if (add.length === 0) { sfx('ui_deny'); return; }
    set({ draft: [...draft, ...add] });
    sfx('ui_add');
  },

  removeUnit: (index) => {
    set((s) => ({ draft: s.draft.filter((_, i) => i !== index) }));
    sfx('ui_remove');
  },

  clearDraft: () => { set({ draft: [] }); sfx('ui_remove'); },

  launchWave: () => {
    const { draft, mode } = get();
    if (draft.length === 0) { sfx('ui_deny'); return; }
    if (mode === 'soloAtk') { get().startCountdown(); return; }
    set({ phase: 'handoffToCombat' });
    updateRangePreview(get());
    sfx('ui');
  },

  startCountdown: () => {
    set({ phase: 'countdown', countdownAt: performance.now(), selection: null });
    updateRangePreview(get());
  },

  beginCombat: () => {
    const { draft, atkBricks } = get();
    const spend = draftCost(draft);
    pendingEnd = null;
    combatClock = 0;
    lastKillAt = -99;
    cpuThinkAcc = 0;
    sim.startWave(draft);
    set({
      phase: 'combat',
      atkBricks: atkBricks - spend,
      waveSize: draft.length,
      tanksRemaining: draft.length,
      paused: false,
      selection: null,
      armed: null,
      combo: 0,
      charge: { ...sim.charge },
    });
    updateRangePreview(get());
    showBanner('GO!', 'ink', undefined, 700);
    sfx('go');
    renderer.punch(0.03, null);
  },

  onFrame: (deltaMS) => {
    const st = get();
    const now = performance.now();

    let scale = 1;
    if (now < hitstopUntil) scale = 0.03;
    else if (now < slowmoUntil) scale = slowmoScale;
    renderer.timeScale = st.paused ? 0 : scale;

    setMusicIntensity(musicFor(st.phase));

    if (st.phase === 'countdown' && now >= st.countdownAt + COUNTDOWN_GO_MS) {
      get().beginCombat();
      return;
    }

    const combatRunning = st.phase === 'combat' && !st.paused;
    if (combatRunning) {
      sim.tick(deltaMS * scale, st.speed);
      combatClock += (deltaMS / 1000) * scale * st.speed;
    } else if (!st.paused) {
      sim.tick(deltaMS, 1); // idle recoil only — a paused wave stays frozen
    }

    // CPU brains + charge readout, ~6x/s
    if (combatRunning && !pendingEnd) {
      cpuThinkAcc += deltaMS * scale * st.speed;
      if (cpuThinkAcc >= 160) {
        cpuThinkAcc = 0;
        for (const side of ['atk', 'def'] as Side[]) {
          if (humanSides(st.mode).includes(side)) continue;
          const choice = aiUseAbilities(sim, side);
          if (choice) sim.useAbility(side, choice.kind, choice.pos);
        }
        if (st.mode === 'soloAtk') cpuDefenderSpend(CPU_MIDWAVE_RESERVE, 1);
      }
      const c = sim.charge;
      if (Math.floor(c.atk / 4) !== Math.floor(st.charge.atk / 4) || Math.floor(c.def / 4) !== Math.floor(st.charge.def / 4)) {
        set({ charge: { ...c } });
      }
      if (st.lives <= 3) {
        heartbeatAcc += deltaMS;
        if (heartbeatAcc > 1100) { heartbeatAcc = 0; sfx('heartbeat'); }
      }
    }

    if (pendingEnd && st.phase === 'combat' && now >= pendingAt) {
      const pe = pendingEnd;
      pendingEnd = null;
      set({ armed: null });
      renderer.setArmed(null);
      if (pe.kind === 'defeat') {
        sim.waveActive = false;
        sim.tanks = [];
        sim.projectiles = [];
        set({ phase: 'gameOver', winner: 'attacker', selection: null });
        sfx(st.mode === 'soloAtk' ? 'victory' : st.mode === 'soloDef' ? 'defeat' : 'victory');
      } else {
        sim.healAllTowers();
        if (get().round >= ROUNDS) {
          set({ phase: 'gameOver', winner: 'defender', lastSummary: pe.summary, selection: null });
          sfx(st.mode === 'soloAtk' ? 'defeat' : 'victory');
        } else {
          set({ phase: 'summary', lastSummary: pe.summary, selection: null });
          sfx('stamp');
        }
      }
      updateRangePreview(get());
      return;
    }

    const events = sim.drainEvents();
    if (events.length === 0) return;
    renderer.handleEvents(events);

    let lives = st.lives;
    let defBricks = st.defBricks;
    let livesLost = st.livesLostThisWave;
    let bounty = st.bountyThisWave;
    let kills = st.killsThisWave;
    let combo = st.combo;
    let bestCombo = st.bestComboThisWave;
    let dirty = false;
    let waveEnded = false;

    for (const ev of events) {
      switch (ev.type) {
        case 'sfx': sfx(ev.name); break;
        case 'kill': {
          const def = UNITS[ev.kind];
          combo = combatClock - lastKillAt <= COMBO_WINDOW ? combo + 1 : 1;
          lastKillAt = combatClock;
          bestCombo = Math.max(bestCombo, combo);
          const bonus = comboBonus(combo);
          const gain = Math.round((ev.bounty + bonus) * defMult(st.mode));
          defBricks += gain;
          bounty += gain;
          kills += 1;
          dirty = true;
          renderer.bountyPop(ev.pos, gain);
          if (combo >= 3) {
            renderer.comboPop(ev.pos, combo);
            sfx('combo', combo);
          }
          const call = CALLOUTS.find(([n]) => n === combo);
          if (call) { renderer.callout(call[1]); sfx('callout'); }
          sfx('coin');
          if (def.boss === 'big') {
            hitstop(160); slowmo(0.25, 1300);
            renderer.bossDeath(ev.pos, def.radius);
            showBanner('BOSS DOWN', 'def', def.name.toUpperCase(), 1600);
          } else if (def.boss === 'mini') {
            hitstop(90); slowmo(0.45, 600);
            renderer.bossDeath(ev.pos, def.radius);
          }
          break;
        }
        case 'leak':
          lives = Math.max(0, lives - ev.damage);
          livesLost += ev.damage;
          dirty = true;
          hitstop(60);
          break;
        case 'towerDestroyed': {
          defBricks += ev.salvage;
          dirty = true;
          renderer.bountyPop(ev.pos, ev.salvage, 'SALVAGE');
          const sel = get().selection;
          if (sel?.kind === 'tower' && sel.towerId === ev.towerId) set({ selection: null });
          updateRangePreview(get());
          hitstop(80);
          break;
        }
        case 'spawn': {
          const def = UNITS[ev.kind];
          if (def.boss === 'big') {
            showBanner('BOSS', 'boss', def.name.toUpperCase(), 2400);
            sfx('boss');
            renderer.addTrauma(0.6);
          } else if (def.boss === 'mini') {
            showBanner('MINI-BOSS', 'boss', def.name.toUpperCase(), 1500);
            renderer.addTrauma(0.3);
          }
          break;
        }
        case 'strike':
          if (ev.big) hitstop(90);
          break;
        case 'ability': {
          const ab = ABILITIES[ev.ability];
          if (!ab.targeted) showBanner(ab.name, ev.side, undefined, 1000);
          break;
        }
        case 'waveEnd': waveEnded = true; break;
        default: break;
      }
    }

    const remaining = sim.waveQueue.length + sim.tanks.length;
    if (remaining !== st.tanksRemaining) dirty = true;

    if (dirty) {
      set({
        lives, defBricks,
        livesLostThisWave: livesLost, bountyThisWave: bounty, killsThisWave: kills,
        combo, bestComboThisWave: bestCombo,
        tanksRemaining: remaining,
      });
    }

    if (lives <= 0 && st.phase === 'combat' && !pendingEnd) {
      pendingEnd = { kind: 'defeat' };
      pendingAt = now + 2600;
      slowmo(0.3, 1800);
      renderer.baseDestroyed();
      showBanner('BASE DESTROYED', 'atk', undefined, 2400);
      return;
    }

    if (waveEnded && get().phase === 'combat' && !pendingEnd) {
      const s2 = get();
      // MVP: whichever tower dealt the most damage this wave
      let mvp: MvpData | null = null;
      for (const [tid, dmg] of sim.dmgByTower) {
        const kind = sim.towerKinds.get(tid);
        if (kind && (!mvp || dmg > mvp.damage)) mvp = { kind, damage: dmg, kills: sim.killsByTower.get(tid) ?? 0 };
      }
      const dmgByKind = { ...s2.match.dmgByKind };
      for (const [tid, dmg] of sim.dmgByTower) {
        const kind = sim.towerKinds.get(tid);
        if (kind) dmgByKind[kind] = (dmgByKind[kind] ?? 0) + dmg;
      }
      const summary: SummaryData = {
        round: s2.round,
        livesLost: s2.livesLostThisWave,
        bountyEarned: s2.bountyThisWave,
        attackerReward: s2.livesLostThisWave * LEAK_REWARD,
        pity: s2.livesLostThisWave === 0,
        kills: s2.killsThisWave,
        bestCombo: s2.bestComboThisWave,
        towersLost: sim.towersLostThisWave,
        mvp,
      };
      set({
        match: {
          kills: s2.match.kills + s2.killsThisWave,
          towersLost: s2.match.towersLost + sim.towersLostThisWave,
          bestCombo: Math.max(s2.match.bestCombo, s2.bestComboThisWave),
          bricksEarned: s2.match.bricksEarned + s2.bountyThisWave,
          dmgByKind,
        },
      });
      rememberWave(cpuMem, s2.draft);
      pendingEnd = { kind: 'wave', summary };
      pendingAt = now + 2300;
      slowmo(0.35, 900);
      renderer.punch(0.035, null);
      // worded for whoever is holding the device: in Solo: Attack a clean wave is bad news
      if (s2.mode === 'soloAtk') {
        if (summary.livesLost === 0) showBanner('WAVE STOPPED', 'atk', 'no tanks got through', 1800);
        else showBanner(`${summary.livesLost} ${summary.livesLost === 1 ? 'LIFE' : 'LIVES'} TAKEN`, 'atk', undefined, 1800);
      } else {
        showBanner(summary.livesLost === 0 ? 'NO LEAKS' : 'WAVE CLEARED', 'def', undefined, 1800);
      }
      sfx('wave_clear');
    }
  },

  setSpeed: (s) => { set({ speed: s }); sfx('ui'); },
  setPaused: (p) => { set({ paused: p }); sfx('ui'); },

  buildTower: (slot, kind) => {
    const { defBricks, phase } = get();
    if (phase !== 'defendBuild' && phase !== 'combat') return;
    const cost = TOWERS[kind].levels[0].cost;
    if (cost > defBricks || sim.towerAt(slot)) { sfx('ui_deny'); return; }
    sim.buildTower(slot, kind);
    set({ defBricks: defBricks - cost, selection: null });
    updateRangePreview(get());
  },

  upgradeTower: (towerId) => {
    const { defBricks } = get();
    const t = sim.towers.find((x) => x.id === towerId);
    if (!t || t.level >= 3) { sfx('ui_deny'); return; }
    const cost = TOWERS[t.kind].levels[t.level].cost;
    if (cost > defBricks) { sfx('ui_deny'); return; }
    sim.upgradeTower(towerId);
    set({ defBricks: defBricks - cost, selection: null });
    updateRangePreview(get());
  },

  repairTower: (towerId) => {
    const { defBricks } = get();
    const t = sim.towers.find((x) => x.id === towerId);
    if (!t || t.hp >= t.maxHp) { sfx('ui_deny'); return; }
    const cost = repairCost(t.hp, t.maxHp, t.invested);
    if (cost > defBricks) { sfx('ui_deny'); return; }
    sim.repairTower(towerId);
    set({ defBricks: defBricks - cost, selection: null });
  },

  sellTower: (towerId) => {
    const t = sim.towers.find((x) => x.id === towerId);
    if (!t) return;
    renderer.sellPoof(t.pos);
    const refund = Math.round(sim.sellTower(towerId) * SELL_RATIO);
    set((s) => ({ defBricks: s.defBricks + refund, selection: null }));
    updateRangePreview(get());
  },

  setSelection: (sel) => {
    set({ selection: sel });
    updateRangePreview(get());
    if (sel) sfx('ui');
  },

  useAbility: (side, kind) => {
    const { phase, armed } = get();
    if (phase !== 'combat') return;
    if (!sim.canUse(side, kind)) { sfx('ui_deny'); return; }
    if (ABILITIES[kind].targeted) {
      if (armed?.kind === kind) { get().cancelArmed(); return; }
      set({ armed: { side, kind }, selection: null });
      renderer.setArmed(kind);
      updateRangePreview(get());
      sfx('ui');
      return;
    }
    sim.useAbility(side, kind);
    set({ charge: { ...sim.charge } });
  },

  cancelArmed: () => {
    set({ armed: null });
    renderer.setArmed(null);
  },

  nextRound: () => {
    set((s) => ({ round: s.round + 1 }));
    get().beginRound();
  },
}));

// ---------------- board input ----------------
renderer.onTap = (pos: Vec, slot: number | null) => {
  const st = useGame.getState();
  if (st.armed) {
    const { side, kind } = st.armed;
    if (sim.useAbility(side, kind, pos)) {
      useGame.setState({ armed: null, charge: { ...sim.charge } });
      renderer.setArmed(null);
    } else {
      st.cancelArmed();
    }
    return;
  }
  const humanDef = humanSides(st.mode).includes('def');
  if (slot !== null && humanDef && (st.phase === 'defendBuild' || st.phase === 'combat')) {
    const tw = sim.towerAt(slot);
    const sel = st.selection;
    const same = sel && sel.slot === slot;
    if (same) { st.setSelection(null); return; }
    st.setSelection(tw ? { kind: 'tower', towerId: tw.id, slot } : { kind: 'slot', slot });
    return;
  }
  if (st.selection) st.setSelection(null);
};
renderer.onFrame = (deltaMS) => {
  const st = useGame.getState();
  if (st.phase !== 'title') st.onFrame(deltaMS);
  else attractTick(deltaMS);
};

// ---------------- title-screen attract mode: the CPUs brawl behind the logo ----------------
let attractThink = 0;
function attractTick(deltaMS: number) {
  renderer.timeScale = 1;
  if (!sim.waveActive) {
    if (sim.towers.length < 8) {
      let bricks = 1500;
      const rc = (t: Tower) => repairCost(t.hp, t.maxHp, t.invested);
      for (let i = 0; i < 24; i++) {
        const a = aiDefenderChoice(sim, bricks, 0, 6, cpuMem, rc);
        if (!a) break;
        if (a.type === 'build') sim.buildTower(a.slot, a.kind);
        else if (a.type === 'upgrade') sim.upgradeTower(a.towerId);
        else sim.repairTower(a.towerId);
        bricks -= a.cost;
      }
    }
    sim.healAllTowers();
    sim.startWave(aiDraftWave(700 + Math.random() * 500, 7, sim.towers));
  }
  sim.tick(deltaMS, 1);
  attractThink += deltaMS;
  if (attractThink > 400) {
    attractThink = 0;
    for (const side of ['atk', 'def'] as Side[]) {
      const c = aiUseAbilities(sim, side);
      if (c) sim.useAbility(side, c.kind, c.pos);
    }
  }
  renderer.handleEvents(sim.drainEvents().filter((e) => e.type !== 'sfx'));
}
