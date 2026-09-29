import {
  ABILITIES, SALVAGE_RATIO, BLACKOUT, BOMBER, CHARGE, DEEPFREEZE, MAX_CHARGE, NITRO, ORBITAL, OVERCLOCK, PIP,
  SPAWN_INTERVAL, TOWERS, UNITS, WAVE_START_CHARGE,
} from './config';
import { MAP } from './map';
import { PATH_LENGTH, distance, pointAt } from './path';
import type {
  AbilityKind, AttackSpec, Projectile, Side, SimEvent, Strike, Tank, Tower, TowerKind, UnitKind, Vec, WaveEntry,
} from './types';

const DT = 1 / 60;

let nextId = 1;
function id() { return nextId++; }

export class Sim {
  tanks: Tank[] = [];
  towers: Tower[] = [];
  projectiles: Projectile[] = [];
  strikes: Strike[] = [];
  events: SimEvent[] = [];

  waveQueue: WaveEntry[] = [];
  spawnTimer = 0;
  waveActive = false;

  // combat powers
  charge: Record<Side, number> = { atk: 0, def: 0 };
  nitroT = 0;
  overclockT = 0;

  // per-wave bookkeeping (MVP, stats)
  dmgByTower = new Map<number, number>();
  killsByTower = new Map<number, number>();
  towerKinds = new Map<number, TowerKind>();
  towersLostThisWave = 0;

  private acc = 0;
  private spawnLater: Tank[] = [];
  private lastHitBy = new Map<number, number>();

  reset() {
    this.tanks = [];
    this.towers = [];
    this.projectiles = [];
    this.strikes = [];
    this.events = [];
    this.waveQueue = [];
    this.waveActive = false;
    this.nitroT = 0;
    this.overclockT = 0;
    this.charge = { atk: 0, def: 0 };
    this.towerKinds.clear();
  }

  // ---------- defender API ----------
  towerAt(slot: number): Tower | undefined {
    return this.towers.find((t) => t.slot === slot);
  }

  buildTower(slot: number, kind: TowerKind): Tower | null {
    if (this.towerAt(slot)) return null;
    const def = TOWERS[kind];
    const t: Tower = {
      id: id(), kind, level: 1, slot, pos: { ...MAP.slots[slot] },
      hp: def.levels[0].hp, maxHp: def.levels[0].hp,
      cooldown: 0.4, angle: -Math.PI / 2, disableT: 0, recoil: 0,
      invested: def.levels[0].cost,
      dronesOut: 0, rechargeT: 0, hitFlash: 0,
    };
    this.towers.push(t);
    this.towerKinds.set(t.id, kind);
    this.events.push({ type: 'sfx', name: 'build' });
    return t;
  }

  upgradeTower(towerId: number): boolean {
    const t = this.towers.find((x) => x.id === towerId);
    if (!t || t.level >= 3) return false;
    t.invested += TOWERS[t.kind].levels[t.level].cost;
    t.level += 1;
    t.maxHp = TOWERS[t.kind].levels[t.level - 1].hp;
    t.hp = t.maxHp;
    this.events.push({ type: 'sfx', name: 'upgrade' });
    return true;
  }

  repairTower(towerId: number): boolean {
    const t = this.towers.find((x) => x.id === towerId);
    if (!t || t.hp >= t.maxHp) return false;
    t.hp = t.maxHp;
    this.events.push({ type: 'sfx', name: 'repair' });
    return true;
  }

  healAllTowers() {
    for (const t of this.towers) { t.hp = t.maxHp; t.disableT = 0; }
  }

  sellTower(towerId: number): number {
    const i = this.towers.findIndex((x) => x.id === towerId);
    if (i < 0) return 0;
    const refund = this.towers[i].invested;
    this.towers.splice(i, 1);
    this.events.push({ type: 'sfx', name: 'sell' });
    return refund;
  }

  // ---------- attacker API ----------
  startWave(entries: WaveEntry[]) {
    this.waveQueue = [...entries];
    this.spawnTimer = 0.2;
    this.waveActive = true;
    this.nitroT = 0;
    this.overclockT = 0;
    this.strikes = [];
    this.charge = { ...WAVE_START_CHARGE };
    this.dmgByTower.clear();
    this.killsByTower.clear();
    this.lastHitBy.clear();
    this.towersLostThisWave = 0;
    this.clearOrdnance();
  }

  private clearOrdnance() {
    this.projectiles = [];
    this.strikes = [];
    for (const t of this.towers) {
      t.dronesOut = 0;
      t.rechargeT = 0;
      t.lockTank = undefined;
    }
  }

  get waveDone(): boolean {
    return this.waveActive && this.waveQueue.length === 0 && this.tanks.length === 0;
  }

  // ---------- combat powers ----------
  canUse(side: Side, kind: AbilityKind): boolean {
    return this.waveActive && this.charge[side] >= ABILITIES[kind].pips * PIP;
  }

