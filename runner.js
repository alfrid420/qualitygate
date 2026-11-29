'use strict';
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
let pw = null; try { pw = require('playwright'); } catch { /* browser tests are skipped without Playwright */ }
const SENSITIVE = /^(authorization|cookie|set-cookie|x-api-key|proxy-authorization)$/i;
const redactHeaders = h => Object.fromEntries(Object.entries(h || {}).map(([k, v]) => [k, SENSITIVE.test(k) ? '[redacted]' : v]));
const redactBody = s => String(s).replace(/("(?:password|token|secret|access_token)"\s*:\s*)"[^"]*"/gi, '$1"[redacted]"').slice(0, 500);

function evaluate(exp, res, body, ms) {
  const f = [];
  if (exp.status !== undefined && res.status !== exp.status) f.push({ step: 'status code', expected: exp.status, actual: res.status });
  const ct = res.headers.get('content-type') || '(none)';
  if (exp.contentType && !ct.includes(exp.contentType)) f.push({ step: 'content type', expected: exp.contentType, actual: ct });
  if (exp.maxMs && ms > exp.maxMs) f.push({ step: 'response time', expected: `<= ${exp.maxMs} ms`, actual: `${ms} ms` });
  for (const s of exp.bodyIncludes || []) if (!body.includes(s)) f.push({ step: 'body content', expected: `contains "${s}"`, actual: 'not found' });
  if (exp.json) {
    let j;
    try { j = JSON.parse(body); } catch { f.push({ step: 'response format', expected: 'valid JSON', actual: 'not JSON' }); return f; }
    for (const [k, v] of Object.entries(exp.json)) {
      const a = k.split('.').reduce((o, p) => o?.[p], j);
      if (a !== v) f.push({ step: `JSON field "${k}"`, expected: v, actual: a === undefined ? '(missing)' : a });
    }
  }
  return f;
}

async function attempt(t, base) {
  const url = base + t.path, started = performance.now(), limit = t.timeoutMs || 8000;
  const request = { method: t.method || 'GET', url, headers: redactHeaders(t.headers) };
  try {
    const res = await fetch(url, { method: request.method, headers: t.headers, body: t.body ? JSON.stringify(t.body) : undefined, signal: AbortSignal.timeout(limit) });
    const text = await res.text(), ms = Math.round(performance.now() - started);
    return { ms, failures: evaluate(t.expect || {}, res, text, ms), evidence: { request, response: { status: res.status, headers: redactHeaders(Object.fromEntries(res.headers)), bodySnippet: redactBody(text) } } };
  } catch (e) {
    const timeout = e.name === 'TimeoutError', ms = Math.round(performance.now() - started);
    return { ms, timeout, failures: [{ step: timeout ? 'timeout' : 'request', expected: 'a response', actual: timeout ? `no response within ${limit} ms` : e.message }], evidence: { request } };
  }
}

