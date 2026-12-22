// Procedural audio — no asset files. Punchy SFX through a master compressor,
// plus a tiny step sequencer whose intensity follows the game.
let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let sfxBus: GainNode | null = null;
let musicBus: GainNode | null = null;
let noise: AudioBuffer | null = null;
let muted = false;
let musicOn = true;

const SFX_VOL = 0.75;
const MUSIC_VOL = 0.32;

function ac(): AudioContext {
  if (!ctx) {
    ctx = new AudioContext();
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.knee.value = 10;
    comp.ratio.value = 5;
    comp.attack.value = 0.003;
    comp.release.value = 0.18;
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 1;
    master.connect(comp).connect(ctx.destination);
    sfxBus = ctx.createGain();
    sfxBus.gain.value = SFX_VOL;
    sfxBus.connect(master);
    musicBus = ctx.createGain();
    musicBus.gain.value = musicOn ? MUSIC_VOL : 0;
    musicBus.connect(master);
    noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

export function setMuted(m: boolean) {
  muted = m;
  if (master) master.gain.value = m ? 0 : 1;
}
export function isMuted() { return muted; }
export function setMusicOn(on: boolean) {
  musicOn = on;
  if (musicBus && ctx) musicBus.gain.setTargetAtTime(on ? MUSIC_VOL : 0, ctx.currentTime, 0.1);
}
export function isMusicOn() { return musicOn; }

const lastPlayed: Record<string, number> = {};
function gate(name: string, minGapMs: number): boolean {
  const now = performance.now();
  if (lastPlayed[name] && now - lastPlayed[name] < minGapMs) return false;
  lastPlayed[name] = now;
  return true;
}

const vary = (f: number, amt = 0.08) => f * (1 - amt + Math.random() * amt * 2);

function env(g: GainNode, t0: number, peak: number, decay: number, attack = 0.006) {
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t0 + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + decay);
}

function noiseSrc(c: AudioContext): AudioBufferSourceNode {
  const n = c.createBufferSource();
  n.buffer = noise!;
  return n;
}

function boom(freq: number, decay: number, vol: number, noiseAmt = 0.5, out: AudioNode = sfxBus!, t = ac().currentTime) {
  const c = ac();
  const o = c.createOscillator();
  o.type = 'sine';
  o.frequency.setValueAtTime(freq, t);
  o.frequency.exponentialRampToValueAtTime(Math.max(28, freq * 0.28), t + decay * 0.8);
  const og = c.createGain();
  env(og, t, vol, decay);
  o.connect(og).connect(out);
  o.start(t); o.stop(t + decay + 0.05);
  if (noiseAmt > 0) {
    const n = noiseSrc(c);
    const nf = c.createBiquadFilter();
    nf.type = 'lowpass';
    nf.frequency.setValueAtTime(2400, t);
    nf.frequency.exponentialRampToValueAtTime(200, t + decay);
    const ng = c.createGain();
    env(ng, t, vol * noiseAmt, decay);
    n.connect(nf).connect(ng).connect(out);
    n.start(t, Math.random() * 1.2, decay + 0.05);
  }
}

function tone(freq: number, vol: number, decay = 0.06, type: OscillatorType = 'triangle', t = ac().currentTime, slideTo?: number, out: AudioNode = sfxBus!) {
  const c = ac();
  const o = c.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + decay);
  const g = c.createGain();
  env(g, t, vol, decay);
  o.connect(g).connect(out);
  o.start(t); o.stop(t + decay + 0.05);
}

function whoosh(decay: number, vol: number, from = 600, to = 2400, t = ac().currentTime, q = 2.5) {
  const c = ac();
  const n = noiseSrc(c);
  const f = c.createBiquadFilter();
  f.type = 'bandpass';
  f.Q.value = q;
  f.frequency.setValueAtTime(from, t);
  f.frequency.exponentialRampToValueAtTime(to, t + decay);
  const g = c.createGain();
  env(g, t, vol, decay, 0.02);
  n.connect(f).connect(g).connect(sfxBus!);
  n.start(t, Math.random() * 1.2, decay + 0.05);
}

const NOTE = (semi: number) => 440 * Math.pow(2, semi / 12);

