import { useEffect, useRef } from 'react';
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

function UnitCard({ k, disabled, onAdd }: { k: UnitKind; disabled: boolean; onAdd: () => void }) {
  const def = UNITS[k];
  const hold = useHoldRepeat(onAdd);
  // ran out of bricks mid-hold: stop the repeat
  useEffect(() => { if (disabled) hold.onPointerCancel(); }, [disabled, hold]);
  return (
    <button
      className={`neu unit-card${def.boss ? ' boss' : ''}`}
      disabled={disabled}
      {...hold}
      onContextMenu={(e) => e.preventDefault()}
      title={def.desc}
    >
      <span className="tag">{def.tag}</span>
      <UnitIcon kind={k} size={def.boss === 'big' ? 36 : 30} />
      <span className="nm">{def.name.toUpperCase()}</span>
      <span className="cost"><Brick /> {def.cost}</span>
      <span className="meta">{def.desc}</span>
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

  const spent = draft.reduce((s, e) => s + UNITS[e.kind].cost, 0);
  const left = atkBricks - spent;
  const groups = groupDraft(draft);
  const totalHp = draft.reduce((s, e) => s + UNITS[e.kind].hp, 0);
  const threat = draft.reduce((s, e) => s + UNITS[e.kind].leakDamage, 0);

  // keep the newest chip in view
  useEffect(() => {
    const el = queueRef.current;
    if (el) el.scrollLeft = el.scrollWidth;
  }, [draft.length]);

  return (
    <div className="builder">
      <div className="builder-top">
        <div className="meter">
          <div className="label">
            <span>ATTACK BUDGET <em>(leftovers bank for later)</em></span>
            <b><Brick /> {left} <span className="dim">/ {atkBricks}</span></b>
          </div>
          <div className="bar"><div className="fill" style={{ width: `${Math.max(0, (left / Math.max(1, atkBricks)) * 100)}%` }} /></div>
        </div>
        <div className="wave-readout">
          <b>{draft.length}</b><span>TANKS</span>
          <b>{totalHp.toLocaleString()}</b><span>HP</span>
          <b>{threat}</b><span>MAX LEAK</span>
        </div>
      </div>

      <div className="queue" ref={queueRef}>
        {draft.length === 0 && <span className="hint">Tap a tank to add it — <b>hold</b> to add a bunch. First in line leads the charge.</span>}
        {groups.length > 0 && <span className="hint lead">GO →</span>}
        {groups.map((g, gi) => (
          <div key={gi} className="queue-chip" onClick={() => removeUnit(g.lastIndex)} title="Tap to remove one">
            <UnitIcon kind={g.kind} size={26} />
            {g.count > 1 && <span className="chip-count">×{g.count}</span>}
          </div>
        ))}
        {draft.length > 0 && (
          <div className="queue-tools">
            <button className="neu" onClick={() => removeUnit(draft.length - 1)}><Undo2 size={13} strokeWidth={2.5} /></button>
            <button className="neu" onClick={clearDraft}><Trash2 size={13} strokeWidth={2.5} /> CLEAR</button>
          </div>
        )}
      </div>

      <div className="builder-bottom">
        <div className="card-row">
          {UNIT_ORDER.map((k) => (
            <UnitCard key={k} k={k} disabled={UNITS[k].cost > left} onAdd={() => addUnit(k)} />
          ))}
        </div>

        <button className={`neu launch-btn att${draft.length > 0 ? ' hot' : ''}`} disabled={draft.length === 0} onClick={launchWave}>
          <Rocket size={22} strokeWidth={2.5} /> <span>LAUNCH<br />WAVE</span>
        </button>
      </div>
    </div>
  );
}
