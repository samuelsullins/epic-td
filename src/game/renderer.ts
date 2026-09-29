import {
  Application, Container, Graphics, Sprite, Text, Texture,
} from 'pixi.js';
import {
  ACCENT, BOMBER, PATH_WIDTH, SLOT_SIZE, TOWERS, UNITS, WORLD_H, WORLD_W,
} from './config';
import { MAP } from './map';
import { pointAt, PATH_LENGTH } from './path';
import { sketcher, type Sketcher, type Stroke } from './sketch';
import type { Sim } from './sim';
import type { AbilityKind, SimEvent, Tank, TowerKind, UnitKind, Vec } from './types';

// ---- whiteboard marker palette ----
const PAPER = 0xfcfcf9;
const GRID = 0x9db5d4;
const INK = 0x32353a;
const INK_LIGHT = 0x7a7f87;
const BLUE = 0x2b6cb8;
const BLUE_DARK = 0x1c4e87;
const RED = 0xd24a43;
const RED_DARK = 0x9b2f2a;
const GREEN = 0x2f9e57;
const SMOKE = 0x8a8f96;
const FIRE = 0xffc46b;
const HOT = 0xfff3cf;
const ICE = 0x7db8e8;
const GOLD = 0xf2d23b;

const FONT = "'Chalkboard SE', 'Comic Sans MS', 'Marker Felt', 'Segoe Print', sans-serif";
const BOOMS = ['BOOM!', 'KA-BLAM!', 'KRAK!', 'WHAM!', 'BLAM!', 'KA-BOOM!'];

interface Fx {
  obj: Container;
  age: number;
  life: number;
  update: (fx: Fx, dt: number) => void;
  done?: () => void;
  pooledText?: boolean;
}

interface Particle {
  sp: Sprite;
  vx: number; vy: number;
  vr: number;
  z: number; vz: number; gravity: number; // fake height for debris arcs
  bounce: number;
  life: number; maxLife: number;
  grow: number;
  a0: number;
  drag: number;
  align: boolean; // rotate along velocity (sparks)
  groundFade?: boolean;
  x: number; y: number;
}

interface TankView {
  root: Container; body: Sprite; flash: Sprite; turret: Sprite; ice: Sprite;
  hp: Container; hpFg: Sprite; hpW: number;
  lastMark: Vec; seed: number;
}

interface TowerView {
  root: Container; body: Container; shadow: Graphics; base: Sprite; turret: Sprite; flash: Sprite;
  hp: Container; hpFg: Sprite; level: number; kind: TowerKind; age: number; landed: boolean;
}

export class Renderer {
  app = new Application();
  world = new Container();
  boardLayer = new Container();
  decalLayer = new Container();
  auraG = new Graphics();
  rangeG = new Graphics();
  shadowLayer = new Container();
  towerLayer = new Container();
  tankLayer = new Container();
  statusG = new Graphics();
  beamG = new Graphics();
  projLayer = new Container();
  fxLayer = new Container();
  skyLayer = new Container();
  textLayer = new Container();
  uiG = new Graphics();
  flashG = new Graphics();

  private tankViews = new Map<number, TankView>();
  private towerViews = new Map<number, TowerView>();
  private projViews = new Map<number, { sp: Sprite; trailAcc: number }>();
  private fx: Fx[] = [];
  private particles: Particle[] = [];
  private spritePool: Sprite[] = [];
  private textPool: Text[] = [];
  private tex = new Map<string, Texture>();
  private heart!: Sprite;
  private heartKick = 0;
  private heartCracks = new Graphics();
  private livesLost = 0;
  private bossBarText!: Text;

  // camera juice
  private trauma = 0;
  private punchAmt = 0;
  private punchFocus: Vec = { x: WORLD_W / 2, y: WORLD_H / 2 };
  private flashA = 0;
  private flashColor = 0xffffff;
  private clock = 0;

  private scale = 1;
  private offX = 0;
  private offY = 0;

  private armed: AbilityKind | null = null;
  private pointer: Vec | null = null;

  timeScale = 1;

  onTap: (pos: Vec, slot: number | null) => void = () => {};
  onFrame: (deltaMS: number) => void = () => {};

  private sim!: Sim;
  private mounted = false;

  async mount(el: HTMLElement, sim: Sim) {
    this.sim = sim;
    if (this.mounted) {
      el.appendChild(this.app.canvas);
      this.resize(el);
      return;
    }
    this.mounted = true;
    await this.app.init({
      background: PAPER,
      antialias: true,
      resolution: Math.min(2, window.devicePixelRatio || 1),
      autoDensity: true,
      resizeTo: el,
    });
    el.appendChild(this.app.canvas);

    this.world.addChild(
      this.boardLayer, this.decalLayer, this.auraG, this.rangeG, this.shadowLayer,
      this.towerLayer, this.tankLayer, this.statusG, this.beamG,
      this.projLayer, this.fxLayer, this.skyLayer, this.textLayer, this.uiG, this.flashG,
    );
    this.app.stage.addChild(this.world);
    this.buildBoard();

    this.bossBarText = new Text({
      text: '', style: { fontFamily: FONT, fontSize: 18, fontWeight: '800', fill: RED_DARK, letterSpacing: 2 },
    });
    this.bossBarText.anchor.set(0.5, 1);
    this.bossBarText.visible = false;
    this.textLayer.addChild(this.bossBarText);

    this.app.stage.eventMode = 'static';
    this.app.stage.hitArea = { contains: () => true };
    this.app.stage.on('pointertap', (e) => {
      const p = this.world.toLocal(e.global);
      const pos = { x: p.x, y: p.y };
      let bestSlot = -1;
      let bestD = Infinity;
      MAP.slots.forEach((s, i) => {
        const d = Math.hypot(s.x - p.x, s.y - p.y);
        if (d < SLOT_SIZE * 0.75 && d < bestD) { bestD = d; bestSlot = i; }
      });
      this.onTap(pos, bestSlot >= 0 ? bestSlot : null);
    });
    this.app.stage.on('pointermove', (e) => {
      const p = this.world.toLocal(e.global);
      this.pointer = { x: p.x, y: p.y };
    });

    const ro = new ResizeObserver(() => this.resize(el));
    ro.observe(el);
    this.resize(el);

    this.app.ticker.add((tk) => {
      this.onFrame(tk.deltaMS);
      this.update(Math.min(0.05, tk.deltaMS / 1000));
    });
  }

  resize(el: HTMLElement) {
    const w = el.clientWidth || 1;
    const h = el.clientHeight || 1;
    this.scale = Math.min(w / WORLD_W, h / WORLD_H);
    this.offX = (w - WORLD_W * this.scale) / 2;
    this.offY = (h - WORLD_H * this.scale) / 2;
    this.world.scale.set(this.scale);
    this.world.position.set(this.offX, this.offY);
  }

  worldToScreen(pos: Vec): Vec {
    const rect = this.app.canvas.getBoundingClientRect();
    return {
      x: rect.left + this.offX + pos.x * this.scale,
      y: rect.top + this.offY + pos.y * this.scale,
    };
  }

  private screenToWorld(sx: number, sy: number): Vec {
    const rect = this.app.canvas.getBoundingClientRect();
    return { x: (sx - rect.left - this.offX) / this.scale, y: (sy - rect.top - this.offY) / this.scale };
  }

  /** where flying bricks should head: the HUD's brick counter */
  private hudTarget(): Vec {
    const el = document.getElementById('hud-bricks');
    if (!el || !this.mounted) return { x: 200, y: -60 };
    const r = el.getBoundingClientRect();
    return this.screenToWorld(r.left + r.width / 2, r.top + r.height / 2);
  }

  // ---------------- public juice API ----------------
  addTrauma(a: number) { this.trauma = Math.min(1, this.trauma + a); }

  punch(amt: number, focus: Vec | null) {
    this.punchAmt = Math.max(this.punchAmt, amt);
    this.punchFocus = focus ?? { x: WORLD_W / 2, y: WORLD_H / 2 };
  }

  screenFlash(color: number, alpha: number) {
    this.flashColor = color;
    this.flashA = Math.max(this.flashA, alpha);
  }

  setArmed(kind: AbilityKind | null) { this.armed = kind; }

  /** wipe every live view and effect (new match / back to title) */
  resetBoard() {
    for (const v of this.tankViews.values()) v.root.destroy({ children: true });
    this.tankViews.clear();
    for (const v of this.towerViews.values()) v.root.destroy({ children: true });
    this.towerViews.clear();
    for (const v of this.projViews.values()) v.sp.destroy();
    this.projViews.clear();
    for (const f of this.fx) {
      if (f.pooledText) { f.obj.removeFromParent(); this.textPool.push(f.obj as Text); } else f.obj.destroy({ children: true });
    }
    this.fx = [];
    for (const p of this.particles) { p.sp.removeFromParent(); this.spritePool.push(p.sp); }
    this.particles = [];
    this.decalLayer.removeChildren().forEach((c) => { if (!this.spritePool.includes(c as Sprite)) c.destroy(); });
    this.livesLost = 0;
    this.heartCracks.clear();
    this.armed = null;
    this.trauma = 0;
    this.flashA = 0;
  }

  // ---------------- static board ----------------
  private boardVersion = -1;

  /** redraw the board if the map changed (new match, title reroll) */
  rebuildBoard() {
    if (!this.mounted || this.boardVersion === MAP.version) return;
    this.boardVersion = MAP.version;
    for (const c of this.boardLayer.removeChildren()) {
      if (c !== this.heart && c !== this.heartCracks) c.destroy();
    }
    this.buildBoard();
  }

  private buildBoard() {
    this.boardVersion = MAP.version;
    const b = new Graphics();
    const sk = sketcher(`board_${MAP.seed}`);

    for (let x = 0; x <= WORLD_W; x += 64) { b.moveTo(x, 0); b.lineTo(x, WORLD_H); }
    for (let y = 0; y <= WORLD_H; y += 64) { b.moveTo(0, y); b.lineTo(WORLD_W, y); }
    b.stroke({ width: 1, color: GRID, alpha: 0.22 });

    this.drawDoodles(b, sketcher(`doodles_${MAP.seed}`));

    const path = MAP.path;
    b.moveTo(path[0].x, path[0].y);
    for (let i = 1; i < path.length; i++) b.lineTo(path[i].x, path[i].y);
    b.stroke({ width: PATH_WIDTH + 14, color: 0xe7e4d8, alpha: 0.6, cap: 'round', join: 'round' });
    b.moveTo(path[0].x, path[0].y);
    for (let i = 1; i < path.length; i++) b.lineTo(path[i].x, path[i].y);
    b.stroke({ width: PATH_WIDTH, color: 0xeceae2, alpha: 1, cap: 'round', join: 'round' });

    for (let i = 0; i < path.length - 1; i++) {
      const a = path[i];
      const c = path[i + 1];
      const dx = c.x - a.x;
      const dy = c.y - a.y;
      const len = Math.hypot(dx, dy) || 1;
      const px = (-dy / len) * (PATH_WIDTH / 2);
      const py = (dx / len) * (PATH_WIDTH / 2);
      sk.line(b, a.x + px, a.y + py, c.x + px, c.y + py, { color: INK, width: 2.5, jitter: 1.6, overshoot: 5 });
      sk.line(b, a.x - px, a.y - py, c.x - px, c.y - py, { color: INK, width: 2.5, jitter: 1.6, overshoot: 5 });
      dashedLine(b, sk, a.x, a.y, c.x, c.y, { color: INK_LIGHT, width: 1.4, alpha: 0.35, jitter: 0.5 }, 9, 14);
    }

    for (let d = 60; d < PATH_LENGTH - 70; d += 90) {
      const { pos, angle } = pointAt(d);
      const s = 8;
      const a1 = angle - 2.5;
      const a2 = angle + 2.5;
      const tip = { x: pos.x + Math.cos(angle) * s * 1.2, y: pos.y + Math.sin(angle) * s * 1.2 };
      sk.line(b, pos.x + Math.cos(a1) * s, pos.y + Math.sin(a1) * s, tip.x, tip.y, { color: RED, width: 3, alpha: 0.4, jitter: 0.8, overshoot: 1, passes: 1 });
      sk.line(b, tip.x, tip.y, pos.x + Math.cos(a2) * s, pos.y + Math.sin(a2) * s, { color: RED, width: 3, alpha: 0.4, jitter: 0.8, overshoot: 1, passes: 1 });
    }

    for (const s of MAP.slots) {
      const h = SLOT_SIZE / 2;
      dashedRect(b, sk, s.x - h, s.y - h, SLOT_SIZE, SLOT_SIZE, { color: INK_LIGHT, width: 2, alpha: 0.75, jitter: 1 });
      sk.line(b, s.x - 7, s.y, s.x + 7, s.y, { color: BLUE, width: 2.5, alpha: 0.45, jitter: 0.6, overshoot: 1, passes: 1 });
      sk.line(b, s.x, s.y - 7, s.x, s.y + 7, { color: BLUE, width: 2.5, alpha: 0.45, jitter: 0.6, overshoot: 1, passes: 1 });
    }

    const bp = MAP.base;
    b.roundRect(bp.x - 58, bp.y - 58, 116, 116, 10).fill({ color: PAPER });
    sk.rect(b, bp.x - 58, bp.y - 58, 116, 116, { color: INK, width: 3, jitter: 1.8, overshoot: 6 });
    sk.rect(b, bp.x - 42, bp.y - 42, 84, 84, { color: INK_LIGHT, width: 2, jitter: 1.4, overshoot: 3 });
    this.boardLayer.addChild(b);

    if (!this.heart) {
      this.heart = new Sprite(this.heartTexture());
      this.heart.anchor.set(0.5);
    }
    this.heart.position.set(bp.x, bp.y);
    this.heartCracks.position.set(bp.x, bp.y);
    this.boardLayer.addChild(this.heart, this.heartCracks);
  }

