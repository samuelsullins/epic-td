import { useEffect, useRef, useState } from 'react';
import {
  ArrowRightLeft, FastForward, Heart, Music, Pause, Play, Volume2, VolumeX,
} from 'lucide-react';
import {
  ABILITIES, ATK_ABILITIES, DEF_ABILITIES, MAX_CHARGE, PIP, ROUNDS, START_LIVES,
} from '../game/config';
import { isMusicOn, isMuted, setMusicOn, setMuted } from '../game/audio';
import { humanSides, useGame } from '../state/store';
import type { AbilityKind, Phase, Side } from '../game/types';
import { GameCanvas } from './GameCanvas';
import { Overlays } from './Overlays';
import { BoardPopup } from './Popups';
import { WaveBuilder } from './WaveBuilder';
import { AbilityIcon, Brick } from './icons';

export function App() {
  useHotkeys();
  return (
    <div className="app">
      <Hud />
      <div className="board-wrap">
        <GameCanvas />
        <Vignette />
        <BannerLayer />
        <ArmedHint />
      </div>
      <Dock />
      <BoardPopup />
      <Overlays />
    </div>
  );
}

/** keyboard: space pause, 1/2/3 attacker powers, 8/9/0 defender powers, esc cancel */
function useHotkeys() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const st = useGame.getState();
      if (e.key === 'Escape') {
        if (st.armed) st.cancelArmed();
        else if (st.selection) st.setSelection(null);
        else if (st.phase === 'combat') st.setPaused(!st.paused);
        return;
      }
      if (st.phase !== 'combat') return;
      if (e.key === ' ') { e.preventDefault(); st.setPaused(!st.paused); return; }
      if (st.paused) return;
      const sides = humanSides(st.mode);
      const map: Record<string, [Side, AbilityKind]> = {
        1: ['atk', 'nitro'], 2: ['atk', 'blackout'], 3: ['atk', 'carpet'],
        8: ['def', 'overclock'], 9: ['def', 'deepfreeze'], 0: ['def', 'orbital'],
      };
      // a solo defender gets their powers on 1/2/3 too
      if (sides.length === 1 && sides[0] === 'def') {
        map[1] = ['def', 'overclock']; map[2] = ['def', 'deepfreeze']; map[3] = ['def', 'orbital'];
      }
      const hit = map[e.key];
      if (hit && sides.includes(hit[0])) st.useAbility(hit[0], hit[1]);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}

