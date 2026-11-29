'use strict';
// Usage: node gate.js [--break] [--tags=smoke,browser]   Runs the suite and exits 1 when a critical test fails (blocks the release).
const { runSuite } = require('./runner');
const crypto = require('node:crypto');
const suite = require('./suite.json');
const base = (process.env.TARGET_URL || 'https://opsbridge-orpin.vercel.app').replace(/\/$/, '');
const tagsArg = process.argv.find(a => a.startsWith('--tags='));
const tags = tagsArg ? tagsArg.slice(7).split(',').map(t => t.trim()).filter(Boolean) : undefined;
const runId = crypto.randomUUID().slice(0, 8);   // unique per run, so each run's test data (e.g. customer email) is unique
console.log(`Run ${runId} against ${base}${tags ? ` (tags: ${tags.join(',')})` : ''}`);
runSuite(suite, { base, breakIt: process.argv.includes('--break'), tags, runId }).then(r => {
  for (const t of r.tests) console.log(`${t.status.toUpperCase().padEnd(8)} ${t.id} (${t.ms} ms)${t.flaky ? ' FLAKY' : ''}`, ...t.failures.map(f => `\n         ${f.step}: expected ${f.expected}, got ${f.actual}`));
  console.log(r.gate.pass ? '\nGATE PASSED: release allowed' : `\nGATE FAILED: critical tests failing: ${r.gate.failedCritical.join(', ')}`);
  process.exit(r.gate.pass ? 0 : 1);
});
