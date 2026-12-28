// The web build has one HTML file per dynamic route (`/u/[username]`), and the host only serves it
// for `/u/ringward` if vercel.json rewrites that path to it. Without the rewrite, opening or
// reloading such a link is a 404, while getting there from inside the app works.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

const root = new URL('../../', import.meta.url);
const { rewrites } = JSON.parse(readFileSync(new URL('vercel.json', root), 'utf8'));

const dynamicRoutes = readdirSync(new URL('src/app', root), { recursive: true })
  .map((file) => file.replaceAll('\\', '/'))
  .filter((file) => file.includes('[') && file.endsWith('.tsx') && !/(^|\/)_layout\.tsx$/.test(file))
  // The URL leaves out `(groups)` and a last `index`.
  .map((file) => `/${file.replace(/\.tsx$/, '').replace(/\([^)]+\)\//g, '').replace(/\/index$/, '')}`);

test('every dynamic page has a rewrite in vercel.json, so its links open directly', () => {
  assert.ok(dynamicRoutes.length > 0);
  for (const route of dynamicRoutes) {
    const source = route.replace(/\[([^\]]+)\]/g, ':$1');
    assert.ok(
      rewrites.some((r) => r.source === source && r.destination === route),
      `vercel.json needs { "source": "${source}", "destination": "${route}" }`,
    );
  }
});