  private drawDoodles(g: Graphics, sk: Sketcher) {
    const soft: Stroke = { color: INK, width: 1.8, alpha: 0.28, jitter: 0.9, passes: 1, overshoot: 1 };
    for (const d of MAP.decor) {
      const { x, y, s } = d;
      if (d.kind === 'pine') {
        sk.poly(g, [x, y - 22 * s, x + 11 * s, y, x - 11 * s, y], true, { ...soft, color: GREEN, alpha: 0.38 });
        sk.poly(g, [x, y - 30 * s, x + 8 * s, y - 14 * s, x - 8 * s, y - 14 * s], true, { ...soft, color: GREEN, alpha: 0.38 });
        sk.line(g, x, y, x, y + 7 * s, soft);
      } else if (d.kind === 'bush') {
        const r = 9 * s;
        sk.circle(g, x, y, r, { ...soft, color: GREEN, alpha: 0.32 });
        sk.circle(g, x + r * 0.9, y + 2, r * 0.75, { ...soft, color: GREEN, alpha: 0.32 });
      } else if (d.kind === 'rock') {
        const pts = [x - 10 * s, y + 4 * s, x - 6 * s, y - 5 * s, x + 4 * s, y - 7 * s, x + 11 * s, y + 3 * s];
        sk.poly(g, pts, true, soft);
        g.poly(pts).fill({ color: INK, alpha: 0.05 });
      } else {
        sk.circle(g, x, y, 22, { ...soft, color: GOLD, alpha: 0.6, width: 2.4 });
        for (let i = 0; i < 9; i++) {
          const a = (i / 9) * Math.PI * 2;
          sk.line(g, x + Math.cos(a) * 30, y + Math.sin(a) * 30, x + Math.cos(a) * 40, y + Math.sin(a) * 40, { ...soft, color: GOLD, alpha: 0.6, width: 2.2 });
        }
      }
    }
  }

  private heartTexture(): Texture {
    let t = this.tex.get('heart');
    if (!t) {
      const cv = document.createElement('canvas');
      const S = 8;
      cv.width = 24 * S;
      cv.height = 24 * S;
      const c = cv.getContext('2d')!;
      c.scale(S, S);
      c.fillStyle = '#d24a43';
      c.strokeStyle = '#9b2f2a';
      c.lineWidth = 1.4;
      c.lineJoin = 'round';
      const path = new Path2D(
        'M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z',
      );
      c.fill(path);
      c.stroke(path);
      t = Texture.from(cv);
      this.tex.set('heart', t);
    }
    return t;
  }

  // ---------------- procedural textures ----------------
  private texture(key: string, draw: (g: Graphics) => void, res = 3): Texture {
    let t = this.tex.get(key);
    if (!t) {
      const g = new Graphics();
      draw(g);
      t = this.app.renderer.generateTexture({ target: g, resolution: res });
      this.tex.set(key, t);
      g.destroy();
    }
    return t;
  }

  private canvasTexture(key: string, w: number, h: number, draw: (c: CanvasRenderingContext2D) => void): Texture {
    let t = this.tex.get(key);
    if (!t) {
      const cv = document.createElement('canvas');
      cv.width = w; cv.height = h;
      draw(cv.getContext('2d')!);
      t = Texture.from(cv);
      this.tex.set(key, t);
    }
    return t;
  }

  private get softTex(): Texture {
    return this.canvasTexture('soft', 64, 64, (c) => {
      const grad = c.createRadialGradient(32, 32, 2, 32, 32, 30);
      grad.addColorStop(0, 'rgba(255,255,255,1)');
      grad.addColorStop(0.5, 'rgba(255,255,255,0.45)');
      grad.addColorStop(1, 'rgba(255,255,255,0)');
      c.fillStyle = grad;
      c.fillRect(0, 0, 64, 64);
    });
  }

  private get sparkTex(): Texture {
    return this.canvasTexture('spark', 48, 12, (c) => {
      const grad = c.createLinearGradient(0, 0, 48, 0);
      grad.addColorStop(0, 'rgba(255,255,255,0)');
      grad.addColorStop(0.7, 'rgba(255,255,255,0.9)');
      grad.addColorStop(1, 'rgba(255,255,255,1)');
      c.fillStyle = grad;
      c.beginPath();
      c.ellipse(24, 6, 24, 3.5, 0, 0, Math.PI * 2);
      c.fill();
    });
  }

  private get chunkTex(): Texture {
    return this.texture('chunk', (g) => {
      g.poly([-5, -3, 2, -5, 6, 0, 3, 5, -4, 4]).fill({ color: 0xffffff });
    });
  }

