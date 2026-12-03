import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createGame, startRound, update, type Game, type Shard } from './game.ts';
import {
  CUES,
  CUE_LEVELS,
  CUE_MIN_GAP,
  DEFAULT_VOLUME,
  LIMITER,
  MASTER_HEADROOM,
  MUSIC_LOOP_STEPS,
  MUSIC_PEAK,
  NOTE_MS,
  createCueTracker,
  frameCues,
  limiterMakeupGain,
  masterGain,
  musicStep,
  noteAlpha,
  stepSeconds,
  stepVolume,
  volumeLabel,
} from './sound-mix.ts';

function playing(): Game {
  const game = createGame(() => 0.5);
  startRound(game);
  return game;
}

function shard(state: Shard['state']): Shard {
  return { angle: 0, dist: 1, speed: 1, state, warning: 0.6, by: null };
}

test('every cue at once plus the loudest music stays under 0 dBFS before the limiter', () => {
  const allCues = CUES.reduce((sum, cue) => sum + CUE_LEVELS[cue], 0);
  const peak = (allCues + MUSIC_PEAK) * masterGain(1, false);
  assert.ok(peak <= 1, `peak ${peak.toFixed(3)} would clip`);
  assert.equal(masterGain(1, false), MASTER_HEADROOM);
});

test('the limiter trims its own make-up gain back off, so it only ever turns sound down', () => {
  // Gain at 0 dB in: -12 + 12/20 = -11.4 dB; make-up = 11.4 * 0.6 = 6.84 dB.
  assert.ok(Math.abs(20 * Math.log10(limiterMakeupGain()) - 6.84) < 1e-9);
  assert.ok(limiterMakeupGain() > 1);
  assert.ok(LIMITER.threshold < 0 && LIMITER.ratio >= 10, 'a limiter, not a gentle compressor');
});

test('volume steps by 10% and stays between 0 and 100%', () => {
  assert.equal(stepVolume(0.8, 1), 0.9);
  assert.equal(stepVolume(0.9, 1), 1);
  assert.equal(stepVolume(1, 1), 1);
  assert.equal(stepVolume(0.1, -1), 0);
  assert.equal(stepVolume(0, -1), 0);
  // Ten presses down from the default reach silence without floating-point leftovers.
  let v = DEFAULT_VOLUME;
  for (let i = 0; i < 10; i++) v = stepVolume(v, -1);
  assert.equal(v, 0);
});

test('master gain: muted is silent, louder steps are louder, never above the headroom', () => {
  assert.equal(masterGain(1, true), 0);
  assert.equal(masterGain(0, false), 0);
  let last = -1;
  for (let v = 0; v <= 1.0001; v += 0.1) {
    const g = masterGain(v, false);
    assert.ok(g > last || (v === 0 && g === 0));
    assert.ok(g <= MASTER_HEADROOM);
    last = g;
  }
  assert.equal(masterGain(5, false), MASTER_HEADROOM);
});

test('the on-screen note says the volume or that sound is off, then fades', () => {
  assert.equal(volumeLabel(0.8, false), 'VOLUME 80%');
  assert.equal(volumeLabel(0.8, true), 'SOUND OFF (M)');
  assert.equal(noteAlpha(0), 1);
  assert.ok(noteAlpha(NOTE_MS - 100) > 0 && noteAlpha(NOTE_MS - 100) < 1);
  assert.equal(noteAlpha(NOTE_MS), 0);
  assert.equal(noteAlpha(-1), 0);
});

test('a round start plays once, and R mid-round (the clock going back) plays it again', () => {
  const t = createCueTracker();
  const game = createGame(() => 0.5);
  assert.deepEqual(frameCues(t, game, 0), []);
  startRound(game);
  assert.deepEqual(frameCues(t, game, 1), ['start']);
  game.elapsed = 10;
  assert.deepEqual(frameCues(t, game, 2), []);
  startRound(game);
  assert.deepEqual(frameCues(t, game, 3), ['start']);
});

test('win and lose play on the frame the round ends', () => {
  const t = createCueTracker();
  const game = playing();
  frameCues(t, game, 0);
  game.phase = 'won';
  assert.deepEqual([...frameCues(t, game, 1)], ['win']);
  assert.deepEqual(frameCues(t, game, 2), [], 'only once');

  const t2 = createCueTracker();
  const lost = playing();
  frameCues(t2, lost, 0);
  lost.phase = 'lost';
  lost.events.push({ kind: 'crack', angle: 0, points: 0, age: 0, by: null });
  assert.deepEqual([...frameCues(t2, lost, 1)], ['lose', 'crack']);
});

