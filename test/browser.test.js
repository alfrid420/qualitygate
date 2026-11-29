const test = require('node:test'), assert = require('node:assert'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { runTest } = require('../runner'), { start } = require('./fixture'), suite = require('../suite.json');
const hasPw = (() => { try { require('playwright'); return true; } catch { return false; } })();
const journey = () => ({ ...suite.tests.find(t => t.id === 'login-journey'), steps: suite.tests.find(t => t.id === 'login-journey').steps.map(s => ({ ...s, timeoutMs: 1500 })) });
const flow = () => ({ ...suite.tests.find(t => t.id === 'opsbridge-flow'), steps: suite.tests.find(t => t.id === 'opsbridge-flow').steps.map(s => ({ ...s, timeoutMs: 5000 })) });
let srv, base; const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qg-'));
test.before(async () => { srv = await start(); base = `http://127.0.0.1:${srv.address().port}`; });
test.after(() => srv.close());

test('browser journey passes with correct credentials', { skip: !hasPw }, async () => {
  process.env.OPSBRIDGE_DEMO_EMAIL = 'demo@x.test'; process.env.OPSBRIDGE_DEMO_PASSWORD = 's3cret-pw';
  const r = await runTest(journey(), base, { runId: 'r1', evidenceDir: dir });
  assert.equal(r.status, 'passed'); assert.ok(r.evidence.steps.every(s => s.ok));
});
test('failed browser journey saves a screenshot and names the failing step', { skip: !hasPw }, async () => {
  process.env.OPSBRIDGE_DEMO_PASSWORD = 'wrong-pw-123';
  const r = await runTest(journey(), base, { runId: 'r2', evidenceDir: dir });
  assert.equal(r.status, 'failed'); assert.match(r.failures[0].step, /Step 6/);
  const png = fs.readFileSync(path.join(dir, 'r2-login-journey.png')); assert.equal(png.slice(1, 4).toString(), 'PNG');
  const dump = JSON.stringify(r); assert.ok(!dump.includes('wrong-pw-123') && !dump.includes('s3cret-pw'), 'passwords must not appear in results');
});
test('journey is skipped, not failed, when demo credentials are not set', async () => {
  delete process.env.OPSBRIDGE_DEMO_EMAIL;
  const r = await runTest(journey(), base, { runId: 'r3', evidenceDir: dir });
  assert.equal(r.status, 'skipped');
});
test('full flow journey creates a customer and ticket and checks audit history', { skip: !hasPw }, async () => {
  process.env.OPSBRIDGE_DEMO_EMAIL = 'demo@x.test'; process.env.OPSBRIDGE_DEMO_PASSWORD = 's3cret-pw';
  const r = await runTest(flow(), base, { runId: 'flow1', evidenceDir: dir });
  assert.equal(r.status, 'passed', JSON.stringify(r.failures)); assert.ok(r.evidence.steps.every(s => s.ok));
  // {{runId}} templating: the created records carry the run id
  const customers = await (await fetch(base + '/customers')).text();
  assert.ok(customers.includes('QG Test Customer flow1') && customers.includes('qg-test-flow1@example.com'));
  const tickets = await (await fetch(base + '/tickets')).text();
  assert.ok(tickets.includes('QG Test Ticket flow1'));
});
