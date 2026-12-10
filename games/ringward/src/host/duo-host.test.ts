import assert from 'node:assert/strict';
import { test } from 'node:test';

import { NO_INPUT, createGame, startRound } from '../game.ts';
import { DuoHost } from './duo-host.ts';
import { PARTNER_SILENT_MS, decodeState, encodeInput, type DuoMessage } from './duo-protocol.ts';

const FRIEND = { id: 'friend', username: 'pixelpilot' };
const LEFT = { targetAngle: null, turn: -1 };

function host() {
  const sent: DuoMessage[] = [];
  const strangers: string[] = [];
  const duo = new DuoHost((m) => sent.push(m), (u) => strangers.push(u));
  return { duo, sent, strangers };
}

test('with the seat closed, shield 2 is left to the local keys', () => {
  const { duo } = host();
  assert.equal(duo.p2Input(0), null);
  assert.equal(duo.seatOpen, false);
  assert.deepEqual(duo.status(0), { kind: 'closed' });
});

test('an open invite takes shield 2 from the keys; it idles until a partner plays', () => {
  const { duo } = host();
  duo.invited = true;
  assert.equal(duo.seatOpen, true);
  assert.deepEqual(duo.p2Input(0), NO_INPUT);
  assert.deepEqual(duo.status(0), { kind: 'invited' });
});

test('the partner\'s input drives shield 2', () => {
  const { duo } = host();
  duo.setPartner(FRIEND);
  assert.equal(duo.invited, false);
  assert.deepEqual(duo.status(0), { kind: 'waiting', partner: FRIEND });
  duo.receive(encodeInput(1, 'friend', LEFT), 100);
  assert.deepEqual(duo.p2Input(150), LEFT);
  assert.deepEqual(duo.status(150), { kind: 'playing', partner: FRIEND });
});

test('input from anyone but the current partner is ignored', () => {
  const { duo } = host();
  duo.setPartner(FRIEND);
  duo.receive(encodeInput(1, 'someone-else', LEFT), 100);
  assert.deepEqual(duo.p2Input(150), NO_INPUT);
  duo.receive({ t: 'i', q: 'x' }, 100);
  duo.receive('nonsense', 100);
  assert.deepEqual(duo.p2Input(150), NO_INPUT);
});

test('a partner who goes quiet for over a second leaves P2 idle, and the round goes on', () => {
  const { duo } = host();
  duo.setPartner(FRIEND);
  duo.receive(encodeInput(1, 'friend', LEFT), 0);
  assert.deepEqual(duo.p2Input(PARTNER_SILENT_MS), LEFT);
  assert.deepEqual(duo.p2Input(PARTNER_SILENT_MS + 1), NO_INPUT);
  assert.equal(duo.status(PARTNER_SILENT_MS + 1).kind, 'silent');
  duo.receive(encodeInput(2, 'friend', LEFT), 5000);
  assert.deepEqual(duo.p2Input(5000), LEFT, 'back when they return');
});

test('an older input arriving late doesn\'t replace a newer one', () => {
  const { duo } = host();
  duo.setPartner(FRIEND);
  duo.receive(encodeInput(5, 'friend', LEFT), 0);
  duo.receive(encodeInput(4, 'friend', { targetAngle: 1, turn: 0 }), 10);
  assert.deepEqual(duo.p2Input(20), LEFT);
});

test('a hello from the partner (a reloaded page) restarts the input numbering', () => {
  const { duo } = host();
  duo.setPartner(FRIEND);
  duo.receive(encodeInput(50, 'friend', LEFT), 0);
  duo.receive({ t: 'h', u: 'friend' }, 10);
  duo.receive(encodeInput(1, 'friend', { targetAngle: 1, turn: 0 }), 20);
  assert.deepEqual(duo.p2Input(30), { targetAngle: 1, turn: 0 });
});

test('a hello from someone new asks the page to look up the session\'s partner', () => {
  const { duo, strangers } = host();
  duo.receive({ t: 'h', u: 'new-friend' }, 0);
  assert.deepEqual(strangers, ['new-friend']);
});

test('removing the partner stops their input', () => {
  const { duo } = host();
  duo.setPartner(FRIEND);
  duo.receive(encodeInput(1, 'friend', LEFT), 0);
  duo.setPartner(null);
  assert.equal(duo.p2Input(10), null);
  duo.receive(encodeInput(2, 'friend', LEFT), 20);
  assert.equal(duo.p2Input(30), null);
});

test('between rounds an unchanged snapshot goes out only twice a second', () => {
  const { duo, sent } = host();
  const game = createGame(Math.random, { duo: true }); // Title card: nothing moves.
  duo.setPartner(FRIEND);
  for (let now = 1000; now < 3000; now += 1000 / 60) duo.afterFrame(game, now, 0, false);
  assert.ok(sent.length >= 4 && sent.length <= 5, `${sent.length} snapshots in two idle seconds`);
  sent.length = 0;
  game.shields[1] += 0.5; // Something changed: it goes out at once.
  assert.equal(duo.afterFrame(game, 3100, 0, false), true);
});

test('snapshots go out at about 20 Hz, only while there is a partner, and echo the last input', () => {
  const { duo, sent } = host();
  const game = createGame(Math.random, { duo: true });
  startRound(game);
  assert.equal(duo.afterFrame(game, 0, 0, false), false, 'no partner, nothing sent');
  duo.setPartner(FRIEND);
  duo.receive(encodeInput(9, 'friend', LEFT), 990);
  for (let now = 1000; now < 2000; now += 1000 / 60) duo.afterFrame(game, now, 120, false);
  assert.ok(sent.length >= 19 && sent.length <= 21, `${sent.length} snapshots in a second`);
  const first = decodeState(sent[0]);
  assert.ok(first);
  assert.equal(first.ack, 9);
  assert.equal(first.ackAgeMs, 10);
  assert.equal(first.best, 120);
});
