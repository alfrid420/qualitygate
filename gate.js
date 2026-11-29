'use strict';
// Usage: node gate.js [--break]   Runs the suite and exits 1 when a critical test fails (blocks the release).
const { runSuite } = require('./runner');
const suite = require('./suite.json');
const base = (process.env.TARGET_URL || 'https://opsbridge-orpin.vercel.app').replace(/\/$/, '');
runSuite(suite, { base, breakIt: process.argv.includes('--break') }).then(r => {
  for (const t of r.tests) console.log(`${t.status.toUpperCase().padEnd(8)} ${t.id} (${t.ms} ms)${t.flaky ? ' FLAKY' : ''}`, ...t.failures.map(f => `\n         ${f.step}: expected ${f.expected}, got ${f.actual}`));
  console.log(r.gate.pass ? '\nGATE PASSED: release allowed' : `\nGATE FAILED: critical tests failing: ${r.gate.failedCritical.join(', ')}`);
  process.exit(r.gate.pass ? 0 : 1);
});
