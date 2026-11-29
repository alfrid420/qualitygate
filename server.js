'use strict';
const http = require('node:http'), fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const { runSuite } = require('./runner');
const BASE = (process.env.TARGET_URL || 'https://opsbridge-orpin.vercel.app').replace(/\/$/, '');
const FILE = path.join(__dirname, 'data', 'runs.json');
const suite = () => JSON.parse(fs.readFileSync(path.join(__dirname, 'suite.json'), 'utf8'));
const load = () => { try { return JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { return []; } };
const save = runs => { fs.mkdirSync(path.dirname(FILE), { recursive: true }); fs.writeFileSync(FILE, JSON.stringify(runs.slice(0, 50))); };
let running = false;
const send = (res, code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  try {
    if (req.method === 'GET' && url.pathname === '/') { res.writeHead(200, { 'Content-Type': 'text/html' }); return res.end(fs.readFileSync(path.join(__dirname, 'public', 'index.html'))); }
    if (req.method === 'GET' && url.pathname === '/api/config') return send(res, 200, { target: BASE, tests: suite().tests.length });
    if (req.method === 'GET' && url.pathname === '/api/runs') return send(res, 200, load().map(({ tests, ...r }) => r));
    if (req.method === 'GET' && url.pathname.startsWith('/api/runs/')) { const r = load().find(x => x.id === url.pathname.split('/').pop()); return r ? send(res, 200, r) : send(res, 404, { error: 'run not found' }); }
    if (req.method === 'GET' && url.pathname === '/api/gate') {   // CI reads this: 200 = release allowed, 422 = blocked
      const r = load()[0]; if (!r) return send(res, 404, { error: 'no runs yet' });
      return send(res, r.gate.pass ? 200 : 422, { runId: r.id, ...r.gate });
    }
    if (req.method === 'POST' && url.pathname === '/api/runs') {
      if (running) return send(res, 409, { error: 'A run is already in progress' });
      let body = ''; for await (const c of req) { body += c; if (body.length > 1e4) break; }
      let breakIt = false; try { breakIt = JSON.parse(body || '{}').breakIt === true; } catch { return send(res, 400, { error: 'invalid JSON' }); }
      running = true;
      try {
        const run = { id: crypto.randomUUID().slice(0, 8), ...(await runSuite(suite(), { base: BASE, breakIt })) };
        save([run, ...load()]); return send(res, 201, run);
      } finally { running = false; }
    }
    send(res, 404, { error: 'not found' });
  } catch (e) { running = false; send(res, 500, { error: 'internal error' }); }
}).listen(process.env.PORT || 3000, () => console.log(`QualityGate on :${process.env.PORT || 3000} -> ${BASE}`));
