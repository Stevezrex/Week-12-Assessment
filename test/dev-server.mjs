// Local stand in for Netlify: static files, the functions, the Forms endpoint, and the headers from netlify.toml.
import http from 'node:http';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { extname, join, normalize, resolve } from 'node:path';
import { MemStore } from './memstore.mjs';

const ROOT = resolve(new URL('..', import.meta.url).pathname);
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8' };

function parseHeaders(toml) {
  const blocks = [];
  for (const m of toml.matchAll(/\[\[headers\]\]\s+for = "([^"]+)"\s+\[headers\.values\]([\s\S]*?)(?=\n\[|$)/g)) {
    const values = {};
    for (const v of m[2].matchAll(/^\s*([A-Za-z-]+) = "([^"]*)"/gm)) values[v[1].toLowerCase()] = v[2];
    blocks.push({ for: m[1], values });
  }
  return blocks;
}
const matches = (pattern, path) => (pattern.endsWith('/*') ? path.startsWith(pattern.slice(0, -1)) || pattern === '/*' : pattern === path);

export async function startDevServer({ store = new MemStore(), latency = 0 } = {}) {
  process.env.SESSION_SECRET ||= 'dev-secret-dev-secret-dev-secret';
  process.env.ASSESSOR_PASSCODE ||= 'a long passcode 1234';
  globalThis.__SIM_STORE__ = store;
  const toml = readFileSync(join(ROOT, 'netlify.toml'), 'utf8');
  const rules = parseHeaders(toml);
  const fns = new Map();
  for (const f of ['login', 'start', 'save', 'reset', 'submit', 'assessor', 'export']) {
    const m = await import(`../netlify/functions/${f}.mjs`);
    fns.set(m.config.path, m.default);
  }
  const log = { requests: [], forms: [], apiCalls: [], calls: [] };

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, `http://${req.headers.host}`);
    let path = decodeURIComponent(url.pathname);
    log.requests.push({ method: req.method, path });
    try {
      if (req.method === 'POST' && path === '/') {
        const chunks = []; for await (const c of req) chunks.push(c);
        log.forms.push(new URLSearchParams(Buffer.concat(chunks).toString()));
        res.writeHead(303, { location: '/?submitted=1' }); res.end(); return;
      }
      if (path.startsWith('/api/')) {
        const fn = fns.get(path);
        if (!fn) { res.writeHead(404); res.end(); return; }
        log.apiCalls.push(path.slice(5));
        const chunks = []; for await (const c of req) chunks.push(c);
        if (latency) await new Promise((r) => setTimeout(r, latency));
        const headers = new Headers();
        for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string') headers.set(k, v);
        const request = new Request(url, { method: req.method, headers, body: req.method === 'GET' || req.method === 'HEAD' ? undefined : Buffer.concat(chunks) });
        const r0 = store.reads, w0 = store.writes, t0 = performance.now();
        const out = await fn(request, { ip: req.socket.remoteAddress });
        const bodyOut = Buffer.from(await out.clone().arrayBuffer());
        log.calls.push({ fn: path.slice(5), ms: performance.now() - t0, reads: store.reads - r0, writes: store.writes - w0, bytesIn: Buffer.concat(chunks).length, bytesOut: bodyOut.length, status: out.status });
        const h = {};
        out.headers.forEach((v, k) => { h[k] = v; });
        const sc = out.headers.getSetCookie ? out.headers.getSetCookie() : [];
        if (sc.length) h['set-cookie'] = sc;
        res.writeHead(out.status, h);
        res.end(bodyOut);
        return;
      }
      if (path === '/') path = '/index.html';
      let file = normalize(join(ROOT, 'public', path));
      if (!file.startsWith(join(ROOT, 'public'))) { res.writeHead(403); res.end(); return; }
      if (!extname(file) && existsSync(file + '.html')) file += '.html';
      if (!existsSync(file) || !statSync(file).isFile()) { res.writeHead(404); res.end('not found'); return; }
      const headers = { 'content-type': TYPES[extname(file)] || 'application/octet-stream', 'cache-control': 'public, max-age=0, must-revalidate' };
      for (const r of rules) if (matches(r.for, path)) Object.assign(headers, r.values);
      res.writeHead(200, headers);
      res.end(readFileSync(file));
    } catch (e) {
      console.error('dev server error', e);
      res.writeHead(500); res.end('error');
    }
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  return { base, store, log, close: () => new Promise((r) => { server.closeAllConnections?.(); server.close(r); }) };
}

if (process.argv[1] && process.argv[1].endsWith('dev-server.mjs')) {
  const s = await startDevServer();
  console.log('dev server on', s.base);
}
