// Local preview: static front end + the real Worker on an in-memory D1 shim. No deployment.
// Usage: node dev/server.mjs [port]   -> http://127.0.0.1:8787
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import worker from '../worker/index.js';
import { makeEnv } from '../worker/d1-shim.mjs';

const port = Number(process.argv[2] || 8787);
const root = new URL('../', import.meta.url).pathname;
const env = makeEnv(':memory:'); env.SITE_HOST = `127.0.0.1:${port}`; env.WORKER_HOST = `127.0.0.1:${port}`;
const types = { html: 'text/html', js: 'text/javascript', css: 'text/css', png: 'image/png', json: 'application/json', md: 'text/markdown' };

http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${port}`);
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/r/')) {
    const chunks = []; for await (const c of req) chunks.push(c);
    const body = chunks.length && req.method !== 'GET' && req.method !== 'HEAD' ? Buffer.concat(chunks) : undefined;
    const r = await worker.fetch(new Request(url, { method: req.method, headers: req.headers, body }), env);
    res.writeHead(r.status, Object.fromEntries(r.headers)); return res.end(Buffer.from(await r.arrayBuffer()));
  }
  if (url.pathname === '/config.js') { res.writeHead(200, { 'content-type': 'text/javascript' }); return res.end(`window.INFUSION = { api: '' }`); }
  if (url.pathname === '/favicon.ico') { res.writeHead(204); return res.end(); }
  let p = url.pathname === '/' ? '/index.html' : url.pathname;
  try { const body = await readFile(root + p.slice(1)); res.writeHead(200, { 'content-type': types[p.split('.').pop()] || 'application/octet-stream' }); res.end(body); }
  catch { res.writeHead(404); res.end('Not found'); }
}).listen(port, '127.0.0.1', () => console.log(`Infusion preview http://127.0.0.1:${port} (guild-pw / officer-pw)`));
