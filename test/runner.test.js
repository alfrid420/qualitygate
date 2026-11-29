const test = require('node:test'), assert = require('node:assert'), http = require('node:http');
const { runSuite, runTest, redactHeaders, redactBody } = require('../runner');
let srv, base, hits = 0;
test.before(async () => {
  srv = http.createServer((q, s) => {
    if (q.url === '/ok') { s.writeHead(200, { 'Content-Type': 'application/json' }); return s.end('{"status":"ok","user":{"role":"admin"}}'); }
    if (q.url === '/slow') return setTimeout(() => s.end('late'), 600);
    if (q.url === '/flaky') { s.writeHead(++hits === 1 ? 500 : 200); return s.end('x'); }
    if (q.url === '/secret') { s.writeHead(200, { 'Set-Cookie': 'sid=abc' }); return s.end('{"token":"hunter2"}'); }
    s.writeHead(404); s.end('nope');
  });
  await new Promise(r => srv.listen(0, r)); base = `http://127.0.0.1:${srv.address().port}`;
});
test.after(() => srv.close());
const t = o => ({ id: 'x', name: 'x', method: 'GET', ...o });

test('passing test passes', async () => assert.equal((await runTest(t({ path: '/ok', expect: { status: 200, contentType: 'json', json: { 'user.role': 'admin' } } }), base)).status, 'passed'));
test('wrong status is reported with expected vs actual', async () => {
  const r = await runTest(t({ path: '/ok', retries: 0, expect: { status: 201 } }), base);
  assert.equal(r.status, 'failed'); assert.deepEqual(r.failures[0], { step: 'status code', expected: 201, actual: 200 });
});
test('wrong data and wrong format are caught', async () => {
  assert.equal((await runTest(t({ path: '/ok', retries: 0, expect: { json: { 'user.role': 'guest' } } }), base)).failures[0].actual, 'admin');
  assert.equal((await runTest(t({ path: '/slow', retries: 0, expect: { json: {} } }), base)).failures[0].step, 'response format');
});
test('slow response breaks the time limit', async () => assert.equal((await runTest(t({ path: '/slow', retries: 0, expect: { maxMs: 100 } }), base)).failures[0].step, 'response time'));
test('timeout is its own status', async () => assert.equal((await runTest(t({ path: '/slow', retries: 0, timeoutMs: 100 }), base)).status, 'timeout'));
test('skipped test is not executed', async () => assert.equal((await runTest(t({ path: '/boom', skip: 'why' }), base)).status, 'skipped'));
test('pass-after-fail is flagged flaky, not hidden', async () => { hits = 0; const r = await runTest(t({ path: '/flaky', expect: { status: 200 } }), base); assert.equal(r.status, 'passed'); assert.equal(r.flaky, true); });
test('secrets are redacted from evidence', async () => {
  assert.equal(redactHeaders({ Authorization: 'Bearer z', Accept: 'a' }).Authorization, '[redacted]');
  assert.ok(!redactBody('{"token":"hunter2"}').includes('hunter2'));
  const r = await runTest(t({ path: '/secret', headers: { Authorization: 'Bearer z' } }), base);
  const ev = JSON.stringify(r.evidence); assert.ok(!ev.includes('hunter2') && !ev.includes('Bearer z') && !ev.includes('sid=abc'));
});
test('gate blocks release only when a CRITICAL test fails', async () => {
  const mk = p => ({ name: 's', tests: [{ id: 'a', name: 'a', priority: p, path: '/ok', retries: 0, breakable: true, expect: { status: 200 } }] });
  assert.equal((await runSuite(mk('critical'), { base })).gate.pass, true);
  const broken = await runSuite(mk('critical'), { base, breakIt: true });
  assert.equal(broken.gate.pass, false); assert.deepEqual(broken.gate.failedCritical, ['a']);
  assert.equal((await runSuite(mk('normal'), { base, breakIt: true })).gate.pass, true);
});
test('runSuite runs only the tagged subset', async () => {
  const s = { name: 's', tests: [
    { id: 'a', name: 'a', path: '/ok', retries: 0, tags: ['smoke'], expect: { status: 200 } },
    { id: 'b', name: 'b', path: '/ok', retries: 0, tags: ['other'], expect: { status: 200 } },
  ] };
  const r = await runSuite(s, { base, tags: ['smoke'] });
  assert.equal(r.summary.total, 1); assert.equal(r.tests[0].id, 'a');
  assert.equal((await runSuite(s, { base })).summary.total, 2);
});
