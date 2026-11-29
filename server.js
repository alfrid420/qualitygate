'use strict';
const http = require('node:http'), fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const { runSuite } = require('./runner');
const BASE = (process.env.TARGET_URL || 'https://opsbridge-orpin.vercel.app').replace(/\/$/, '');
const DIR = path.join(__dirname, 'data'), EV = path.join(DIR, 'evidence');
const suite = () => JSON.parse(fs.readFileSync(path.join(__dirname, 'suite.json'), 'utf8'));
const rd = f => { try { return JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8')); } catch { return []; } };
const wr = (f, v) => { fs.mkdirSync(DIR, { recursive: true }); fs.writeFileSync(path.join(DIR, f), JSON.stringify(v.slice(0, 100))); };
const load = () => rd('runs.json'), save = runs => wr('runs.json', runs);
let running = false;
const send = (res, code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  try {
    if (req.method === 'GET' && url.pathname === '/') { res.writeHead(200, { 'Content-Type': 'text/html' }); return res.end(fs.readFileSync(path.join(__dirname, 'public', 'index.html'))); }
    const ev = /^\/evidence\/([a-z0-9-]+\.png)$/.exec(url.pathname);
    if (req.method === 'GET' && ev) { try { res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'no-store' }); return res.end(fs.readFileSync(path.join(EV, ev[1]))); } catch { return send(res, 404, { error: 'evidence not found' }); } }
    if (req.method === 'GET' && url.pathname === '/api/history') {   // last 10 normal runs: a test that both passes and fails is flaky
      const runs = load().filter(r => !r.breakIt).slice(0, 10).reverse(), ids = [...new Set(runs.flatMap(r => r.tests.map(t => t.id)))];
      return send(res, 200, ids.map(id => { const ts = runs.map(r => r.tests.find(t => t.id === id)).filter(Boolean), results = ts.map(t => t.flaky ? 'flaky' : t.status);
        return { id, name: ts[ts.length - 1].name, results, flaky: results.includes('flaky') || (results.includes('passed') && results.some(x => x === 'failed' || x === 'timeout')) }; }));
    }
    if (req.method === 'GET' && url.pathname === '/api/defects') return send(res, 200, rd('defects.json'));
    if (req.method === 'POST' && url.pathname === '/api/defects') {
      let b = ''; for await (const c of req) { b += c; if (b.length > 1e4) break; }
      let d; try { d = JSON.parse(b || '{}'); } catch { return send(res, 400, { error: 'invalid JSON' }); }
      const run = load().find(r => r.id === d.runId), t = run && run.tests.find(x => x.id === d.testId && x.failures.length);
      if (!t) return send(res, 404, { error: 'Failed test not found in that run' });
      const all = rd('defects.json'), dup = all.find(x => x.runId === run.id && x.testId === t.id); if (dup) return send(res, 200, dup);
      const f = t.failures[0], e = t.evidence || {};
      const defect = { id: 'BUG-' + (all.length + 1), title: t.name + ' failed', severity: ['critical', 'high', 'medium', 'low'].includes(d.severity) ? d.severity : (t.priority === 'critical' ? 'high' : 'medium'), status: 'open', createdAt: new Date().toISOString(), environment: run.base, runId: run.id, testId: t.id,
        steps: e.steps ? e.steps.map(x => x.step) : [`${(e.request || {}).method || 'GET'} ${(e.request || {}).url || ''}`], failingStep: f.step, expected: String(f.expected), actual: String(f.actual), screenshot: e.screenshot || null };
      wr('defects.json', [defect, ...all]); return send(res, 201, defect);
    }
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
      let parsed = {}; try { parsed = JSON.parse(body || '{}'); } catch { return send(res, 400, { error: 'invalid JSON' }); }
      const breakIt = parsed.breakIt === true;
      // tags filter the suite to a subset (smoke / sanity / browser); a break-it run always uses the full suite so the breakable check is included
      const tags = breakIt ? undefined : (Array.isArray(parsed.tags) ? parsed.tags.filter(t => typeof t === 'string') : undefined);
      running = true;
      try {
        const id = crypto.randomUUID().slice(0, 8), run = { id, ...(await runSuite(suite(), { base: BASE, breakIt, runId: id, evidenceDir: EV, tags })) };
        save([run, ...load()]); return send(res, 201, run);
      } finally { running = false; }
    }
    send(res, 404, { error: 'not found' });
  } catch (e) { running = false; send(res, 500, { error: 'internal error' }); }
}).listen(process.env.PORT || 3000, () => console.log(`QualityGate on :${process.env.PORT || 3000} -> ${BASE}`));
