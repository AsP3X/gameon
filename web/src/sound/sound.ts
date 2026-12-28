/* Sound: the table's effects and the sea ambience.
   Ported from the legacy build (legacy/Skull King Tavern.html, section 7). The synthesiser is that
   port, unchanged. Recorded takes are an addition the legacy build does not have.

   Web Audio mixes synthesised recipes with recorded samples.
   A sound that was given recorded takes (Sound.samples) plays one of those instead, and keeps its
   recipe for as long as it has none. The menu music and dealer cues are recorded only
   and stay quiet without their files.
   Graph: voices -> master gain -> soft limiter -> speakers, with a small send to a room reverb.
   Sounds are named recipes; call Sound.play(name, arg). */

/** The settings the mixer reads on every call. The table points this at its saved preferences. */
export interface SoundPrefs {
  muted: boolean;
  /** 0 to 1. `null` plays at the default of 0.8. */
  volume: number | null;
  ambience: boolean;
  haptics: boolean;
}

/** The audio graph, built on the first sound: browsers only allow it after a user gesture. */
interface Rig {
  ctx: AudioContext;
  master: GainNode;
  wet: GainNode;
  noiseBuf: AudioBuffer;
}

interface Ambience {
  s: AudioBufferSourceNode;
  swell: OscillatorNode;
  g: GainNode;
}

/** Where a menu tune sits in its file, in seconds: it begins at `starts` and comes round again every `repeats`. */
export interface TuneLoop {
  starts: number;
  repeats: number;
}

/** A menu tune: an encoded audio file, as fetched, and where the tune sits in it. */
export interface Tune {
  file: ArrayBuffer;
  loop: TuneLoop;
}

interface Music {
  s: AudioBufferSourceNode;
  g: GainNode;
}

let prefs: SoundPrefs = { muted: false, volume: 0.8, ambience: false, haptics: true };
let rig: Rig | null = null;
let amb: Ambience | null = null;
let bus: GainNode | null = null;
const last: Partial<Record<SoundName, number>> = {};
/** Recorded takes that were handed in but could not be decoded yet, still encoded (see decoder). */
const waiting: Partial<Record<SoundName, ArrayBuffer[]>> = {};
/** The decoded takes of a sound, and which one it played last. */
const takes: Partial<Record<SoundName, AudioBuffer[]>> = {};
const lastTake: Partial<Record<SoundName, number>> = {};
/** The menu tunes as they were handed in, still encoded, and which of them plays next: -1 until one is drawn. */
let tunes: Tune[] = [];
let turn = -1;
/** The one tune that is decoded, and the one that is being decoded. */
let tune: { of: Tune; buffer: AudioBuffer } | null = null;
let decoding: Tune | null = null;
/** Whether the page asks for the menu music, and the music that plays. */
let musicWanted = false;
let mus: Music | null = null;
/** resume() is already in flight, so a refusal does not ask again until it settles. */
let waking = false;
const level = (): number => (prefs.muted ? 0 : Math.pow(prefs.volume == null ? 0.8 : prefs.volume, 1.6));

function boot(): Rig | null {
  if (rig) return rig;
  // A browser without Web Audio stays silent. The legacy build also tried the prefixed
  // webkitAudioContext of Safari before 14.1; that constructor is retired and is not used here.
  if (typeof AudioContext === 'undefined') return null;
  const AC = AudioContext;
  try {
    const ctx = new AC();
    const lim = ctx.createDynamicsCompressor();
    lim.threshold.value = -12;
    lim.knee.value = 8;
    lim.ratio.value = 6;
    lim.attack.value = 0.002;
    lim.release.value = 0.18;
    const master = ctx.createGain();
    master.gain.value = level();
    master.connect(lim).connect(ctx.destination);
    const len = Math.floor(ctx.sampleRate * 1.2),
      ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = ir.getChannelData(c);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2);
    }
    const room = ctx.createConvolver();
    room.buffer = ir;
    const wet = ctx.createGain();
    wet.gain.value = 0.22;
    wet.connect(room).connect(master);
    const noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const n = noiseBuf.getChannelData(0);
    for (let i = 0; i < n.length; i++) n[i] = Math.random() * 2 - 1;
    rig = { ctx, master, wet, noiseBuf };
  } catch {
    rig = null;
  }
  if (rig) for (const name of Object.keys(waiting) as SoundName[]) decode(rig.ctx, name);
  return rig;
}

/**
 * What can decode a take right now. Before the first tap the page may not start audio, but an
 * offline context may decode: so the takes are ready when the first sound is asked for. A browser
 * without one decodes when the audio graph is built.
 */