export function sfx(name: string, arg = 0) {
  if (muted) return;
  try {
    const c = ac();
    const t = c.currentTime;
    switch (name) {
      case 'ui': tone(900, 0.12, 0.05); break;
      case 'ui_add': tone(vary(620, 0.04), 0.14, 0.07); tone(930, 0.1, 0.09, 'triangle', t + 0.03); break;
      case 'ui_remove': tone(420, 0.12, 0.07); break;
      case 'ui_deny': if (gate('deny', 120)) tone(160, 0.2, 0.14, 'square'); break;
      case 'build':
        if (gate('build', 80)) { boom(140, 0.22, 0.4, 0.6); tone(340, 0.16, 0.1, 'triangle', t + 0.04); tone(510, 0.14, 0.16, 'triangle', t + 0.09); }
        break;
      case 'upgrade':
        [0, 4, 7, 12].forEach((s, i) => tone(NOTE(s + 3), 0.13, 0.14, 'square', t + i * 0.055));
        boom(180, 0.2, 0.25, 0.3);
        break;
      case 'repair': [0, 1, 2].forEach((i) => tone(vary(1300), 0.08, 0.04, 'square', t + i * 0.07)); break;
      case 'sell': [12, 7, 4].forEach((s, i) => tone(NOTE(s + 3), 0.12, 0.1, 'triangle', t + i * 0.05)); break;
      case 'coin': if (gate('coin', 45)) { tone(vary(1760, 0.02), 0.05, 0.05, 'square'); tone(2637, 0.04, 0.08, 'square', t + 0.04); } break;
      case 'gun': if (gate('gun', 55)) { tone(vary(2200, 0.15), 0.07, 0.03, 'square'); whoosh(0.04, 0.08, 3000, 1500); } break;
      case 'ciws': if (gate('ciws', 50)) tone(vary(3100, 0.1), 0.05, 0.025, 'square'); break;
      case 'hit': if (gate('hit', 60)) tone(vary(500, 0.2), 0.05, 0.04, 'square', t, 200); break;
      case 'rail':
        if (gate('rail', 90)) { tone(3800, 0.14, 0.18, 'sawtooth', t, 180); whoosh(0.2, 0.3, 5000, 400, t, 1); boom(90, 0.3, 0.3, 0.3); }
        break;
      case 'swarm': if (gate('swarm', 140)) whoosh(0.35, 0.22, 500, 2800); break;
      case 'tanklaunch': if (gate('tanklaunch', 140)) whoosh(0.25, 0.18, 400, 1600); break;
      case 'bertha_launch': boom(160, 0.45, 0.4, 0.8); whoosh(0.8, 0.26, 300, 1400); break;
      case 'bertha_hit': boom(62, 1.0, 0.8, 1); break;
      case 'missile_hit': if (gate('mhit', 70)) boom(vary(240, 0.15), 0.2, 0.2, 0.7); break;
      case 'tankhit': if (gate('tankhit', 60)) boom(vary(160), 0.28, 0.3, 0.8); break;
      case 'tankgun': if (gate('tankgun', 90)) tone(vary(1500, 0.12), 0.07, 0.035, 'square'); break;
      case 'towerdown': boom(55, 1.2, 0.85, 1); tone(300, 0.2, 0.5, 'sine', t, 90); break;
      case 'intercept': if (gate('intercept', 70)) { tone(2600, 0.1, 0.04); boom(420, 0.1, 0.12); } break;
      case 'death': if (gate('death', 60)) boom(vary(130, 0.2), 0.35, 0.42, 0.9); break;
      case 'bigdeath': boom(48, 1.6, 0.95, 1); boom(90, 0.8, 0.5, 1, sfxBus!, t + 0.15); break;
      case 'leak': boom(80, 0.7, 0.7, 0.3); tone(220, 0.3, 0.45, 'sine', t, 110); break;
      case 'emp': if (gate('emp', 140)) { whoosh(0.4, 0.18, 2400, 300); tone(1800, 0.05, 0.2, 'sine', t, 900); } break;
      case 'zap': if (gate('zap', 80)) { tone(vary(1500), 0.12, 0.08, 'sawtooth', t, 600); tone(2400, 0.07, 0.04, 'square'); } break;
      case 'hex': boom(180, 0.4, 0.3, 0.4); tone(340, 0.18, 0.35, 'sine', t, 120); break;
      case 'sting': if (gate('sting', 110)) tone(vary(2900), 0.06, 0.03, 'triangle'); break;
      case 'drone': if (gate('drone', 160)) whoosh(0.22, 0.1, 700, 1900); break;
      case 'boomer': boom(90, 0.7, 0.7, 1); break;
      case 'flak': if (gate('flak', 100)) tone(1900, 0.07, 0.03, 'square'); break;
      case 'combo': {
        const n = Math.min(arg, 16);
        tone(NOTE(n + 3), 0.12, 0.1, 'square', t);
        tone(NOTE(n + 10), 0.08, 0.12, 'square', t + 0.04);
        break;
      }
      case 'callout':
        [0, 4, 7, 12, 16].forEach((s, i) => tone(NOTE(s - 2), 0.12, 0.18, 'square', t + i * 0.045));
        boom(100, 0.4, 0.4, 0.4);
        break;
      case 'count': tone(660, 0.25, 0.25, 'square'); boom(120, 0.2, 0.3, 0.2); break;
      case 'go':
        [0, 4, 7, 12].forEach((s) => tone(NOTE(s + 3), 0.16, 0.5, 'sawtooth'));
        boom(70, 0.8, 0.8, 0.7);
        break;
      case 'stamp': boom(110, 0.35, 0.6, 0.6); break;
      case 'boss':
        [0, 1, 2].forEach((i) => { tone(440, 0.18, 0.22, 'sawtooth', t + i * 0.5, 330); tone(220, 0.14, 0.4, 'square', t + i * 0.5 + 0.22, 180); });
        boom(40, 1.4, 0.7, 0.6);
        break;
      case 'wave_clear':
        [0, 4, 7, 12, 16, 19, 24].forEach((s, i) => tone(NOTE(s + 3), 0.14, 0.22, 'square', t + i * 0.06));
        break;
      case 'levelup': [0, 7, 12].forEach((s, i) => tone(NOTE(s + 15), 0.1, 0.2, 'triangle', t + i * 0.07)); break;
      case 'heartbeat': boom(60, 0.18, 0.5, 0); boom(55, 0.2, 0.4, 0, sfxBus!, t + 0.2); break;
      case 'ab_nitro': {
        const o = c.createOscillator();
        o.type = 'sawtooth';
        o.frequency.setValueAtTime(70, t);
        o.frequency.exponentialRampToValueAtTime(260, t + 0.6);
        o.frequency.exponentialRampToValueAtTime(180, t + 1.1);
        const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 900;
        const g = c.createGain(); env(g, t, 0.3, 1.2, 0.05);
        o.connect(f).connect(g).connect(sfxBus!);
        o.start(t); o.stop(t + 1.25);
        whoosh(0.9, 0.2, 300, 2000);
        break;
      }
      case 'ab_blackout':
        tone(900, 0.25, 0.9, 'sawtooth', t, 40);
        boom(60, 0.6, 0.5, 0.4);
        break;
      case 'ab_carpet':
        for (let i = 0; i < 4; i++) tone(95 + i * 3, 0.1, 1.6, 'sawtooth', t);
        whoosh(1.6, 0.18, 200, 900, t, 1);
        break;
      case 'bomb': if (gate('bomb', 40)) boom(vary(85, 0.15), 0.6, 0.7, 1); break;
      case 'ab_overclock': [0, 3, 7, 12, 15, 19].forEach((s, i) => tone(NOTE(s + 3), 0.12, 0.1, 'square', t + i * 0.04)); break;
      case 'ab_deepfreeze':
        [24, 28, 31, 36, 40].forEach((s, i) => tone(NOTE(s), 0.08, 0.6, 'sine', t + i * 0.03));
        whoosh(0.6, 0.2, 6000, 1500, t, 1);
        break;
      case 'ab_orbital': tone(200, 0.2, 0.9, 'sawtooth', t, 2400); tone(203, 0.15, 0.9, 'square', t, 2440); break;
      case 'orbital_hit': boom(40, 1.8, 1, 1); whoosh(0.8, 0.4, 4000, 200, t, 0.7); break;
      case 'victory': [0, 4, 7, 12, 7, 12, 16, 19].forEach((s, i) => tone(NOTE(s + 3), 0.2, 0.35, 'square', t + i * 0.12)); break;
      case 'defeat': [0, -1, -5, -12].forEach((s, i) => tone(NOTE(s - 5), 0.22, 0.7, 'sawtooth', t + i * 0.22)); boom(40, 1.5, 0.7, 0.8); break;
      default: break;
    }
  } catch {
    // audio is decorative; never crash the game over it
  }
}

