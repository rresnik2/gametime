import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createGame, startRound, update, type Game } from './game.ts';
import {
  FX_SECONDS,
  countdownPulse,
  createFx,
  easeOutBack,
  popScale,
  progress,
  sinceRoundEnd,
  trackFx,
} from './fx.ts';

function playing(): Game {
  const game = createGame(() => 0.5);
  startRound(game);
  return game;
}

test('each hit becomes one burst, however many frames its event lasts', () => {
  const game = playing();
  const fx = createFx();
  game.events.push({ kind: 'perfect', angle: 1, points: 25, age: 0, by: null });
  trackFx(fx, game, 10);
  trackFx(fx, game, 10.016);
  assert.equal(fx.bursts.length, 1);
  assert.deepEqual(fx.bursts[0], { kind: 'perfect', angle: 1, at: 10 });
});

test('an event first seen late starts its burst when it happened', () => {
  const game = playing();
  const fx = createFx();
  game.events.push({ kind: 'crack', angle: 0, points: 0, age: 0.2, by: null });
  trackFx(fx, game, 5);
  assert.equal(fx.bursts[0].at, 4.8);
});

test('bursts are dropped once they are over', () => {
  const game = playing();
  const fx = createFx();
  game.events.push({ kind: 'block', angle: 0, points: 10, age: 0, by: null });
  trackFx(fx, game, 1);
  game.events = [];
  trackFx(fx, game, 1 + FX_SECONDS.bonk + 0.01);
  assert.equal(fx.bursts.length, 0);
});

test('the multiplier pop fires when the multiplier goes up, not when a bonk resets it', () => {
  const game = playing();
  const fx = createFx();
  trackFx(fx, game, 1);
  assert.equal(fx.multAt, -Infinity);
  game.combo = 8; // x2
  trackFx(fx, game, 2);
  assert.equal(fx.multAt, 2);
  game.combo = 0;
  trackFx(fx, game, 3);
  assert.equal(fx.multAt, 2);
});

test('a bonk bursts the rightmost bubble still showing', () => {
  const game = playing();
  const fx = createFx();
  trackFx(fx, game, 0);
  game.cracks = 1;
  trackFx(fx, game, 1);
  assert.deepEqual([fx.bubble, fx.bubbleAt], [2, 1]);
  game.cracks = 2;
  trackFx(fx, game, 2);
  assert.equal(fx.bubble, 1);
});

test('the round-end effect runs from the moment the round ends, then stops', () => {
  const game = playing();
  const fx = createFx();
  trackFx(fx, game, 0);
  assert.equal(sinceRoundEnd(fx, game, 0), -1);
  game.phase = 'won';
  trackFx(fx, game, 50);
  assert.equal(sinceRoundEnd(fx, game, 50), 0);
  assert.equal(sinceRoundEnd(fx, game, 51), 1);
  assert.equal(sinceRoundEnd(fx, game, 50 + FX_SECONDS.roundEnd + 0.1), -1);
});

test('a real round that runs out the clock reaches the won phase and is tracked', () => {
  const game = playing();
  const fx = createFx();
  // Keep the fish safe: no spawns, so the round simply times out.
  game.untilSpawn = Infinity;
  let now = 0;
  while (game.phase === 'playing') {
    update(game, [], 0.5);
    now += 0.5;
    trackFx(fx, game, now);
  }
  assert.equal(game.phase, 'won');
  assert.equal(fx.phaseAt, now);
});

test('the timer only pulses in the last ten seconds, right as each number appears', () => {
  const game = playing();
  game.elapsed = 100;
  assert.equal(countdownPulse(game), 0);
  game.elapsed = 115.05; // 4.95 s left: shows 0:05, just ticked
  assert.ok(countdownPulse(game) > 0.8);
  game.elapsed = 115.6; // 4.4 s left: mid-second
  assert.equal(countdownPulse(game), 0);
});

test('easing and progress helpers stay in range', () => {
  assert.equal(progress(5, 4, 2), 0.5);
  assert.equal(progress(3, 4, 2), -1);
  assert.equal(progress(7, 4, 2), -1);
  assert.ok(Math.abs(easeOutBack(0)) < 1e-9);
  assert.ok(Math.abs(easeOutBack(1) - 1) < 1e-9);
  assert.ok(Math.max(...[0.5, 0.6, 0.7, 0.8].map(easeOutBack)) > 1);
  assert.equal(popScale(0), 0.6);
  assert.equal(popScale(0.15), 1.35);
  assert.equal(popScale(1), 1);
});
