'use strict';
/* index.html loads ui.js, which starts the frame loop, before save.js, the engine and session.js.
   A browser can run a frame while it is still fetching those, and that frame must not throw: an
   error there shows the "Something went wrong" toast, which lands on stream (seen through OBS on
   Dec 14, 2026: "SESSION is not defined"). */
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadBiosphere } = require('./load-headless.cjs');

test('a frame that runs before session.js has loaded reports no error', () => {
  const frames = [];
  const { ctx, run } = loadBiosphere({ seed: 'gametime-load-order-test', stopAfter: 'src/ui.js', frames });
  const errors = [];
  ctx.console = { ...console, error: (...a) => errors.push(a.map(String).join(' ')) };
  run('console=globalThis.console');
  assert.equal(run('typeof SESSION'), 'undefined', 'session.js is not loaded yet');
  assert.ok(frames.length > 0, 'ui.js booked a frame');
  // two frames 16 ms apart, at normal speed, so the sim steps and the session would tick
  frames.shift()(run('performance.now()') + 16);
  frames.shift()(run('performance.now()') + 32);
  assert.deepEqual(errors, []);
});

test('once session.js has loaded, a frame ticks the session', () => {
  const frames = [];
  const { run } = loadBiosphere({ seed: 'gametime-load-order-test', frames });
  run('globalThis.__ticks=0;const __t=SESSION.tick;SESSION.tick=function(){__ticks++;return __t.apply(this,arguments)}');
  frames.at(-1)(run('performance.now()') + 16);
  assert.ok(run('__ticks') > 0);
});
