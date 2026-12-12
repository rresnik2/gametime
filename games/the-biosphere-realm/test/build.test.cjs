'use strict';
/* The static web build (build-web.mjs, what Vercel deploys) bundles the shared engine next to the
   game, so the deployed page needs nothing outside its own folder. Loads the built copy headless. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { loadBiosphere } = require('./load-headless.cjs');

const out = fs.mkdtempSync(path.join(os.tmpdir(), 'biosphere-web-'));
execFileSync(process.execPath, [path.join(__dirname, '..', 'build-web.mjs'), out], { stdio: 'pipe' });

test.after(() => fs.rmSync(out, { recursive: true, force: true }));

test('the build is self-contained: the engine sits next to the game', () => {
  const html = fs.readFileSync(path.join(out, 'index.html'), 'utf8');
  assert.ok(!html.includes('../'), 'no path leaves the build folder');
  assert.match(html, /<script src="engine\/gametime-engine\.js"><\/script>/);
  assert.ok(fs.existsSync(path.join(out, 'style.css')));
  assert.equal(
    fs.readFileSync(path.join(out, 'engine', 'gametime-engine.js'), 'utf8'),
    fs.readFileSync(path.join(__dirname, '..', '..', 'engine', 'gametime-engine.js'), 'utf8'),
  );
});

test('the built page loads the game with the engine and its session adapter', () => {
  const { run } = loadBiosphere({ root: out, seed: 'gametime-build-test' });
  assert.equal(run('typeof GTEngine'), 'object');
  assert.equal(run('typeof SESSION.create'), 'function');
  assert.ok(run('tribes.filter(t=>t.alive).length') >= 5, 'a world with several kingdoms');
});

test('the cover art for the games list ships at /cover.png: a 512 x 512 PNG', () => {
  const png = fs.readFileSync(path.join(out, 'cover.png'));
  assert.equal(png.subarray(1, 4).toString('latin1'), 'PNG');
  assert.equal(png.readUInt32BE(16), 512, 'width');
  assert.equal(png.readUInt32BE(20), 512, 'height');
});