function decoder(): BaseAudioContext | null {
  if (rig) return rig.ctx;
  if (typeof OfflineAudioContext === 'undefined') return null;
  try {
    return new OfflineAudioContext(1, 1, 44100);
  } catch {
    return null;
  }
}

/** Decode the takes that are waiting for this sound. One that cannot be decoded is left out. */
function decode(ctx: BaseAudioContext, name: SoundName): void {
  const files = waiting[name];
  if (!files) return;
  delete waiting[name];
  const ready: AudioBuffer[] = [];
  takes[name] = ready;
  for (const file of files) {
    try {
      void ctx.decodeAudioData(file).then(
        (buffer) => {
          ready.push(buffer);
        },
        () => {
          // Not audio this browser can read: the sound has one take fewer.
        },
      );
    } catch {
      // The same, for a browser whose decodeAudioData does not return a promise.
    }
  }
}

/* --- voices --- */
function shape(g: GainNode, t: number, a: number, peak: number, d: number): void {
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + a);
  g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
}
function send(r: Rig, node: AudioNode, amt: number): void {
  if (!amt) return;
  const g = r.ctx.createGain();
  g.gain.value = amt;
  node.connect(g);
  g.connect(r.wet);
}

interface ToneOptions {
  f: number;
  to?: number;
  type?: OscillatorType;
  a?: number;
  d?: number;
  v?: number;
  room?: number;
  detune?: number;
  lp?: number;
  lp2?: number;
}
/** Pitched voice. f -> to glides; lp adds a filter that opens from lp to lp2 (brass-like). */
function tone(
  t: number,
  { f, to, type = 'triangle', a = 0.006, d = 0.15, v = 0.2, room = 0.25, detune = 0, lp, lp2 }: ToneOptions,
): void {
  const r = rig;
  if (!r) return;
  const o = r.ctx.createOscillator(),
    g = r.ctx.createGain();
  o.type = type;
  o.detune.value = detune;
  o.frequency.setValueAtTime(f, t);
  if (to) o.frequency.exponentialRampToValueAtTime(to, t + a + d);
  let src: AudioNode = o;
  if (lp) {
    const fl = r.ctx.createBiquadFilter();
    fl.type = 'lowpass';
    fl.frequency.setValueAtTime(lp, t);
    if (lp2) fl.frequency.exponentialRampToValueAtTime(lp2, t + a + d * 0.6);
    o.connect(fl);
    src = fl;
  }
  shape(g, t, a, v, d);
  src.connect(g);
  g.connect(bus || r.master);
  send(r, g, room);
  o.start(t);
  o.stop(t + a + d + 0.05);
}

interface HissOptions {
  a?: number;
  d?: number;
  v?: number;
  bp?: number;
  sweep?: number;
  q?: number;
  lp?: number;
  hp?: number;
  room?: number;
}
/** Noise voice: card slaps, riffles, whooshes, snare. bp/lp/hp filter it; sweep moves the band. */
function hiss(t: number, { a = 0.002, d = 0.08, v = 0.3, bp, sweep, q = 1, lp, hp, room = 0.12 }: HissOptions): void {
  const r = rig;
  if (!r) return;
  const s = r.ctx.createBufferSource();
  s.buffer = r.noiseBuf;
  let node: AudioNode = s;
  if (bp) {
    const f = r.ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.Q.value = q;
    f.frequency.setValueAtTime(bp, t);
    if (sweep) f.frequency.exponentialRampToValueAtTime(sweep, t + a + d);
    node.connect(f);
    node = f;
  }
  if (lp) {
    const f = r.ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = lp;
    node.connect(f);
    node = f;
  }
  if (hp) {
    const f = r.ctx.createBiquadFilter();
    f.type = 'highpass';
    f.frequency.value = hp;
    node.connect(f);
    node = f;
  }
  const g = r.ctx.createGain();
  shape(g, t, a, v, d);
  node.connect(g);
  g.connect(bus || r.master);
  send(r, g, room);
  s.start(t, Math.random() * 1.5);
  s.stop(t + a + d + 0.05);
}
const bell = (t: number, f: number, v = 0.09, d = 0.7): void => {
  tone(t, { f, type: 'sine', d, v, room: 0.5 });
  tone(t, { f: f * 2.76, type: 'sine', d: d * 0.5, v: v * 0.35, room: 0.5 });
};
interface NotesOptions {
  step?: number;
  type?: OscillatorType;
  d?: number;
  v?: number;
  room?: number;
}
const notes = (
  t: number,
  list: number[],
  { step = 0.06, type = 'triangle', d = 0.16, v = 0.12, room = 0.3 }: NotesOptions = {},
): void => list.forEach((f, k) => tone(t + k * step, { f, type, d, v, room }));