  useAbility(side: Side, kind: AbilityKind, pos?: Vec): boolean {
    const def = ABILITIES[kind];
    if (def.side !== side || !this.canUse(side, kind)) return false;
    if (def.targeted && !pos) return false;
    this.charge[side] -= def.pips * PIP;

    switch (kind) {
      case 'nitro':
        this.nitroT = NITRO.dur;
        break;
      case 'blackout':
        for (const tw of this.towers) tw.disableT = Math.max(tw.disableT, BLACKOUT.dur);
        break;
      case 'carpet': {
        const xs: number[] = [];
        for (let i = 0; i < BOMBER.bombs; i++) {
          const x = pos!.x + (i - (BOMBER.bombs - 1) / 2) * BOMBER.spacing;
          xs.push(x);
          this.strikes.push({
            pos: { x, y: pos!.y }, t: BOMBER.fall + (x - BOMBER.startX) / BOMBER.speed,
            damage: BOMBER.damage, radius: BOMBER.radius, vs: 'towers', big: false,
          });
        }
        this.events.push({ type: 'bomber', y: pos!.y, xs });
        break;
      }
      case 'overclock':
        this.overclockT = OVERCLOCK.dur;
        break;
      case 'deepfreeze':
        for (const t of this.tanks) {
          const resist = UNITS[t.kind].slowResist ?? 0;
          t.freezeT = Math.max(t.freezeT, DEEPFREEZE.dur * (1 - resist));
        }
        break;
      case 'orbital':
        this.strikes.push({
          pos: { ...pos! }, t: ORBITAL.delay, damage: ORBITAL.damage, radius: ORBITAL.radius, vs: 'tanks', big: true,
        });
        this.events.push({ type: 'orbitalWarn', pos: { ...pos! }, radius: ORBITAL.radius, delay: ORBITAL.delay });
        break;
    }
    this.events.push({ type: 'ability', side, ability: kind, pos });
    this.events.push({ type: 'sfx', name: `ab_${kind}` });
    return true;
  }

  private addCharge(side: Side, amt: number) {
    this.charge[side] = Math.min(MAX_CHARGE, this.charge[side] + amt);
  }

  // ---------- main loop ----------
  tick(elapsedMs: number, speed: number) {
    this.acc += (elapsedMs / 1000) * speed;
    if (this.acc > 0.5) this.acc = 0.5;
    while (this.acc >= DT) {
      this.step(DT);
      this.acc -= DT;
    }
  }

  private step(dt: number) {
    if (!this.waveActive) {
      for (const t of this.towers) {
        t.recoil = Math.max(0, t.recoil - dt * 4);
        t.hitFlash = Math.max(0, t.hitFlash - dt * 4);
      }
      return;
    }

    if (this.waveQueue.length > 0) {
      this.spawnTimer -= dt;
      if (this.spawnTimer <= 0) {
        const entry = this.waveQueue.shift()!;
        const def = UNITS[entry.kind];
        const next = this.waveQueue[0];
        if (next) {
          const ndef = UNITS[next.kind];
          const gapPx = def.radius + ndef.radius + 10;
          this.spawnTimer += Math.min(1.5, Math.max(SPAWN_INTERVAL, gapPx / Math.min(def.speed, ndef.speed)));
        }
        this.tanks.push(this.makeTank(entry.kind, 0));
        this.events.push({ type: 'spawn', kind: entry.kind });
      }
    }

    this.nitroT = Math.max(0, this.nitroT - dt);
    this.overclockT = Math.max(0, this.overclockT - dt);
    this.addCharge('def', CHARGE.defPassive * dt);
    this.addCharge('atk', CHARGE.atkPassive * dt);

    this.stepStrikes(dt);
    this.stepTanks(dt);
    this.stepTowers(dt);
    this.stepProjectiles(dt);

    if (this.spawnLater.length > 0) {
      this.tanks.push(...this.spawnLater);
      this.spawnLater = [];
    }

    this.tanks = this.tanks.filter((t) => !t.dead && !t.leaked);
    this.projectiles = this.projectiles.filter((p) => !p.dead);

    if (this.waveDone) {
      this.waveActive = false;
      this.nitroT = 0;
      this.overclockT = 0;
      this.clearOrdnance();
      this.events.push({ type: 'waveEnd' });
    }
  }

  private makeTank(kind: UnitKind, dist: number): Tank {
    const def = UNITS[kind];
    const p = pointAt(dist);
    return {
      id: id(), kind, hp: def.hp, maxHp: def.hp, dist,
      pos: p.pos, angle: p.angle, turretAngle: p.angle, slow: { mult: 1, t: 0 },
      attackCd: def.attack ? def.attack.cooldown * 0.5 : 0,
      attackCd2: def.attack2 ? def.attack2.cooldown * 0.5 : 0,
      interceptCd: def.intercept ? def.intercept.cooldown * 0.5 : 0,
      phaseT: def.phase ? Math.random() * def.phase.visibleT : 0,
      ghosted: false,
      freezeT: 0,
      flash: 0, dead: false, leaked: false,
    };
  }

