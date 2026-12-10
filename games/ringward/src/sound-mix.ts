/**
 * Ringward's sound, the parts that don't need Web Audio: which cues a frame should play, the
 * mixing levels and headroom, the volume steps and the music pattern. Plain data and functions,
 * so `node --test` covers them; `sound.ts` turns them into Web Audio nodes in the browser.
 *
 * Every sound is synthesised in code (oscillators, a noise buffer, envelopes): there are no
 * audio files, so nothing to license or credit.
 */
import { isOverdrive, type Game, type Shard } from './game.ts';

/** One sound effect. `warning` is the cannon's "pomf" as the red ring flashes on the rim. */
export type Cue = 'warning' | 'block' | 'perfect' | 'crack' | 'start' | 'win' | 'lose' | 'frenzy';

export const CUES: readonly Cue[] = ['warning', 'block', 'perfect', 'crack', 'start', 'win', 'lose', 'frenzy'];

/**
 * Peak gain of each cue at full volume, before the master gain. `sound.ts` builds each cue from
 * partials whose weights add up to at most 1, so a cue never peaks above its level.
 */
export const CUE_LEVELS: Readonly<Record<Cue, number>> = {
  warning: 0.22,
  block: 0.26,
  perfect: 0.3,
  crack: 0.42,
  start: 0.28,
  win: 0.34,
  lose: 0.34,
  frenzy: 0.28,
};

/** Seconds before the same cue can play again, so a burst of hits doesn't stack into one roar. */
export const CUE_MIN_GAP: Readonly<Record<Cue, number>> = {
  warning: 0.08,
  block: 0.05,
  perfect: 0.05,
  crack: 0.1,
  start: 0.3,
  win: 1,
  lose: 1,
  frenzy: 1,
};

export type MusicVoice = 'bass' | 'stab' | 'lead' | 'tick';

/** Peak gain of each music voice per note, before the master gain. A stab is a three-note chord. */
export const MUSIC_LEVELS: Readonly<Record<MusicVoice, number>> = {
  bass: 0.12,
  stab: 0.04,
  lead: 0.06,
  tick: 0.03,
};

/** The loudest the music bed can be at one instant: one note of every voice, three for a stab. */
export const MUSIC_PEAK = MUSIC_LEVELS.bass + 3 * MUSIC_LEVELS.stab + MUSIC_LEVELS.lead + MUSIC_LEVELS.tick;

/**
 * Master gain at 100% volume. Chosen so that every cue at once plus the loudest music still
 * peaks under 0 dBFS before the limiter (see the test), and the limiter catches stacks of the
 * same cue. Around -10 dBFS for a single hit sits well under a streamer's voice in OBS.
 */
export const MASTER_HEADROOM = 0.32;

/** The limiter (a DynamicsCompressorNode) in front of the speakers. */
export const LIMITER = {
  threshold: -12,
  knee: 0,
  ratio: 20,
  attack: 0.002,
  release: 0.2,
} as const;

/**
 * Web Audio's compressor adds its own make-up gain: (1 / gain at 0 dB) ^ 0.6, from the
 * specification. A gain node after it takes that back off, so quiet sounds pass at the level
 * set here and loud ones are only ever turned down.
 */
export function limiterMakeupGain(threshold = LIMITER.threshold, ratio = LIMITER.ratio): number {
  const gainAtZeroDb = threshold + (0 - threshold) / ratio;
  return Math.pow(10, (-gainAtZeroDb * 0.6) / 20);
}

export const VOLUME_STEP = 0.1;
export const DEFAULT_VOLUME = 0.8;
/** How long the volume or mute note stays on screen after a change, in ms, and its fade. */
export const NOTE_MS = 1500;
export const NOTE_FADE_MS = 400;

/** One press of - (down, -1) or = (up, +1), in 10% steps between 0 and 100%. */
export function stepVolume(volume: number, direction: number): number {
  const steps = Math.round(volume / VOLUME_STEP) + Math.sign(direction);
  return Math.max(0, Math.min(1, steps * VOLUME_STEP));
}

/** The master gain for a volume (0–1). Squared, so the steps sound even to the ear. */
export function masterGain(volume: number, muted: boolean): number {
  if (muted) return 0;
  const v = Math.max(0, Math.min(1, volume));
  return MASTER_HEADROOM * v * v;
}

export function volumeLabel(volume: number, muted: boolean): string {
  return muted ? 'SOUND OFF (M)' : `VOLUME ${Math.round(volume * 100)}%`;
}

/** Opacity of the on-screen note `ageMs` after the last change: solid, then a short fade. */
export function noteAlpha(ageMs: number): number {
  if (ageMs < 0 || ageMs >= NOTE_MS) return 0;
  return Math.min(1, (NOTE_MS - ageMs) / NOTE_FADE_MS);
}

/** What the last frame looked like, to spot what changed. Create one per game. */
export interface CueTracker {
  phase: Game['phase'];
  elapsed: number;
  overdrive: boolean;
  /** Shards whose warning has already played. */
  heard: WeakSet<Shard>;
  /** When each cue last played, in seconds. */
  lastAt: Record<Cue, number>;
  /** Reused output, so a frame allocates nothing. */
  out: Cue[];
}