/** A named sound. `t` is the audio-clock time to start at; `arg` is what a few of them vary by (a seat, a count, a step). */
type Recipe = (t: number, arg?: number) => void;

/* --- the sound library --- */
const D4 = 294,
  G4 = 392,
  A4 = 440,
  B4 = 494,
  C5 = 523,
  D5 = 587,
  E5 = 659,
  G5 = 784,
  A5 = 880,
  C6 = 1047,
  E6 = 1319;
const RECIPES = {
  /* interface */
  tap: (t) => {
    tone(t, { f: 900, type: 'sine', d: 0.045, v: 0.09, room: 0.05 });
    hiss(t, { bp: 3200, q: 2, d: 0.018, v: 0.05, room: 0 });
  },
  back: (t) => {
    tone(t, { f: 700, to: 520, type: 'sine', d: 0.07, v: 0.08, room: 0.05 });
  },
  select: (t) => {
    tone(t, { f: 1150, to: 1500, type: 'sine', d: 0.05, v: 0.08, room: 0.1 });
    hiss(t, { bp: 2600, q: 1.5, d: 0.025, v: 0.06, room: 0 });
  },
  confirm: (t) => notes(t, [E5, A5], { step: 0.07, d: 0.12, v: 0.1 }),
  nope: (t) => {
    tone(t, { f: 200, to: 150, type: 'square', d: 0.1, v: 0.05, room: 0, lp: 900 });
    tone(t + 0.1, { f: 150, to: 120, type: 'square', d: 0.12, v: 0.05, room: 0, lp: 700 });
  },
  toggleOn: (t) => notes(t, [G5, C6], { step: 0.05, type: 'sine', d: 0.07, v: 0.09 }),
  toggleOff: (t) => notes(t, [C6, G5], { step: 0.05, type: 'sine', d: 0.07, v: 0.07 }),
  stepUp: (t) => tone(t, { f: 820, to: 980, type: 'sine', d: 0.05, v: 0.08, room: 0.05 }),
  stepDown: (t) => tone(t, { f: 820, to: 660, type: 'sine', d: 0.05, v: 0.08, room: 0.05 }),
  sheetUp: (t) => {
    hiss(t, { a: 0.06, d: 0.16, bp: 500, sweep: 1800, q: 0.9, v: 0.07, room: 0.1 });
    tone(t, { f: 420, to: 640, type: 'sine', d: 0.12, v: 0.03, room: 0.1 });
  },
  sheetDown: (t) => {
    hiss(t, { a: 0.04, d: 0.16, bp: 1600, sweep: 450, q: 0.9, v: 0.06, room: 0.1 });
  },
  whoosh: (t) => {
    hiss(t, { a: 0.12, d: 0.28, bp: 300, sweep: 2400, q: 0.7, v: 0.12, room: 0.2 });
  },
  swipeOpen: (t) => {
    hiss(t, { bp: 4200, q: 3, d: 0.012, v: 0.16, room: 0 });
    tone(t, { f: 1500, type: 'sine', d: 0.03, v: 0.04, room: 0 });
  },
  trash: (t) => {
    hiss(t, { a: 0.02, d: 0.3, bp: 1800, sweep: 260, q: 0.8, v: 0.2, room: 0.15 });
    tone(t + 0.04, { f: 330, to: 110, type: 'sine', d: 0.26, v: 0.09, room: 0.1 });
  },
  undo: (t) => {
    tone(t, { f: 330, to: 880, type: 'sine', d: 0.12, v: 0.08, room: 0.2 });
    tone(t + 0.13, { f: A5, type: 'sine', d: 0.12, v: 0.07, room: 0.3 });
  },
  /* cards */
  select2: (t) => {
    hiss(t, { bp: 2800, q: 0.8, d: 0.045, v: 0.22, room: 0 });
    tone(t, { f: 1300, to: 1700, type: 'sine', d: 0.035, v: 0.04, room: 0 });
  },
  cardPlay: (t, seat = 0) => {
    const b = 1500 + (seat % 5) * 140;
    hiss(t, { bp: b, q: 0.7, d: 0.065, v: 0.5, room: 0.08 });
    hiss(t, { lp: 420, d: 0.09, v: 0.32, room: 0 });
    tone(t, { f: 130, to: 70, type: 'sine', d: 0.08, v: 0.22, room: 0 });
  },
  deal: (t, n = 5) => {
    for (let k = 0; k < Math.min(n, 10); k++)
      hiss(t + k * 0.068, { bp: 2000 + Math.random() * 900, q: 0.9, d: 0.04, v: 0.22, room: 0.06 });
  },
  sweep: (t) => {
    hiss(t, { a: 0.06, d: 0.26, bp: 600, sweep: 2800, q: 0.6, v: 0.16, room: 0.12 });
  },
  trickWin: (t) => {
    [C6 * 1.5, E6 * 1.5, C6 * 2].forEach((f, k) => bell(t + k * 0.06, f, 0.05, 0.35));
    hiss(t, { hp: 6000, d: 0.14, v: 0.04 });
  },
  trickLose: (t) => {
    hiss(t, { a: 0.05, d: 0.24, bp: 1900, sweep: 650, q: 0.7, v: 0.1, room: 0.1 });
  },
  yourTurn: (t) => {
    bell(t, 988, 0.06, 0.45);
    bell(t + 0.13, 1319, 0.06, 0.6);
  },
  bidTick: (t, k = 0) => tone(t, { f: G4 * Math.pow(2, (k * 2) / 12), type: 'triangle', d: 0.09, v: 0.12, room: 0.15 }),
  yoho: (t) =>
    [0, 0.26, 0.52].forEach((o, k) => {
      tone(t + o, { f: k < 2 ? 150 : 185, to: k < 2 ? 75 : 90, type: 'sine', d: 0.28, v: 0.42, room: 0.15 });
      hiss(t + o, { lp: 1500, d: 0.06, v: 0.28, room: 0.1 });
    }),
  /* captures and beasts */
  coins: (t) =>
    [0, 0.07, 0.15].forEach((o, k) => {
      bell(t + o, [2093, 2637, 3136][k], 0.045, 0.25);
      hiss(t + o, { hp: 7000, d: 0.04, v: 0.05, room: 0 });
    }),
  harp: (t) =>
    notes(t, [C5, D5, E5, G5, A5, C6, D5 * 2, E6], { step: 0.035, type: 'sine', d: 0.55, v: 0.07, room: 0.5 }),
  clash: (t) => {
    [C5, 1080, 1620].forEach((f, k) =>
      tone(t, { f, type: 'square', d: 0.28, v: 0.035, room: 0.4, detune: k * 14, lp: 3000 }),
    );
    hiss(t, { hp: 4000, d: 0.3, v: 0.16, room: 0.3 });
  },
  gong: (t) => {
    tone(t, { f: 98, type: 'sine', a: 0.01, d: 2.2, v: 0.3, room: 0.5 });
    tone(t, { f: 147.5, type: 'sine', d: 1.6, v: 0.14, room: 0.5 });
    tone(t, { f: 271, type: 'sine', d: 1.1, v: 0.06, room: 0.5, detune: 9 });
    hiss(t, { lp: 900, d: 0.35, v: 0.12, room: 0.3 });
  },
  kraken: (t) => {
    tone(t, { f: 55, to: 38, type: 'sawtooth', a: 0.15, d: 1.3, v: 0.22, room: 0.3, lp: 220 });
    hiss(t, { a: 0.2, d: 1.2, lp: 260, v: 0.35, room: 0.2 });
    for (let k = 0; k < 9; k++) {
      const f = 260 + Math.random() * 420;
      tone(t + 0.25 + k * 0.09 + Math.random() * 0.05, { f, to: f * 1.8, type: 'sine', d: 0.05, v: 0.06, room: 0.3 });
    }
  },
  whale: (t) => {
    tone(t, { f: 250, to: 430, type: 'sine', a: 0.25, d: 0.95, v: 0.14, room: 0.7 });
    tone(t + 1.05, { f: 430, to: 290, type: 'sine', a: 0.1, d: 0.8, v: 0.1, room: 0.7 });
    hiss(t, { a: 0.4, d: 1.4, lp: 400, v: 0.14, room: 0.2 });
  },
  power: (t) => {
    notes(t, [C5, E5, G5, C6, E6], { step: 0.05, type: 'triangle', d: 0.3, v: 0.08, room: 0.5 });
    hiss(t, { a: 0.15, d: 0.5, bp: 5000, sweep: 9000, q: 0.6, v: 0.05, room: 0.4 });
  },
  /* rounds and finale */
  start: (t) => {
    const m = [
      [D4, 0.14],
      [G4, 0.14],
      [G4, 0.07],
      [A4, 0.07],
      [B4, 0.14],
      [G4, 0.14],
      [B4, 0.07],
      [D5, 0.28],
    ];
    let o = 0;
    m.forEach(([f, d]) => {
      tone(t + o, { f, type: 'square', d: d * 0.9, v: 0.045, room: 0.2, lp: 1600 });
      tone(t + o, { f: f / 2, type: 'triangle', d: d * 0.9, v: 0.07, room: 0.1 });
      o += d + 0.015;
    });
  },
  roundGood: (t) => {
    notes(t, [C5, E5, G5], { step: 0.08, d: 0.14, v: 0.11 });
    bell(t + 0.26, C6, 0.07, 0.6);
  },
  roundBad: (t) => {
    [
      [G4, 370],
      [349, 330],
      [330, 250],
    ].forEach(([f, to], k) =>
      tone(t + k * 0.26, { f, to, type: 'triangle', d: k < 2 ? 0.22 : 0.55, v: 0.11, room: 0.2 }),
    );
  },
  streak: (t, n = 3) =>
    notes(
      t,
      Array.from({ length: Math.min(n, 6) }, (_, k) => C6 * Math.pow(2, (k * 2) / 12)),
      { step: 0.045, type: 'sine', d: 0.2, v: 0.06, room: 0.4 },
    ),
  tick: (t, k = 0) => {
    tone(t, { f: 620 * Math.pow(1.12, k), type: 'sine', d: 0.07, v: 0.12, room: 0.2 });
    hiss(t, { bp: 2600, q: 2, d: 0.02, v: 0.06, room: 0 });
  },
  drum: (t) => {
    let o = 0;
    for (let k = 0; k < 22; k++) {
      hiss(t + o, { bp: 1700, q: 0.6, d: 0.05, v: 0.06 + k * 0.012, room: 0.15 });
      o += 0.1 * Math.pow(0.94, k);
    }
    hiss(t + o + 0.02, { hp: 5000, a: 0.005, d: 0.9, v: 0.18, room: 0.5 });
  },
  fanfare: (t) => {
    const brass = (o: number, f: number, d: number): void =>
      [1, 1.5, 2].forEach((m, k) =>
        tone(t + o, {
          f: f * m,
          type: 'sawtooth',
          a: 0.03,
          d,
          v: 0.05 / (k + 1),
          room: 0.4,
          lp: 600,
          lp2: 3200,
          detune: k ? 6 : 0,
        }),
      );
    brass(0, G4, 0.13);
    brass(0.15, C5, 0.13);
    brass(0.3, E5, 0.13);
    brass(0.45, G5, 0.75);
    [C5, E5, G5].forEach((f) =>
      tone(t + 0.45, { f, type: 'sawtooth', a: 0.05, d: 0.8, v: 0.03, room: 0.5, lp: 800, lp2: 2600 }),
    );
  },
  chime: (t, k = 0) => bell(t, 880 * Math.pow(1.12, k), 0.08, 0.7),
} satisfies Record<string, Recipe>;

