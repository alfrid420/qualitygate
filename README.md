# QualityGate

A QA platform that runs API and real-browser tests against a live app, keeps evidence for every failure, files defect reports, tracks flaky tests, and blocks a release when a critical check fails. Its demo target is [OpsBridge](https://opsbridge-orpin.vercel.app), another project in this portfolio.

**Live demo:** https://qualitygate-ej32.onrender.com (press "Run the smoke suite")

## 2-minute demo
1. Press **Run the smoke suite**. API checks run against OpsBridge, and a browser journey signs in, adds a test customer, opens a ticket, watches it get assigned, and checks its audit history.
2. Open any check. Failures show the exact failing step, expected vs actual, and a screenshot of the page at that moment.
3. Press **Break one check and re-run**. One expectation is made wrong on purpose and the gate turns red.
4. Press **Create defect report** on a failed check. The defect keeps severity, environment, reproduction steps and the linked test.
5. After a few runs, **Test health** shows each test's pass history and flags flaky ones.

## How it works
Dashboard → `POST /api/runs` → runner executes `suite.json` (API checks with `fetch`, browser journeys with Playwright) → results and screenshots saved → report → `GET /api/gate` (200 allowed, 422 blocked). CI runs `npm run gate`, which exits with code 1 when a critical check fails. `POST /api/runs` accepts an optional `tags` array to run a subset (smoke, sanity, browser journeys); `node gate.js --tags=smoke` does the same from the command line.

## Features
- API checks: status, content type, response time, body content, JSON fields
- Browser journeys written as plain steps (open, fill, click, select, expect text, expect not-text, expect URL). Steps wait for conditions, never fixed sleeps
- Full-flow journey: sign in → add a customer → open a ticket → verify auto-assignment → verify audit history (creation, then a status change). Test data is named `QG Test … <run id>` so it is obvious on the live demo, and each run gets a fresh id (customer emails are unique per run)
- Failure screenshots, step log and console errors. Credentials come from environment variables, are never stored in the suite, and are never written to results
- Flaky detection: retry once; pass-after-fail is badged flaky. Test health looks at the last 10 runs
- Critical vs normal priority. Only critical failures block the release
- Timeout, skipped and failed states; one run at a time
- 14 automated tests, including two that drive a real browser; GitHub Actions runs them plus the live gate

## Run locally
```
npm install
npx playwright install chromium
npm test
npm start          # http://localhost:3000
```
Browser journeys need `OPSBRIDGE_DEMO_EMAIL` and `OPSBRIDGE_DEMO_PASSWORD`. Without them the journey is shown as skipped. Where Chromium has no direct internet access, set `QG_PROXY_SERVER` to a local forward proxy (for example `http://127.0.0.1:8888`) — the browser then connects through it; without it, it connects directly.

## Deploy
`render.yaml` deploys the included `Dockerfile` (Playwright's official image) to Render. Set the two demo credential variables in the Render dashboard.

## Measured numbers
10 consecutive full-suite runs against live OpsBridge (Nov 29, 2026, evening IST, from this VM; Render backend already warm — the very first run of the day takes ~50 s while it wakes up):

| | |
|---|---|
| Gates passed | 10 / 10 |
| Tests passed | 60 / 60 (6 tests × 10 runs) |
| Flaky tests | 0 |
| Whole-run time | median 12.9 s (min 12.2 s, max 14.5 s, mean 13.0 s) |
| Median check time per run | median 473 ms (range 360–698 ms) |
| Slowest check (median) | opsbridge-flow journey, 7.4 s (range 6.9–9.0 s) |
| Login journey (median) | 4.3 s (range 3.9–4.6 s) |
| API checks (median) | 121–405 ms each |

Method: `OPSBRIDGE_DEMO_EMAIL=manager@acme.demo OPSBRIDGE_DEMO_PASSWORD=demo1234 node /home/hatch/workspace/tmp/qg-measure.cjs`, which calls `runSuite` 10 times in a row with a fresh run id each time and records pass/fail, total and median durations, and flaky count. Raw per-run results are in that script's output (`qg-measure.json`, kept in the workspace tmp dir, not in the repo).

## Deliberately simplified
- No user login or database yet: run history is JSON files and resets on redeploy on free hosting
- Browser traces are not saved (screenshots only), to avoid capturing typed values
- OpsBridge has no `/login` route (sign-in is a state on `/`) and its email input has no `type` attribute — the suite was written against the real pages, not assumed ones
- OpsBridge's ticket form loads its customer list once at sign-in, so the journey reloads the page after adding a customer before the new customer appears in the form's dropdown
- The journey creates clearly-named test data (`QG Test Customer …`, `QG Test Ticket …`) on the live shared OpsBridge demo; it is not cleaned up afterwards
- Target URL is fixed by server configuration, so visitors cannot point it at other sites
