import assert from 'node:assert/strict';
import { test } from 'node:test';

import { MAX_CRACKS, RAID_QUEUE_MAX, VIEWER_COOLDOWN_SECONDS, createGame, startRound, update, type Game } from '../game.ts';
import { MAX_USERNAME, REPEAT_SECONDS, RaidHost, cleanUsername, handleLaunch, parseLaunch, type LaunchMessage } from './raids.ts';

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
  assert.equal(cleanUsername('  nova\u202e\u0007 '), 'nova');
  assert.equal(cleanUsername('\ufeffno\u061cva\u200b\u2066'), 'nova', 'BOM, Arabic letter mark, zero-width and isolates');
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
  game.raiders.set('nova', { launched: 3, cracks: MAX_CRACKS });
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

test('nothing is announced at once on the title card', () => {
  const game = createGame();
  const { sent, raidHost } = host(game);
  raidHost.afterUpdate();
  raidHost.afterUpdate();
  assert.equal(sent.length, 0);
});

test('a viewer named __proto__ (or constructor) waits out the cooldown like anyone else', () => {
  for (const name of ['__proto__', 'constructor', 'hasOwnProperty']) {
    const game = playing();
    const replies = Array.from({ length: 10 }, (_, i) => handleLaunch(game, msg(name, i % 12, i), true).result);
    assert.deepEqual(replies, ['queued', ...Array(9).fill('cooldown')], name);
    assert.equal(game.raidQueue.length, 1, `${name} can't fill the queue`);
    assert.equal(handleLaunch(game, msg('nova', 0, 99), true).result, 'queued', 'others still get in');
  }
  assert.equal(({} as Record<string, unknown>).launched, undefined, 'nothing was written to Object.prototype');
});

test('the cooldown follows the viewer id, so a rename mid-round does not reset it', () => {
  const game = playing();
  handleLaunch(game, { requestId: 'r1', viewerId: 'v1', username: 'nova', slot: 0 }, true);
  const renamed = handleLaunch(game, { requestId: 'r2', viewerId: 'v1', username: 'nova2', slot: 1 }, true);
  assert.equal(renamed.result, 'cooldown');
  assert.equal(renamed.retry_in, VIEWER_COOLDOWN_SECONDS);
});

test('after a (re)join the host resends the raids switch and the running round', () => {
  const game = createGame(() => 0.5);
  const { sent, raidHost } = host(game);
  startRound(game);
  raidHost.afterUpdate(); // Round 1 starts while not connected: this message was dropped.
  sent.length = 0;
  game.elapsed = 30;
  raidHost.resync(false);
  assert.deepEqual(sent, [
    { event: 'raids', payload: { enabled: false } },
    { event: 'round', payload: { state: 'started', round: 1, ends_in: 90 } },
  ]);

  const idle = host(createGame());
  idle.raidHost.resync(true);
  assert.deepEqual(idle.sent, [
    { event: 'raids', payload: { enabled: true } },
    { event: 'round', payload: { state: 'waiting' } },
  ], 'no round yet');
});

test('the round is repeated for viewers who arrive later, and only every REPEAT_SECONDS', () => {
  const REPEAT = REPEAT_SECONDS * 1000;
  const game = createGame(() => 0.5);
  const { sent, raidHost } = host(game);
  const rounds = () => sent.splice(0).map((m) => [m.payload.state, m.payload.round, m.payload.ends_in]);
  const run = (from: number, to: number) => {
    for (let now = from; now < to; now += 100) raidHost.afterUpdate(now);
  };

  run(0, REPEAT);
  assert.deepEqual(rounds(), []);
  raidHost.afterUpdate(REPEAT);
  assert.deepEqual(rounds(), [['waiting', undefined, undefined]], 'on the title card');

  startRound(game);
  game.elapsed = 0;
  raidHost.afterUpdate(REPEAT + 5_000);
  assert.deepEqual(rounds(), [['started', 1, 120]]);
  game.elapsed = 10;
  run(REPEAT + 5_100, 2 * REPEAT + 5_000);
  assert.deepEqual(rounds(), [], 'counted from the last message');
  raidHost.afterUpdate(2 * REPEAT + 5_000);
  assert.deepEqual(rounds(), [['started', 1, 110]], 'with the time left now');

  game.cracks = MAX_CRACKS;
  update(game, [], 1 / 60);
  const over = 2 * REPEAT + 6_000;
  raidHost.afterUpdate(over);
  assert.deepEqual(rounds(), [['ended', 1, undefined]]);
  run(over + 100, over + REPEAT);
  assert.deepEqual(rounds(), []);
  raidHost.afterUpdate(over + REPEAT);
  assert.deepEqual(rounds(), [['waiting', 1, undefined]], 'the results are sent only once');
});

test('the raids switch is broadcast', () => {
  const { sent, raidHost } = host(createGame());
  raidHost.raidsChanged(false);
  assert.deepEqual(sent, [{ event: 'raids', payload: { enabled: false } }]);
});
