/**
 * Ringward's sound in the browser: Web Audio voices for each cue, the music bed, mute and volume.
 * Levels, cue choice and the music pattern live in `sound-mix.ts` (unit tested); this file only
 * builds nodes. Everything is synthesised here, so there are no audio files.
 *
 * Chain: cue voices → sfx bus ┐
 *        music voices → music bus (old-radio band-pass) ┘ → master (volume) → limiter → trim → out
 *
 * Browsers start audio only after a click or key press, so the AudioContext is created (or
 * resumed) by `unlock()`, which main.ts calls from its input handlers. `autostart` (the `?sound`
 * URL option) also tries at load: that works where autoplay is allowed, such as an OBS browser
 * source, and otherwise waits for the first click or key like the default.
 *
 * Cost per frame: `update()` walks the events and shards once and schedules music a step ahead;
 * nodes are only created for a sound that actually plays, and stop themselves.
 */
import { isOverdrive, type Game } from './game.ts';
import {
  CUE_LEVELS,
  DEFAULT_VOLUME,
  LIMITER,
  MUSIC_LEVELS,
  createCueTracker,
  frameCues,
  limiterMakeupGain,
  masterGain,
  midiToHz,
  musicStep,
  noteAlpha,
  stepSeconds,
  stepVolume,
  volumeLabel,
  type Cue,
  type MusicNote,
} from './sound-mix.ts';

/** Music is scheduled this far ahead of the clock, so a slow frame doesn't make it stutter. */
const LOOKAHEAD_S = 0.2;

export interface SoundNote {
  text: string;
  alpha: number;
}

export interface Sound {
  /** Call from a click or key press: creates or resumes the AudioContext. */
  unlock(): void;
  toggleMute(nowMs: number): void;
  /** -1 quieter, +1 louder, one 10% step. */
  changeVolume(direction: number, nowMs: number): void;
  /** Once per frame, after the game's update. */
  update(game: Game, nowMs: number): void;
  /** The volume or mute note to show on screen, or null once it has faded. */
  note(nowMs: number): SoundNote | null;
}

type Wave = OscillatorType;

interface Graph {
  ctx: AudioContext;
  master: GainNode;
  sfx: GainNode;
  music: GainNode;
  noise: AudioBuffer;
}