/** The sounds of the games that came after Skull King. Its first page has none of them. */
const LATER = {
  /* A key on its ring: two small clinks of iron, higher and drier than coins, and the click of a lock. */
  key: (t) => {
    [0, 0.055].forEach((o, k) => {
      bell(t + o, k ? 4186 : 3520, 0.032, 0.12);
      tone(t + o, { f: k ? 2310 : 1865, type: 'triangle', d: 0.05, v: 0.035, room: 0.1 });
    });
    hiss(t + 0.13, { bp: 2100, q: 3, d: 0.022, v: 0.16, room: 0.05 });
    tone(t + 0.13, { f: 310, to: 210, type: 'square', d: 0.03, v: 0.04, room: 0, lp: 1400 });
  },
} satisfies Record<string, Recipe>;

/** Every sound the table can play. */
export type SoundName = keyof typeof RECIPES | keyof typeof LATER;
const LIB: Record<SoundName, Recipe> = { ...RECIPES, ...LATER };

/* --- recorded takes --- */
/** How a sound's takes are played: level, room send, and how far the speed (and with it the pitch) drifts either way. */
interface TakeMix {
  v: number;
  room: number;
  drift: number;
}
/* Every take is stored at the same loudness (web README, "Recorded sounds"). `v` puts it where the
   sound's recipe sat in the mix: the card recipe renders about that loud, the tap a third of it. */