// ---- Browser journeys: steps use stable selectors and waits for conditions, never fixed sleeps ----
// {{runId}} inside any step string is replaced with the run id, so each run creates
// uniquely-named test data (the target enforces unique customer emails).
const substitute = (s, runId) => Object.fromEntries(Object.entries(s).map(([k, v]) => [k, typeof v === 'string' ? v.replaceAll('{{runId}}', runId) : v]));
const label = s => ({ goto: `Open ${s.url}`, fill: `Fill ${s.name || s.selector}${s.secret ? ' (value hidden)' : ''}`, click: `Click ${s.name || s.selector}`, select: `Select "${s.label || s.value}" in ${s.name || s.selector}`, expect_text: `See "${s.text}" in ${s.name || s.selector}`, expect_not_text: `Not see "${s.text}" in ${s.name || s.selector}`, expect_url: `URL matches ${s.pattern}` }[s.do] || s.do);
async function doStep(page, s, base) {
  const o = { timeout: s.timeoutMs || 5000 };
  if (s.do === 'goto') await page.goto(base + s.url, { timeout: 15000 });
  else if (s.do === 'fill') await page.fill(s.selector, s.env ? process.env[s.env] : s.value, o);
  else if (s.do === 'click') await page.click(s.selector, o);
  else if (s.do === 'select') await page.selectOption(s.selector, s.label ? { label: s.label } : { value: s.value }, o);
  else if (s.do === 'expect_text') await page.locator(s.selector).filter({ hasText: s.text }).first().waitFor(o);
  else if (s.do === 'expect_not_text') await page.locator(s.selector).filter({ hasNotText: s.text }).first().waitFor(o);
  else if (s.do === 'expect_url') await page.waitForURL(new RegExp(s.pattern), o);
  else throw new Error('Unknown step: ' + s.do);
}
async function browserAttempt(t, base, ctx) {
  const missing = (t.steps || []).map(s => s.env).filter(n => n && !process.env[n]);
  if (!pw) return { skipped: 'Playwright is not installed on this server' };
  if (missing.length) return { skipped: `Set ${[...new Set(missing)].join(' and ')} to run this journey` };
  const { runId = 'run', evidenceDir = path.join(os.tmpdir(), 'qg-evidence') } = ctx, started = performance.now(), steps = [], consoleErrors = [];
  const ms = () => Math.round(performance.now() - started);
  let browser;
  try {
    // QG_PROXY_SERVER: local forward proxy for Chromium where it has no direct egress
    // (e.g. http://127.0.0.1:8888). Unset on normal hosts and on Render — the browser then connects directly.
    const proxyServer = process.env.QG_PROXY_SERVER;
    browser = await pw.chromium.launch(proxyServer ? { proxy: { server: proxyServer }, args: ['--ignore-certificate-errors'] } : {});
    const page = await (await browser.newContext({ viewport: { width: 1280, height: 800 }, ignoreHTTPSErrors: Boolean(proxyServer) })).newPage();
    page.on('console', m => { if (m.type() === 'error') consoleErrors.push(m.text().slice(0, 200)); });
    for (const [i, raw] of t.steps.entries()) {
      const s = substitute(raw, runId);            // unique test data per run, and readable step logs
      try { await doStep(page, s, base); steps.push({ step: label(s), ok: true }); }
      catch (e) {
        steps.push({ step: label(s), ok: false }); let shot = null;
        try { fs.mkdirSync(evidenceDir, { recursive: true }); const f = `${runId}-${t.id}.png`; await page.screenshot({ path: path.join(evidenceDir, f) }); shot = '/evidence/' + f; } catch { /* evidence is best effort and reported as missing */ }
        return { ms: ms(), failures: [{ step: `Step ${i + 1}: ${label(s)}`, expected: s.expected || 'step succeeds', actual: String(e.message).split('\n')[0].slice(0, 200) }], evidence: { steps, screenshot: shot, consoleErrors, page: page.url().replace(/\?.*/, '') } };
      }
    }
    return { ms: ms(), failures: [], evidence: { steps, consoleErrors } };
  } catch (e) {
    return { ms: ms(), failures: [{ step: 'browser session', expected: 'a browser starts', actual: String(e.message).split('\n')[0] }], evidence: { steps } };
  } finally { if (browser) await browser.close(); }
}

async function runTest(t, base, ctx = {}) {
  const head = { id: t.id, name: t.name, priority: t.priority || 'normal', tags: t.tags || [], type: t.type || 'api' };
  if (t.skip) return { ...head, status: 'skipped', reason: t.skip, ms: 0, failures: [] };
  const once = () => t.type === 'browser' ? browserAttempt(t, base, ctx) : attempt(t, base);
  let r = await once(), flaky = false;
  if (r.skipped) return { ...head, status: 'skipped', reason: r.skipped, ms: 0, failures: [] };
  if (r.failures.length && t.retries !== 0) {           // retry once: pass-after-fail is reported as FLAKY, never hidden
    const r2 = await once(); flaky = !r2.failures.length; r = r2;
  }
  const status = r.failures.length ? (r.timeout ? 'timeout' : 'failed') : 'passed';
  return { ...head, status, flaky, ms: r.ms, failures: r.failures, evidence: r.evidence };
}

function evaluateGate(tests) {
  const failedCritical = tests.filter(t => t.priority === 'critical' && (t.status === 'failed' || t.status === 'timeout')).map(t => t.id);
  return { pass: failedCritical.length === 0, failedCritical };
}

async function runSuite(suite, { base, breakIt = false, runId, evidenceDir, tags }) {
  const started = performance.now(), tests = [];
  // tags: run only tests carrying at least one of them (smoke / sanity / browser subsets)
  const list = suite.tests.filter(t => !tags || !tags.length || (t.tags || []).some(tag => tags.includes(tag)));
  for (const t of list) {
    const broken = breakIt && t.breakable;                // deliberately wrong expectation, for the demo
    const test = broken ? { ...t, retries: 0, name: t.name + ' (expectation deliberately broken)', expect: { ...t.expect, status: 418 } } : t;
    tests.push(await runTest(test, base, { runId, evidenceDir }));
  }
  const times = tests.filter(t => t.status !== 'skipped').map(t => t.ms).sort((a, b) => a - b);
  const count = s => tests.filter(t => t.status === s).length;
  return {
    startedAt: new Date().toISOString(), base, suite: suite.name, breakIt,
    durationMs: Math.round(performance.now() - started),
    summary: { total: tests.length, passed: count('passed'), failed: count('failed') + count('timeout'), skipped: count('skipped'), flaky: tests.filter(t => t.flaky).length, medianMs: times.length ? times[Math.floor(times.length / 2)] : 0 },
    gate: evaluateGate(tests), tests
  };
}
module.exports = { runSuite, runTest, evaluate, evaluateGate, redactHeaders, redactBody };
