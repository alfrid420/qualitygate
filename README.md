# QualityGate

A QA platform that runs API and real-browser tests against a live app, keeps evidence for every failure, files defect reports, tracks flaky tests, and blocks a release when a critical check fails. Its demo target is [OpsBridge](https://opsbridge-orpin.vercel.app), another project in this portfolio.

**Live demo:** LIVE_DEMO_URL_HERE (press "Run the smoke suite")

## 2-minute demo
1. Press **Run the smoke suite**. API checks and a real browser login journey run against OpsBridge.
2. Open any check. Failures show the exact failing step, expected vs actual, and a screenshot of the page at that moment.
3. Press **Break one check and re-run**. One expectation is made wrong on purpose and the gate turns red.
4. Press **Create defect report** on a failed check. The defect keeps severity, environment, reproduction steps and the linked test.
5. After a few runs, **Test health** shows each test's pass history and flags flaky ones.

## How it works
Dashboard → `POST /api/runs` → runner executes `suite.json` (API checks with `fetch`, browser journeys with Playwright) → results and screenshots saved → report → `GET /api/gate` (200 allowed, 422 blocked). CI runs `npm run gate`, which exits with code 1 when a critical check fails.

## Features
- API checks: status, content type, response time, body content, JSON fields
- Browser journeys written as plain steps (open, fill, click, expect text, expect URL). Steps wait for conditions, never fixed sleeps
- Failure screenshots, step log and console errors. Credentials come from environment variables, are never stored in the suite, and are never written to results
- Flaky detection: retry once; pass-after-fail is badged flaky. Test health looks at the last 10 runs
- Critical vs normal priority. Only critical failures block the release
- Timeout, skipped and failed states; one run at a time
- 12 automated tests, including two that drive a real browser; GitHub Actions runs them plus the live gate

## Run locally
```
npm install
npx playwright install chromium
npm test
npm start          # http://localhost:3000
```
Browser journeys need `OPSBRIDGE_DEMO_EMAIL` and `OPSBRIDGE_DEMO_PASSWORD`. Without them the journey is shown as skipped.

## Deploy
`render.yaml` deploys the included `Dockerfile` (Playwright's official image) to Render. Set the two demo credential variables in the Render dashboard.

## Measured numbers
Not yet measured. Method: run `npm run gate` 10 times against the live target and record pass rate, median and total duration, and flaky count.

## Deliberately simplified
- No user login or database yet: run history is JSON files and resets on redeploy on free hosting
- Browser traces are not saved (screenshots only), to avoid capturing typed values
- The journey's selectors are generic (`input[type=email]` and so on) and may need adjusting to OpsBridge's pages
- Target URL is fixed by server configuration, so visitors cannot point it at other sites
