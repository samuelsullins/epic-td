import { useEffect, useRef, useState } from 'react';
import { Rocket, Trash2, Undo2 } from 'lucide-react';
import { UNITS, UNIT_ORDER } from '../game/config';
import { useGame } from '../state/store';
import type { UnitKind, WaveEntry } from '../game/types';
import { Brick, UnitIcon } from './icons';

/** consecutive runs of the same unit collapse into one chip */
function groupDraft(draft: WaveEntry[]): { kind: UnitKind; count: number; lastIndex: number }[] {
  const groups: { kind: UnitKind; count: number; lastIndex: number }[] = [];
  draft.forEach((e, i) => {
    const g = groups[groups.length - 1];
    if (g && g.kind === e.kind) { g.count += 1; g.lastIndex = i; }
    else groups.push({ kind: e.kind, count: 1, lastIndex: i });
  });
  return groups;
}

/** tap = +1, hold = keep adding, faster and faster. Dragging (scrolling the row) cancels. */
function useHoldRepeat(fire: () => void) {
  const t = useRef<number | null>(null);
  const st = useRef({ x: 0, y: 0, repeating: false, live: false });
  const clear = () => { if (t.current !== null) { window.clearTimeout(t.current); t.current = null; } };
  const stop = () => { clear(); st.current.live = false; };
  useEffect(() => clear, []);
  return {
    onPointerDown: (e: React.PointerEvent) => {
      clear();
      st.current = { x: e.clientX, y: e.clientY, repeating: false, live: true };
      let gap = 200;
      const loop = () => {
        st.current.repeating = true;
        fire();
        gap = Math.max(55, gap * 0.8);
        t.current = window.setTimeout(loop, gap);
      };
      t.current = window.setTimeout(loop, 380);
    },
    onPointerMove: (e: React.PointerEvent) => {
      if (st.current.live && Math.hypot(e.clientX - st.current.x, e.clientY - st.current.y) > 10) stop();
    },
    onPointerUp: () => {
      const tap = st.current.live && !st.current.repeating;
      stop();
      if (tap) fire();
    },
    onPointerLeave: stop,
    onPointerCancel: stop,
  };
}

function UnitCard({ k, disabled, onAdd, onInfo }: {
  k: UnitKind; disabled: boolean; onAdd: () => void; onInfo: (k: UnitKind | null) => void;
}) {
  const def = UNITS[k];
  const hold = useHoldRepeat(onAdd);
  useEffect(() => { if (disabled) hold.onPointerCancel(); }, [disabled, hold]);
  return (
    <button
      className={`neu unit-card${def.boss ? ' boss' : ''}`}
      disabled={disabled}
      {...hold}
      onPointerEnter={() => onInfo(k)}
      onPointerLeave={() => { hold.onPointerLeave(); onInfo(null); }}
      onFocus={() => onInfo(k)}
      onContextMenu={(e) => e.preventDefault()}
    >
      <UnitIcon kind={k} size={28} />
      <span className="nm">{def.name}</span>
      <span className="cost"><Brick size={11} /> {def.cost}</span>
    </button>
  );
}

export function WaveBuilder() {
  const atkBricks = useGame((s) => s.atkBricks);
  const draft = useGame((s) => s.draft);
  const addUnit = useGame((s) => s.addUnit);
  const removeUnit = useGame((s) => s.removeUnit);
  const clearDraft = useGame((s) => s.clearDraft);
  const launchWave = useGame((s) => s.launchWave);
  const queueRef = useRef<HTMLDivElement>(null);
  const [info, setInfo] = useState<UnitKind | null>(null);

  const spent = draft.reduce((s, e) => s + UNITS[e.kind].cost, 0);
  const left = atkBricks - spent;
  const groups = groupDraft(draft);
  const totalHp = draft.reduce((s, e) => s + UNITS[e.kind].hp, 0);

  useEffect(() => {
    const el = queueRef.current;
    if (el) el.scrollLeft = el.scrollWidth;
  }, [draft.length]);

  const infoDef = info ? UNITS[info] : null;

  return (
    <div className="builder">
      {infoDef && (
        <div className="unit-info">
          <b>{infoDef.name}</b>
          <span className="ui-tag">{infoDef.tag}</span>
          <span>{infoDef.hp.toLocaleString()} hp</span>
          <span>{infoDef.leakDamage} {infoDef.leakDamage === 1 ? 'life' : 'lives'} if it leaks</span>
          <em>{infoDef.desc}</em>
        </div>
      )}
      <div className="builder-top">
        <div className="budget">
          <div className="budget-num"><Brick size={13} /><b>{left}</b><span>/ {atkBricks}</span></div>
          <div className="bar"><div className="fill" style={{ width: `${Math.max(0, (left / Math.max(1, atkBricks)) * 100)}%` }} /></div>
        </div>
        <div className="queue" ref={queueRef}>
          {draft.length === 0
            ? <span className="hint">Tap a tank to add it, hold to add several. Unspent bricks carry over.</span>
            : groups.map((g, gi) => (
              <button key={gi} className="queue-chip" onClick={() => removeUnit(g.lastIndex)} title="Remove one">
                <UnitIcon kind={g.kind} size={22} />
                {g.count > 1 && <span className="chip-count">{g.count}</span>}
              </button>
            ))}
        </div>
        <div className="queue-meta">
          <span><b>{draft.length}</b> tanks</span>
          <span><b>{totalHp.toLocaleString()}</b> hp</span>
        </div>
        <button className="neu tool-btn" disabled={draft.length === 0} onClick={() => removeUnit(draft.length - 1)} title="Undo">
          <Undo2 size={15} strokeWidth={2.5} />
        </button>
        <button className="neu tool-btn" disabled={draft.length === 0} onClick={clearDraft} title="Clear">
          <Trash2 size={15} strokeWidth={2.5} />
        </button>
      </div>

      <div className="builder-bottom">
        <div className="card-row">
          {UNIT_ORDER.map((k) => (
            <UnitCard key={k} k={k} disabled={UNITS[k].cost > left} onAdd={() => addUnit(k)} onInfo={setInfo} />
          ))}
        </div>
        <button className={`neu launch-btn att${draft.length > 0 ? ' hot' : ''}`} disabled={draft.length === 0} onClick={launchWave}>
          <Rocket size={20} strokeWidth={2.5} /> LAUNCH
        </button>
      </div>
    </div>
  );
}
