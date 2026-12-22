'use strict';
/* The ruler bridge (tools/ruler-bridge) runs on the player's own computer at http://127.0.0.1:8787.
   The production page is https, where that call is mixed content and always fails, so the page
   only calls the bridge when it is served from this computer or opened with ?bridge. */
const test = require('node:test');
const assert = require('node:assert/strict');
const RULER = require('../src/ruler.js');

const at = (href) => { const u = new URL(href); return { hostname: u.hostname, search: u.search }; };

test('the bridge is used on a page served from this computer', () => {
  for (const href of ['http://localhost:8092/the-biosphere-realm/', 'http://127.0.0.1:8093/', 'http://[::1]:8093/', 'http://biosphere.localhost/']) {
    assert.equal(RULER.bridgeAllowed(at(href)), true, href);
  }
});

test('the bridge is not called from a deployed page unless ?bridge asks for it', () => {
  assert.equal(RULER.bridgeAllowed(at('https://the-biosphere-realm.vercel.app/')), false);
  assert.equal(RULER.bridgeAllowed(at('https://the-biosphere-realm.vercel.app/?session&host')), false);
  assert.equal(RULER.bridgeAllowed(at('https://the-biosphere-realm.vercel.app/?bridges')), false);
  assert.equal(RULER.bridgeAllowed(at('https://the-biosphere-realm.vercel.app/?session&bridge')), true);
  assert.equal(RULER.bridgeAllowed(null), false);
});

test('with no location (Node, the bridge itself) the page side stays off and never fetches', async () => {
  assert.equal(RULER.status.enabled, false);
  assert.equal(await RULER.ping(), false);
});
