#!/usr/bin/env node
// Static web build of The Biosphere Realm for its own Vercel project (P3-GAME-06, #130).
// The page loads the shared session engine from ../engine/, which is outside this folder, so the
// build copies the game and the engine into one folder and points the page at engine/ instead.
// No dependencies: plain Node. Usage: node build-web.mjs [outDir]   (default: dist/web)
// Host sign-in (P3-GAME-08): SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY, when set, go into the built
// src/host-config.js. Both are public (the app ships the same ones); a secret or service-role key is refused.
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const out = resolve(root, process.argv[2] ?? 'dist/web');
const ENGINE_SRC = '../engine/gametime-engine.js';
const ENGINE_OUT = 'engine/gametime-engine.js';

const fail = (msg) => { console.error(`build-web: ${msg}`); process.exit(1); };
const HOST_LIB = 'vendor/supabase-js-2.119.0.umd.js';

/** The public settings for host-config.js, or null when the build has none (host features stay off). */
function hostConfig(env) {
  const url = (env.SUPABASE_URL ?? '').trim().replace(/\/+$/, '');
  const key = (env.SUPABASE_PUBLISHABLE_KEY ?? '').trim();
  if (!url && !key) return null;
  if (!url || !key) fail('set both SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY, or neither');
  let u;
  try { u = new URL(url); } catch { fail(`SUPABASE_URL is not a URL: ${url}`); }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
  if (u.protocol !== 'https:' && !local) fail('SUPABASE_URL must be https (http only for local Supabase)');
  if (/^sb_secret_/.test(key)) fail('SUPABASE_PUBLISHABLE_KEY is a secret key; use the publishable key');
  const jwt = key.split('.');
  if (jwt.length === 3) {
    let role = null;
    try { role = JSON.parse(Buffer.from(jwt[1], 'base64url').toString('utf8')).role; } catch { /* not a JWT */ }
    if (role === 'service_role') fail('SUPABASE_PUBLISHABLE_KEY is the service role key; use the publishable key');
  }
  return { url, key };
}
const config = hostConfig(process.env);

let html = readFileSync(join(root, 'index.html'), 'utf8');
if (!html.includes(`<script src="${ENGINE_SRC}"></script>`)) fail(`index.html no longer loads ${ENGINE_SRC}; update build-web.mjs`);
html = html.replace(`<script src="${ENGINE_SRC}"></script>`, `<script src="${ENGINE_OUT}"></script>`);
if (html.includes('../')) fail('index.html still points outside the game folder after the build');

rmSync(out, { recursive: true, force: true });
mkdirSync(join(out, 'engine'), { recursive: true });
writeFileSync(join(out, 'index.html'), html);
cpSync(join(root, 'style.css'), join(out, 'style.css'));
// the games list's cover art (#58), served at <production URL>/cover.png
cpSync(join(root, 'cover.png'), join(out, 'cover.png'));
cpSync(join(root, 'src'), join(out, 'src'), { recursive: true });
cpSync(join(root, 'vendor'), join(out, 'vendor'), { recursive: true });
if (config) {
  writeFileSync(join(out, 'src', 'host-config.js'), `"use strict";
/* Written by build-web.mjs from SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY (public values). */
const HOST_CONFIG=${JSON.stringify(config)};
`);
}
cpSync(resolve(root, ENGINE_SRC), join(out, ENGINE_OUT));

// Every local file a <script> or <link> asks for (scripts, stylesheets, icons; any attribute order)
// must be in the output.
const refs = [...html.matchAll(/<(?:script|link)\b[^>]*?\s(?:src|href)="([^"]+)"/g)]
  .map((m) => m[1].split(/[?#]/)[0])
  .filter((p) => p && !/^([a-z][a-z0-9+.-]*:|\/\/)/i.test(p));
// host-panel.js loads supabase-js itself, only when the streamer opens the host panel.
refs.push(HOST_LIB);
const missing = refs.filter((p) => !existsSync(join(out, p)));
if (missing.length) fail(`missing from the build: ${missing.join(', ')}`);

const count = readdirSync(join(out, 'src')).length + readdirSync(join(out, 'vendor')).length + 3;
console.log(`build-web: wrote ${count} files to ${out} (${refs.length} local files checked; host sign-in ${config ? `on, ${config.url}` : 'off: no SUPABASE_URL'})`);
