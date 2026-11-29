# QualityGate

A QA platform that runs a test suite against a live app, keeps evidence for every failure, and blocks a release when a critical check fails. Its demo target is [OpsBridge](https://opsbridge-orpin.vercel.app), another project in this portfolio.

**Live demo:** LIVE_DEMO_URL_HERE (open it and press "Run the smoke suite")

## 2-minute demo
1. Press **Run the smoke suite**. Real HTTP requests go to OpsBridge.
2. Open any check to see its request, response and timing. Secrets are redacted.
3. Press **Break one check and re-run**. One expectation is made wrong on purpose.
4. The report shows the failed step (expected vs actual) and the gate turns red: release blocked.

## How it works
Dashboard → `POST /api/runs` → runner executes `suite.json` → results and evidence saved → report → `GET /api/gate` (200 allowed, 422 blocked). CI uses `npm run gate`, which exits with code 1 when a critical check fails.

## Features
- Checks for status code, content type, response time, body content and JSON fields
- Retry-once flaky detection (pass-after-fail is badged, never hidden)
- Evidence capture with redaction of Authorization, cookies, tokens and passwords
- Critical vs normal priority; the gate blocks only on critical failures
- Timeout, skipped and failed states; one run at a time
- 9 automated tests for the runner itself; GitHub Actions runs them plus the live gate

## Run locally
```
npm test
npm start        # http://localhost:3000
TARGET_URL=https://your-app npm run gate
```
No dependencies; needs Node 20+.

## Measured numbers
To be filled from real runs (method: run `npm run gate` 10 times against the live target and record the output). Not yet measured.

## Deliberately simplified
- API checks only; browser tests (Playwright) with screenshots and traces are planned
- No user login; run history is a JSON file and resets on redeploy on free hosting
- Target URL is fixed by server configuration, so visitors cannot point it at other sites
