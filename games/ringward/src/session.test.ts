import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createGame, startRound, type Game } from './game.ts';
import { RESULT_LOCKOUT_MS, canRestart, clearRoundResult, createSession, recordRound } from './session.ts';

function finished(score: number): Game {
  const game = createGame(() => 0.5);
  startRound(game);
  game.score = score;
  game.phase = 'lost';
  return game;
}

test('a session starts with no best score', () => {
  assert.deepEqual(createSession(), { best: 0, newBest: false });
});

test('the best score keeps the highest finished round and flags a new best', () => {
  const session = createSession();
  recordRound(session, finished(120), true);
  assert.equal(session.best, 120);
  assert.equal(session.newBest, true);

  recordRound(session, finished(80), true);
  assert.equal(session.best, 120);
  assert.equal(session.newBest, false);

  recordRound(session, finished(300), true);
  assert.equal(session.best, 300);
  assert.equal(session.newBest, true);
});

test('tying the best score is not a new best', () => {
  const session = createSession();
  recordRound(session, finished(150), true);
  recordRound(session, finished(150), true);
  assert.equal(session.best, 150);
  assert.equal(session.newBest, false);
});

test('a scoreless round is not a new best', () => {
  const session = createSession();
  recordRound(session, finished(0), true);
  assert.equal(session.best, 0);
  assert.equal(session.newBest, false);
});

test('autopilot rounds never set the best score', () => {
  const session = createSession();
  recordRound(session, finished(900), false);
  assert.equal(session.best, 0);
  assert.equal(session.newBest, false);
});

test('starting a round clears the new-best flag but keeps the best', () => {
  const session = createSession();
  recordRound(session, finished(200), true);
  clearRoundResult(session);
  assert.deepEqual(session, { best: 200, newBest: false });
});

test('Space, Enter and click start from the title card at once', () => {
  assert.equal(canRestart('ready', 0, false), true);
});

test('Space, Enter and click do nothing mid-round', () => {
  assert.equal(canRestart('playing', 10_000, false), false);
});

test('Space, Enter and click wait out the result lockout', () => {
  for (const phase of ['won', 'lost'] as const) {
    assert.equal(canRestart(phase, RESULT_LOCKOUT_MS - 1, false), false);
    assert.equal(canRestart(phase, RESULT_LOCKOUT_MS, false), true);
  }
});

test('R restarts instantly from any phase, with no lockout', () => {
  for (const phase of ['ready', 'playing', 'won', 'lost'] as const) {
    assert.equal(canRestart(phase, 0, true), true);
  }
});