const TAKES = {
  tap: { v: 0.32, room: 0.05, drift: 0.04 },
  cardPlay: { v: 1, room: 0.08, drift: 0.06 },
} satisfies Partial<Record<SoundName, TakeMix>>;
/** The sounds that can be given recorded takes. */
export type SampledSound = keyof typeof TAKES;
const TAKE_MIX: Partial<Record<SoundName, TakeMix>> = TAKES;

/** Play one of the sound's takes: never the one it played last, each time a little faster or slower. False if it has none. */
function take(r: Rig, t: number, name: SoundName): boolean {
  const ready = takes[name],
    mix = TAKE_MIX[name];
  if (!ready?.length || !mix) return false;
  const n = ready.length,
    prev = lastTake[name];
  const k =
    prev == null || n < 2 ? Math.floor(Math.random() * n) : (prev + 1 + Math.floor(Math.random() * (n - 1))) % n;
  lastTake[name] = k;
  const s = r.ctx.createBufferSource(),
    g = r.ctx.createGain();
  s.buffer = ready[k];
  s.playbackRate.value = 1 + (Math.random() * 2 - 1) * mix.drift;
  g.gain.value = mix.v;
  s.connect(g);
  g.connect(bus || r.master);
  send(r, g, mix.room);
  s.start(t);
  return true;
}