export function createCueTracker(): CueTracker {
  const lastAt = {} as Record<Cue, number>;
  for (const cue of CUES) lastAt[cue] = -Infinity;
  return { phase: 'ready', elapsed: 0, overdrive: false, heard: new WeakSet(), lastAt, out: [] };
}

function emit(t: CueTracker, cue: Cue, now: number): void {
  if (now - t.lastAt[cue] < CUE_MIN_GAP[cue]) return;
  t.lastAt[cue] = now;
  t.out.push(cue);
}

/**
 * The cues to play for this frame, given the game after `update()` and the time in seconds.
 * Events are new on the frame their `age` is 0; a round starts when the phase becomes
 * 'playing' or the clock goes back (R mid-round); FRENZY! when overdrive switches on.
 * The returned array is reused on the next call.
 */
export function frameCues(t: CueTracker, game: Game, now: number): readonly Cue[] {
  t.out.length = 0;
  const playing = game.phase === 'playing';
  const started = playing && (t.phase !== 'playing' || game.elapsed < t.elapsed);
  if (started) emit(t, 'start', now);
  if (t.phase === 'playing' && game.phase === 'won') emit(t, 'win', now);
  if (t.phase === 'playing' && game.phase === 'lost') emit(t, 'lose', now);
  const overdrive = isOverdrive(game);
  if (overdrive && !t.overdrive && !started) emit(t, 'frenzy', now);

  for (const e of game.events) {
    if (e.age === 0) emit(t, e.kind, now);
  }
  for (const s of game.shards) {
    if (s.state === 'warning' && !t.heard.has(s)) {
      t.heard.add(s);
      emit(t, 'warning', now);
    }
  }

  t.phase = game.phase;
  t.elapsed = game.elapsed;
  t.overdrive = overdrive;
  return t.out;
}

// --- Music: a ragtime oom-pah bed for the old-film look. ---

export interface MusicNote {
  voice: MusicVoice;
  /** Frequency in Hz (0 for the tick, which is noise). */
  freq: number;
  /** Length in steps (eighth notes). */
  steps: number;
}

/** Tempo in beats per minute; FRENZY! speeds the band up. One step is an eighth note. */
export const MUSIC_BPM = { normal: 116, frenzy: 152 } as const;
export const MUSIC_LOOP_STEPS = 32;

export function stepSeconds(frenzy: boolean): number {
  return 60 / (frenzy ? MUSIC_BPM.frenzy : MUSIC_BPM.normal) / 2;
}

export function midiToHz(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

/** Four bars, one chord each: C, A7, D7, G7 (the ragtime turnaround). */
const BARS = [
  { root: 48, fifth: 55, stab: [64, 67, 72], lead: [72, 0, 76, 79, 0, 76, 74, 72] },
  { root: 45, fifth: 52, stab: [61, 64, 67], lead: [73, 0, 76, 81, 0, 79, 76, 73] },
  { root: 50, fifth: 57, stab: [66, 69, 72], lead: [74, 0, 78, 81, 0, 78, 74, 72] },
  { root: 43, fifth: 50, stab: [65, 67, 71], lead: [71, 0, 74, 77, 79, 77, 74, 71] },
];

function buildPattern(frenzy: boolean): MusicNote[][] {
  const steps: MusicNote[][] = [];
  for (let i = 0; i < MUSIC_LOOP_STEPS; i++) {
    const bar = BARS[Math.floor(i / 8)];
    const pos = i % 8;
    const notes: MusicNote[] = [];
    // Oom (bass on beats 1 and 3), pah (a chord stab on beats 2 and 4).
    if (pos === 0) notes.push({ voice: 'bass', freq: midiToHz(bar.root), steps: 2 });
    if (pos === 4) notes.push({ voice: 'bass', freq: midiToHz(bar.fifth), steps: 2 });
    if (pos === 2 || pos === 6) {
      for (const m of bar.stab) notes.push({ voice: 'stab', freq: midiToHz(m), steps: 1 });
    }
    if (frenzy) {
      // FRENZY!: a squeaky lead line and a ticking hi-hat on every eighth.
      const lead = bar.lead[pos];
      if (lead) notes.push({ voice: 'lead', freq: midiToHz(lead), steps: 1 });
      notes.push({ voice: 'tick', freq: 0, steps: 1 });
    }
    steps.push(notes);
  }
  return steps;
}

const PATTERNS = { normal: buildPattern(false), frenzy: buildPattern(true) };

/** The notes that start on a step of the loop (wraps around). Shared arrays: don't modify. */
export function musicStep(step: number, frenzy: boolean): readonly MusicNote[] {
  const pattern = frenzy ? PATTERNS.frenzy : PATTERNS.normal;
  return pattern[((step % MUSIC_LOOP_STEPS) + MUSIC_LOOP_STEPS) % MUSIC_LOOP_STEPS];
}