  private stepStrikes(dt: number) {
    if (this.strikes.length === 0) return;
    for (const s of this.strikes) {
      s.t -= dt;
      if (s.t > 0) continue;
      this.events.push({ type: 'strike', pos: { ...s.pos }, radius: s.radius, big: s.big });
      this.events.push({ type: 'sfx', name: s.big ? 'orbital_hit' : 'bomb' });
      if (s.vs === 'tanks') {
        for (const t of this.tanks) {
          if (t.dead) continue;
          const d = distance(t.pos, s.pos);
          if (d <= s.radius + UNITS[t.kind].radius * 0.5) {
            this.damageTank(t, s.damage * (1 - 0.4 * (d / s.radius)), -1);
          }
        }
      } else {
        for (const tw of [...this.towers]) {
          const d = distance(tw.pos, s.pos);
          if (d <= s.radius + 18) this.hurtTower(tw, s.damage * (1 - 0.4 * Math.min(1, d / s.radius)), tw.pos, 0);
        }
      }
    }
    this.strikes = this.strikes.filter((s) => s.t > 0);
  }

  private stepTanks(dt: number) {
    const nitro = this.nitroT > 0 ? NITRO.mult : 1;
    for (const tank of this.tanks) {
      const def = UNITS[tank.kind];
      tank.flash = Math.max(0, tank.flash - dt * 4);

      if (tank.freezeT > 0) {
        tank.freezeT -= dt;
        continue;
      }

      if (tank.slow.t > 0) tank.slow.t -= dt;
      else tank.slow.mult = 1;

      if (def.phase) {
        const cycle = def.phase.visibleT + def.phase.hiddenT;
        tank.phaseT = (tank.phaseT + dt) % cycle;
        tank.ghosted = tank.phaseT >= def.phase.visibleT;
      }

      const speed = def.speed * tank.slow.mult * nitro;

      if (def.offroad) {
        if (tank.offStart === undefined) tank.offStart = distance(tank.pos, MAP.base);
        const a = Math.atan2(MAP.base.y - tank.pos.y, MAP.base.x - tank.pos.x);
        tank.angle = a;
        tank.pos = { x: tank.pos.x + Math.cos(a) * speed * dt, y: tank.pos.y + Math.sin(a) * speed * dt };
        const remaining = distance(tank.pos, MAP.base);
        tank.dist = PATH_LENGTH * Math.max(0, 1 - remaining / Math.max(1, tank.offStart));
        if (remaining < 36) { this.leak(tank); continue; }
      } else {
        tank.dist += speed * dt;
        const p = pointAt(tank.dist);
        tank.pos = p.pos;
        tank.angle = p.angle;
        if (tank.dist >= PATH_LENGTH) { this.leak(tank); continue; }
      }

      // optic: lock one tower and burn it down
      if (def.lockon) {
        let target = tank.lockTower !== undefined ? this.towers.find((tw) => tw.id === tank.lockTower) : undefined;
        if (!target) {
          let bd = def.lockon.range;
          for (const tw of this.towers) {
            const d = distance(tw.pos, tank.pos);
            if (d < bd) { bd = d; target = tw; }
          }
          tank.lockTower = target?.id;
        }
        if (target) {
          tank.turretAngle = Math.atan2(target.pos.y - tank.pos.y, target.pos.x - tank.pos.x);
          if (distance(target.pos, tank.pos) <= def.lockon.range) this.hurtTower(target, def.lockon.dps * dt, target.pos, 0, true);
          else tank.lockTower = undefined;
        }
        continue;
      }

      // turret tracks the nearest tower (menacing even on unarmed tanks)
      let aim = tank.angle;
      let bestD = def.attack ? def.attack.range + 60 : 260;
      for (const tw of this.towers) {
        const d = distance(tw.pos, tank.pos);
        if (d < bestD) { bestD = d; aim = Math.atan2(tw.pos.y - tank.pos.y, tw.pos.x - tank.pos.x); }
      }
      tank.turretAngle = lerpAngle(tank.turretAngle, aim, dt * 6);

      if (def.attack) {
        tank.attackCd -= dt;
        if (tank.attackCd <= 0 && this.fireTankWeapon(tank, def.attack)) tank.attackCd = def.attack.cooldown;
      }
      if (def.attack2) {
        tank.attackCd2 -= dt;
        if (tank.attackCd2 <= 0 && this.fireTankWeapon(tank, def.attack2)) tank.attackCd2 = def.attack2.cooldown;
      }

      if (def.intercept) {
        tank.interceptCd -= dt;
        if (tank.interceptCd <= 0) {
          const threat = this.projectiles.find(
            (pr) => (pr.kind === 'missile' || pr.kind === 'bigmissile') && !pr.dead
              && distance(pr.pos, tank.pos) <= def.intercept!.range,
          );
          if (threat) {
            tank.interceptCd = def.intercept.cooldown;
            this.projectiles.push({
              id: id(), kind: 'tankinterceptor',
              pos: { ...tank.pos }, vel: this.aimVel(tank.pos, threat.pos, 430),
              speed: 430, turnRate: 10, targetProjectile: threat.id,
              damage: 0, life: 2, dead: false,
            });
            this.events.push({ type: 'sfx', name: 'flak' });
          }
        }
      }
    }

    // aegis field repairs
    for (const m of this.tanks) {
      const aura = UNITS[m.kind].aura;
      if (!aura || m.dead) continue;
      for (const t of this.tanks) {
        if (t.dead || t.id === m.id || t.hp >= t.maxHp) continue;
        if (distance(t.pos, m.pos) <= aura.radius) t.hp = Math.min(t.maxHp, t.hp + aura.hps * dt);
      }
    }
  }