test('hits play on the frame their event is new (age 0), not again as it ages', () => {
  const t = createCueTracker();
  const game = playing();
  frameCues(t, game, 0);
  game.events.push({ kind: 'block', angle: 0, points: 10, age: 0, by: null });
  game.events.push({ kind: 'perfect', angle: 1, points: 25, age: 0, by: null });
  assert.deepEqual([...frameCues(t, game, 1)], ['block', 'perfect']);
  for (const e of game.events) e.age = 0.016;
  assert.deepEqual(frameCues(t, game, 1.016), []);
});

test('each new cannonball warns once, and a burst of the same cue is rate-limited', () => {
  const t = createCueTracker();
  const game = playing();
  frameCues(t, game, 0);
  const a = shard('warning');
  game.shards.push(a);
  assert.deepEqual([...frameCues(t, game, 1)], ['warning']);
  assert.deepEqual(frameCues(t, game, 1.1), [], 'same ball, no second pomf');
  // A pair spawns two balls on the same frame: one pomf.
  game.shards.push(shard('warning'), shard('warning'));
  assert.deepEqual([...frameCues(t, game, 2)], ['warning']);
  // Already-flying balls never warn.
  game.shards.push(shard('flying'));
  assert.deepEqual(frameCues(t, game, 3), []);
  // Two blocks closer together than the gap: the second is dropped.
  game.events.push({ kind: 'block', angle: 0, points: 10, age: 0, by: null });
  frameCues(t, game, 4);
  game.events[0].age = 0.016;
  game.events.push({ kind: 'block', angle: 0, points: 10, age: 0, by: null });
  assert.deepEqual(frameCues(t, game, 4 + CUE_MIN_GAP.block / 2), []);
});

test('FRENZY! stings once when overdrive starts, and the frame output is reused', () => {
  const t = createCueTracker();
  const game = playing();
  const first = frameCues(t, game, 0);
  game.elapsed = 99.99;
  frameCues(t, game, 1);
  game.elapsed = 100;
  const cues = frameCues(t, game, 2);
  assert.deepEqual([...cues], ['frenzy']);
  assert.equal(cues, first, 'same array every frame: no per-frame allocation');
  assert.deepEqual(frameCues(t, game, 3), []);
});

test('a real autopilot round produces starts, hits and warnings in a sane order', async () => {
  const { autopilotInputs } = await import('./game.ts');
  let seed = 1;
  const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const game = createGame(random);
  const t = createCueTracker();
  startRound(game);
  const counts: Record<string, number> = {};
  let time = 0;
  while (game.phase === 'playing') {
    update(game, autopilotInputs(game), 1 / 60);
    time += 1 / 60;
    for (const cue of frameCues(t, game, time)) counts[cue] = (counts[cue] ?? 0) + 1;
  }
  assert.equal(counts.start, 1);
  assert.ok(counts.warning > 10, `warnings ${counts.warning}`);
  assert.ok((counts.block ?? 0) + (counts.perfect ?? 0) > 5);
  assert.equal((counts.win ?? 0) + (counts.lose ?? 0), 1);
});

test('music: oom on beats 1 and 3, pah on 2 and 4; FRENZY! adds a lead and is faster', () => {
  assert.equal(MUSIC_LOOP_STEPS % 8, 0);
  const voices = (step: number, frenzy: boolean) => musicStep(step, frenzy).map((n) => n.voice);
  assert.deepEqual(voices(0, false), ['bass']);
  assert.deepEqual(voices(1, false), []);
  assert.deepEqual(voices(2, false), ['stab', 'stab', 'stab']);
  assert.deepEqual(voices(4, false), ['bass']);
  assert.ok(voices(0, true).includes('lead') && voices(0, true).includes('tick'));
  assert.equal(musicStep(MUSIC_LOOP_STEPS, false), musicStep(0, false), 'loops');
  assert.equal(musicStep(-1, false), musicStep(MUSIC_LOOP_STEPS - 1, false));
  assert.ok(stepSeconds(true) < stepSeconds(false));
  for (let i = 0; i < MUSIC_LOOP_STEPS; i++) {
    for (const n of musicStep(i, true)) {
      if (n.voice !== 'tick') assert.ok(n.freq > 50 && n.freq < 2000, `step ${i} ${n.voice} ${n.freq}`);
    }
  }
});