/* --- sea ambience: brown noise through a low filter, swelling like waves --- */
/* Mix: three tiers, measured from rendered peaks. Interface ~0.06, game events ~0.12-0.2, highlights ~0.25. */
const MIX: Partial<Record<SoundName, number>> = {
  tap: 2.4,
  back: 2.6,
  select: 2.6,
  stepUp: 2.6,
  stepDown: 2.6,
  sheetUp: 2.8,
  sheetDown: 2.8,
  swipeOpen: 3,
  select2: 1.7,
  tick: 2,
  bidTick: 1.7,
  chime: 1.8,
  trickLose: 1.4,
  sweep: 1.4,
  yoho: 0.55,
  gong: 0.7,
  harp: 0.85,
  fanfare: 3,
  whale: 1.2,
};
function ambience(on: boolean): void {
  const r = boot();
  if (!r) return;
  if (on && !amb) {
    const s = r.ctx.createBufferSource();
    s.buffer = r.noiseBuf;
    s.loop = true;
    const lp = r.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 420;
    const g = r.ctx.createGain();
    g.gain.value = 0;
    const swell = r.ctx.createOscillator(),
      depth = r.ctx.createGain();
    swell.frequency.value = 0.11;
    depth.gain.value = 0.05;
    swell.connect(depth).connect(g.gain);
    s.connect(lp).connect(g).connect(r.master);
    s.start();
    swell.start();
    g.gain.setTargetAtTime(0.07, r.ctx.currentTime, 1.2);
    amb = { s, swell, g };
  } else if (!on && amb) {
    const a = amb;
    amb = null;
    a.g.gain.setTargetAtTime(0, r.ctx.currentTime, 0.4);
    setTimeout(() => {
      try {
        a.s.stop();
        a.swell.stop();
      } catch {
        // Already stopped.
      }
    }, 1600);
  }
}

/* --- menu music: recorded tunes, one at a time, round and round for as long as the page asks for it --- */
/* The tunes are stored at -16 LUFS. At 0.3 they play about as loud as a button tap, under the game's sounds. */
const MUSIC_V = 0.3;

/** The tune to start next. The first is drawn at random; after that they take turns. */
function upNext(): Tune | null {
  if (!tunes.length) return null;
  if (turn < 0) turn = Math.floor(Math.random() * tunes.length);
  return tunes[turn] ?? null;
}

/** Leave out a tune that cannot be read. The turn stays with the tune it was on, or passes to the one after. */
function leaveOut(one: Tune): void {
  const at = tunes.indexOf(one);
  if (at < 0) return;
  tunes.splice(at, 1);
  if (turn > at) turn--;
  if (turn >= tunes.length) turn = 0;
}

/**
 * Decode a tune. Decoded it takes some 30 MB, so the mixer keeps one: the tune that plays next.
 * The one that is playing holds its own buffer until it stops. Decoding the next one while this
 * one plays means coming back to the menu can start it in the tap, not a moment later. A start
 * outside the tap is thrown away on a phone.
 */
function decodeTune(next: Tune): void {
  const ctx = decoder();
  if (!ctx || decoding === next) return;
  decoding = next;
  const done = (buffer: AudioBuffer | null): void => {
    if (decoding === next) decoding = null;
    // Not audio this browser can read: the tune is left out. If it was the only one, the menu stays quiet.
    if (buffer) tune = { of: next, buffer };
    else leaveOut(next);
    syncMusic();
  };
  try {
    // Decoding empties the buffer it is given, and the tune will be decoded again when its turn comes round.
    void ctx.decodeAudioData(next.file.slice(0)).then(done, () => done(null));
  } catch {
    // The same, for a browser whose decodeAudioData does not return a promise.
    done(null);
  }
}

/**
 * A real browser may play as soon as the home screen is up. The test stand-in
 * and the parity recorder are not native, and stay quiet until a tap so their
 * traces keep the old shape.
 */
function browserMayPlayNow(): boolean {
  try {
    return Function.prototype.toString.call(AudioContext).includes('[native code]');
  } catch {
    return false;
  }
}

/** One silent sample, in the gesture, so a suspended context is allowed to play afterwards. */
function poke(ctx: AudioContext): void {
  try {
    const buf = ctx.createBuffer(1, 1, ctx.sampleRate);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(ctx.destination);
    src.start(0);
  } catch {
    // resume() is still called by the tap.
  }
}