  private leak(tank: Tank) {
    const def = UNITS[tank.kind];
    tank.leaked = true;
    this.addCharge('atk', CHARGE.atkPerLeak * def.leakDamage);
    this.events.push({ type: 'leak', damage: def.leakDamage, kind: tank.kind });
    this.events.push({ type: 'sfx', name: 'leak' });
  }

  private fireTankWeapon(tank: Tank, atk: AttackSpec): boolean {
    const targets = this.towers.filter((tw) => distance(tw.pos, tank.pos) <= atk.range);
    if (targets.length === 0) return false;
    targets.sort((a, b) => distance(a.pos, tank.pos) - distance(b.pos, tank.pos));
    const big = atk.projectile === 'bigmissile';
    const isMissile = atk.projectile !== 'bullet';
    for (let v = 0; v < atk.volley; v++) {
      const tw = targets[v % targets.length];
      this.projectiles.push({
        id: id(),
        kind: big ? 'tankbigmissile' : isMissile ? 'tankmissile' : 'tankbullet',
        pos: { ...tank.pos },
        vel: this.aimVel(tank.pos, tw.pos, big ? 150 : isMissile ? 180 : 420, isMissile ? (v - 1) * 0.5 : 0.06),
        speed: big ? 210 : isMissile ? 180 : 420,
        turnRate: big ? 3 : isMissile ? 4.5 : 9,
        targetTower: tw.id, damage: atk.damage, splash: atk.splash,
        effect: atk.type ? { type: atk.type, duration: atk.duration ?? 1.5 } : undefined,
        life: big ? 7 : 5, dead: false,
        wobblePhase: isMissile ? Math.random() * 7 : undefined,
      });
    }
    this.events.push({ type: 'sfx', name: big ? 'bertha_launch' : isMissile ? 'tanklaunch' : 'tankgun' });
    return true;
  }

  private aimVel(from: Vec, to: Vec, speed: number, spread = 0): Vec {
    const a = Math.atan2(to.y - from.y, to.x - from.x) + spread * (Math.random() - 0.5);
    return { x: Math.cos(a) * speed, y: Math.sin(a) * speed };
  }

  private shieldMult(tank: Tank): number {
    let m = 1;
    for (const s of this.tanks) {
      const aura = UNITS[s.kind].aura;
      if (aura && !s.dead && s.id !== tank.id && distance(s.pos, tank.pos) <= aura.radius) {
        m = Math.min(m, aura.damageMult);
      }
    }
    return m;
  }

  private towerShieldMult(tw: Tower): number {
    let m = 1;
    for (const b of this.towers) {
      if (b.kind !== 'bastion') continue;
      const lvl = TOWERS.bastion.levels[b.level - 1];
      if (distance(b.pos, tw.pos) <= lvl.range) m = Math.min(m, lvl.shieldMult ?? 0.7);
    }
    return m;
  }

  /** tank fire hitting a tower; fxSize 0 = silent (splash neighbors, strikes) */
  private hurtTower(tw: Tower, dmg: number, hitPos: Vec, fxSize: number, silent = false) {
    if (!this.towers.includes(tw)) return;
    const real = dmg * this.towerShieldMult(tw);
    tw.hp -= real;
    if (!silent || tw.hitFlash <= 0) tw.hitFlash = 1;
    if (!silent) this.events.push({ type: 'towerHit', towerId: tw.id });
    if (real >= 40) this.events.push({ type: 'bigHit', pos: { ...tw.pos }, damage: real, onTower: true });
    if (tw.hp <= 0) {
      this.towers = this.towers.filter((x) => x.id !== tw.id);
      this.towersLostThisWave += 1;
      this.addCharge('atk', CHARGE.atkPerTowerKill);
      this.events.push({
        type: 'towerDestroyed', pos: { ...tw.pos }, towerId: tw.id, kind: tw.kind,
        salvage: Math.round(tw.invested * SALVAGE_RATIO),
      });
      this.events.push({ type: 'explosion', pos: { ...tw.pos }, size: 56 });
      this.events.push({ type: 'sfx', name: 'towerdown' });
    } else if (fxSize > 0) {
      this.events.push({ type: 'explosion', pos: { ...hitPos }, size: fxSize });
      if (fxSize >= 16) this.events.push({ type: 'sfx', name: 'tankhit' });
    }
  }

  private targetable(tank: Tank): boolean {
    return !tank.dead && !tank.ghosted;
  }

  private pickTarget(tw: Tower, range: number): Tank | undefined {
    let best: Tank | undefined;
    let bestDist = -1;
    let bait: Tank | undefined;
    let baitDist = -1;
    for (const tank of this.tanks) {
      if (!this.targetable(tank)) continue;
      if (distance(tank.pos, tw.pos) > range) continue;
      if (UNITS[tank.kind].taunt && tank.dist > baitDist) { bait = tank; baitDist = tank.dist; }
      if (tank.dist > bestDist) { best = tank; bestDist = tank.dist; }
    }
    return bait ?? best;
  }

