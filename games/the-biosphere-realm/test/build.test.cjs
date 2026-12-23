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

/* Host sign-in (P3-GAME-08): the deployed page gets the public Supabase settings from the build's env. */
const build = (env) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'biosphere-web-env-'));
  try {
    execFileSync(process.execPath, [path.join(__dirname, '..', 'build-web.mjs'), dir], {
      stdio: 'pipe', env: { ...process.env, SUPABASE_URL: '', SUPABASE_PUBLISHABLE_KEY: '', ...env },
    });
    return { code: 0, config: fs.readFileSync(path.join(dir, 'src', 'host-config.js'), 'utf8'), lib: fs.existsSync(path.join(dir, 'vendor', 'supabase-js-2.119.0.umd.js')) };
  } catch (e) {
    return { code: e.status, err: String(e.stderr) };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
};

test('host settings: none by default; public URL and publishable key when set; secret keys refused', () => {
  const off = build({});
  assert.equal(off.code, 0);
  assert.match(off.config, /const HOST_CONFIG=\{url:'',key:''\}/);
  assert.ok(off.lib, 'supabase-js ships with the build for the host panel');
  const on = build({ SUPABASE_URL: 'https://abcd.supabase.co/', SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_abc' });
  assert.match(on.config, /const HOST_CONFIG=\{"url":"https:\/\/abcd\.supabase\.co","key":"sb_publishable_abc"\}/);
  assert.match(build({ SUPABASE_URL: 'https://abcd.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'sb_secret_abc' }).err, /secret key/);
  const serviceJwt = ['e30', Buffer.from(JSON.stringify({ role: 'service_role' })).toString('base64url'), 'sig'].join('.');
  assert.match(build({ SUPABASE_URL: 'https://abcd.supabase.co', SUPABASE_PUBLISHABLE_KEY: serviceJwt }).err, /service role/);
  assert.match(build({ SUPABASE_URL: 'http://abcd.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'k' }).err, /must be https/);
  assert.match(build({ SUPABASE_URL: 'https://abcd.supabase.co' }).err, /both/);
});

test('the cover art for the games list ships at /cover.png: a 512 x 512 PNG', () => {
  const png = fs.readFileSync(path.join(out, 'cover.png'));
  assert.equal(png.subarray(1, 4).toString('latin1'), 'PNG');
  assert.equal(png.readUInt32BE(16), 512, 'width');
  assert.equal(png.readUInt32BE(20), 512, 'height');
});