  private get starTex(): Texture {
    return this.texture('muzzlestar', (g) => {
      const pts: number[] = [];
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2;
        const r = i % 2 === 0 ? (i === 0 ? 22 : 12) : 5;
        pts.push(Math.cos(a) * r, Math.sin(a) * r);
      }
      g.poly(pts).fill({ color: FIRE });
      g.poly(pts).stroke({ width: 1.6, color: INK, alpha: 0.8, join: 'round' });
      g.circle(0, 0, 4.5).fill({ color: HOT });
    });
  }

  private get treadTex(): Texture {
    return this.texture('tread', (g) => {
      for (const y of [-12, 12]) {
        for (let x = -5; x <= 5; x += 5) g.rect(x - 1, y - 2.5, 2.2, 5).fill({ color: INK });
      }
    }, 2);
  }

  private get brickTex(): Texture {
    return this.texture('brick', (g) => {
      g.roundRect(-7, -5, 14, 10, 2).fill({ color: PAPER });
      g.roundRect(-7, -5, 14, 10, 2).stroke({ width: 1.8, color: GREEN });
      g.moveTo(-7, 0); g.lineTo(7, 0); g.moveTo(0, -5); g.lineTo(0, 0); g.moveTo(-3.5, 0); g.lineTo(-3.5, 5); g.moveTo(3.5, 0); g.lineTo(3.5, 5);
      g.stroke({ width: 1.3, color: GREEN });
    });
  }

  private get iceTex(): Texture {
    return this.texture('ice', (g) => {
      const sk = sketcher('ice');
      const pts: number[] = [];
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * Math.PI * 2;
        const r = 20 + (i % 2) * 5;
        pts.push(Math.cos(a) * r, Math.sin(a) * r);
      }
      g.poly(pts).fill({ color: 0xcfe6fa, alpha: 0.55 });
      sk.poly(g, pts, true, { color: ICE, width: 2.2, jitter: 0.8, passes: 1 });
      sk.line(g, -10, -8, -2, -12, { color: 0xffffff, width: 2.5, jitter: 0.3, passes: 1, overshoot: 0 });
      sk.line(g, 6, 8, 12, 2, { color: 0xffffff, width: 2, jitter: 0.3, passes: 1, overshoot: 0 });
    });
  }

  private get snowTex(): Texture {
    return this.texture('snow', (g) => {
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI;
        g.moveTo(Math.cos(a) * -6, Math.sin(a) * -6);
        g.lineTo(Math.cos(a) * 6, Math.sin(a) * 6);
      }
      g.stroke({ width: 2, color: 0xffffff, cap: 'round' });
    });
  }

  private get planeTex(): Texture {
    return this.texture('bomber', (g) => {
      const sk = sketcher('bomber');
      // top-down bomber, nose +x
      g.poly([-40, -6, 30, -8, 46, 0, 30, 8, -40, 6]).fill({ color: RED });
      sk.poly(g, [-40, -6, 30, -8, 46, 0, 30, 8, -40, 6], true, { color: RED_DARK, width: 2.4, jitter: 0.8 });
      g.poly([-6, -8, 12, -8, -2, -58, -16, -58]).fill({ color: RED });
      g.poly([-6, 8, 12, 8, -2, 58, -16, 58]).fill({ color: RED });
      sk.poly(g, [-6, -8, 12, -8, -2, -58, -16, -58], true, { color: RED_DARK, width: 2, jitter: 0.7 });
      sk.poly(g, [-6, 8, 12, 8, -2, 58, -16, 58], true, { color: RED_DARK, width: 2, jitter: 0.7 });
      g.poly([-40, -6, -30, -6, -38, -22, -46, -22]).fill({ color: RED_DARK });
      g.poly([-40, 6, -30, 6, -38, 22, -46, 22]).fill({ color: RED_DARK });
      for (const y of [-34, 34]) g.roundRect(-4, y - 4, 16, 8, 3).fill({ color: INK });
      g.circle(34, 0, 4).fill({ color: 0xcfe0f4 });
    });
  }

  private get planeShadowTex(): Texture {
    return this.texture('bomber_shadow', (g) => {
      g.poly([-40, -6, 30, -8, 46, 0, 30, 8, -40, 6]).fill({ color: INK });
      g.poly([-6, -8, 12, -8, -2, -58, -16, -58]).fill({ color: INK });
      g.poly([-6, 8, 12, 8, -2, 58, -16, 58]).fill({ color: INK });
    });
  }

  private get bombTex(): Texture {
    return this.texture('bomb', (g) => {
      g.ellipse(0, 0, 9, 5).fill({ color: INK });
      g.poly([-9, 0, -14, -5, -14, 5]).fill({ color: INK });
    });
  }

  // tank hulls point +x; turrets are separate sprites that aim
  private tankTexture(kind: UnitKind): Texture {
    return this.texture(`tank_${kind}`, (g) => {
      const sk = sketcher(`tank_${kind}`);
      const r = UNITS[kind].radius;
      const body = { color: RED, alpha: 0.92 };
      const line = { color: RED_DARK, width: 2.2, jitter: 1, overshoot: 2 };
      if (kind !== 'offroad') {
        g.roundRect(-r, -r * 0.95, r * 2, r * 0.55, r * 0.25).fill({ color: INK, alpha: 0.92 });
        g.roundRect(-r, r * 0.4, r * 2, r * 0.55, r * 0.25).fill({ color: INK, alpha: 0.92 });
        for (let x = -r + 4; x < r - 2; x += 6) {
          g.moveTo(x, -r * 0.95); g.lineTo(x, -r * 0.4);
          g.moveTo(x, r * 0.4); g.lineTo(x, r * 0.95);
        }
        g.stroke({ width: 1, color: 0x6b7078, alpha: 0.8 });
      }
      switch (kind) {
        case 'scout':
          g.circle(0, 0, r * 0.78).fill(body);
          sk.circle(g, 0, 0, r * 0.78, line);
          break;
        case 'brawler':
          g.roundRect(-r * 0.95, -r * 0.7, r * 1.9, r * 1.4, r * 0.35).fill(body);
          sk.rect(g, -r * 0.95, -r * 0.7, r * 1.9, r * 1.4, line);
          break;
        case 'hunter':
          g.roundRect(-r * 0.95, -r * 0.7, r * 1.9, r * 1.4, r * 0.3).fill(body);
          sk.rect(g, -r * 0.95, -r * 0.7, r * 1.9, r * 1.4, line);
          g.roundRect(-r * 1.05, -r * 0.55, r * 0.7, r * 0.42, 3).fill({ color: RED_DARK, alpha: 0.95 });
          g.roundRect(-r * 1.05, r * 0.13, r * 0.7, r * 0.42, 3).fill({ color: RED_DARK, alpha: 0.95 });
          break;
        case 'heavy':
          g.roundRect(-r, -r * 0.78, r * 2, r * 1.56, r * 0.3).fill(body);
          sk.rect(g, -r, -r * 0.78, r * 2, r * 1.56, line);
          g.roundRect(-r * 0.7, -r * 0.5, r * 1.2, r, r * 0.2).fill({ color: RED_DARK, alpha: 0.85 });
          break;
        case 'boomer':
          g.circle(0, 0, r * 0.85).fill(body);
          sk.circle(g, 0, 0, r * 0.85, line);
          sk.line(g, -r * 0.5, -r * 0.35, r * 0.1, r * 0.55, { color: INK, width: 2.6, jitter: 0.7, overshoot: 1, passes: 1 });
          sk.line(g, -r * 0.1, -r * 0.55, r * 0.5, r * 0.35, { color: INK, width: 2.6, jitter: 0.7, overshoot: 1, passes: 1 });
          break;
        case 'splitter':
          g.roundRect(-r * 0.95, -r * 0.72, r * 1.9, r * 1.44, r * 0.3).fill(body);
          sk.rect(g, -r * 0.95, -r * 0.72, r * 1.9, r * 1.44, line);
          dashedLine(g, sk, 0, -r * 0.72, 0, r * 0.72, { color: INK, width: 2.2, jitter: 0.6 });
          g.circle(-r * 0.45, 0, r * 0.2).fill({ color: RED_DARK });
          g.circle(r * 0.45, 0, r * 0.2).fill({ color: RED_DARK });
          break;
        case 'mite':
          g.circle(0, 0, r * 0.8).fill(body);
          sk.circle(g, 0, 0, r * 0.8, { ...line, width: 1.8 });
          break;
        case 'phantom':
          g.roundRect(-r * 0.9, -r * 0.68, r * 1.8, r * 1.36, r * 0.4).fill({ color: RED, alpha: 0.5 });
          dashedRect(g, sk, -r * 0.9, -r * 0.68, r * 1.8, r * 1.36, { color: RED_DARK, width: 2, jitter: 0.8 });
          sk.line(g, -r * 0.5, -r * 0.15, r * 0.5, -r * 0.15, { color: PAPER, width: 2.4, jitter: 1.6, overshoot: 1, passes: 1 });
          sk.line(g, -r * 0.5, r * 0.2, r * 0.5, r * 0.2, { color: PAPER, width: 2.4, jitter: 1.6, overshoot: 1, passes: 1 });
          break;
        case 'offroad':
          for (const [wx, wy] of [[-r * 0.6, -r * 0.85], [r * 0.6, -r * 0.85], [-r * 0.6, r * 0.85], [r * 0.6, r * 0.85]]) {
            g.circle(wx, wy, r * 0.34).fill({ color: INK, alpha: 0.92 });
          }
          g.roundRect(-r * 0.9, -r * 0.6, r * 1.8, r * 1.2, r * 0.35).fill(body);
          sk.rect(g, -r * 0.9, -r * 0.6, r * 1.8, r * 1.2, line);
          sk.line(g, -r * 0.5, 0, r * 0.5, 0, { color: RED_DARK, width: 2, jitter: 1.4, overshoot: 1, passes: 1 });
          break;
        case 'disabler':
          g.roundRect(-r * 0.9, -r * 0.68, r * 1.8, r * 1.36, r * 0.35).fill(body);
          sk.rect(g, -r * 0.9, -r * 0.68, r * 1.8, r * 1.36, line);
          sk.poly(g, [-r * 0.4, -r * 0.3, 0, -r * 0.05, -r * 0.25, r * 0.1, r * 0.3, r * 0.4], false,
            { color: PAPER, width: 2.2, jitter: 0.5, overshoot: 0.5, passes: 1 });
          break;
        case 'juggernaut':
          g.roundRect(-r, -r * 0.8, r * 2, r * 1.6, r * 0.25).fill(body);
          sk.rect(g, -r, -r * 0.8, r * 2, r * 1.6, { ...line, width: 2.8 });
          g.roundRect(-r * 0.75, -r * 0.55, r * 0.6, r * 1.1, 3).fill({ color: RED_DARK, alpha: 0.9 });
          g.roundRect(-r * 0.05, -r * 0.55, r * 0.6, r * 1.1, 3).fill({ color: RED_DARK, alpha: 0.9 });
          break;
        case 'behemoth':
          g.poly(octPts(r)).fill(body);
          sk.poly(g, octPts(r), true, { ...line, width: 3.2 });
          g.poly(octPts(r * 0.68)).fill({ color: RED_DARK, alpha: 0.85 });
          g.roundRect(-r * 1.02, -r * 0.6, r * 0.55, r * 0.4, 3).fill({ color: INK, alpha: 0.9 });
          g.roundRect(-r * 1.02, r * 0.2, r * 0.55, r * 0.4, 3).fill({ color: INK, alpha: 0.9 });
          sk.circle(g, 0, 0, r * 0.3, { color: 0xf4c7c3, width: 3, jitter: 0.8 });
          break;
        case 'decoy':
          g.roundRect(-r * 0.9, -r * 0.68, r * 1.8, r * 1.36, r * 0.4).fill({ color: RED, alpha: 0.35 });
          dashedRect(g, sk, -r * 0.9, -r * 0.68, r * 1.8, r * 1.36, { color: RED_DARK, width: 2, jitter: 0.8 });
          sk.circle(g, 0, 0, r * 0.55, { color: RED_DARK, width: 2.4, jitter: 0.8 });
          g.circle(0, 0, r * 0.22).fill({ color: RED_DARK });
          break;
        case 'laser':
          g.roundRect(-r * 0.95, -r * 0.7, r * 1.9, r * 1.4, r * 0.3).fill(body);
          sk.rect(g, -r * 0.95, -r * 0.7, r * 1.9, r * 1.4, line);
          g.circle(-r * 0.4, 0, r * 0.3).fill({ color: GOLD });
          break;
        case 'lobber':
          g.roundRect(-r, -r * 0.75, r * 2, r * 1.5, r * 0.3).fill(body);
          sk.rect(g, -r, -r * 0.75, r * 2, r * 1.5, { ...line, width: 2.6 });
          g.circle(-r * 0.35, 0, r * 0.42).fill({ color: RED_DARK });
          break;
        case 'shield':
          g.poly(hexPts(r * 0.95)).fill(body);
          sk.poly(g, hexPts(r * 0.95), true, line);
          sk.circle(g, 0, 0, r * 0.55, { color: 0xf4c7c3, width: 3, jitter: 0.9 });
          g.roundRect(-r * 0.12, -r * 0.35, r * 0.24, r * 0.7, 2).fill({ color: PAPER, alpha: 0.9 });
          g.roundRect(-r * 0.35, -r * 0.12, r * 0.7, r * 0.24, 2).fill({ color: PAPER, alpha: 0.9 });
          break;
      }
    });
  }

  private tankTurretTexture(kind: UnitKind): Texture {
    return this.texture(`tankturret_${kind}`, (g) => {
      const sk = sketcher(`tankturret_${kind}`);
      const r = UNITS[kind].radius;
      g.circle(0, 0, r * 2.15).fill({ color: 0xffffff, alpha: 0.003 });
      const barrel = { color: INK, alpha: 0.95 };
      const cap = { color: RED_DARK, alpha: 0.95 };
      switch (kind) {
        case 'scout':
          g.roundRect(0, -2.5, r * 1.6, 5, 2.5).fill(barrel);
          g.circle(0, 0, r * 0.34).fill(cap);
          break;
        case 'brawler':
          g.circle(0, 0, r * 0.52).fill(cap);
          sk.circle(g, 0, 0, r * 0.52, { color: INK, width: 1.8, jitter: 0.7, passes: 1 });
          g.roundRect(0, -3, r * 1.75, 6, 3).fill(barrel);
          break;
        case 'hunter':
          g.circle(0, 0, r * 0.42).fill(cap);
          g.roundRect(0, -2.5, r * 1.55, 5, 2.5).fill(barrel);
          break;
        case 'heavy':
          g.circle(0, 0, r * 0.52).fill(cap);
          sk.circle(g, 0, 0, r * 0.52, { color: INK, width: 1.8, jitter: 0.7, passes: 1 });
          g.roundRect(0, -4, r * 1.9, 8, 4).fill(barrel);
          break;
        case 'boomer':
          g.roundRect(0, -1.8, r * 0.7, 3.6, 1.8).fill({ color: INK });
          g.circle(r * 0.7, 0, 2.6).fill({ color: FIRE });
          break;
        case 'splitter':
          g.circle(0, 0, r * 0.24).fill(cap);
          break;
        case 'mite':
          g.circle(0, 0, r * 0.3).fill({ color: INK });
          break;
        case 'phantom':
          g.circle(0, 0, r * 0.2).fill({ color: RED_DARK, alpha: 0.6 });
          break;
        case 'offroad':
          g.roundRect(0, -2.2, r * 1.3, 4.4, 2.2).fill(barrel);
          g.circle(0, 0, r * 0.3).fill(cap);
          break;
        case 'disabler':
          g.roundRect(0, -1.6, r * 1.3, 3.2, 1.6).fill(barrel);
          sk.circle(g, r * 1.3, 0, r * 0.28, { color: PAPER, width: 2, jitter: 0.5, passes: 1 });
          break;
        case 'juggernaut':
          g.roundRect(-r * 0.4, -r * 0.4, r * 0.8, r * 0.8, r * 0.2).fill(cap);
          sk.rect(g, -r * 0.4, -r * 0.4, r * 0.8, r * 0.8, { color: INK, width: 1.8, jitter: 0.7, passes: 1 });
          g.roundRect(0, -r * 0.34, r * 1.6, 5, 2.5).fill(barrel);
          g.roundRect(0, r * 0.34 - 5, r * 1.6, 5, 2.5).fill(barrel);
          break;
        case 'behemoth':
          g.poly(hexPts(r * 0.5)).fill(cap);
          sk.poly(g, hexPts(r * 0.5), true, { color: INK, width: 2, jitter: 0.8, passes: 1 });
          g.roundRect(0, -r * 0.36, r * 1.9, 8, 4).fill(barrel);
          g.roundRect(0, r * 0.36 - 8, r * 1.9, 8, 4).fill(barrel);
          g.roundRect(0, -2.2, r * 1.4, 4.4, 2.2).fill({ color: RED });
          sk.circle(g, 0, 0, r * 0.26, { color: 0xf4c7c3, width: 3, jitter: 0.8 });
          break;
        case 'shield':
          g.circle(0, 0, r * 0.28).fill(cap);
          g.roundRect(0, -2, r * 1.1, 4, 2).fill(barrel);
          break;
        case 'decoy':
          g.circle(0, 0, r * 0.2).fill(cap);
          break;
        case 'laser':
          g.roundRect(0, -2.4, r * 1.2, 4.8, 2.4).fill(barrel);
          g.circle(r * 1.2, 0, r * 0.34).fill({ color: GOLD });
          sk.circle(g, r * 1.2, 0, r * 0.34, { color: INK, width: 1.6, jitter: 0.4, passes: 1 });
          break;
        case 'lobber':
          g.circle(0, 0, r * 0.5).fill(barrel);
          g.roundRect(0, -5.5, r * 1.1, 11, 5).fill(barrel);
          g.circle(0, 0, r * 0.3).fill(cap);
          break;
      }
    });
  }

  private towerBaseTexture(kind: TowerKind, level: number): Texture {
    return this.texture(`base_${kind}_${level}`, (g) => {
      const sk = sketcher(`base_${kind}_${level}`);
      g.circle(0, 0, 23).fill({ color: PAPER });
      if (level === 3) g.circle(0, 0, 23).fill({ color: BLUE, alpha: 0.08 });
      sk.circle(g, 0, 0, 23, { color: INK, width: level === 3 ? 3 : 2.4, jitter: 1.2 });
      sk.dashedCircle(g, 0, 0, 16.5, { color: BLUE, width: 1.6, alpha: 0.6, jitter: 0.6 }, 7, 6);
      for (let i = 0; i < level; i++) {
        const x = (i - (level - 1) / 2) * 7;
        sk.line(g, x, 25, x - 2, 33, { color: INK, width: 2.4, jitter: 0.6, overshoot: 1, passes: 1 });
      }
      if (level === 3) {
        // gold star of excellence
        const pts: number[] = [];
        for (let i = 0; i < 10; i++) {
          const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
          const r = i % 2 === 0 ? 7 : 3;
          pts.push(18 + Math.cos(a) * r, -18 + Math.sin(a) * r);
        }
        g.poly(pts).fill({ color: GOLD });
        g.poly(pts).stroke({ width: 1.4, color: INK, join: 'round' });
      }
    });
  }

  private turretTexture(kind: TowerKind, level: number): Texture {
    return this.texture(`turret_${kind}_${level}`, (g) => {
      const sk = sketcher(`turret_${kind}_${level}`);
      const s = 1 + (level - 1) * 0.12;
      g.circle(0, 0, 42 * s).fill({ color: 0xffffff, alpha: 0.003 });
      const body = { color: BLUE, alpha: 0.92 };
      const line = { color: BLUE_DARK, width: 2, jitter: 0.9 };
      const barrel = { color: INK, alpha: 0.95 };
      switch (kind) {
        case 'gun':
          g.circle(0, 0, 11 * s).fill(body);
          sk.circle(g, 0, 0, 11 * s, line);
          if (level >= 2) g.roundRect(4, -6 * s, 20 * s, 4 * s, 2 * s).fill(barrel);
          g.roundRect(4, (level >= 2 ? 1 : -3) * s, 22 * s, (level >= 2 ? 4 : 6) * s, 3 * s).fill(barrel);
          g.circle(0, 0, 4.5 * s).fill({ color: BLUE_DARK });
          break;
        case 'swarm':
          g.roundRect(-11 * s, -11 * s, 22 * s, 22 * s, 6).fill(body);
          sk.rect(g, -11 * s, -11 * s, 22 * s, 22 * s, line);
          for (const [px, py] of [[-5, -5], [5, -5], [-5, 5], [5, 5]]) {
            g.circle(px * s, py * s, 3.4 * s).fill({ color: BLUE_DARK });
            g.circle(px * s, py * s, 1.6 * s).fill({ color: PAPER });
          }
          break;
        case 'railgun':
          g.circle(0, 0, 10 * s).fill(body);
          sk.circle(g, 0, 0, 10 * s, line);
          g.roundRect(2, -4 * s, 34 * s, 2.6 * s, 1.3).fill(barrel);
          g.roundRect(2, 1.4 * s, 34 * s, 2.6 * s, 1.3).fill(barrel);
          g.roundRect(14 * s, -5.5 * s, 6 * s, 11 * s, 3).fill({ color: BLUE, alpha: 0.95 });
          g.roundRect(24 * s, -5.5 * s, 6 * s, 11 * s, 3).fill({ color: BLUE, alpha: 0.95 });
          sk.rect(g, 14 * s, -5.5 * s, 6 * s, 11 * s, { ...line, width: 1.4 });
          sk.rect(g, 24 * s, -5.5 * s, 6 * s, 11 * s, { ...line, width: 1.4 });
          break;
        case 'emp':
          g.circle(0, 0, 12 * s).fill(body);
          sk.circle(g, 0, 0, 12 * s, line);
          for (let i = 0; i < 3; i++) {
            const a = (i / 3) * Math.PI;
            g.moveTo(Math.cos(a) * -7 * s, Math.sin(a) * -7 * s);
            g.lineTo(Math.cos(a) * 7 * s, Math.sin(a) * 7 * s);
          }
          g.stroke({ width: 2.2 * s, color: PAPER, alpha: 0.95, cap: 'round' });
          g.circle(0, 0, 2.6 * s).fill({ color: PAPER });
          break;
        case 'bertha':
          g.roundRect(-13 * s, -10 * s, 26 * s, 20 * s, 7).fill(body);
          sk.rect(g, -13 * s, -10 * s, 26 * s, 20 * s, line);
          g.roundRect(-4, -6.5 * s, 30 * s, 13 * s, 6.5 * s).fill(barrel);
          g.circle(26 * s - 4, 0, 6.5 * s).fill({ color: BLUE_DARK });
          break;
        case 'ciws':
          g.circle(0, 0, 10 * s).fill(body);
          sk.circle(g, 0, 0, 10 * s, line);
          g.roundRect(2, -5 * s, 18 * s, 3.2 * s, 1.6).fill(barrel);
          g.roundRect(2, -1.6 * s, 20 * s, 3.2 * s, 1.6).fill(barrel);
          g.roundRect(2, 1.8 * s, 18 * s, 3.2 * s, 1.6).fill(barrel);
          break;
        case 'arc':
          g.circle(0, 0, 11 * s).fill(body);
          sk.circle(g, 0, 0, 11 * s, line);
          g.roundRect(6 * s, -9 * s, 9 * s, 3 * s, 1.5).fill(barrel);
          g.roundRect(6 * s, 6 * s, 9 * s, 3 * s, 1.5).fill(barrel);
          sk.poly(g, [-5 * s, -4 * s, 1 * s, -1 * s, -2 * s, 1 * s, 5 * s, 4.5 * s], false,
            { color: GOLD, width: 2.6, jitter: 0.5, overshoot: 0.5, passes: 1 });
          break;
        case 'hive':
          g.roundRect(-11 * s, -11 * s, 22 * s, 22 * s, 7).fill(body);
          sk.rect(g, -11 * s, -11 * s, 22 * s, 22 * s, line);
          for (const [px, py] of [[-4.5, -4.5], [4.5, -4.5], [-4.5, 4.5], [4.5, 4.5]]) {
            g.poly(hexPts(3.4 * s).map((v, i) => v + (i % 2 === 0 ? px * s : py * s))).fill({ color: PAPER, alpha: 0.85 });
          }
          g.circle(9 * s, 0, 2.6 * s).fill({ color: INK });
          break;
        case 'bastion':
          g.circle(0, 0, 15 * s).fill({ color: BLUE, alpha: 0.85 });
          sk.circle(g, 0, 0, 15 * s, { ...line, width: 2.6 });
          sk.circle(g, 0, 0, 9.5 * s, { color: PAPER, width: 2, jitter: 0.7, passes: 1, alpha: 0.8 });
          g.roundRect(-2.2 * s, -6 * s, 4.4 * s, 12 * s, 1.5).fill({ color: PAPER, alpha: 0.95 });
          g.roundRect(-6 * s, -2.2 * s, 12 * s, 4.4 * s, 1.5).fill({ color: PAPER, alpha: 0.95 });
          break;
        case 'lockon':
          g.circle(0, 0, 11 * s).fill(body);
          sk.circle(g, 0, 0, 11 * s, line);
          g.roundRect(4, -2 * s, 26 * s, 4 * s, 2).fill(barrel);
          g.circle(7 * s, 0, 4.2 * s).fill({ color: GOLD });
          sk.circle(g, 7 * s, 0, 4.2 * s, { color: INK, width: 1.8, jitter: 0.5, passes: 1 });
          break;
      }
    });
  }

  private projTexture(kind: string): Texture {
    return this.texture(`proj_${kind}`, (g) => {
      switch (kind) {
        case 'bullet':
          g.roundRect(-6, -2, 12, 4, 2).fill({ color: INK });
          g.roundRect(-2, -1, 8, 2, 1).fill({ color: FIRE });
          break;
        case 'missile':
          g.roundRect(-6, -2.6, 12, 5.2, 2.6).fill({ color: BLUE });
          g.poly([6, -2.6, 10, 0, 6, 2.6]).fill({ color: INK });
          g.poly([-6, -2.6, -9.5, -4.6, -6, 0]).fill({ color: BLUE_DARK });
          g.poly([-6, 2.6, -9.5, 4.6, -6, 0]).fill({ color: BLUE_DARK });
          break;
        case 'tankbullet':
          g.roundRect(-5, -1.8, 10, 3.6, 1.8).fill({ color: RED_DARK });
          break;
        case 'tankmissile':
          g.roundRect(-6, -2.6, 12, 5.2, 2.6).fill({ color: RED });
          g.poly([6, -2.6, 10, 0, 6, 2.6]).fill({ color: INK });
          g.poly([-6, -2.6, -9.5, -4.6, -6, 0]).fill({ color: RED_DARK });
          g.poly([-6, 2.6, -9.5, 4.6, -6, 0]).fill({ color: RED_DARK });
          break;
        case 'bigmissile':
          g.roundRect(-16, -6, 32, 12, 6).fill({ color: BLUE });
          g.poly([16, -6, 25, 0, 16, 6]).fill({ color: INK });
          g.poly([-16, -6, -24, -11, -16, 0]).fill({ color: BLUE_DARK });
          g.poly([-16, 6, -24, 11, -16, 0]).fill({ color: BLUE_DARK });
          g.roundRect(-8, -6, 4, 12, 2).fill({ color: PAPER, alpha: 0.8 });
          break;
        case 'tankbigmissile':
          g.roundRect(-16, -6, 32, 12, 6).fill({ color: RED });
          g.poly([16, -6, 25, 0, 16, 6]).fill({ color: INK });
          g.poly([-16, -6, -24, -11, -16, 0]).fill({ color: RED_DARK });
          g.poly([-16, 6, -24, 11, -16, 0]).fill({ color: RED_DARK });
          g.roundRect(-8, -6, 4, 12, 2).fill({ color: PAPER, alpha: 0.8 });
          break;
        case 'interceptor':
          g.roundRect(-4, -1.4, 8, 2.8, 1.4).fill({ color: BLUE_DARK });
          break;
        case 'tankinterceptor':
          g.roundRect(-4, -1.4, 8, 2.8, 1.4).fill({ color: RED_DARK });
          break;
        case 'drone':
          g.circle(-1, 0, 4).fill({ color: BLUE_DARK });
          g.roundRect(-2.2, -3.6, 2, 7.2, 1).fill({ color: GOLD, alpha: 0.95 });
          g.circle(-3.5, -4, 2.6).fill({ color: 0xcfe0f4, alpha: 0.8 });
          g.circle(-3.5, 4, 2.6).fill({ color: 0xcfe0f4, alpha: 0.8 });
          g.poly([3, -1.4, 6.5, 0, 3, 1.4]).fill({ color: INK });
          break;
      }
    });
  }

  // ---------------- selection / range UI ----------------
  setRangePreview(items: { pos: Vec; range: number }[]) {
    this.rangeG.clear();
    for (const it of items) {
      const sk = sketcher(`range_${Math.round(it.pos.x)}_${Math.round(it.pos.y)}_${it.range}`);
      this.rangeG.circle(it.pos.x, it.pos.y, it.range).fill({ color: BLUE, alpha: 0.05 });
      sk.dashedCircle(this.rangeG, it.pos.x, it.pos.y, it.range, { color: BLUE, width: 2.5, alpha: 0.55, jitter: 1.4 }, 16, 11);
    }
  }

  // ---------------- events ----------------
  handleEvents(events: SimEvent[]) {
    for (const ev of events) {
      switch (ev.type) {
        case 'explosion': this.explosion(ev.pos, ev.size); break;
        case 'shockwave': this.shockwave(ev.pos, ev.radius); break;
        case 'pulse': this.pulse(ev.pos, ev.radius, ev.freeze); break;
        case 'zap': this.zapFx(ev.points); break;
        case 'rail': this.railFx(ev.from, ev.to); break;
        case 'muzzle': this.muzzle(ev.pos, ev.angle, ev.tower); break;
        case 'intercept': this.explosion(ev.pos, 12); this.sparks(ev.pos, 6, FIRE, 220); break;
        case 'kill': this.tankDeath(ev.pos, ev.kind, ev.angle); break;
        case 'leak': this.leakFlash(ev.damage); break;
        case 'bigHit': this.damageNumber(ev.pos, ev.damage, ev.onTower); break;
        case 'towerDestroyed': this.towerDeath(ev.pos, ev.kind, ev.towerId); break;
        case 'ability': this.abilityFx(ev.ability, ev.pos); break;
        case 'bomber': this.bomberRun(ev.y, ev.xs); break;
        case 'orbitalWarn': this.orbitalWarn(ev.pos, ev.radius, ev.delay); break;
        case 'strike': this.strikeFx(ev.pos, ev.radius, ev.big); break;
        default: break;
      }
    }
  }

  private addFx(obj: Container, life: number, update: (fx: Fx, dt: number) => void, layer: Container = this.fxLayer, pooledText = false) {
    layer.addChild(obj);
    this.fx.push({ obj, age: 0, life, update, pooledText });
  }

  private ringFx(pos: Vec, fromR: number, toR: number, life: number, color: number, width = 3, alpha = 0.8) {
    const g = new Graphics();
    g.position.set(pos.x, pos.y);
    this.addFx(g, life, (fx) => {
      const t = fx.age / fx.life;
      const r = fromR + (toR - fromR) * easeOut(t);
      const gg = fx.obj as Graphics;
      gg.clear();
      gg.circle(0, 0, r).stroke({ width: width * (1 - t * 0.7), color, alpha: alpha * (1 - t) });
    });
  }

  // ---------- particles ----------
  private spawn(tex: Texture, pos: Vec, o: {
    vx?: number; vy?: number; vr?: number; life: number; scale: number; tint: number; alpha?: number;
    grow?: number; drag?: number; z?: number; vz?: number; gravity?: number; bounce?: number; align?: boolean;
    rot?: number; groundFade?: boolean; layer?: Container; sx?: number;
  }): Particle | null {
    if (this.particles.length > 1100) return null;
    let sp = this.spritePool.pop();
    if (!sp) {
      sp = new Sprite(tex);
      sp.anchor.set(0.5);
    } else {
      sp.texture = tex;
    }
    sp.blendMode = 'normal';
    sp.tint = o.tint;
    sp.alpha = o.alpha ?? 0.9;
    sp.scale.set(o.scale * (o.sx ?? 1), o.scale);
    sp.rotation = o.rot ?? 0;
    sp.position.set(pos.x, pos.y - (o.z ?? 0));
    (o.layer ?? this.fxLayer).addChild(sp);
    const p: Particle = {
      sp, vx: o.vx ?? 0, vy: o.vy ?? 0, vr: o.vr ?? 0,
      z: o.z ?? 0, vz: o.vz ?? 0, gravity: o.gravity ?? 0, bounce: o.bounce ?? 0,
      life: o.life, maxLife: o.life, grow: o.grow ?? 0.6, a0: o.alpha ?? 0.9,
      drag: o.drag ?? 2.2, align: !!o.align, groundFade: o.groundFade,
      x: pos.x, y: pos.y,
    };
    this.particles.push(p);
    return p;
  }

  private puff(pos: Vec, vx: number, vy: number, life: number, scale: number, tint: number, alpha = 0.85, grow = 0.6) {
    this.spawn(this.softTex, pos, { vx, vy, life, scale, tint, alpha, grow });
  }

  private sparks(pos: Vec, n: number, tint: number, speed: number) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = speed * (0.4 + Math.random() * 0.8);
      this.spawn(this.sparkTex, pos, {
        vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 0.15 + Math.random() * 0.2,
        scale: 0.35 + Math.random() * 0.3, tint, alpha: 1, grow: -1, drag: 4, align: true,
      });
    }
  }

  private debris(pos: Vec, n: number, tints: number[], force: number, size = 1) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = force * (0.3 + Math.random() * 0.8);
      this.spawn(this.chunkTex, pos, {
        vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, vr: (Math.random() - 0.5) * 18,
        vz: 120 + Math.random() * 220, gravity: 700, bounce: 0.35,
        life: 1.1 + Math.random() * 0.8, scale: size * (0.6 + Math.random() * 0.7),
        tint: tints[i % tints.length], alpha: 1, grow: 0, drag: 1.2, rot: Math.random() * 6, groundFade: true,
      });
    }
  }

  // ---------- explosions ----------
  private explosion(pos: Vec, size: number) {
    // white-hot flash
    this.spawn(this.softTex, pos, { life: 0.09, scale: size / 16, tint: HOT, alpha: 1, grow: 4 });
    // fireball
    const n = Math.max(2, Math.min(9, Math.round(size / 5)));
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = size * (0.8 + Math.random() * 1.8);
      this.puff(pos, Math.cos(a) * sp, Math.sin(a) * sp, 0.22 + Math.random() * 0.2, size / 30 * (0.7 + Math.random() * 0.6), i % 2 ? ACCENT : FIRE, 0.95, 1.4);
    }
    // smoke that lingers
    const m = Math.max(1, Math.min(7, Math.round(size / 7)));
    for (let i = 0; i < m; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = size * (0.4 + Math.random() * 1.2);
      this.puff(pos, Math.cos(a) * sp, Math.sin(a) * sp - 10, 0.6 + Math.random() * 0.6, size / 36, SMOKE, 0.45, 1.3);
    }
    if (size >= 12) this.sparks(pos, Math.min(12, Math.round(size / 3)), FIRE, 160 + size * 5);
    if (size >= 9) this.ringFx(pos, size * 0.3, size * 1.35, 0.3, INK, 2.5, 0.55);
    if (size > 36) {
      this.addTrauma(Math.min(0.5, size / 180));
      this.scorch(pos, size * 0.55);
    }
  }

  private shockwave(pos: Vec, radius: number) {
    this.addTrauma(0.35);
    this.ringFx(pos, 8, radius * 1.25, 0.5, INK, 6, 0.9);
    this.ringFx(pos, 4, radius * 0.9, 0.55, ACCENT, 5, 0.95);
    this.spawn(this.softTex, pos, { life: 0.22, scale: radius / 28, tint: FIRE, alpha: 0.95, grow: 1 });
    for (let i = 0; i < 22; i++) {
      const a = (i / 22) * Math.PI * 2 + Math.random() * 0.3;
      const sp = 80 + Math.random() * 240;
      this.puff(pos, Math.cos(a) * sp, Math.sin(a) * sp, 0.5 + Math.random() * 0.4, 1.1, i % 3 === 0 ? ACCENT : SMOKE);
    }
    this.boomText(pos, 1);
  }

  private scorch(pos: Vec, r: number) {
    const g = new Graphics();
    const sk = sketcher(`scorch_${Math.round(pos.x * 7 + pos.y)}`);
    g.circle(0, 0, r * 0.8).fill({ color: INK, alpha: 0.07 });
    sk.hatchCircle(g, 0, 0, r, { color: INK, width: 2, alpha: 0.3, jitter: 1.6 }, 7);
    sk.circle(g, 0, 0, r, { color: INK, width: 1.8, alpha: 0.3, jitter: 2.2, passes: 1 });
    g.position.set(pos.x, pos.y);
    this.addFx(g, 7, (fx) => { fx.obj.alpha = Math.min(1, 2.5 * (1 - fx.age / fx.life)); }, this.decalLayer);
  }

  private deathMark(pos: Vec, r: number) {
    const g = new Graphics();
    const sk = sketcher(`death_${Math.round(pos.x * 13 + pos.y)}`);
    sk.scribble(g, 0, 0, r * 0.9, { color: RED_DARK, width: 2.2, alpha: 0.5 });
    g.position.set(pos.x, pos.y);
    this.addFx(g, 5, (fx) => { fx.obj.alpha = Math.min(0.9, 2 * (1 - fx.age / fx.life)); }, this.decalLayer);
  }

  private tankDeath(pos: Vec, kind: UnitKind, angle: number) {
    const r = UNITS[kind].radius;
    this.deathMark(pos, r);
    // the turret pops off and tumbles
    const tur = this.spawn(this.tankTurretTexture(kind), pos, {
      vx: (Math.random() - 0.5) * 140, vy: (Math.random() - 0.5) * 140, vr: (Math.random() - 0.5) * 20,
      vz: 180 + r * 8 + Math.random() * 120, gravity: 800, bounce: 0.3,
      life: 1.4, scale: 1, tint: 0xffffff, alpha: 1, grow: 0, drag: 1.5, rot: angle, groundFade: true,
    });
    if (tur) tur.sp.scale.set(1);
    this.debris(pos, Math.min(10, 3 + Math.round(r / 5)), [RED_DARK, INK, RED], 90 + r * 5, r / 14);
  }

  bossDeath(pos: Vec, r: number) {
    this.addTrauma(0.9);
    this.punch(0.06, pos);
    this.screenFlash(0xffffff, 0.55);
    this.shockwave(pos, r * 5);
    for (let i = 0; i < 7; i++) {
      const delay = i * 0.12;
      const g = new Container();
      let fired = false;
      this.addFx(g, delay + 0.01, (fx) => {
        if (!fired && fx.age >= delay) {
          fired = true;
          const a = Math.random() * Math.PI * 2;
          const d = Math.random() * r * 1.4;
          this.explosion({ x: pos.x + Math.cos(a) * d, y: pos.y + Math.sin(a) * d }, 30 + Math.random() * 30);
        }
      });
    }
    this.debris(pos, 18, [RED_DARK, INK, RED, SMOKE], 320, 1.6);
    this.boomText(pos, 1.8, 'KA-BLAM!');
    this.scorch(pos, r * 2.2);
  }

  private towerDeath(pos: Vec, kind: TowerKind, towerId: number) {
    this.addTrauma(0.55);
    this.punch(0.025, pos);
    const v = this.towerViews.get(towerId);
    const lvl = v?.level ?? 1;
    const tur = this.spawn(this.turretTexture(kind, lvl), pos, {
      vx: (Math.random() - 0.5) * 180, vy: (Math.random() - 0.5) * 180, vr: (Math.random() - 0.5) * 14,
      vz: 320, gravity: 800, bounce: 0.3, life: 1.6, scale: 1, tint: 0xffffff, alpha: 1, grow: 0, drag: 1.2,
      groundFade: true,
    });
    if (tur) tur.sp.scale.set(1);
    this.debris(pos, 14, [BLUE_DARK, BLUE, INK, PAPER], 260, 1.2);
    this.boomText(pos, 1.1, 'KRAK!');
    // crater stays on the pad a while
    const g = new Graphics();
    const sk = sketcher(`crater_${towerId}`);
    sk.scribble(g, 0, 0, 22, { color: INK, width: 2.4, alpha: 0.45 });
    sk.hatchCircle(g, 0, 0, 26, { color: INK, width: 2, alpha: 0.22, jitter: 1.6 }, 6);
    g.position.set(pos.x, pos.y);
    this.addFx(g, 9, (fx) => { fx.obj.alpha = Math.min(1, 3 * (1 - fx.age / fx.life)); }, this.decalLayer);
  }

  sellPoof(pos: Vec) {
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      this.puff(pos, Math.cos(a) * 90, Math.sin(a) * 90, 0.5, 0.8, SMOKE, 0.6, 1.2);
    }
    for (let i = 0; i < 5; i++) this.flyBrick(pos, i * 0.05);
    this.ringFx(pos, 10, 46, 0.3, GREEN, 3, 0.8);
  }

  /** hand-drawn onomatopoeia for the big moments */
  private boomText(pos: Vec, scale = 1, word?: string) {
    const t = this.text(word ?? BOOMS[Math.floor(Math.random() * BOOMS.length)], 34, ACCENT, INK, 5);
    t.position.set(pos.x + (Math.random() - 0.5) * 20, pos.y - 30);
    const rot = (Math.random() - 0.5) * 0.5;
    this.addFx(t, 0.75, (fx) => {
      const k = fx.age / fx.life;
      const pop = k < 0.15 ? easeOutBack(k / 0.15) : 1;
      fx.obj.scale.set(scale * pop * (1 + k * 0.15));
      fx.obj.rotation = rot;
      fx.obj.y -= 0.3;
      fx.obj.alpha = k > 0.7 ? 1 - (k - 0.7) / 0.3 : 1;
    }, this.textLayer, true);
  }

  private damageNumber(pos: Vec, dmg: number, onTower: boolean) {
    const t = this.text(`${Math.round(dmg)}`, onTower ? 16 : 15, onTower ? RED : INK, PAPER, 3);
    t.position.set(pos.x + (Math.random() - 0.5) * 16, pos.y - 18);
    const vx = (Math.random() - 0.5) * 40;
    this.addFx(t, 0.7, (fx, dt) => {
      const k = fx.age / fx.life;
      fx.obj.scale.set(k < 0.12 ? easeOutBack(k / 0.12) * 1.2 : 1.2 - k * 0.3);
      fx.obj.x += vx * dt;
      fx.obj.y -= 40 * dt * (1 - k);
      fx.obj.alpha = 1 - k * k;
    }, this.textLayer, true);
  }

  bountyPop(pos: Vec, amount: number, label = '') {
    const t = this.text(label ? `${label} +${amount}` : `+${amount}`, label ? 15 : 17, GREEN, PAPER, 3);
    t.position.set(pos.x, pos.y - 14);
    t.rotation = ((pos.x * 7 + pos.y) % 10) / 10 * 0.24 - 0.12;
    this.addFx(t, 0.8, (fx, dt) => {
      const k = fx.age / fx.life;
      fx.obj.scale.set(k < 0.15 ? easeOutBack(k / 0.15) : 1);
      fx.obj.y -= 36 * dt;
      fx.obj.alpha = 1 - k ** 2;
    }, this.textLayer, true);
    if (amount >= 5 || Math.random() < 0.5) this.flyBrick(pos, 0);
  }

  /** a little brick that arcs up to the HUD counter */
  private flyBrick(from: Vec, delay: number) {
    const target = this.hudTarget();
    const sp = new Sprite(this.brickTex);
    sp.anchor.set(0.5);
    sp.visible = false;
    const ctrl = { x: from.x + (Math.random() - 0.5) * 160, y: from.y - 120 - Math.random() * 80 };
    this.addFx(sp, 0.65 + delay, (fx) => {
      const k = (fx.age - delay) / 0.65;
      if (k < 0) return;
      sp.visible = true;
      const e = easeInOut(Math.min(1, k));
      const a = 1 - e;
      sp.x = a * a * from.x + 2 * a * e * ctrl.x + e * e * target.x;
      sp.y = a * a * from.y + 2 * a * e * ctrl.y + e * e * target.y;
      sp.scale.set(0.9 + Math.sin(k * Math.PI) * 0.6);
      sp.rotation = k * 6;
    }, this.textLayer);
  }

  comboPop(pos: Vec, combo: number) {
    const size = Math.min(40, 18 + combo * 1.2);
    const t = this.text(`x${combo}`, size, combo >= 10 ? ACCENT : BLUE_DARK, PAPER, 4);
    t.position.set(pos.x + 18, pos.y - 34);
    const rot = (Math.random() - 0.5) * 0.4;
    this.addFx(t, 0.7, (fx, dt) => {
      const k = fx.age / fx.life;
      fx.obj.scale.set(k < 0.18 ? easeOutBack(k / 0.18) * 1.1 : 1.1);
      fx.obj.rotation = rot;
      fx.obj.y -= 20 * dt;
      fx.obj.alpha = k > 0.6 ? 1 - (k - 0.6) / 0.4 : 1;
    }, this.textLayer, true);
  }

  callout(text: string) {
    this.addTrauma(0.3);
    const t = this.text(text, 64, ACCENT, INK, 8);
    t.position.set(WORLD_W / 2, WORLD_H * 0.36);
    const rot = -0.07 + Math.random() * 0.04;
    this.addFx(t, 1.3, (fx) => {
      const k = fx.age / fx.life;
      const s = k < 0.14 ? 2.2 - 1.2 * easeOutBack(k / 0.14) : 1 + (k - 0.14) * 0.08;
      fx.obj.scale.set(s);
      fx.obj.rotation = rot;
      fx.obj.alpha = k > 0.75 ? 1 - (k - 0.75) / 0.25 : 1;
    }, this.textLayer, true);
  }

  private text(str: string, size: number, fill: number, stroke: number, strokeW: number): Text {
    let t = this.textPool.pop();
    if (!t) {
      t = new Text({ text: '', style: { fontFamily: FONT, fontSize: size, fontWeight: '800', fill } });
      t.anchor.set(0.5);
    }
    t.style.fontSize = size;
    t.style.fill = fill;
    t.style.stroke = { color: stroke, width: strokeW, join: 'round' };
    t.text = str;
    t.alpha = 1;
    t.rotation = 0;
    t.scale.set(1);
    return t;
  }

  private zapFx(points: Vec[]) {
    if (points.length < 2) return;
    const g = new Graphics();
    const jag = (a: Vec, b: Vec) => {
      const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      const n = Math.max(3, Math.round(len / 16));
      const px = -(b.y - a.y) / len;
      const py = (b.x - a.x) / len;
      g.moveTo(a.x, a.y);
      for (let i = 1; i < n; i++) {
        const t = i / n;
        const off = (Math.random() - 0.5) * 18;
        g.lineTo(a.x + (b.x - a.x) * t + px * off, a.y + (b.y - a.y) * t + py * off);
      }
      g.lineTo(b.x, b.y);
    };
    for (let i = 0; i < points.length - 1; i++) jag(points[i], points[i + 1]);
    g.stroke({ width: 7, color: GOLD, alpha: 0.35, cap: 'round', join: 'round' });
    for (let i = 0; i < points.length - 1; i++) jag(points[i], points[i + 1]);
    g.stroke({ width: 3.2, color: BLUE, alpha: 0.95, cap: 'round', join: 'round' });
    for (let i = 0; i < points.length - 1; i++) jag(points[i], points[i + 1]);
    g.stroke({ width: 1.3, color: 0xffffff, alpha: 1, cap: 'round', join: 'round' });
    this.addFx(g, 0.2, (fx) => { fx.obj.alpha = 1 - fx.age / fx.life; });
    for (let i = 1; i < points.length; i++) {
      this.spawn(this.softTex, points[i], { life: 0.15, scale: 0.7, tint: GOLD, alpha: 0.9, grow: 2 });
      this.sparks(points[i], 4, GOLD, 200);
    }
  }

  private railFx(from: Vec, to: Vec) {
    this.addTrauma(0.1);
    const g = new Graphics();
    const draw = (w: number, color: number, a: number) => {
      g.moveTo(from.x, from.y); g.lineTo(to.x, to.y);
      g.stroke({ width: w, color, alpha: a, cap: 'round' });
    };
    draw(14, BLUE, 0.25);
    draw(6, BLUE, 0.9);
    draw(2.2, 0xffffff, 1);
    this.addFx(g, 0.28, (fx) => {
      const k = fx.age / fx.life;
      fx.obj.alpha = 1 - k;
      (fx.obj as Graphics).scale.set(1);
    });
    const len = Math.hypot(to.x - from.x, to.y - from.y);
    const ux = (to.x - from.x) / (len || 1);
    const uy = (to.y - from.y) / (len || 1);
    for (let d = 0; d < len; d += 22) {
      const p = { x: from.x + ux * d, y: from.y + uy * d };
      this.spawn(this.softTex, p, {
        vx: -uy * (Math.random() - 0.5) * 80, vy: ux * (Math.random() - 0.5) * 80,
        life: 0.35, scale: 0.35, tint: 0xcfe0f4, alpha: 0.7, grow: 1.5,
      });
    }
    this.spawn(this.starTex, from, { life: 0.08, scale: 1.2, tint: 0xcfe0f4, alpha: 1, grow: 2, rot: Math.atan2(uy, ux) });
  }

  private pulse(pos: Vec, radius: number, freeze: boolean) {
    this.ringFx(pos, 10, radius, 0.5, ICE, 4, 0.7);
    this.ringFx(pos, 4, radius * 0.7, 0.4, BLUE, 2, 0.4);
    const n = freeze ? 14 : 8;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const sp = radius * 1.6;
      this.spawn(this.snowTex, pos, {
        vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, vr: 4, life: 0.5, scale: 0.9, tint: freeze ? 0xffffff : ICE,
        alpha: 0.9, grow: -0.5, drag: 3,
      });
    }
  }

  private muzzle(pos: Vec, angle: number, tower: TowerKind) {
    const big = tower === 'bertha';
    this.spawn(this.starTex, pos, {
      life: big ? 0.12 : 0.06, scale: big ? 1.3 : 0.5 + Math.random() * 0.15, tint: 0xffffff, alpha: 1,
      grow: 2, rot: angle,
    });
    this.puff(pos, Math.cos(angle) * 60, Math.sin(angle) * 60, 0.25, big ? 1 : 0.3, SMOKE, 0.35, 1.5);
    if (tower === 'gun') {
      // brass casing kicks out the side
      const side = angle + Math.PI / 2 * (Math.random() < 0.5 ? 1 : -1);
      this.spawn(this.chunkTex, { x: pos.x - Math.cos(angle) * 14, y: pos.y - Math.sin(angle) * 14 }, {
        vx: Math.cos(side) * 70, vy: Math.sin(side) * 70, vr: 20, vz: 90, gravity: 600, bounce: 0.4,
        life: 0.6, scale: 0.4, tint: GOLD, alpha: 1, grow: 0, drag: 2, groundFade: true,
      });
    }
    if (big) this.addTrauma(0.12);
  }

  private leakFlash(damage: number) {
    this.addTrauma(0.35 + damage * 0.08);
    this.punch(0.02, MAP.base);
    this.heartKick = 1;
    this.screenFlash(ACCENT, 0.18);
    this.livesLost += damage;
    this.drawHeartCracks();
    const g = new Graphics();
    g.circle(0, 0, 74).fill({ color: ACCENT, alpha: 0.55 });
    g.position.set(MAP.base.x, MAP.base.y);
    this.addFx(g, 0.55, (fx) => {
      fx.obj.alpha = 1 - fx.age / fx.life;
      fx.obj.scale.set(1 + (fx.age / fx.life) * 0.5);
    });
    this.ringFx(MAP.base, 60, 140, 0.6, ACCENT, 5, 0.9);
    const t = this.text(`-${damage}`, 30, ACCENT, INK, 5);
    t.position.set(MAP.base.x - 40, MAP.base.y - 50);
    this.addFx(t, 0.9, (fx, dt) => {
      const k = fx.age / fx.life;
      fx.obj.scale.set(k < 0.15 ? easeOutBack(k / 0.15) * 1.2 : 1.2);
      fx.obj.y -= 30 * dt;
      fx.obj.alpha = 1 - k * k;
    }, this.textLayer, true);
    this.debris(MAP.base, 5, [RED, RED_DARK], 160, 0.8);
  }

  private drawHeartCracks() {
    const g = this.heartCracks;
    g.clear();
    const n = Math.min(8, Math.floor(this.livesLost / 2.5));
    const sk = sketcher('cracks');
    const cracks: number[][] = [
      [-4, -18, 2, -8, -3, 0, 4, 10],
      [12, -14, 6, -6, 10, 2],
      [-16, -8, -9, -2, -12, 6],
      [4, 10, -2, 18],
      [18, -4, 11, 4, 14, 10],
      [-10, 10, -4, 4, 0, 12],
      [-2, -12, 8, -18],
      [-20, -14, -12, -12],
    ];
    for (let i = 0; i < n; i++) sk.poly(g, cracks[i], false, { color: INK, width: 2, jitter: 0.5, passes: 1, overshoot: 0 });
  }

  baseDestroyed() {
    this.addTrauma(1);
    this.punch(0.08, MAP.base);
    this.screenFlash(0xffffff, 0.7);
    for (let i = 0; i < 10; i++) {
      const delay = i * 0.14;
      let fired = false;
      this.addFx(new Container(), delay + 0.01, (fx) => {
        if (!fired && fx.age >= delay) {
          fired = true;
          this.explosion({ x: MAP.base.x + (Math.random() - 0.5) * 110, y: MAP.base.y + (Math.random() - 0.5) * 110 }, 40 + Math.random() * 40);
          this.addTrauma(0.3);
        }
      });
    }
    this.shockwave(MAP.base, 200);
    this.debris(MAP.base, 24, [RED, RED_DARK, INK, PAPER], 380, 1.8);
    this.heart.visible = false;
    this.heartCracks.clear();
    this.boomText(MAP.base, 2, 'KA-BOOM!');
  }

  // ---------- abilities ----------
  private abilityFx(kind: AbilityKind, pos?: Vec) {
    switch (kind) {
      case 'nitro':
        this.addTrauma(0.2);
        for (const t of this.sim.tanks) this.sparks(t.pos, 4, ACCENT, 180);
        break;
      case 'blackout':
        this.screenFlash(INK, 0.45);
        this.addTrauma(0.3);
        for (const tw of this.sim.towers) this.sparks(tw.pos, 6, 0xffffff, 200);
        break;
      case 'overclock':
        this.screenFlash(GOLD, 0.2);
        for (const tw of this.sim.towers) this.ringFx(tw.pos, 20, 44, 0.4, GOLD, 4, 0.9);
        break;
      case 'deepfreeze':
        this.screenFlash(0xdcecfb, 0.55);
        this.addTrauma(0.25);
        for (const t of this.sim.tanks) {
          for (let i = 0; i < 5; i++) {
            const a = Math.random() * Math.PI * 2;
            this.spawn(this.snowTex, t.pos, { vx: Math.cos(a) * 90, vy: Math.sin(a) * 90, vr: 5, life: 0.6, scale: 1, tint: 0xffffff, alpha: 1, grow: -0.5 });
          }
        }
        break;
      case 'carpet':
      case 'orbital':
        void pos;
        break;
    }
  }

  private bomberRun(y: number, xs: number[]) {
    const root = new Container();
    const shadow = new Sprite(this.planeShadowTex);
    shadow.anchor.set(0.5);
    shadow.alpha = 0.18;
    shadow.position.set(40, 60);
    shadow.scale.set(0.9);
    const plane = new Sprite(this.planeTex);
    plane.anchor.set(0.5);
    root.addChild(shadow, plane);
    root.y = y - 40;
    let dropped = 0;
    const endT = (WORLD_W + 300 - BOMBER.startX) / BOMBER.speed;
    this.addFx(root, endT, (fx) => {
      root.x = BOMBER.startX + BOMBER.speed * fx.age;
      root.rotation = Math.sin(fx.age * 6) * 0.03;
      while (dropped < xs.length && root.x >= xs[dropped]) {
        this.dropBomb({ x: xs[dropped], y: root.y + 10 }, { x: xs[dropped], y });
        dropped++;
      }
    }, this.skyLayer);
  }

  private dropBomb(from: Vec, to: Vec) {
    const sp = new Sprite(this.bombTex);
    sp.anchor.set(0.5);
    this.addFx(sp, BOMBER.fall, (fx) => {
      const k = fx.age / fx.life;
      sp.x = from.x + 10 * k;
      sp.y = from.y + (to.y - from.y) * k * k;
      sp.scale.set(1.3 - k * 0.6);
      sp.rotation = 0.2 + k * 0.6;
    }, this.skyLayer);
  }

  private orbitalWarn(pos: Vec, radius: number, delay: number) {
    const g = new Graphics();
    g.position.set(pos.x, pos.y);
    const sk = sketcher('orb');
    this.addFx(g, delay, (fx) => {
      const k = fx.age / fx.life;
      const gg = fx.obj as Graphics;
      gg.clear();
      const r = radius * (2 - k);
      gg.circle(0, 0, radius).fill({ color: BLUE, alpha: 0.06 + k * 0.1 });
      sk.dashedCircle(gg, 0, 0, r, { color: BLUE, width: 3, alpha: 0.9, jitter: 0 }, 14, 10, fx.age * 3);
      gg.moveTo(-r - 12, 0); gg.lineTo(-r + 14, 0);
      gg.moveTo(r + 12, 0); gg.lineTo(r - 14, 0);
      gg.moveTo(0, -r - 12); gg.lineTo(0, -r + 14);
      gg.moveTo(0, r + 12); gg.lineTo(0, r - 14);
      gg.stroke({ width: 3, color: BLUE_DARK, alpha: 0.9, cap: 'round' });
      // targeting beam from the heavens
      gg.moveTo(0, -pos.y - 40); gg.lineTo(0, 0);
      gg.stroke({ width: 1 + k * 5, color: 0xcfe0f4, alpha: 0.3 + k * 0.5 });
    }, this.skyLayer);
  }

  private strikeFx(pos: Vec, radius: number, big: boolean) {
    if (!big) {
      this.explosion(pos, 44);
      this.ringFx(pos, 10, radius, 0.35, ACCENT, 4, 0.9);
      this.addTrauma(0.22);
      this.debris(pos, 5, [INK, SMOKE], 160, 0.9);
      return;
    }
    this.addTrauma(1);
    this.punch(0.07, pos);
    this.screenFlash(0xffffff, 0.8);
    const g = new Graphics();
    this.addFx(g, 0.5, (fx) => {
      const k = fx.age / fx.life;
      const gg = fx.obj as Graphics;
      gg.clear();
      const w = radius * 1.1 * (1 - k);
      gg.rect(pos.x - w / 2, -60, w, pos.y + 60).fill({ color: BLUE, alpha: 0.35 * (1 - k) });
      gg.rect(pos.x - w / 4, -60, w / 2, pos.y + 60).fill({ color: 0xffffff, alpha: 0.9 * (1 - k) });
      gg.circle(pos.x, pos.y, radius * (0.6 + k * 0.6)).fill({ color: 0xffffff, alpha: 0.5 * (1 - k) });
    }, this.skyLayer);
    this.ringFx(pos, 10, radius * 1.8, 0.6, BLUE, 8, 0.9);
    this.ringFx(pos, 10, radius * 1.3, 0.5, INK, 5, 0.8);
    this.explosion(pos, 80);
    this.sparks(pos, 24, 0xcfe0f4, 520);
    this.debris(pos, 12, [INK, SMOKE, BLUE_DARK], 300, 1.2);
    this.boomText(pos, 1.6, 'ZZZAP!!');
    this.scorch(pos, radius * 0.9);
  }

  // ---------------- per-frame sync ----------------
  private update(realDt: number) {
    const sim = this.sim;
    if (this.boardVersion !== MAP.version) this.rebuildBoard();
    const dt = realDt * this.timeScale;
    this.clock += dt;

    // tanks
    const liveTanks = new Set<number>();
    const nitro = sim.nitroT > 0;
    for (const tank of sim.tanks) {
      liveTanks.add(tank.id);
      let v = this.tankViews.get(tank.id);
      const def = UNITS[tank.kind];
      if (!v) {
        const root = new Container();
        const body = new Sprite(this.tankTexture(tank.kind));
        body.anchor.set(0.5);
        const flash = new Sprite(this.tankTexture(tank.kind));
        flash.anchor.set(0.5);
        flash.blendMode = 'add';
        flash.alpha = 0;
        const turret = new Sprite(this.tankTurretTexture(tank.kind));
        turret.anchor.set(0.5);
        const ice = new Sprite(this.iceTex);
        ice.anchor.set(0.5);
        ice.scale.set(def.radius / 18);
        ice.visible = false;
        root.addChild(body, flash, turret, ice);
        const hpW = def.boss ? 56 : 30;
        const hp = new Container();
        const bg = new Sprite(Texture.WHITE);
        bg.tint = INK; bg.alpha = 0.55;
        bg.width = hpW + 2; bg.height = 6;
        bg.position.set(-hpW / 2 - 1, -1);
        const fg = new Sprite(Texture.WHITE);
        fg.tint = RED;
        fg.width = hpW; fg.height = 4;
        fg.position.set(-hpW / 2, 0);
        hp.addChild(bg, fg);
        hp.position.set(0, -def.radius - 12);
        hp.visible = false;
        root.addChild(hp);
        this.tankLayer.addChild(root);
        v = { root, body, flash, turret, ice, hp, hpFg: fg, hpW, lastMark: { ...tank.pos }, seed: Math.random() * 10 };
        this.tankViews.set(tank.id, v);
      }
      // engine rumble + hit kick
      const bob = tank.freezeT > 0 ? 0 : Math.sin(this.clock * 34 + v.seed) * 0.6;
      const kick = tank.flash;
      v.root.position.set(
        tank.pos.x + (kick > 0 ? (Math.random() - 0.5) * 3 * kick : 0),
        tank.pos.y + bob * 0.4,
      );
      v.root.scale.set(1 + kick * 0.1);
      v.body.rotation = tank.angle;
      v.flash.rotation = tank.angle;
      v.turret.rotation = tank.turretAngle;
      v.flash.alpha = kick * 0.9;
      v.root.alpha = tank.ghosted ? 0.18 : 1;
      v.ice.visible = tank.freezeT > 0;
      if (v.ice.visible) v.ice.rotation = tank.angle;
      const frac = tank.hp / tank.maxHp;
      v.hp.visible = (frac < 1 || !!def.boss) && !tank.ghosted;
      v.hpFg.width = v.hpW * Math.max(0, frac);
      v.hp.rotation = 0;

      // tread marks
      const moved = Math.hypot(tank.pos.x - v.lastMark.x, tank.pos.y - v.lastMark.y);
      if (moved > 18 && !tank.ghosted) {
        v.lastMark = { ...tank.pos };
        this.spawn(this.treadTex, tank.pos, {
          life: def.offroad ? 5 : 2.6, scale: def.radius / 16, tint: 0xffffff, alpha: def.offroad ? 0.3 : 0.16,
          grow: 0, rot: tank.angle, layer: this.decalLayer, drag: 0,
        });
      }
      // nitro afterburners
      if (nitro && tank.freezeT <= 0 && Math.random() < 0.5) {
        const back = { x: tank.pos.x - Math.cos(tank.angle) * def.radius, y: tank.pos.y - Math.sin(tank.angle) * def.radius };
        this.puff(back, -Math.cos(tank.angle) * 90, -Math.sin(tank.angle) * 90, 0.25, 0.35 + def.radius / 60, Math.random() < 0.5 ? ACCENT : FIRE, 0.9, 1.2);
      }
      // smoke from badly hurt tanks
      if (frac < 0.35 && Math.random() < 0.08) {
        this.puff(tank.pos, (Math.random() - 0.5) * 20, -30, 0.8, 0.35 + def.radius / 50, SMOKE, 0.4, 1.4);
      }
    }
    for (const [tid, v] of this.tankViews) {
      if (!liveTanks.has(tid)) {
        v.root.destroy({ children: true });
        this.tankViews.delete(tid);
      }
    }

    // auras
    this.auraG.clear();
    for (const tank of sim.tanks) {
      const aura = UNITS[tank.kind].aura;
      if (aura) {
        const sk = sketcher(`aura_${tank.id}`);
        this.auraG.circle(tank.pos.x, tank.pos.y, aura.radius).fill({ color: RED, alpha: 0.05 });
        sk.dashedCircle(this.auraG, tank.pos.x, tank.pos.y, aura.radius, { color: RED, width: 2, alpha: 0.45, jitter: 0 }, 12, 9, this.clock * 0.8);
      }
    }
    for (const tw of sim.towers) {
      if (tw.kind !== 'bastion') continue;
      const lvl = TOWERS[tw.kind].levels[tw.level - 1];
      const sk = sketcher(`dome_${tw.id}_${tw.level}`);
      this.auraG.circle(tw.pos.x, tw.pos.y, lvl.range).fill({ color: BLUE, alpha: 0.035 });
      sk.dashedCircle(this.auraG, tw.pos.x, tw.pos.y, lvl.range, { color: BLUE, width: 2, alpha: 0.4, jitter: 0 }, 13, 10, -this.clock * 0.3);
    }

    // towers
    const liveTowers = new Set<number>();
    for (const tw of sim.towers) {
      liveTowers.add(tw.id);
      let v = this.towerViews.get(tw.id);
      if (!v || v.level !== tw.level) {
        const upgrading = !!v;
        if (v) v.root.destroy({ children: true });
        const root = new Container();
        root.position.set(tw.pos.x, tw.pos.y);
        const shadow = new Graphics();
        shadow.ellipse(0, 6, 24, 10).fill({ color: INK, alpha: 0.14 });
        const body = new Container();
        const base = new Sprite(this.towerBaseTexture(tw.kind, tw.level));
        base.anchor.set(0.5);
        base.position.y = 5;
        const turret = new Sprite(this.turretTexture(tw.kind, tw.level));
        turret.anchor.set(0.5);
        const flash = new Sprite(this.turretTexture(tw.kind, tw.level));
        flash.anchor.set(0.5);
        flash.blendMode = 'add';
        flash.alpha = 0;
        body.addChild(base, turret, flash);
        const hp = new Container();
        const hbg = new Sprite(Texture.WHITE);
        hbg.tint = INK; hbg.alpha = 0.5;
        hbg.width = 38; hbg.height = 6.5;
        hbg.position.set(-19, -1);
        const hfg = new Sprite(Texture.WHITE);
        hfg.tint = BLUE;
        hfg.width = 36; hfg.height = 4.5;
        hfg.position.set(-18, 0);
        hp.addChild(hbg, hfg);
        hp.position.set(0, -38);
        hp.visible = false;
        root.addChild(shadow, body, hp);
        this.towerLayer.addChild(root);
        v = { root, body, shadow, base, turret, flash, hp, hpFg: hfg, level: tw.level, kind: tw.kind, age: upgrading ? 0.5 : 0, landed: upgrading };
        this.towerViews.set(tw.id, v);
        if (upgrading) this.upgradeFx(tw.pos, tw.level);
      }
      // drop-in from the sky, then a dusty thunk
      if (v.age < 0.9) {
        v.age += realDt;
        if (!v.landed) {
          const k = Math.min(1, v.age / 0.32);
          v.body.y = -90 * (1 - k * k);
          v.shadow.scale.set(0.4 + 0.6 * k);
          v.shadow.alpha = 0.4 + 0.6 * k;
          if (k >= 1) {
            v.landed = true;
            this.landFx(tw.pos);
          }
        } else {
          const k = Math.min(1, (v.age - 0.32) / 0.3);
          const squash = Math.sin(k * Math.PI) * (1 - k) * 0.35;
          v.body.y = 0;
          v.body.scale.set(1 + squash, 1 - squash);
        }
      } else {
        v.body.scale.set(1 + tw.recoil * 0.04);
      }
      v.turret.rotation = tw.angle;
      v.flash.rotation = tw.angle;
      const rec = tw.recoil * 5;
      v.turret.position.set(-Math.cos(tw.angle) * rec, -Math.sin(tw.angle) * rec);
      v.flash.position.copyFrom(v.turret.position);
      v.turret.scale.set(1 - tw.recoil * 0.12, 1 + tw.recoil * 0.1);
      v.flash.alpha = Math.max(tw.hitFlash * 0.8, sim.overclockT > 0 ? 0.25 + Math.sin(this.clock * 20) * 0.15 : 0);
      v.body.alpha = tw.disableT > 0 ? 0.45 : 1;
      if (tw.hitFlash > 0.5) v.root.position.set(tw.pos.x + (Math.random() - 0.5) * 3, tw.pos.y + (Math.random() - 0.5) * 3);
      else v.root.position.set(tw.pos.x, tw.pos.y);
      const hpFrac = tw.hp / tw.maxHp;
      v.hp.visible = hpFrac < 1;
      v.hpFg.width = 36 * Math.max(0, hpFrac);
      v.hpFg.tint = hpFrac < 0.35 ? ACCENT : BLUE;
      if (hpFrac < 0.35 && Math.random() < 0.06 * this.timeScale) {
        this.puff(tw.pos, (Math.random() - 0.5) * 16, -28, 0.9, 0.5, SMOKE, 0.4, 1.4);
      }
    }
    for (const [tid, v] of this.towerViews) {
      if (!liveTowers.has(tid)) {
        v.root.destroy({ children: true });
        this.towerViews.delete(tid);
      }
    }

    // death ray beams
    this.beamG.clear();
    for (const tw of sim.towers) {
      if (tw.kind !== 'lockon' || tw.disableT > 0 || tw.lockTank === undefined) continue;
      const lvl = TOWERS.lockon.levels[tw.level - 1];
      const t = sim.tanks.find((x) => x.id === tw.lockTank && !x.dead && !x.ghosted);
      if (!t) continue;
      if (Math.hypot(t.pos.x - tw.pos.x, t.pos.y - tw.pos.y) > lvl.range) continue;
      const from = { x: tw.pos.x + Math.cos(tw.angle) * 22, y: tw.pos.y + Math.sin(tw.angle) * 22 };
      this.beam(from, t.pos, tw.level);
      if (Math.random() < 0.4 * this.timeScale) this.sparks(t.pos, 1, GOLD, 180);
    }

    for (const tank of sim.tanks) {
      const lock = UNITS[tank.kind].lockon;
      if (!lock || tank.freezeT > 0 || tank.lockTower === undefined || tank.ghosted) continue;
      const tw = sim.towers.find((x) => x.id === tank.lockTower);
      if (!tw || Math.hypot(tw.pos.x - tank.pos.x, tw.pos.y - tank.pos.y) > lock.range) continue;
      this.beam(tank.pos, tw.pos, 1, RED);
      if (Math.random() < 0.3 * this.timeScale) this.sparks(tw.pos, 1, FIRE, 160);
    }

    // status overlay
    this.statusG.clear();
    for (const tank of sim.tanks) {
      const r = UNITS[tank.kind].radius;
      if (tank.freezeT <= 0 && tank.slow.t > 0 && tank.slow.mult < 1) {
        for (let k = -1; k <= 1; k++) {
          const x = tank.pos.x + k * 8;
          const y = tank.pos.y - r - 16 + (k === 0 ? -3 : 0);
          this.statusG.moveTo(x - 3, y); this.statusG.lineTo(x + 3, y);
          this.statusG.moveTo(x, y - 3); this.statusG.lineTo(x, y + 3);
        }
        this.statusG.stroke({ width: 2, color: ICE, alpha: 0.9, cap: 'round' });
      }
    }
    for (const tw of sim.towers) {
      if (tw.disableT > 0) {
        const j = () => (Math.random() - 0.5) * 2;
        this.statusG.moveTo(tw.pos.x - 13 + j(), tw.pos.y - 13 + j());
        this.statusG.lineTo(tw.pos.x + 13 + j(), tw.pos.y + 13 + j());
        this.statusG.moveTo(tw.pos.x + 13 + j(), tw.pos.y - 13 + j());
        this.statusG.lineTo(tw.pos.x - 13 + j(), tw.pos.y + 13 + j());
        this.statusG.stroke({ width: 3.5, color: RED, alpha: 0.85, cap: 'round' });
        this.zigzag(tw.pos.x, tw.pos.y - 36, INK, 0.7);
      }
      if (sim.overclockT > 0) {
        this.statusG.circle(tw.pos.x, tw.pos.y, 27 + Math.sin(this.clock * 14 + tw.id) * 2)
          .stroke({ width: 2.5, color: GOLD, alpha: 0.85 });
      }
    }

    // projectiles
    const liveProj = new Set<number>();
    for (const p of sim.projectiles) {
      if (p.dead) continue;
      liveProj.add(p.id);
      let v = this.projViews.get(p.id);
      if (!v) {
        const sp = new Sprite(this.projTexture(p.kind));
        sp.anchor.set(0.5);
        this.projLayer.addChild(sp);
        v = { sp, trailAcc: 0 };
        this.projViews.set(p.id, v);
      }
      v.sp.position.set(p.pos.x, p.pos.y);
      v.sp.rotation = Math.atan2(p.vel.y, p.vel.x);
      const isBig = p.kind === 'bigmissile' || p.kind === 'tankbigmissile';
      const isMissile = isBig || p.kind === 'missile' || p.kind === 'tankmissile';
      if (isMissile) {
        v.trailAcc += dt;
        const gap = isBig ? 0.014 : 0.028;
        while (v.trailAcc > gap) {
          v.trailAcc -= gap;
          const back = isBig ? 18 : 8;
          const a = Math.atan2(p.vel.y, p.vel.x);
          const bp = { x: p.pos.x - Math.cos(a) * back, y: p.pos.y - Math.sin(a) * back };
          this.puff(bp, -Math.cos(a) * 20 + (Math.random() - 0.5) * 22, -Math.sin(a) * 20 + (Math.random() - 0.5) * 22,
            isBig ? 0.7 : 0.4, isBig ? 0.9 : 0.38, 0xc4c9cf, 0.85);
          if (isBig || Math.random() < 0.3) this.puff(bp, 0, 0, 0.08, isBig ? 0.7 : 0.3, FIRE, 1, 0);
        }
      }
    }
    for (const [pid, v] of this.projViews) {
      if (!liveProj.has(pid)) {
        v.sp.destroy();
        this.projViews.delete(pid);
      }
    }

    // particles
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.life -= dt;
      if (pt.life <= 0) {
        pt.sp.removeFromParent();
        this.spritePool.push(pt.sp);
        this.particles.splice(i, 1);
        continue;
      }
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      const drag = Math.max(0, 1 - pt.drag * dt);
      pt.vx *= drag;
      pt.vy *= drag;
      if (pt.gravity) {
        pt.vz -= pt.gravity * dt;
        pt.z += pt.vz * dt;
        if (pt.z < 0) {
          pt.z = 0;
          pt.vz = -pt.vz * pt.bounce;
          pt.vx *= 0.6; pt.vy *= 0.6; pt.vr *= 0.6;
          if (Math.abs(pt.vz) < 20) { pt.vz = 0; pt.gravity = 0; pt.vr = 0; }
        }
      }
      pt.sp.position.set(pt.x, pt.y - pt.z);
      pt.sp.rotation = pt.align ? Math.atan2(pt.vy, pt.vx) : pt.sp.rotation + pt.vr * dt;
      const t = pt.life / pt.maxLife;
      pt.sp.alpha = pt.groundFade ? pt.a0 * Math.min(1, t * 3) : pt.a0 * t;
      if (pt.grow) pt.sp.scale.set(Math.max(0.01, pt.sp.scale.x * (1 + dt * pt.grow)), Math.max(0.01, pt.sp.scale.y * (1 + dt * pt.grow)));
    }

    // fx
    for (let i = this.fx.length - 1; i >= 0; i--) {
      const f = this.fx[i];
      f.age += dt;
      if (f.age >= f.life) {
        if (f.pooledText) {
          f.obj.removeFromParent();
          this.textPool.push(f.obj as Text);
        } else {
          f.obj.destroy({ children: true });
        }
        this.fx.splice(i, 1);
        continue;
      }
      f.update(f, dt);
    }

    // base heart: a steady beat, a hard kick when hit
    this.heartKick = Math.max(0, this.heartKick - realDt * 3);
    const beat = Math.pow(Math.max(0, Math.sin(this.clock * 4)), 16) * 0.06;
    const hs = (1 + beat + this.heartKick * 0.3) * (64 / 192);
    this.heart.scale.set(hs * (1 + this.heartKick * 0.15), hs * (1 - this.heartKick * 0.1));
    if (this.livesLost === 0) this.heart.visible = true;

    this.drawUi();

    // camera: trauma shake + zoom punch (real time — juice shouldn't slow-mo)
    this.trauma = Math.max(0, this.trauma - realDt * 1.5);
    this.punchAmt *= Math.exp(-realDt * 9);
    const shake = this.trauma * this.trauma * 20;
    const t = performance.now() / 1000;
    const nx = Math.sin(t * 47.3) * 0.6 + Math.sin(t * 91.7) * 0.4;
    const ny = Math.sin(t * 53.1 + 1.3) * 0.6 + Math.sin(t * 77.9 + 2.1) * 0.4;
    const s = this.scale * (1 + this.punchAmt);
    this.world.scale.set(s);
    this.world.position.set(
      this.offX - this.punchFocus.x * this.scale * this.punchAmt + nx * shake,
      this.offY - this.punchFocus.y * this.scale * this.punchAmt + ny * shake,
    );

    this.flashA = Math.max(0, this.flashA - realDt * 2.8);
    this.flashG.clear();
    if (this.flashA > 0.01) {
      this.flashG.rect(-100, -100, WORLD_W + 200, WORLD_H + 200).fill({ color: this.flashColor, alpha: this.flashA });
    }
  }

  private upgradeFx(pos: Vec, level: number) {
    this.ringFx(pos, 12, 60, 0.45, GOLD, 5, 0.9);
    this.ringFx(pos, 8, 40, 0.35, BLUE, 3, 0.8);
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2;
      this.spawn(this.starTex, pos, {
        vx: Math.cos(a) * 160, vy: Math.sin(a) * 160, vr: 8, life: 0.5, scale: 0.35, tint: GOLD, alpha: 1, grow: -1, drag: 3,
      });
    }
    const t = this.text(level === 3 ? 'MAX!' : `LV ${level}!`, 22, GOLD, INK, 5);
    t.position.set(pos.x, pos.y - 44);
    this.addFx(t, 0.9, (fx, dt) => {
      const k = fx.age / fx.life;
      fx.obj.scale.set(k < 0.15 ? easeOutBack(k / 0.15) * 1.1 : 1.1);
      fx.obj.y -= 24 * dt;
      fx.obj.alpha = k > 0.6 ? 1 - (k - 0.6) / 0.4 : 1;
    }, this.textLayer, true);
  }

  private landFx(pos: Vec) {
    this.addTrauma(0.14);
    this.ringFx(pos, 16, 52, 0.35, INK, 3, 0.5);
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      this.puff({ x: pos.x + Math.cos(a) * 18, y: pos.y + Math.sin(a) * 12 + 8 }, Math.cos(a) * 120, Math.sin(a) * 60, 0.45, 0.55, 0xc9c4b4, 0.7, 1.3);
    }
  }

  /** reticle for targeted abilities + boss health bar */
  private drawUi() {
    const g = this.uiG;
    g.clear();
    if (this.armed && this.pointer) {
      const p = this.pointer;
      const pulse = 1 + Math.sin(this.clock * 10) * 0.05;
      if (this.armed === 'orbital') {
        const r = 100 * pulse;
        g.circle(p.x, p.y, r).fill({ color: BLUE, alpha: 0.08 });
        g.circle(p.x, p.y, r).stroke({ width: 3, color: BLUE, alpha: 0.9 });
        g.moveTo(p.x - r - 10, p.y); g.lineTo(p.x + r + 10, p.y);
        g.moveTo(p.x, p.y - r - 10); g.lineTo(p.x, p.y + r + 10);
        g.stroke({ width: 1.5, color: BLUE_DARK, alpha: 0.7 });
      } else if (this.armed === 'carpet') {
        const w = (BOMBER.bombs - 1) * BOMBER.spacing;
        g.moveTo(p.x - w / 2 - 50, p.y); g.lineTo(p.x + w / 2 + 50, p.y);
        g.stroke({ width: 2, color: RED, alpha: 0.6 });
        for (let i = 0; i < BOMBER.bombs; i++) {
          const x = p.x - w / 2 + i * BOMBER.spacing;
          g.circle(x, p.y, BOMBER.radius * 0.55 * pulse).stroke({ width: 2.5, color: RED, alpha: 0.85 });
          g.moveTo(x - 6, p.y - 6); g.lineTo(x + 6, p.y + 6);
          g.moveTo(x + 6, p.y - 6); g.lineTo(x - 6, p.y + 6);
        }
        g.stroke({ width: 2.5, color: RED_DARK, alpha: 0.9 });
      }
    }

    // boss bar: the biggest live boss
    let boss: Tank | null = null;
    for (const t of this.sim.tanks) {
      if (!UNITS[t.kind].boss) continue;
      if (!boss || t.maxHp > boss.maxHp) boss = t;
    }
    if (boss) {
      const w = 420;
      const x = WORLD_W / 2 - w / 2;
      const y = 30;
      const frac = Math.max(0, boss.hp / boss.maxHp);
      g.roundRect(x - 3, y - 3, w + 6, 20, 6).fill({ color: PAPER, alpha: 0.9 });
      g.roundRect(x, y, w * frac, 14, 4).fill({ color: RED });
      g.roundRect(x - 3, y - 3, w + 6, 20, 6).stroke({ width: 3, color: INK });
      for (let i = 1; i < 10; i++) { g.moveTo(x + (w / 10) * i, y); g.lineTo(x + (w / 10) * i, y + 14); }
      g.stroke({ width: 1, color: PAPER, alpha: 0.5 });
      this.bossBarText.visible = true;
      this.bossBarText.text = `☠ ${UNITS[boss.kind].name.toUpperCase()} ☠`;
      this.bossBarText.position.set(WORLD_W / 2, y - 6);
    } else {
      this.bossBarText.visible = false;
    }
  }

  private beam(from: Vec, to: Vec, level: number, color = BLUE) {
    const w = 3 + level + Math.sin(this.clock * 50) * 1.2;
    const g = this.beamG;
    g.moveTo(from.x, from.y); g.lineTo(to.x, to.y);
    g.stroke({ width: w * 3, color: color === BLUE ? GOLD : ACCENT, alpha: 0.2, cap: 'round' });
    g.moveTo(from.x, from.y); g.lineTo(to.x, to.y);
    g.stroke({ width: w, color, alpha: 0.85, cap: 'round' });
    g.moveTo(from.x, from.y); g.lineTo(to.x, to.y);
    g.stroke({ width: Math.max(1, w * 0.35), color: 0xffffff, alpha: 1, cap: 'round' });
    g.circle(to.x, to.y, 6 + Math.sin(this.clock * 40) * 2).fill({ color: GOLD, alpha: 0.7 });
    g.circle(to.x, to.y, 3).fill({ color: 0xffffff, alpha: 1 });
  }

  private zigzag(cx: number, cy: number, color: number, alpha: number) {
    const w = 22;
    const n = 4;
    this.statusG.moveTo(cx - w / 2, cy + 3);
    for (let i = 1; i <= n; i++) {
      this.statusG.lineTo(cx - w / 2 + (w / n) * i, cy + (i % 2 === 0 ? 3 : -3) + (Math.random() - 0.5) * 2);
    }
    this.statusG.stroke({ width: 2.2, color, alpha, cap: 'round', join: 'round' });
  }
}

