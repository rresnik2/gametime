// Serves the web export the way Vercel does: clean URLs, plus the rewrites in vercel.json, so a
// link that works here works in production.
// Usage: node serve.mjs <dist folder> <port>
import { createReadStream, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, resolve, sep } from 'node:path';

const root = resolve(process.argv[2] ?? '../dist');
const port = Number(process.argv[3] ?? 8081);
const { rewrites } = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));
const rules = rewrites.map(({ source, destination }) => ({
  pattern: new RegExp(`^${source.replace(/:\w+/g, '[^/]+')}$`),
  destination,
}));
const TYPES = {
  '.css': 'text/css',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.js': 'text/javascript',
  '.json': 'application/json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ttf': 'font/ttf',
};

const isFile = (path) => statSync(path, { throwIfNoEntry: false })?.isFile() ?? false;

/** The exported file for a URL path, if there is one. */
function find(pathname) {
  const candidates = pathname === '/' ? ['index.html'] : [pathname, `${pathname}.html`];
  return candidates.map((c) => join(root, c)).find((path) => path.startsWith(root + sep) && isFile(path));
}

createServer((req, res) => {
  const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
  const rewritten = rules.find((r) => r.pattern.test(pathname))?.destination;
  const file = find(pathname) ?? (rewritten && find(rewritten));
  if (!file) {
    res.writeHead(404).end('Not found');
    return;
  }
  res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' });
  createReadStream(file).pipe(res);
}).listen(port, '127.0.0.1', () => console.log(`Serving ${root} on http://127.0.0.1:${port}`));