export function unlockAudio() { ac(); }

// ---------------- music ----------------
// 4-bar loop, Am–F–C–G. intensity: 0 off, 1 build (chill), 2 combat, 3 boss.
const ROOTS = [-24 - 12, -28 - 12, -21 - 12, -26 - 12]; // A1, F1, C2, G1 relative to A4
const CHORDS = [[0, 3, 7], [-4, 0, 3], [3, 7, 10], [-2, 2, 5]]; // chord tones relative to A4

let intensity = 0;
let step = 0;
let nextTime = 0;
let timer: number | null = null;

export function setMusicIntensity(level: number) {
  if (level === intensity) return;
  intensity = level;
  if (level > 0 && timer === null) {
    try {
      const c = ac();
      nextTime = c.currentTime + 0.05;
      step = 0;
      timer = window.setInterval(schedule, 25);
    } catch { /* no audio */ }
  } else if (level === 0 && timer !== null) {
    window.clearInterval(timer);
    timer = null;
  }
}

function schedule() {
  if (!ctx || intensity === 0) return;
  const bpm = intensity === 1 ? 96 : intensity === 2 ? 128 : 136;
  const stepDur = 60 / bpm / 4;
  while (nextTime < ctx.currentTime + 0.12) {
    playStep(step, nextTime, stepDur);
    nextTime += stepDur;
    step = (step + 1) % 64;
  }
}