  private stepTowers(dt: number) {
    const oc = this.overclockT > 0 ? OVERCLOCK.mult : 1;
    for (const tw of this.towers) {
      tw.recoil = Math.max(0, tw.recoil - dt * 5);
      tw.hitFlash = Math.max(0, tw.hitFlash - dt * 5);
      tw.rechargeT = Math.max(0, tw.rechargeT - dt);
      if (tw.disableT > 0) { tw.disableT -= dt; tw.lockTank = undefined; continue; }

      const lvl = TOWERS[tw.kind].levels[tw.level - 1];
      const rate = oc;

      if (tw.kind === 'bastion') {
        const heal = (lvl.heal ?? 5) * rate;
        for (const other of this.towers) {
          if (other.hp >= other.maxHp) continue;
          if (distance(other.pos, tw.pos) <= lvl.range) other.hp = Math.min(other.maxHp, other.hp + heal * dt);
        }
        continue;
      }

      if (tw.kind === 'lockon') {
        this.laserBurn(tw, lvl.range, (lvl.dps ?? 30) * rate, dt);
        continue;
      }

      tw.cooldown -= dt * rate;
      if (tw.cooldown > 0) {
        const t = this.pickTarget(tw, lvl.range);
        if (t) tw.angle = lerpAngle(tw.angle, Math.atan2(t.pos.y - tw.pos.y, t.pos.x - tw.pos.x), dt * 10);
        continue;
      }

      if (tw.kind === 'hive') {
        const maxDrones = lvl.drones ?? 3;
        if (tw.dronesOut < maxDrones && tw.rechargeT <= 0) {
          const target = this.pickTarget(tw, lvl.range);
          if (target) {
            tw.dronesOut += 1;
            tw.cooldown = lvl.cooldown;
            tw.recoil = 1;
            tw.angle = Math.atan2(target.pos.y - tw.pos.y, target.pos.x - tw.pos.x);
            this.projectiles.push({
              id: id(), kind: 'drone',
              pos: { ...tw.pos }, vel: this.aimVel(tw.pos, target.pos, 240),
              speed: 240, turnRate: 8, targetTank: target.id,
              damage: lvl.damage, life: 30, dead: false, src: tw.id,
              stingsLeft: lvl.stings ?? 4, droneState: 'hunt', homeTower: tw.id,
              wobblePhase: Math.random() * 7,
            });
            this.events.push({ type: 'sfx', name: 'drone' });
          }
        }
        continue;
      }

      if (tw.kind === 'ciws') {
        const threat = this.projectiles.find(
          (p) => (p.kind === 'tankmissile' || p.kind === 'tankbigmissile') && !p.dead && distance(p.pos, tw.pos) <= lvl.range,
        );
        if (threat) {
          tw.cooldown = 1 / (lvl.interceptPerSec ?? 4);
          tw.angle = Math.atan2(threat.pos.y - tw.pos.y, threat.pos.x - tw.pos.x);
          tw.recoil = 1;
          this.projectiles.push({
            id: id(), kind: 'interceptor',
            pos: { ...tw.pos }, vel: this.aimVel(tw.pos, threat.pos, 420),
            speed: 420, turnRate: 10, targetProjectile: threat.id,
            damage: 0, life: 2, dead: false,
          });
          this.events.push({ type: 'sfx', name: 'ciws' });
          continue;
        }
      }

      if (tw.kind === 'emp') {
        const any = this.tanks.some((t) => !t.dead && distance(t.pos, tw.pos) <= lvl.range);
        if (any) {
          tw.cooldown = lvl.cooldown;
          tw.recoil = 1;
          for (const t of this.tanks) {
            if (t.dead || distance(t.pos, tw.pos) > lvl.range) continue;
            const resist = UNITS[t.kind].slowResist ?? 0;
            const pct = (lvl.slowPct ?? 0.4) * (1 - resist);
            t.slow.mult = Math.min(t.slow.mult, 1 - pct);
            t.slow.t = Math.max(t.slow.t, lvl.slowDur ?? 1.6);
            if (lvl.freezeDur) t.freezeT = Math.max(t.freezeT, lvl.freezeDur * (1 - resist));
          }
          this.events.push({ type: 'pulse', pos: { ...tw.pos }, radius: lvl.range, freeze: !!lvl.freezeDur });
          this.events.push({ type: 'sfx', name: 'emp' });
        }
        continue;
      }

      const target = this.pickTarget(tw, lvl.range);
      if (!target) continue;
      tw.angle = Math.atan2(target.pos.y - tw.pos.y, target.pos.x - tw.pos.x);
      tw.cooldown = lvl.cooldown;
      tw.recoil = 1;
      const muzzle: Vec = {
        x: tw.pos.x + Math.cos(tw.angle) * 24,
        y: tw.pos.y + Math.sin(tw.angle) * 24,
      };
      this.events.push({ type: 'muzzle', pos: muzzle, angle: tw.angle, tower: tw.kind });

      switch (tw.kind) {
        case 'gun':
        case 'ciws':
          this.projectiles.push({
            id: id(), kind: 'bullet', pos: muzzle,
            vel: this.aimVel(tw.pos, target.pos, 620),
            speed: 620, turnRate: 7, targetTank: target.id,
            damage: lvl.damage, life: 1.5, dead: false, src: tw.id,
          });
          this.events.push({ type: 'sfx', name: 'gun' });
          break;
        case 'railgun': {
          // hypersonic slug: skewers every tank along the line, closest first
          const len = lvl.range + 30;
          const ux = Math.cos(tw.angle);
          const uy = Math.sin(tw.angle);
          const hits: { t: Tank; along: number }[] = [];
          for (const tk of this.tanks) {
            if (!this.targetable(tk)) continue;
            const rx = tk.pos.x - muzzle.x;
            const ry = tk.pos.y - muzzle.y;
            const along = rx * ux + ry * uy;
            if (along < -10 || along > len) continue;
            const perp = Math.abs(rx * -uy + ry * ux);
            if (perp <= 10 + UNITS[tk.kind].radius) hits.push({ t: tk, along });
          }
          hits.sort((a, b) => a.along - b.along);
          const n = Math.min(hits.length, lvl.pierce ?? 3);
          for (let i = 0; i < n; i++) {
            const dmg = lvl.damage * (1 - i * 0.12);
            this.damageTank(hits[i].t, dmg, tw.id);
            this.events.push({ type: 'bigHit', pos: { ...hits[i].t.pos }, damage: dmg, onTower: false });
          }
          const end = n > 0 && n >= (lvl.pierce ?? 3) ? hits[n - 1].along + 18 : len;
          this.events.push({
            type: 'rail', from: muzzle,
            to: { x: muzzle.x + ux * end, y: muzzle.y + uy * end },
          });
          this.events.push({ type: 'sfx', name: 'rail' });
          break;
        }
        case 'arc': {
          const chains = lvl.chains ?? 3;
          const chainRange = lvl.chainRange ?? 90;
          const pts: Vec[] = [{ ...tw.pos }];
          const hit = new Set<number>();
          let cur: Tank | undefined = target;
          let dmg = lvl.damage;
          while (cur && hit.size < chains) {
            hit.add(cur.id);
            pts.push({ ...cur.pos });
            this.damageTank(cur, dmg, tw.id);
            dmg *= 0.8;
            let next: Tank | undefined;
            let bd = chainRange;
            for (const t2 of this.tanks) {
              if (!this.targetable(t2) || hit.has(t2.id)) continue;
              const d = distance(t2.pos, cur.pos);
              if (d < bd) { bd = d; next = t2; }
            }
            cur = next;
          }
          this.events.push({ type: 'zap', points: pts });
          this.events.push({ type: 'sfx', name: 'zap' });
          break;
        }
        case 'swarm': {
          const volley = lvl.volley ?? 6;
          for (let i = 0; i < volley; i++) {
            const a = tw.angle + (i / volley) * Math.PI * 2;
            this.projectiles.push({
              id: id(), kind: 'missile',
              pos: { x: tw.pos.x + Math.cos(a) * 14, y: tw.pos.y + Math.sin(a) * 14 },
              vel: { x: Math.cos(a) * 160, y: Math.sin(a) * 160 },
              speed: 340, turnRate: 6.5, targetTank: target.id,
              damage: lvl.damage, life: 3.5, dead: false, src: tw.id,
              wobblePhase: Math.random() * 7,
            });
          }
          this.events.push({ type: 'sfx', name: 'swarm' });
          break;
        }
        case 'bertha':
          this.projectiles.push({
            id: id(), kind: 'bigmissile', pos: { ...tw.pos },
            vel: this.aimVel(tw.pos, target.pos, 60),
            speed: 240, turnRate: 2.6, targetTank: target.id,
            damage: lvl.damage, splash: lvl.splash, life: 6, dead: false, src: tw.id,
            wobblePhase: Math.random() * 7,
          });
          this.events.push({ type: 'sfx', name: 'bertha_launch' });
          break;
      }
    }
  }

