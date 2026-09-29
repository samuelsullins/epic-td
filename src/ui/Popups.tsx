import { useEffect, useState } from 'react';
import { ChevronsUp, Coins, Star, Wrench } from 'lucide-react';
import { SELL_RATIO, TOWERS, TOWER_ORDER } from '../game/config';
import { MAP } from '../game/map';
import { renderer, repairCost, sim, useGame } from '../state/store';
import type { TowerKind, TowerLevel } from '../game/types';
import { Brick, TowerIcon } from './icons';

/** the one or two numbers that matter for each tower, as short strings */
function keyStats(kind: TowerKind, l: TowerLevel): string[] {
  switch (kind) {
    case 'gun': return [`${l.damage} dmg`, `${(1 / l.cooldown).toFixed(1)}/s`];
    case 'swarm': return [`${l.volley}×${l.damage}`, `every ${l.cooldown}s`];
    case 'arc': return [`${l.damage} dmg`, `${l.chains} jumps`];
    case 'railgun': return [`${l.damage} dmg`, `pierce ${l.pierce}`];
    case 'hive': return [`${l.drones} drones`, `${l.damage}/sting`];
    case 'emp': return [`-${Math.round((l.slowPct ?? 0) * 100)}% speed`, l.freezeDur ? `freeze ${l.freezeDur}s` : 'no freeze'];
    case 'lockon': return [`${l.dps} dps`, `rng ${l.range}`];
    case 'bertha': return [`${l.damage} dmg`, `splash ${l.splash}`];
    case 'ciws': return [`${l.interceptPerSec} blocks/s`];
    case 'bastion': return [`-${Math.round((1 - (l.shieldMult ?? 1)) * 100)}% dmg`, `+${l.heal} hp/s`];
  }
}

export function BoardPopup() {
  const selection = useGame((s) => s.selection);
  const defBricks = useGame((s) => s.defBricks);
  const buildTower = useGame((s) => s.buildTower);
  const upgradeTower = useGame((s) => s.upgradeTower);
  const repairTower = useGame((s) => s.repairTower);
  const sellTower = useGame((s) => s.sellTower);
  const [, bump] = useState(0);
  const [armed, setArmed] = useState<TowerKind | null>(null);

  useEffect(() => {
    const onResize = () => bump((n) => n + 1);
    window.addEventListener('resize', onResize);
    // keep hp readouts fresh mid-wave
    const iv = window.setInterval(() => bump((n) => n + 1), 250);
    return () => { window.removeEventListener('resize', onResize); window.clearInterval(iv); };
  }, []);

  const slot = selection?.slot ?? -1;
  useEffect(() => { setArmed(null); }, [slot, selection?.kind]);

  if (!selection) return null;

  const slotPos = MAP.slots[selection.slot];
  const screen = renderer.worldToScreen(slotPos);
  const W = selection.kind === 'slot' ? Math.min(window.innerWidth - 16, 468) : 330;
  const H = selection.kind === 'slot' ? 250 : 190;
  const left = Math.max(8, Math.min(window.innerWidth - W - 8, screen.x - W / 2));
  const below = screen.y + 40;
  const top = below + H > window.innerHeight - 8 ? Math.max(8, screen.y - 40 - H) : below;

  if (selection.kind === 'slot') {
    const preview = (k: TowerKind) => {
      renderer.setRangePreview([{ pos: slotPos, range: TOWERS[k].levels[0].range }]);
    };
    const info = armed ? TOWERS[armed] : null;
    return (
      <div className="popup" style={{ left, top, width: W }}>
        <div className="pop-grid">
          {TOWER_ORDER.map((k) => {
            const def = TOWERS[k];
            const cost = def.levels[0].cost;
            const isArmed = armed === k;
            return (
              <button
                key={k}
                className={`neu pop-card${isArmed ? ' armed' : ''}`}
                disabled={cost > defBricks}
                onMouseEnter={() => preview(k)}
                onClick={() => {
                  if (isArmed) { buildTower(selection.slot, k); return; }
                  setArmed(k);
                  preview(k);
                }}
              >
                <TowerIcon kind={k} size={28} />
                <span className="nm">{def.short}</span>
                <span className="cost"><Brick /> {cost}</span>
              </button>
            );
          })}
        </div>
        <div className="pop-info">
          {info ? (
            <>
              <b>{info.name}</b> <em>{info.tag}</em> — {info.desc}
              <div className="pop-stats">{keyStats(info.kind, info.levels[0]).map((s) => <span key={s}>{s}</span>)}<span>rng {info.levels[0].range}</span></div>
              <div className="pop-cta">tap <b>{info.short}</b> again to build</div>
            </>
          ) : 'Tap a tower to preview its range. Tap again to build.'}
        </div>
      </div>
    );
  }

  const tower = sim.towers.find((t) => t.id === selection.towerId);
  if (!tower) return null;
  const def = TOWERS[tower.kind];
  const cur = def.levels[tower.level - 1];
  const next = tower.level < 3 ? def.levels[tower.level] : null;
  const refund = Math.round(tower.invested * SELL_RATIO);
  const damaged = tower.hp < tower.maxHp;
  const fix = repairCost(tower.hp, tower.maxHp, tower.invested);
  const curStats = keyStats(tower.kind, cur);
  const nextStats = next ? keyStats(tower.kind, next) : [];

  return (
    <div className="popup tower-pop" style={{ left, top, width: W }}>
      <div className="tp-head">
        <TowerIcon kind={tower.kind} size={36} />
        <div className="tp-title">
          <b>{def.name}</b>
          <span>LV {tower.level} · {Math.ceil(tower.hp)}/{tower.maxHp} hp</span>
        </div>
        <div className="tp-stars">{[1, 2, 3].map((i) => <Star key={i} size={14} strokeWidth={2.5} fill={i <= tower.level ? 'currentColor' : 'none'} />)}</div>
      </div>
      {next && (
        <div className="tp-delta">
          {curStats.map((s, i) => (
            <span key={i}>{s} → <b>{nextStats[i]}</b></span>
          ))}
        </div>
      )}
      <div className="pop-row">
        {damaged && (
          <button className="neu pop-card" disabled={fix > defBricks} onClick={() => repairTower(tower.id)}>
            <Wrench size={20} strokeWidth={2.5} />
            <span className="nm">REPAIR</span>
            <span className="cost"><Brick /> {fix}</span>
          </button>
        )}
        {next ? (
          <button className="neu pop-card up" disabled={next.cost > defBricks} onClick={() => upgradeTower(tower.id)}>
            <ChevronsUp size={20} strokeWidth={2.5} />
            <span className="nm">UPGRADE</span>
            <span className="cost"><Brick /> {next.cost}</span>
          </button>
        ) : (
          <div className="pop-card maxed">
            <Star size={20} strokeWidth={2.5} fill="currentColor" />
            <span className="nm">MAXED</span>
          </div>
        )}
        <button className="neu pop-card" onClick={() => sellTower(tower.id)}>
          <Coins size={20} strokeWidth={2.5} />
          <span className="nm">SELL</span>
          <span className="cost"><Brick /> {refund}</span>
        </button>
      </div>
    </div>
  );
}
