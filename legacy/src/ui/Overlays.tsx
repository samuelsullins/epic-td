import { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight, CircleHelp, Dices, Home, Map as MapIcon, Play, RotateCcw, Shield, Swords, Trophy, Users, X,
} from 'lucide-react';
import { ROUNDS, SHUTOUT_PITY, TOWERS, attackerBudget } from '../game/config';
import { sfx, unlockAudio } from '../game/audio';
import { COUNTDOWN_GO_MS, useGame } from '../state/store';
import type { GameMode, TowerKind } from '../game/types';
import { Brick, TowerIcon, UnitIcon } from './icons';

export function Overlays() {
  const phase = useGame((s) => s.phase);
  const paused = useGame((s) => s.paused);
  switch (phase) {
    case 'title': return <Title />;
    case 'roundIntro': return <RoundIntro />;
    case 'handoffToAttacker': return <Handoff />;
    case 'handoffToCombat': return <CombatHandoff />;
    case 'countdown': return <Countdown />;
    case 'summary': return <Summary />;
    case 'gameOver': return <GameOver />;
    case 'combat': return paused ? <PauseMenu /> : null;
    default: return null;
  }
}

function Title() {
  const startMatch = useGame((s) => s.startMatch);
  const rerollMap = useGame((s) => s.rerollMap);
  const mapSeed = useGame((s) => s.mapSeed);
  const [help, setHelp] = useState(false);
  const go = (m: GameMode) => { unlockAudio(); sfx('go'); startMatch(m); };
  return (
    <div className="overlay attract">
      <div className="title-wrap">
        <div className="logo" aria-label="EPIC TD">
          {'EPIC'.split('').map((c, i) => <span key={i} className="lg red" style={{ animationDelay: `${i * 0.07}s` }}>{c}</span>)}
          <span className="lg gap" />
          {'TD'.split('').map((c, i) => <span key={i} className="lg blue" style={{ animationDelay: `${0.35 + i * 0.07}s` }}>{c}</span>)}
        </div>
        <div className="tagline">Tower defense where the tanks shoot back</div>

        {help ? (
          <div className="panel how">
            <button className="neu close" onClick={() => setHelp(false)}><X size={16} strokeWidth={2.5} /></button>
            <h2>HOW TO PLAY</h2>
            <ol>
              <li><Shield size={17} strokeWidth={2.5} /> <b>Defender</b> builds towers on the pads next to the road.</li>
              <li><Swords size={17} strokeWidth={2.5} /> <b>Attacker</b> spends bricks on a wave of tanks. Unspent bricks carry over.</li>
              <li><b>During the wave</b> both sides charge a 3-pip meter and spend it on powers.</li>
              <li>Tanks that reach the base cost lives. The defender wins by surviving {ROUNDS} rounds.</li>
            </ol>
            <p className="sub">Keys: <kbd>Space</kbd> pause · <kbd>1</kbd><kbd>2</kbd><kbd>3</kbd> attacker powers · <kbd>8</kbd><kbd>9</kbd><kbd>0</kbd> defender powers · <kbd>Esc</kbd> cancel</p>
          </div>
        ) : (
          <div className="modes">
            <button className="neu mode-btn pvp" onClick={() => go('pvp')}>
              <Users size={28} strokeWidth={2.4} />
              <span className="mt">2 PLAYERS</span>
              <span className="ms">Pass and play</span>
            </button>
            <button className="neu mode-btn def" onClick={() => go('soloDef')}>
              <Shield size={28} strokeWidth={2.4} />
              <span className="mt">DEFEND</span>
              <span className="ms">vs CPU</span>
            </button>
            <button className="neu mode-btn att" onClick={() => go('soloAtk')}>
              <Swords size={28} strokeWidth={2.4} />
              <span className="mt">ATTACK</span>
              <span className="ms">vs CPU</span>
            </button>
          </div>
        )}
        {!help && (
          <div className="title-tools">
            <button className="neu small-btn" onClick={() => { unlockAudio(); rerollMap(); }}>
              <Dices size={15} strokeWidth={2.5} /> NEW MAP <span className="seed">#{mapSeed}</span>
            </button>
            <button className="neu small-btn" onClick={() => { unlockAudio(); sfx('ui'); setHelp(true); }}>
              <CircleHelp size={15} strokeWidth={2.5} /> HOW TO PLAY
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

function RoundIntro() {
  const round = useGame((s) => s.round);
  const lives = useGame((s) => s.lives);
  const defBricks = useGame((s) => s.defBricks);
  const mode = useGame((s) => s.mode);
  const cont = useGame((s) => s.continueFromIntro);
  const final = round === ROUNDS;
  return (
    <div className="overlay translucent">
      <div className="panel">
        <div className="stamp">{final ? 'FINAL ROUND' : `ROUND ${round}`}</div>
        {!final && <div className="sub">of {ROUNDS}</div>}
        <div className="statgrid">
          <div className="sg"><b>{lives}</b><span>LIVES</span></div>
          {mode !== 'soloAtk' && <div className="sg"><b><Brick size={16} /> {defBricks}</b><span>DEFENDER BRICKS</span></div>}
          <div className="sg"><b><Brick size={16} /> +{attackerBudget(round)}</b><span>ATTACKER INCOME</span></div>
        </div>
        <button className={`neu big-btn ${mode === 'soloAtk' ? 'att' : 'def'}`} onClick={cont}>
          {mode === 'soloAtk'
            ? <><Swords size={19} strokeWidth={2.5} /> CONTINUE</>
            : <><Shield size={19} strokeWidth={2.5} /> {mode === 'pvp' ? 'DEFENDER: START' : 'START BUILDING'}</>}
        </button>
      </div>
    </div>
  );
}

function Handoff() {
  const attackerArrived = useGame((s) => s.attackerArrived);
  return (
    <div className="overlay handoff att">
      <div className="panel">
        <div className="pass-arrow">➜</div>
        <h2>PASS TO ATTACKER</h2>
        <button className="neu big-btn att" onClick={attackerArrived}>
          <Swords size={19} strokeWidth={2.5} /> ATTACKER: START
        </button>
      </div>
    </div>
  );
}

function CombatHandoff() {
  const startCountdown = useGame((s) => s.startCountdown);
  return (
    <div className="overlay translucent">
      <div className="panel">
        <h2>WAVE READY</h2>
        <p className="sub">
          Both players play the wave. Attacker powers: <kbd>1</kbd><kbd>2</kbd><kbd>3</kbd> (left).
          Defender powers: <kbd>8</kbd><kbd>9</kbd><kbd>0</kbd> (right). The defender can still build.
        </p>
        <button className="neu big-btn" onClick={startCountdown}>
          <Play size={19} strokeWidth={2.5} /> START
        </button>
      </div>
    </div>
  );
}

function Countdown() {
  const at = useGame((s) => s.countdownAt);
  const [n, setN] = useState(3);
  useEffect(() => {
    let last = -1;
    const iv = window.setInterval(() => {
      const el = performance.now() - at;
      const k = Math.min(2, Math.floor(el / (COUNTDOWN_GO_MS / 3)));
      if (k !== last) { last = k; setN(3 - k); sfx('count'); }
    }, 30);
    return () => window.clearInterval(iv);
  }, [at]);
  return (
    <div className="overlay countdown">
      <div className="count-num" key={n}>{n}</div>
    </div>
  );
}

function useCount(target: number, ms = 700, delay = 0): number {
  const [v, setV] = useState(0);
  useEffect(() => {
    const start = performance.now() + delay;
    let raf = 0;
    const tick = () => {
      const k = Math.max(0, Math.min(1, (performance.now() - start) / ms));
      setV(Math.round(target * (1 - (1 - k) ** 3)));
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, ms, delay]);
  return v;
}

function Summary() {
  const s = useGame((st) => st.lastSummary);
  const lives = useGame((st) => st.lives);
  const mode = useGame((st) => st.mode);
  const nextRound = useGame((st) => st.nextRound);
  const kills = useCount(s?.kills ?? 0, 700, 150);
  const bounty = useCount(s?.bountyEarned ?? 0, 800, 300);
  const combo = useCount(s?.bestCombo ?? 0, 600, 450);
  if (!s) return null;
  const clean = s.livesLost === 0;
  const atkBonus = s.attackerReward + (s.pity ? SHUTOUT_PITY : 0);
  return (
    <div className="overlay translucent">
      <div className="panel summary">
        {mode === 'soloAtk' ? (
          <div className={`stamp${clean ? ' bad' : ' good'}`}>
            {clean ? 'WAVE STOPPED' : `${s.livesLost} ${s.livesLost === 1 ? 'LIFE' : 'LIVES'} TAKEN`}
          </div>
        ) : (
          <div className={`stamp${clean ? ' good' : ' bad'}`}>
            {clean ? 'NO LEAKS' : `−${s.livesLost} ${s.livesLost === 1 ? 'LIFE' : 'LIVES'}`}
          </div>
        )}
        <div className="statgrid">
          <div className="sg"><b>{kills}</b><span>KILLS</span></div>
          <div className="sg"><b>×{combo}</b><span>BEST STREAK</span></div>
          <div className="sg"><b><Brick size={16} /> {bounty}</b><span>BOUNTY</span></div>
          <div className="sg"><b>{s.towersLost}</b><span>TOWERS LOST</span></div>
        </div>
        {s.mvp && <MvpCard kind={s.mvp.kind} damage={s.mvp.damage} kills={s.mvp.kills} />}
        <p className="sub">
          {lives} lives left · {mode === 'soloAtk' ? 'Your' : 'Attacker'} bonus next round: <Brick size={12} /> {atkBonus}
        </p>
        <button className="neu big-btn" onClick={nextRound}>ROUND {s.round + 1} <ArrowRight size={19} strokeWidth={2.5} /></button>
      </div>
    </div>
  );
}

function MvpCard({ kind, damage, kills, label = 'TOP TOWER' }: { kind: TowerKind; damage: number; kills?: number; label?: string }) {
  return (
    <div className="mvp">
      <div className="mvp-badge"><Trophy size={13} strokeWidth={2.6} /> {label}</div>
      <TowerIcon kind={kind} size={40} />
      <div className="mvp-txt">
        <b>{TOWERS[kind].name}</b>
        <span>{Math.round(damage).toLocaleString()} damage{kills !== undefined ? ` · ${kills} kills` : ''}</span>
      </div>
    </div>
  );
}

function Confetti() {
  const bits = useMemo(() => Array.from({ length: 70 }, (_, i) => ({
    left: Math.random() * 100,
    delay: Math.random() * 1.2,
    dur: 2.2 + Math.random() * 2,
    color: ['#d24a43', '#2b6cb8', '#f2d23b', '#2f9e57', '#f2742b'][i % 5],
    rot: Math.random() * 360,
    w: 6 + Math.random() * 8,
  })), []);
  return (
    <div className="confetti">
      {bits.map((b, i) => (
        <i key={i} style={{
          left: `${b.left}%`, animationDelay: `${b.delay}s`, animationDuration: `${b.dur}s`,
          background: b.color, transform: `rotate(${b.rot}deg)`, width: b.w,
        }} />
      ))}
    </div>
  );
}

function GameOver() {
  const winner = useGame((s) => s.winner);
  const round = useGame((s) => s.round);
  const lives = useGame((s) => s.lives);
  const mode = useGame((s) => s.mode);
  const match = useGame((s) => s.match);
  const startMatch = useGame((s) => s.startMatch);
  const rerollMap = useGame((s) => s.rerollMap);
  const quit = useGame((s) => s.quitToTitle);
  const attackerWon = winner === 'attacker';
  const humanWon = mode === 'pvp' ? true : mode === 'soloDef' ? !attackerWon : attackerWon;

  let mvp: { kind: TowerKind; dmg: number } | null = null;
  for (const [k, d] of Object.entries(match.dmgByKind)) {
    if (d !== undefined && (!mvp || d > mvp.dmg)) mvp = { kind: k as TowerKind, dmg: d };
  }

  const headline = mode === 'pvp'
    ? (attackerWon ? 'ATTACKER WINS' : 'DEFENDER WINS')
    : humanWon ? 'YOU WIN' : 'YOU LOSE';

  return (
    <div className={`overlay gameover${humanWon ? ' won' : ' lost'}`}>
      {humanWon && <Confetti />}
      <div className="panel">
        <div className={`stamp big${attackerWon ? ' bad' : ' good'}`}>{headline}</div>
        <p className="sub">
          {attackerWon
            ? `Base destroyed in round ${round} of ${ROUNDS}.`
            : `Base held for all ${ROUNDS} rounds with ${lives} ${lives === 1 ? 'life' : 'lives'} left.`}
        </p>
        <div className="statgrid">
          <div className="sg"><b>{match.kills}</b><span>TANKS DESTROYED</span></div>
          <div className="sg"><b>×{match.bestCombo}</b><span>BEST STREAK</span></div>
          <div className="sg"><b>{match.towersLost}</b><span>TOWERS LOST</span></div>
          <div className="sg"><b><Brick size={16} /> {match.bricksEarned}</b><span>BOUNTY</span></div>
        </div>
        {mvp && <MvpCard kind={mvp.kind} damage={mvp.dmg} label="MATCH TOP TOWER" />}
        <div className="row-btns">
          <button className="neu big-btn" onClick={() => startMatch()}><RotateCcw size={18} strokeWidth={2.5} /> REMATCH</button>
          <button className="neu big-btn ghost" onClick={() => { rerollMap(); startMatch(); }}><MapIcon size={17} strokeWidth={2.5} /> NEW MAP</button>
          <button className="neu big-btn ghost" onClick={quit}><Home size={17} strokeWidth={2.5} /> MENU</button>
        </div>
      </div>
      <div className="parade">
        {(attackerWon ? ['behemoth', 'juggernaut', 'heavy', 'brawler', 'scout', 'scout'] as const : [])
          .map((k, i) => <span key={i} style={{ animationDelay: `${i * 0.35}s` }}><UnitIcon kind={k} size={40} /></span>)}
      </div>
    </div>
  );
}

function PauseMenu() {
  const setPaused = useGame((s) => s.setPaused);
  const startMatch = useGame((s) => s.startMatch);
  const quit = useGame((s) => s.quitToTitle);
  return (
    <div className="overlay translucent">
      <div className="panel">
        <div className="stamp">PAUSED</div>
        <button className="neu big-btn" onClick={() => setPaused(false)}><Play size={19} strokeWidth={2.5} /> RESUME</button>
        <div className="row-btns">
          <button className="neu big-btn ghost" onClick={() => startMatch()}><RotateCcw size={17} strokeWidth={2.5} /> RESTART</button>
          <button className="neu big-btn ghost" onClick={quit}><Home size={17} strokeWidth={2.5} /> QUIT</button>
        </div>
      </div>
    </div>
  );
}