/** Decode the tune after the one that is up next, so the next visit starts inside the tap. */
function prefetch(): void {
  const next = upNext();
  if (next && tune?.of !== next) decodeTune(next);
}

/**
 * Ask a suspended context to run, in this call. The silent sample is what lets a tune started
 * beside it keep playing once the context does run.
 */
function wake(r: Rig | null): void {
  if (!r || r.ctx.state === 'running' || waking) return;
  waking = true;
  poke(r.ctx);
  const ctx = r.ctx;
  void ctx.resume().then(
    () => {
      waking = false;
      // Only try again once the browser has actually allowed sound.
      if (ctx.state === 'running') syncMusic();
    },
    () => {
      waking = false;
    },
  );
}

/** Fade the tune that is playing and drop it. */
function fadeMusic(r: Rig): void {
  if (!mus) return;
  const m = mus,
    t = r.ctx.currentTime;
  mus = null;
  m.g.gain.setTargetAtTime(0, t, 0.15);
  m.s.stop(t + 1);
}

/** Start the tune that is up next. It is already decoded. Then decode the one after it. */
function startMusic(r: Rig): void {
  const next = upNext();
  if (!next || !tune || tune.of !== next) return;
  const s = r.ctx.createBufferSource(),
    g = r.ctx.createGain(),
    loop = next.loop,
    t = r.ctx.currentTime;
  s.buffer = tune.buffer;
  // Any stretch of the file that is `repeats` long joins up with itself (web README, "Menu
  // music"). This one begins half-way into the lead-in, clear of the silence a decoder may leave
  // at the front of an MP3.
  s.loop = true;
  s.loopStart = loop.starts / 2;
  s.loopEnd = loop.starts / 2 + loop.repeats;
  // Audible immediately. A ramp from silence is lost when the clock is not
  // running yet, and the tune then stays at zero.
  g.gain.value = MUSIC_V;
  s.connect(g).connect(r.master);
  // Record it before start(), so a state change inside start() does not
  // begin a second copy.
  mus = { s, g };
  const n = tunes.length;
  if (n) turn = (turn + 1) % n;
  try {
    s.start(t, loop.starts);
  } catch {
    mus = null;
    if (n) turn = (turn - 1 + n) % n;
    return;
  }
  g.gain.setTargetAtTime(MUSIC_V, t, 0.4);
  prefetch();
}

/**
 * Whether the page is one of Skull King's. The tunes and the sea belong to that game: this holds them
 * back everywhere else, whatever asks for them there (a tap, the settings, a window that comes back).
 */
let atTavern = true;
const seaOn = (): boolean => atTavern && !prefs.muted && prefs.ambience;

/** Start or stop the music, so that a tune plays exactly while it is wanted and sound is on. */
function syncMusic(): void {
  const on = musicWanted && atTavern && !prefs.muted;
  // Start as soon as the tune is wanted. A browser that blocks autoplay leaves
  // the context suspended; the next tap begins the tune inside that gesture.
  if (on && !rig && browserMayPlayNow()) boot();
  const r = rig;
  if (on) wake(r);
  if (!on) {
    if (r) fadeMusic(r);
    return;
  }
  if (mus) return;
  const next = upNext();
  if (!next) return;
  if (!r) {
    if (tune?.of !== next) decodeTune(next);
    return;
  }
  if (tune?.of !== next) {
    decodeTune(next);
    // The one we want is not decoded yet. Play the one we have, in this call, so the menu is
    // not silent. The turn stays with it; the one still decoding plays the next time.
    if (!tune) return;
    const at = tunes.indexOf(tune.of);
    if (at < 0) return;
    turn = at;
  }
  startMusic(r);
}