function playStep(s: number, t: number, sd: number) {
  if (!musicOn || muted) return;
  const bus = musicBus!;
  const bar = Math.floor(s / 16);
  const i = s % 16;
  const root = ROOTS[bar];
  const chord = CHORDS[bar];

  if (intensity === 1) {
    if (i === 0 || i === 8) kick(t, 0.5, bus);
    if (i % 4 === 2) hat(t, 0.08, bus, false);
    if (i === 0) bass(t, NOTE(root + 12), sd * 14, 0.22, bus, 500);
    if (i % 4 === 0) pluck(t, NOTE(chord[(i / 4) % 3] + 12), sd * 3, 0.07, bus, 'triangle');
    return;
  }

  // combat / boss: four on the floor, backbeat, driving bass, arp
  if (i % 4 === 0) kick(t, 0.8, bus);
  if (i === 4 || i === 12) snare(t, 0.4, bus);
  if (intensity === 3 && bar === 3 && i >= 12) snare(t, 0.22, bus);
  hat(t, i % 2 === 0 ? 0.07 : 0.04, bus, i % 8 === 6);
  if (i % 2 === 0) {
    const oct = i === 6 || i === 14 ? 12 : 0;
    bass(t, NOTE(root + 12 + oct), sd * 1.7, 0.28, bus, intensity === 3 ? 1400 : 900);
  }
  const arp = [0, 1, 2, 1];
  if (intensity === 3 || i % 2 === 0) {
    const note = chord[arp[i % 4]] + (i >= 8 ? 12 : 0);
    pluck(t, NOTE(note), sd * 1.5, intensity === 3 ? 0.06 : 0.05, bus, 'square');
  }
  if (intensity === 3 && (i === 3 || i === 11)) {
    for (const n of chord) pluck(t, NOTE(n), sd * 2, 0.05, bus, 'sawtooth');
  }
}

function kick(t: number, vol: number, out: AudioNode) {
  const c = ctx!;
  const o = c.createOscillator();
  o.type = 'sine';
  o.frequency.setValueAtTime(150, t);
  o.frequency.exponentialRampToValueAtTime(42, t + 0.12);
  const g = c.createGain();
  env(g, t, vol, 0.28, 0.002);
  o.connect(g).connect(out);
  o.start(t); o.stop(t + 0.3);
}

function snare(t: number, vol: number, out: AudioNode) {
  const c = ctx!;
  const n = noiseSrc(c);
  const f = c.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 1400;
  const g = c.createGain(); env(g, t, vol, 0.16, 0.002);
  n.connect(f).connect(g).connect(out);
  n.start(t, Math.random(), 0.2);
  const o = c.createOscillator(); o.type = 'triangle'; o.frequency.setValueAtTime(190, t);
  const og = c.createGain(); env(og, t, vol * 0.6, 0.08, 0.002);
  o.connect(og).connect(out); o.start(t); o.stop(t + 0.1);
}

function hat(t: number, vol: number, out: AudioNode, open: boolean) {
  const c = ctx!;
  const n = noiseSrc(c);
  const f = c.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 7500;
  const g = c.createGain(); env(g, t, vol, open ? 0.14 : 0.035, 0.001);
  n.connect(f).connect(g).connect(out);
  n.start(t, Math.random(), 0.16);
}

function bass(t: number, freq: number, dur: number, vol: number, out: AudioNode, cutoff: number) {
  const c = ctx!;
  const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = freq;
  const f = c.createBiquadFilter(); f.type = 'lowpass';
  f.frequency.setValueAtTime(cutoff, t);
  f.frequency.exponentialRampToValueAtTime(cutoff * 0.3, t + dur);
  f.Q.value = 4;
  const g = c.createGain(); env(g, t, vol, dur, 0.004);
  o.connect(f).connect(g).connect(out);
  o.start(t); o.stop(t + dur + 0.02);
}

function pluck(t: number, freq: number, dur: number, vol: number, out: AudioNode, type: OscillatorType) {
  const c = ctx!;
  const o = c.createOscillator(); o.type = type; o.frequency.value = freq;
  const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 2600;
  const g = c.createGain(); env(g, t, vol, dur, 0.003);
  o.connect(f).connect(g).connect(out);
  o.start(t); o.stop(t + dur + 0.02);
}