/** tweened number so money visibly counts up */
function useTween(target: number, ms = 350): number {
  const [val, setVal] = useState(target);
  const from = useRef(target);
  useEffect(() => {
    const start = performance.now();
    const a = from.current;
    let raf = 0;
    const tick = () => {
      const k = Math.min(1, (performance.now() - start) / ms);
      const v = Math.round(a + (target - a) * (1 - (1 - k) ** 3));
      setVal(v);
      from.current = v;
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, ms]);
  return val;
}

function phaseLabel(phase: Phase, mode: string): { text: string; side: Side | 'both' } | null {
  switch (phase) {
    case 'defendBuild': return { text: 'DEFENDER · BUILD', side: 'def' };
    case 'waveBuild': return { text: 'ATTACKER · DRAFT', side: 'atk' };
    case 'countdown':
    case 'combat': return { text: 'WAVE', side: mode === 'pvp' ? 'both' : mode === 'soloDef' ? 'def' : 'atk' };
    default: return null;
  }
}

function Hud() {
  const phase = useGame((s) => s.phase);
  const mode = useGame((s) => s.mode);
  const round = useGame((s) => s.round);
  const lives = useGame((s) => s.lives);
  const defBricks = useGame((s) => s.defBricks);
  const speed = useGame((s) => s.speed);
  const paused = useGame((s) => s.paused);
  const setSpeed = useGame((s) => s.setSpeed);
  const setPaused = useGame((s) => s.setPaused);
  const [muted, setM] = useState(isMuted());
  const [music, setMu] = useState(isMusicOn());
  const shownBricks = useTween(defBricks);
  const prevBricks = useRef(defBricks);
  const [bump, setBump] = useState(0);
  useEffect(() => {
    if (defBricks > prevBricks.current) setBump((b) => b + 1);
    prevBricks.current = defBricks;
  }, [defBricks]);

  if (phase === 'title' || phase === 'gameOver') return <div className="hud" />;

  const combat = phase === 'combat';
  // the defender's bricks are private: hidden while the attacker drafts, and in Solo: Attack
  const showBricks = mode !== 'soloAtk' && phase !== 'waveBuild';
  const label = phaseLabel(phase, mode);

  return (
    <div className="hud">
      <div className="hud-left">
        <div className="stat"><span>ROUND</span><b>{round}<i>/{ROUNDS}</i></b></div>
        <div className={`stat lives${lives <= 5 ? ' danger' : ''}`}>
          <Heart size={15} strokeWidth={2.5} fill="currentColor" />
          <b key={lives} className={lives < START_LIVES ? 'lives-flash' : ''}>{lives}</b>
        </div>
        {showBricks && (
          <div id="hud-bricks" key={`b${bump}`} className={`stat bricks${bump ? ' bump' : ''}`}>
            <Brick size={14} /><b>{shownBricks}</b>
          </div>
        )}
      </div>
      <div className="hud-mid">
        {label && <div className={`phase-tag side-${label.side}`}>{label.text}</div>}
      </div>
      <div className="hud-right">
        {combat && (
          <>
            <button className={`neu iconbtn${paused ? ' active' : ''}`} onClick={() => setPaused(!paused)} title="Pause (Space)">
              {paused ? <Play size={17} strokeWidth={2.5} /> : <Pause size={17} strokeWidth={2.5} />}
            </button>
            <button
              className={`neu iconbtn speed${speed > 1 ? ' active' : ''}`}
              onClick={() => setSpeed(speed === 1 ? 2 : speed === 2 ? 3 : 1)}
              title="Game speed"
            >
              <FastForward size={15} strokeWidth={2.5} /><small>{speed}×</small>
            </button>
          </>
        )}
        <button className={`neu iconbtn${music ? '' : ' off'}`} onClick={() => { setMusicOn(!music); setMu(!music); }} title="Music">
          <Music size={16} strokeWidth={2.5} />
        </button>
        <button className="neu iconbtn" onClick={() => { setMuted(!muted); setM(!muted); }} title="Sound">
          {muted ? <VolumeX size={17} strokeWidth={2.5} /> : <Volume2 size={17} strokeWidth={2.5} />}
        </button>
      </div>
    </div>
  );
}

function Vignette() {
  const lives = useGame((s) => s.lives);
  const phase = useGame((s) => s.phase);
  if (phase === 'title' || lives > 5) return null;
  return <div className={`vignette${lives <= 2 ? ' hard' : ''}`} />;
}

function BannerLayer() {
  const banner = useGame((s) => s.banner);
  if (!banner) return null;
  return (
    <div className="banner-layer" key={banner.id}>
      <div className={`banner tone-${banner.tone}`}>
        <div className="banner-text">{banner.text}</div>
        {banner.sub && <div className="banner-sub">{banner.sub}</div>}
      </div>
    </div>
  );
}

function ArmedHint() {
  const armed = useGame((s) => s.armed);
  const cancel = useGame((s) => s.cancelArmed);
  if (!armed) return null;
  const ab = ABILITIES[armed.kind];
  return (
    <div className={`armed-hint side-${armed.side}`}>
      <AbilityIcon kind={armed.kind} size={16} />
      {ab.name}: tap a target
      <button className="neu" onClick={cancel}>CANCEL</button>
    </div>
  );
}

/** fixed-height dock: the board never resizes between phases */
function Dock() {
  const phase = useGame((s) => s.phase);
  let body: JSX.Element | null = null;
  if (phase === 'waveBuild') body = <WaveBuilder />;
  else if (phase === 'defendBuild') body = <DefenderBar />;
  else if (phase === 'combat') body = <CombatBar />;
  return <div className="dock">{body}</div>;
}

function DefenderBar() {
  const defenderReady = useGame((s) => s.defenderReady);
  const mode = useGame((s) => s.mode);
  return (
    <div className="dock-row def-bar">
      <div className="def-tip">
        <b>BUILD</b>
        <span>Tap an empty pad to build. Tap a tower to upgrade, repair or sell. You can also build during the wave.</span>
      </div>
      <button className="neu launch-btn def" onClick={defenderReady}>
        {mode === 'pvp'
          ? <><ArrowRightLeft size={19} strokeWidth={2.5} /> DONE · PASS DEVICE</>
          : <><Play size={19} strokeWidth={2.5} /> START WAVE</>}
      </button>
    </div>
  );
}

function CombatBar() {
  const waveSize = useGame((s) => s.waveSize);
  const tanksRemaining = useGame((s) => s.tanksRemaining);
  const combo = useGame((s) => s.combo);
  const down = Math.max(0, waveSize - tanksRemaining);
  return (
    <div className="dock-row combat-bar">
      <PowerPanel side="atk" />
      <div className="wave-progress">
        <div className="label">
          <span>{down} / {waveSize} destroyed</span>
          {combo >= 3 && <em className="combo-tag" key={combo}>×{combo} streak</em>}
        </div>
        <div className="bar">
          <div className="fill" style={{ width: `${waveSize ? (down / waveSize) * 100 : 0}%` }} />
        </div>
      </div>
      <PowerPanel side="def" />
    </div>
  );
}

function PowerPanel({ side }: { side: Side }) {
  const charge = useGame((s) => s.charge[side]);
  const mode = useGame((s) => s.mode);
  const armed = useGame((s) => s.armed);
  const useAbility = useGame((s) => s.useAbility);
  const human = humanSides(mode).includes(side);
  const list = side === 'atk' ? ATK_ABILITIES : DEF_ABILITIES;
  const pips = charge / PIP;
  const keys = side === 'atk' ? ['1', '2', '3'] : mode === 'pvp' ? ['8', '9', '0'] : ['1', '2', '3'];
  return (
    <div className={`power side-${side}${human ? '' : ' cpu'}`}>
      <div className="power-head">
        <span>{side === 'atk' ? 'ATTACKER' : 'DEFENDER'}{human ? '' : ' · CPU'}</span>
        <div className="pips">
          {Array.from({ length: MAX_CHARGE / PIP }, (_, i) => (
            <div key={i} className={`pip${pips >= i + 1 ? ' full' : ''}`}>
              <div className="pip-fill" style={{ width: `${Math.max(0, Math.min(1, pips - i)) * 100}%` }} />
            </div>
          ))}
        </div>
      </div>
      <div className="power-btns">
        {list.map((k, i) => {
          const ab = ABILITIES[k];
          const ready = pips >= ab.pips;
          return (
            <button
              key={k}
              className={`neu power-btn${ready ? ' ready' : ''}${armed?.kind === k ? ' armed' : ''}`}
              disabled={!human || !ready}
              onClick={() => useAbility(side, k)}
              title={`${ab.name}: ${ab.desc}${human ? ` [${keys[i]}]` : ''}`}
            >
              <span className="pb-top"><AbilityIcon kind={k} size={16} />{human && <kbd>{keys[i]}</kbd>}</span>
              <span className="nm">{ab.name}</span>
              <span className="cost">{Array.from({ length: ab.pips }, (_, j) => <i key={j} />)}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