  /** death ray upkeep: hold the victim until it's gone */
  private laserBurn(tw: Tower, range: number, dps: number, dt: number) {
    let target = tw.lockTank !== undefined ? this.tanks.find((t) => t.id === tw.lockTank && !t.dead) : undefined;
    if (!target) {
      let bd = -1;
      for (const t of this.tanks) {
        if (!this.targetable(t)) continue;
        if (distance(t.pos, tw.pos) > range) continue;
        // prefer big things: the ray is boss insurance
        const score = t.dist + t.maxHp * 0.3 + (UNITS[t.kind].taunt ? 1e6 : 0);
        if (score > bd) { bd = score; target = t; }
      }
      tw.lockTank = target?.id;
    }
    if (!target) return;
    tw.angle = Math.atan2(target.pos.y - tw.pos.y, target.pos.x - tw.pos.x);
    if (!target.ghosted && distance(target.pos, tw.pos) <= range) {
      this.damageTank(target, dps * dt, tw.id, true);
    } else if (distance(target.pos, tw.pos) > range) {
      tw.lockTank = undefined;
    }
  }

  private stepDrone(p: Projectile, dt: number) {
    const home = this.towers.find((x) => x.id === p.homeTower);
    if (!home) { p.dead = true; return; }

    if (p.stingCd !== undefined && p.stingCd > 0) p.stingCd -= dt;

    if (p.droneState === 'hunt') {
      let target = this.tanks.find((x) => x.id === p.targetTank && this.targetable(x));
      if (!target) {
        const lvl = TOWERS.hive.levels[home.level - 1];
        const leash = lvl.range + 80;
        let bestDist = -1;
        for (const t of this.tanks) {
          if (!this.targetable(t)) continue;
          if (distance(t.pos, home.pos) > leash) continue;
          if (t.dist > bestDist) { bestDist = t.dist; target = t; }
        }
        if (target) p.targetTank = target.id;
        else { p.droneState = 'return'; return; }
      }
      const fleeing = p.stingCd !== undefined && p.stingCd > 0;
      const desired = fleeing
        ? Math.atan2(p.pos.y - target.pos.y, p.pos.x - target.pos.x)
        : Math.atan2(target.pos.y - p.pos.y, target.pos.x - p.pos.x);
      this.steer(p, desired, dt, 0.3);
      if (!fleeing && distance(target.pos, p.pos) < 9 + UNITS[target.kind].radius * 0.4) {
        this.damageTank(target, p.damage, p.src ?? -1);
        this.events.push({ type: 'explosion', pos: { ...p.pos }, size: 6 });
        this.events.push({ type: 'sfx', name: 'sting' });
        p.stingCd = 0.45;
        p.stingsLeft = (p.stingsLeft ?? 1) - 1;
        if (p.stingsLeft <= 0) p.droneState = 'return';
      }
    } else {
      this.steer(p, Math.atan2(home.pos.y - p.pos.y, home.pos.x - p.pos.x), dt, 0.15);
      if (distance(home.pos, p.pos) < 14) {
        p.dead = true;
        home.dronesOut = Math.max(0, home.dronesOut - 1);
        home.rechargeT = Math.max(home.rechargeT, 0.6);
      }
    }
    p.pos = { x: p.pos.x + p.vel.x * dt, y: p.pos.y + p.vel.y * dt };
  }

