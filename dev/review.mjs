import http from 'node:http';
import { readFile } from 'node:fs/promises';
import worker from '../worker/index.js';
import { makeD1 } from '../worker/d1-shim.mjs';

const dir = process.argv[2];
const env = JSON.parse(await readFile(dir + '/settings.json', 'utf8'));
env.DB = makeD1(dir + '/review.sqlite');
try {
  env.DB.exec("ALTER TABLE signups ADD COLUMN membership TEXT NOT NULL DEFAULT 'guild'");
} catch {
  // Column already exists.
}

const types = {
  html: 'text/html',
  js: 'text/javascript',
  css: 'text/css',
  svg: 'image/svg+xml',
  png: 'image/png',
  webp: 'image/webp',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  avif: 'image/avif',
};

http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'https://' + env.SITE_HOST);
    const p = url.pathname;
    res.setHeader('cache-control', 'no-store');
    res.setHeader('x-robots-tag', 'noindex, nofollow');
    res.setHeader('x-content-type-options', 'nosniff');

    if (p.startsWith('/api/') || p.startsWith('/r/')) {
      const chunks = [];
      let n = 0;
      for await (const c of req) {
        if ((n += c.length) > 16384) { res.writeHead(413); return res.end(); }
        chunks.push(c);
      }
      const r = await worker.fetch(new Request(url, {
        method: req.method,
        headers: req.headers,
        body: chunks.length ? Buffer.concat(chunks) : undefined,
      }), env);
      res.writeHead(r.status, Object.fromEntries(r.headers));
      return res.end(Buffer.from(await r.arrayBuffer()));
    }

    if (p === '/config.js') {
      res.setHeader('content-type', types.js);
      return res.end(`window.INFUSION={api:${JSON.stringify(env.API_PREFIX || '')}};`);
    }

    const file = p === '/' ? 'index.html' : p.slice(1);
    const allowed = ['index.html', 'app.js', 'styles.css', 'sigil.svg'].includes(file)
      || (file.startsWith('assets/') && file.split('/').length === 2 && /^[a-zA-Z0-9_.-]+\.(svg|png|jpe?g|webp|avif)$/.test(file.slice(7)))
      || (file.startsWith('assets/icons/') && file.split('/').length === 3 && /^[a-zA-Z0-9_.-]+\.(jpe?g|png|webp)$/.test(file.slice(13)));
    if (!allowed) { res.writeHead(404); return res.end(); }
    if (file.startsWith('assets/icons/')) res.setHeader('cache-control', 'public, max-age=604800');
    const b = await readFile(new URL('../' + file, import.meta.url));
    res.setHeader('content-type', types[file.split('.').pop()]);
    res.end(b);
  } catch {
    if (!res.headersSent) res.writeHead(404);
    res.end();
  }
}).listen(8793, '127.0.0.1');