export function createSound(options: { autostart?: boolean } = {}): Sound {
  let graph: Graph | null = null;
  // Mute and volume last for this session only: nothing is saved (decision 002).
  let volume = DEFAULT_VOLUME;
  let muted = false;
  let changedAt = -Infinity;
  const tracker = createCueTracker();
  const shownNote: SoundNote = { text: '', alpha: 0 };
  let musicStepIndex = 0;
  let nextStepAt = 0;
  let musicOn = false;

  function build(): Graph | null {
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    const ctx = new Ctor({ latencyHint: 'interactive' });

    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = LIMITER.threshold;
    limiter.knee.value = LIMITER.knee;
    limiter.ratio.value = LIMITER.ratio;
    limiter.attack.value = LIMITER.attack;
    limiter.release.value = LIMITER.release;
    const trim = ctx.createGain();
    trim.gain.value = 1 / limiterMakeupGain();
    limiter.connect(trim).connect(ctx.destination);

    const master = ctx.createGain();
    master.gain.value = masterGain(volume, muted);
    master.connect(limiter);

    const sfx = ctx.createGain();
    sfx.connect(master);

    // The band plays through an old radio: no deep bass, no sparkle.
    const music = ctx.createGain();
    const lowCut = ctx.createBiquadFilter();
    lowCut.type = 'highpass';
    lowCut.frequency.value = 90;
    const highCut = ctx.createBiquadFilter();
    highCut.type = 'lowpass';
    highCut.frequency.value = 2800;
    music.connect(lowCut).connect(highCut).connect(master);

    const noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

    return { ctx, master, sfx, music, noise };
  }

  function unlock(): void {
    if (!graph) graph = build();
    if (graph && graph.ctx.state === 'suspended') void graph.ctx.resume().catch(() => {});
  }

  function setMaster(): void {
    if (!graph) return;
    // A short glide, so changing the volume never clicks.
    graph.master.gain.setTargetAtTime(masterGain(volume, muted), graph.ctx.currentTime, 0.015);
  }

  // --- Voices. `peak` is a gain; each cue's partials add up to at most its CUE_LEVELS entry. ---

  function tone(
    g: Graph,
    dest: AudioNode,
    wave: Wave,
    from: number,
    to: number,
    at: number,
    dur: number,
    peak: number,
    attack = 0.004,
  ): OscillatorNode {
    const osc = g.ctx.createOscillator();
    const env = g.ctx.createGain();
    osc.type = wave;
    osc.frequency.setValueAtTime(from, at);
    if (to !== from) osc.frequency.exponentialRampToValueAtTime(to, at + dur);
    env.gain.setValueAtTime(0, at);
    env.gain.linearRampToValueAtTime(peak, at + attack);
    env.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    osc.connect(env).connect(dest);
    osc.start(at);
    osc.stop(at + dur + 0.02);
    return osc;
  }

  function noise(
    g: Graph,
    dest: AudioNode,
    filter: BiquadFilterType,
    freq: number,
    at: number,
    dur: number,
    peak: number,
    sweepTo = freq,
  ): void {
    const src = g.ctx.createBufferSource();
    src.buffer = g.noise;
    const bq = g.ctx.createBiquadFilter();
    bq.type = filter;
    bq.frequency.setValueAtTime(freq, at);
    if (sweepTo !== freq) bq.frequency.exponentialRampToValueAtTime(sweepTo, at + dur);
    const env = g.ctx.createGain();
    env.gain.setValueAtTime(0, at);
    env.gain.linearRampToValueAtTime(peak, at + 0.003);
    env.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    src.connect(bq).connect(env).connect(dest);
    src.start(at, Math.random() * 0.5);
    src.stop(at + dur + 0.02);
  }

  /** A struck metal plate: a few inharmonic partials that ring out. */
  function clang(g: Graph, at: number, base: number, level: number, ring: number): void {
    tone(g, g.sfx, 'sine', base, base * 0.98, at, ring, level * 0.4);
    tone(g, g.sfx, 'sine', base * 2.76, base * 2.7, at, ring * 0.7, level * 0.25);
    tone(g, g.sfx, 'sine', base * 5.4, base * 5.3, at, ring * 0.4, level * 0.15);
    noise(g, g.sfx, 'highpass', 3000, at, 0.03, level * 0.2);
  }

  function play(cue: Cue): void {
    if (!graph) return;
    const g = graph;
    const at = g.ctx.currentTime + 0.005;
    const L = CUE_LEVELS[cue];
    switch (cue) {
      case 'warning': // A soft cannon "pomf" from off-screen.
        noise(g, g.sfx, 'lowpass', 500, at, 0.2, L * 0.6, 150);
        tone(g, g.sfx, 'sine', 150, 55, at, 0.18, L * 0.4);
        break;
      case 'block': // Clang off the shield.
        clang(g, at, 520, L, 0.3);
        break;
      case 'perfect': // A brighter clang with a bell on top.
        clang(g, at, 700, L * 0.7, 0.35);
        tone(g, g.sfx, 'sine', 2093, 2093, at + 0.01, 0.5, L * 0.3);
        break;
      case 'crack': // BONK (a falling boing and a thud), then a bubble pops.
        tone(g, g.sfx, 'triangle', 330, 90, at, 0.26, L * 0.5, 0.002);
        noise(g, g.sfx, 'lowpass', 900, at, 0.09, L * 0.3, 200);
        tone(g, g.sfx, 'sine', 500, 1400, at + 0.14, 0.07, L * 0.2, 0.002);
        break;
      case 'start': // "Ta-da!" on a little brass band.
        tone(g, g.sfx, 'triangle', midiToHz(67), midiToHz(67), at, 0.12, L * 0.6);
        tone(g, g.sfx, 'square', midiToHz(67), midiToHz(67), at, 0.1, L * 0.1);
        tone(g, g.sfx, 'triangle', midiToHz(72), midiToHz(72), at + 0.13, 0.4, L * 0.6);
        tone(g, g.sfx, 'square', midiToHz(72), midiToHz(72), at + 0.13, 0.35, L * 0.1);
        break;
      case 'win': // STILL SWIMMING: up the arpeggio and hold.
        [72, 76, 79].forEach((m, i) => tone(g, g.sfx, 'triangle', midiToHz(m), midiToHz(m), at + i * 0.11, 0.1, L * 0.6));
        tone(g, g.sfx, 'triangle', midiToHz(84), midiToHz(84), at + 0.33, 0.7, L * 0.6);
        tone(g, g.sfx, 'sine', midiToHz(76), midiToHz(76), at + 0.33, 0.7, L * 0.3);
        break;
      case 'lose': {
        // DIZZY!: a wobbling slide whistle all the way down.
        const osc = tone(g, g.sfx, 'sine', 1100, 180, at, 0.95, L * 0.7, 0.02);
        const wobble = g.ctx.createOscillator();
        const depth = g.ctx.createGain();
        wobble.frequency.value = 7;
        depth.gain.value = 40;
        wobble.connect(depth).connect(osc.frequency);
        wobble.start(at);
        wobble.stop(at + 1);
        tone(g, g.sfx, 'triangle', 220, 110, at + 0.7, 0.4, L * 0.3);
        break;
      }
      case 'frenzy': // A record scratch, then a steel-drum sting.
        noise(g, g.sfx, 'bandpass', 2500, at, 0.16, L * 0.4, 500);
        [79, 84, 88].forEach((m, i) => {
          const f = midiToHz(m);
          tone(g, g.sfx, 'sine', f, f, at + 0.15 + i * 0.09, 0.3, L * 0.22, 0.002);
          tone(g, g.sfx, 'sine', f * 2, f * 2, at + 0.15 + i * 0.09, 0.12, L * 0.1, 0.002);
        });
        break;
    }
  }

  function playNote(g: Graph, n: MusicNote, at: number, frenzy: boolean): void {
    const len = n.steps * stepSeconds(frenzy);
    switch (n.voice) {
      case 'bass': // Tuba-ish oom.
        tone(g, g.music, 'triangle', n.freq, n.freq, at, len * 0.9, MUSIC_LEVELS.bass, 0.01);
        break;
      case 'stab': // Honky-tonk piano pah.
        tone(g, g.music, 'triangle', n.freq, n.freq, at, len * 0.8, MUSIC_LEVELS.stab, 0.003);
        break;
      case 'lead':
        tone(g, g.music, 'square', n.freq, n.freq, at, len * 0.85, MUSIC_LEVELS.lead, 0.005);
        break;
      case 'tick':
        noise(g, g.music, 'highpass', 6000, at, 0.04, MUSIC_LEVELS.tick);
        break;
    }
  }

  function scheduleMusic(g: Graph, game: Game): void {
    const playing = game.phase === 'playing' && !muted;
    if (!playing) {
      musicOn = false;
      return;
    }
    const now = g.ctx.currentTime;
    if (!musicOn || nextStepAt < now) {
      // (Re)start on the downbeat, a moment from now.
      musicOn = true;
      musicStepIndex = 0;
      nextStepAt = now + 0.05;
    }
    const frenzy = isOverdrive(game);
    while (nextStepAt < now + LOOKAHEAD_S) {
      for (const n of musicStep(musicStepIndex, frenzy)) playNote(g, n, nextStepAt, frenzy);
      nextStepAt += stepSeconds(frenzy);
      musicStepIndex += 1;
    }
  }

  if (options.autostart) unlock();

  return {
    unlock,
    toggleMute(nowMs) {
      muted = !muted;
      changedAt = nowMs;
      setMaster();
    },
    changeVolume(direction, nowMs) {
      volume = stepVolume(volume, direction);
      if (direction > 0) muted = false;
      changedAt = nowMs;
      setMaster();
    },
    update(game, nowMs) {
      // The tracker runs even before audio starts, so a sound that was missed never plays late.
      const cues = frameCues(tracker, game, nowMs / 1000);
      if (!graph || graph.ctx.state !== 'running') return;
      if (!muted) for (const cue of cues) play(cue);
      scheduleMusic(graph, game);
    },
    note(nowMs) {
      const alpha = noteAlpha(nowMs - changedAt);
      if (alpha <= 0) return null;
      shownNote.text = volumeLabel(volume, muted);
      shownNote.alpha = alpha;
      return shownNote;
    },
  };
}