  private steer(p: Projectile, desired: number, dt: number, wobbleAmp: number) {
    const cur = Math.atan2(p.vel.y, p.vel.x);
    let na = lerpAngle(cur, desired, Math.min(1, p.turnRate * dt));
    if (p.wobblePhase !== undefined) {
      p.wobblePhase += dt * 14;
      na += Math.sin(p.wobblePhase) * wobbleAmp;
    }
    const spd = Math.min(p.speed, Math.hypot(p.vel.x, p.vel.y) + p.speed * 2.2 * dt);
    p.vel = { x: Math.cos(na) * spd, y: Math.sin(na) * spd };
  }

  private stepProjectiles(dt: number) {
    for (const p of this.projectiles) {
      p.life -= dt;
      if (p.life <= 0) { p.dead = true; continue; }

      if (p.kind === 'drone') { this.stepDrone(p, dt); continue; }

      let targetPos: Vec | undefined;
      if (p.targetTank !== undefined) {
        const t = this.tanks.find((x) => x.id === p.targetTank && this.targetable(x));
        if (t) targetPos = t.pos;
        else if (p.kind === 'missile' || p.kind === 'bigmissile') {
          const nt = this.furthestTank();
          if (nt) { p.targetTank = nt.id; targetPos = nt.pos; }
        }
      } else if (p.targetTower !== undefined) {
        const tw = this.towers.find((x) => x.id === p.targetTower);
        if (tw) targetPos = tw.pos; else p.dead = true;
      } else if (p.targetProjectile !== undefined) {
        const tp = this.projectiles.find((x) => x.id === p.targetProjectile && !x.dead);
        if (tp) targetPos = tp.pos; else p.dead = true;
      }

      if (targetPos) {
        const desired = Math.atan2(targetPos.y - p.pos.y, targetPos.x - p.pos.x);
        const cur = Math.atan2(p.vel.y, p.vel.x);
        let na = lerpAngle(cur, desired, Math.min(1, p.turnRate * dt));
        if (p.wobblePhase !== undefined && p.kind !== 'bigmissile') {
          p.wobblePhase += dt * 14;
          na += Math.sin(p.wobblePhase) * 0.12;
        }
        const spd = Math.min(p.speed, Math.hypot(p.vel.x, p.vel.y) + p.speed * 2.2 * dt);
        p.vel = { x: Math.cos(na) * spd, y: Math.sin(na) * spd };
      }

      p.pos = { x: p.pos.x + p.vel.x * dt, y: p.pos.y + p.vel.y * dt };

      if (p.targetProjectile !== undefined) {
        const tp = this.projectiles.find((x) => x.id === p.targetProjectile && !x.dead);
        if (tp && distance(tp.pos, p.pos) < 14) {
          tp.dead = true; p.dead = true;
          this.events.push({ type: 'intercept', pos: { ...p.pos } });
          this.events.push({ type: 'sfx', name: 'intercept' });
        }
        continue;
      }

      if (p.targetTower !== undefined) {
        const tw = this.towers.find((x) => x.id === p.targetTower);
        if (tw && distance(tw.pos, p.pos) < 20) {
          p.dead = true;
          if (p.effect?.type === 'disable') {
            tw.disableT = Math.max(tw.disableT, p.effect.duration);
            tw.lockTank = undefined;
            this.events.push({ type: 'sfx', name: 'hex' });
            this.events.push({ type: 'explosion', pos: { ...p.pos }, size: 12 });
          } else if (p.splash) {
            this.events.push({ type: 'shockwave', pos: { ...p.pos }, radius: p.splash });
            this.events.push({ type: 'explosion', pos: { ...p.pos }, size: 40 });
            this.events.push({ type: 'sfx', name: 'bertha_hit' });
            for (const t2 of [...this.towers]) {
              const d = distance(t2.pos, p.pos);
              if (d <= p.splash) this.hurtTower(t2, p.damage * (1 - 0.5 * (d / p.splash)), t2.pos, 0);
            }
          } else {
            this.hurtTower(tw, p.damage, p.pos, p.kind === 'tankmissile' ? 18 : 8);
          }
        }
        continue;
      }

      if (p.targetTank !== undefined) {
        const t = this.tanks.find((x) => x.id === p.targetTank && this.targetable(x));
        const hitR = p.kind === 'bigmissile' ? 18 : 12;
        if (t && distance(t.pos, p.pos) < hitR + UNITS[t.kind].radius * 0.5) {
          p.dead = true;
          if (p.splash) {
            this.events.push({ type: 'shockwave', pos: { ...p.pos }, radius: p.splash });
            this.events.push({ type: 'explosion', pos: { ...p.pos }, size: 50 });
            this.events.push({ type: 'bigHit', pos: { ...p.pos }, damage: p.damage, onTower: false });
            this.events.push({ type: 'sfx', name: 'bertha_hit' });
            for (const t2 of this.tanks) {
              if (t2.dead) continue;
              const d = distance(t2.pos, p.pos);
              if (d <= p.splash) this.damageTank(t2, p.damage * (1 - 0.5 * (d / p.splash)), p.src ?? -1);
            }
          } else {
            this.damageTank(t, p.damage, p.src ?? -1);
            this.events.push({
              type: 'explosion', pos: { ...p.pos },
              size: p.kind === 'missile' ? 14 : 7,
            });
            if (p.kind === 'missile') this.events.push({ type: 'sfx', name: 'missile_hit' });
            else this.events.push({ type: 'sfx', name: 'hit' });
          }
        }
      }
    }
  }