type DealerCue = 'shuffle' | 'reveal';
const dealerClips: Partial<Record<DealerCue, Promise<AudioBuffer | null>>> = {};
export const Sound = {
  prepareDealer(cue: DealerCue, file: ArrayBuffer): void {
    const ctx = decoder();
    if (ctx) dealerClips[cue] = ctx.decodeAudioData(file).catch(() => null);
  },
  /** One cancellable cue on the effects bus. Never start a delayed cue after a skip or navigation. */
  dealer(cue: DealerCue, signal: AbortSignal): void {
    const clip = dealerClips[cue];
    if (!clip || prefs.muted || signal.aborted) return;
    const r = boot();
    if (!r) return;
    const requested = performance.now();
    void clip
      .then((buffer) => {
        if (
          !buffer ||
          prefs.muted ||
          signal.aborted ||
          r.ctx.state !== 'running' ||
          performance.now() - requested > 180
        )
          return;
        const source = r.ctx.createBufferSource(),
          gain = r.ctx.createGain();
        source.buffer = buffer;
        gain.gain.value = cue === 'shuffle' ? 0.33 : 0.95;
        source.connect(gain).connect(r.master);
        source.start();
        signal.addEventListener('abort', () => source.stop(), { once: true });
      })
      .catch(() => {
        /* Sound is optional on devices that block playback. */
      });
  },
  /** Point the mixer at the settings to read. They are read on every call, so later changes apply at once. */
  use(settings: SoundPrefs): void {
    prefs = settings;
  },
  /** Play a named sound. Repeats of the same sound within 30ms are merged. */
  play(name: SoundName, arg?: number): void {
    if (prefs.muted) return;
    const r = boot();
    if (!r) return;
    if (r.ctx.state === 'suspended') void r.ctx.resume().then(() => syncMusic());
    const now = performance.now();
    const prev = last[name];
    if (prev && now - prev < 30) return;
    last[name] = now;
    bus = r.ctx.createGain();
    bus.gain.value = MIX[name] || 1;
    bus.connect(r.master);
    try {
      const t = r.ctx.currentTime + 0.01;
      if (!take(r, t, name)) LIB[name](t, arg);
    } catch {
      // A sound that cannot be built is skipped; the game goes on.
    }
    bus = null;
  },
  /** Short vibration on phones that support it. */
  buzz(ms = 10): void {
    if (prefs.haptics !== false && !prefs.muted)
      try {
        if (typeof navigator.vibrate === 'function') navigator.vibrate(ms);
      } catch {
        // Vibration is a nicety.
      }
  },
  setLevel(): void {
    if (rig) rig.master.gain.setTargetAtTime(level(), rig.ctx.currentTime, 0.05);
    ambience(seaOn());
    syncMusic();
  },
  ambience,
  /**
   * Say whether the page is one of Skull King's. Its music and its sea stop when the player leaves the
   * game, and go on when they are back. Asking again for what already is changes nothing.
   */
  tavern(here: boolean): void {
    atTavern = here;
    // A graph that is not there yet has nothing to stop, and starting it is the next tap's.
    if (rig && seaOn() !== (amb !== null)) ambience(seaOn());
    syncMusic();
  },
  /** Stop the ambience and the music without waking the audio graph: for when the table leaves the page. */
  hush(): void {
    if (rig && amb) ambience(false);
    musicWanted = false;
    syncMusic();
  },
  /**
   * Audio may only start after a user gesture. Call this on every tap.
   * The tune is started in this call, not after `resume()` resolves: a source
   * begun in that promise is outside the gesture, and phones throw it away.
   * True when the graph is running, or this browser has no Web Audio.
   */
  unlock(): boolean {
    const r = boot();
    if (!r) return true;
    // A source left from a suspended context does not play. Begin again, in this tap.
    if (r.ctx.state !== 'running' && mus) {
      const dropped = mus;
      mus = null;
      try {
        dropped.s.stop();
      } catch {
        // Already stopped.
      }
      const n = tunes.length;
      if (n) turn = (turn - 1 + n) % n;
    }
    if (r.ctx.state !== 'running') poke(r.ctx);
    // No await before resume: it has to be called in the gesture itself.
    void r.ctx.resume().then(() => {
      if (seaOn()) ambience(true);
      syncMusic();
    });
    if (seaOn() && r.ctx.state === 'running') ambience(true);
    syncMusic();
    return r.ctx.state === 'running';
  },
  /**
   * Give a sound recorded takes to play in place of its recipe: encoded audio files, as fetched.
   * Until one is decoded the recipe plays.
   */
  samples(name: SampledSound, files: ArrayBuffer[]): void {
    waiting[name] = files;
    const ctx = decoder();
    if (ctx) decode(ctx, name);
  },
  /**
   * Give the mixer the menu tunes. The first one to play is drawn at random; every time the music
   * starts again it is the next one's turn. Each is decoded when it is about to play.
   */
  tunes(list: readonly Tune[]): void {
    tunes = [...list];
    turn = -1;
    syncMusic();
  },
  /**
   * Say whether the menu music is wanted. It plays once the tunes are in, and
   * not while sound is off. A browser that blocks autoplay holds it until the
   * next tap. Asking again for what already is changes nothing.
   */
  music(on: boolean): void {
    musicWanted = on;
    syncMusic();
  },
  /** The sounds Skull King's first page has too: what the two are compared by. */
  names: (): SoundName[] => Object.keys(RECIPES) as SoundName[],
  /**
   * A real browser withholds sound until a gesture. The test stand-in does not,
   * so the welcome that supplies that gesture stays off there.
   */
  asksToStart(): boolean {
    return browserMayPlayNow();
  },
};
