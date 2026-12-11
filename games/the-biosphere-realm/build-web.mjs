#!/usr/bin/env node
// Static web build of The Biosphere Realm for its own Vercel project (P3-GAME-06, #130).
// The page loads the shared session engine from ../engine/, which is outside this folder, so the
// build copies the game and the engine into one folder and points the page at engine/ instead.
// No dependencies: plain Node. Usage: node build-web.mjs [outDir]   (default: dist/web)
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const out = resolve(root, process.argv[2] ?? 'dist/web');
const ENGINE_SRC = '../engine/gametime-engine.js';
const ENGINE_OUT = 'engine/gametime-engine.js';

const fail = (msg) => { console.error(`build-web: ${msg}`); process.exit(1); };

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
cpSync(resolve(root, ENGINE_SRC), join(out, ENGINE_OUT));

// Every local file a <script> or <link> asks for (scripts, stylesheets, icons; any attribute order)
// must be in the output.
const refs = [...html.matchAll(/<(?:script|link)\b[^>]*?\s(?:src|href)="([^"]+)"/g)]
  .map((m) => m[1].split(/[?#]/)[0])
  .filter((p) => p && !/^([a-z][a-z0-9+.-]*:|\/\/)/i.test(p));
const missing = refs.filter((p) => !existsSync(join(out, p)));
if (missing.length) fail(`missing from the build: ${missing.join(', ')}`);

const count = readdirSync(join(out, 'src')).length + 3;
console.log(`build-web: wrote ${count} files to ${out} (${refs.length} local files checked)`);