  private furthestTank(): Tank | undefined {
    let best: Tank | undefined;
    let bd = -1;
    for (const t of this.tanks) {
      if (!this.targetable(t)) continue;
      if (t.dist > bd) { bd = t.dist; best = t; }
    }
    return best;
  }

  private damageTank(tank: Tank, dmg: number, src: number, silent = false) {
    if (tank.dead) return;
    const real = dmg * this.shieldMult(tank);
    tank.hp -= real;
    if (!silent || tank.flash <= 0) tank.flash = 1;
    if (src >= 0) {
      this.dmgByTower.set(src, (this.dmgByTower.get(src) ?? 0) + Math.min(real, real + tank.hp));
      this.lastHitBy.set(tank.id, src);
    }
    if (tank.hp <= 0) {
      tank.dead = true;
      const def = UNITS[tank.kind];
      const killer = this.lastHitBy.get(tank.id);
      if (killer !== undefined) this.killsByTower.set(killer, (this.killsByTower.get(killer) ?? 0) + 1);
      this.addCharge('def', def.bounty * CHARGE.defPerBounty);
      this.addCharge('atk', def.bounty * CHARGE.atkPerLoss);

      if (def.deathBlast) {
        const blast = def.deathBlast;
        this.events.push({ type: 'shockwave', pos: { ...tank.pos }, radius: blast.radius });
        this.events.push({ type: 'sfx', name: 'boomer' });
        for (const tw of [...this.towers]) {
          const d = distance(tw.pos, tank.pos);
          if (d <= blast.radius) this.hurtTower(tw, blast.damage * (1 - 0.5 * (d / blast.radius)), tw.pos, 0);
        }
      }

      if (def.splitInto) {
        for (let i = 0; i < def.splitInto.count; i++) {
          const d = Math.max(0, tank.dist - 4 - i * 14);
          const m = this.makeTank(def.splitInto.kind, d);
          if (def.offroad || tank.dist <= 0) m.pos = { ...tank.pos };
          this.spawnLater.push(m);
        }
      }

      this.events.push({ type: 'kill', pos: { ...tank.pos }, bounty: def.bounty, kind: tank.kind, angle: tank.turretAngle });
      this.events.push({ type: 'explosion', pos: { ...tank.pos }, size: def.radius * 2.2 });
      this.events.push({ type: 'sfx', name: def.boss ? 'bigdeath' : 'death' });
    }
  }

  drainEvents(): SimEvent[] {
    const e = this.events;
    this.events = [];
    return e;
  }
}

export function lerpAngle(a: number, b: number, t: number): number {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * Math.min(1, t);
}