function easeOut(t: number): number {
  return 1 - (1 - t) ** 3;
}

function easeInOut(t: number): number {
  return t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
}

function easeOutBack(t: number): number {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * (t - 1) ** 3 + c1 * (t - 1) ** 2;
}

function dashedLine(
  g: Graphics, sk: Sketcher,
  x1: number, y1: number, x2: number, y2: number,
  s: Stroke, dash = 7, gap = 5,
) {
  const len = Math.hypot(x2 - x1, y2 - y1);
  if (len < 1) return;
  const ux = (x2 - x1) / len;
  const uy = (y2 - y1) / len;
  for (let d = 0; d < len; d += dash + gap) {
    const e = Math.min(len, d + dash);
    sk.line(g, x1 + ux * d, y1 + uy * d, x1 + ux * e, y1 + uy * e, { ...s, overshoot: 0.5, passes: 1 });
  }
}

function dashedRect(
  g: Graphics, sk: Sketcher,
  x: number, y: number, w: number, h: number,
  s: Stroke,
) {
  dashedLine(g, sk, x, y, x + w, y, s, 11, 7);
  dashedLine(g, sk, x + w, y, x + w, y + h, s, 11, 7);
  dashedLine(g, sk, x + w, y + h, x, y + h, s, 11, 7);
  dashedLine(g, sk, x, y + h, x, y, s, 11, 7);
}

function hexPts(r: number): number[] {
  const pts: number[] = [];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    pts.push(Math.cos(a) * r, Math.sin(a) * r);
  }
  return pts;
}

function octPts(r: number): number[] {
  const pts: number[] = [];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    pts.push(Math.cos(a) * r, Math.sin(a) * r);
  }
  return pts;
}
