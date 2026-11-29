'use strict';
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

async function runTest(t, base) {
  const head = { id: t.id, name: t.name, priority: t.priority || 'normal', tags: t.tags || [] };
  if (t.skip) return { ...head, status: 'skipped', reason: t.skip, ms: 0, failures: [] };
  let r = await attempt(t, base), flaky = false;
  if (r.failures.length && t.retries !== 0) {           // retry once: pass-after-fail is reported as FLAKY, never hidden
    const r2 = await attempt(t, base);
    flaky = !r2.failures.length; r = r2;
  }
  const status = r.failures.length ? (r.timeout ? 'timeout' : 'failed') : 'passed';
  return { ...head, status, flaky, ms: r.ms, failures: r.failures, evidence: r.evidence };
}

function evaluateGate(tests) {
  const failedCritical = tests.filter(t => t.priority === 'critical' && (t.status === 'failed' || t.status === 'timeout')).map(t => t.id);
  return { pass: failedCritical.length === 0, failedCritical };
}

async function runSuite(suite, { base, breakIt = false }) {
  const started = performance.now(), tests = [];
  for (const t of suite.tests) {
    const broken = breakIt && t.breakable;                // deliberately wrong expectation, for the demo
    const test = broken ? { ...t, retries: 0, name: t.name + ' (expectation deliberately broken)', expect: { ...t.expect, status: 418 } } : t;
    tests.push(await runTest(test, base));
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
