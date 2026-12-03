import assert from 'node:assert/strict';
import { test } from 'node:test';

import { MAX_CRACKS, RAID_QUEUE_MAX, VIEWER_COOLDOWN_SECONDS, createGame, startRound, update, type Game } from '../game.ts';
import { MAX_USERNAME, RaidHost, cleanUsername, handleLaunch, parseLaunch, type LaunchMessage } from './raids.ts';

function playing(): Game {
  const game = createGame(() => 0.5);
  startRound(game);
  game.untilSpawn = 999; // Keep the queue still so tests control it.
  return game;
}

function msg(username: string, slot = 3, n = 1): LaunchMessage {
  return { requestId: `r${n}`, viewerId: `v-${username}`, username, slot };
}

function wire(payload: Record<string, unknown> = {}) {
  return { request_id: 'r1', viewer_id: 'v1', username: 'nova', slot: 3, ...payload };
}

test('a launch is queued with its place in line', () => {
  const game = playing();
  assert.deepEqual(handleLaunch(game, msg('nova'), true), { request_id: 'r1', viewer_id: 'v-nova', result: 'queued', place: 1 });
  assert.equal(handleLaunch(game, msg('orbitcat', 5, 2), true).place, 2);
  assert.deepEqual(game.raidQueue.map((l) => l.by), ['nova', 'orbitcat']);
});

test('raids off refuses every launch without touching the queue', () => {
  const game = playing();
  assert.equal(handleLaunch(game, msg('nova'), false).result, 'raids-off');
  assert.equal(game.raidQueue.length, 0);
});

test('a second launch inside the cooldown says how long to wait', () => {
  const game = playing();
  handleLaunch(game, msg('nova'), true);
  game.elapsed += 1.5;
  const reply = handleLaunch(game, msg('nova', 4, 2), true);
  assert.equal(reply.result, 'cooldown');
  assert.equal(reply.retry_in, VIEWER_COOLDOWN_SECONDS - 1.5);
});

test('the rules still refuse full queues, bad slots and launches between rounds', () => {
  const game = playing();
  for (let i = 0; i < RAID_QUEUE_MAX; i++) handleLaunch(game, msg(`v${i}`, 0, i), true);
  assert.equal(handleLaunch(game, msg('late'), true).result, 'full');
  assert.equal(handleLaunch(playing(), msg('nova', 12), true).result, 'bad-slot');
  assert.equal(handleLaunch(createGame(), msg('nova'), true).result, 'not-playing');
});

test('malformed launch payloads are dropped', () => {
  assert.ok(parseLaunch(wire()));
  for (const bad of [
    null,
    'launch',
    wire({ request_id: undefined }),
    wire({ request_id: 'x'.repeat(65) }),
    wire({ viewer_id: '' }),
    wire({ username: 42 }),
    wire({ username: '   ' }),
    wire({ slot: '3' }),
  ]) {
    assert.equal(parseLaunch(bad), null, JSON.stringify(bad));
  }
});

test('usernames lose control and direction characters and are capped', () => {
  assert.equal(cleanUsername('  nova‮\u0007 '), 'nova');
  assert.equal(cleanUsername('a'.repeat(50)).length, MAX_USERNAME);
  assert.equal(cleanUsername('🐟'.repeat(40)), '🐟'.repeat(MAX_USERNAME), 'caps by character, not code unit');
});

function host(game: Game, raids = true) {
  const sent: { event: string; payload: Record<string, unknown> }[] = [];
  const raidHost = new RaidHost(game, (event, payload) => sent.push({ event, payload }), () => raids);
  return { sent, raidHost };
}

test('every launch message gets a launch_result broadcast; malformed ones get nothing', () => {
  const game = playing();
  const { sent, raidHost } = host(game);
  raidHost.onLaunch(wire());
  raidHost.onLaunch({ junk: true });
  assert.deepEqual(sent, [
    { event: 'launch_result', payload: { request_id: 'r1', viewer_id: 'v1', result: 'queued', place: 1 } },
  ]);
});

test('rounds are announced when they start and end, with the core breaker and top raiders', () => {
  const game = createGame(() => 0.5);
  const { sent, raidHost } = host(game);
  startRound(game);
  game.untilSpawn = 999;
  raidHost.afterUpdate();
  assert.deepEqual(sent.at(-1), { event: 'round', payload: { state: 'started', round: 1, ends_in: 120 } });

  raidHost.onLaunch(wire({ username: 'nova' }));
  game.raiders.nova = { launched: 3, cracks: MAX_CRACKS };
  game.coreBreaker = 'nova';
  game.cracks = MAX_CRACKS;
  update(game, [], 1 / 60);
  raidHost.afterUpdate();
  const ended = sent.at(-1)!;
  assert.equal(ended.event, 'round');
  assert.equal(ended.payload.state, 'ended');
  assert.equal(ended.payload.outcome, 'viewers-won');
  assert.equal(ended.payload.core_breaker, 'nova');
  assert.deepEqual(ended.payload.top_raiders, [{ username: 'nova', launched: 3, cracks: MAX_CRACKS }]);
});

test('a round lost to the game itself is "lost", and the next one counts up', () => {
  const game = createGame(() => 0.5);
  const { sent, raidHost } = host(game);
  startRound(game);
  raidHost.afterUpdate();
  game.cracks = MAX_CRACKS;
  update(game, [], 1 / 60);
  raidHost.afterUpdate();
  assert.equal(sent.at(-1)!.payload.outcome, 'lost');
  startRound(game);
  raidHost.afterUpdate();
  assert.equal(sent.at(-1)!.payload.round, 2);
});

test('R mid-round ends the old round as "restarted" and starts a new one', () => {
  const game = createGame(() => 0.5);
  const { sent, raidHost } = host(game);
  startRound(game);
  raidHost.afterUpdate();
  game.elapsed = 30;
  game.score = 200;
  raidHost.afterUpdate();
  startRound(game); // What R does.
  raidHost.afterUpdate();
  const [ended, started] = sent.slice(-2);
  assert.equal(ended.payload.state, 'ended');
  assert.equal(ended.payload.outcome, 'restarted');
  assert.equal(ended.payload.score, 200);
  assert.equal(ended.payload.core_breaker, null);
  assert.deepEqual(started.payload, { state: 'started', round: 2, ends_in: 120 });
});

test('nothing is announced while idle on the title card', () => {
  const game = createGame();
  const { sent, raidHost } = host(game);
  raidHost.afterUpdate();
  raidHost.afterUpdate();
  assert.equal(sent.length, 0);
});

test('the raids switch is broadcast', () => {
  const { sent, raidHost } = host(createGame());
  raidHost.raidsChanged(false);
  assert.deepEqual(sent, [{ event: 'raids', payload: { enabled: false } }]);
});
