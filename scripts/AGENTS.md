# Scripts and build time refresh

## Overview

These Node scripts run at build time, not in the browser. `fetch-events.mjs` reads the public calendars that a browser cannot access and saves today's events and the next five days to `src/data/events-snapshot.json`. `morning.mjs` runs that fetch, a full build locally, then calls the Vercel deploy hook when the build passes, and keeps a short log. The daily GitHub workflow runs the same steps in CI as a health check and commits nothing. A pull request workflow runs the tests, place check, fetch, and build before merge. The Deploy workflow then calls the Vercel deploy hook, and Vercel builds and serves the site at https://today-in-colfax.vercel.app.

## Key files

| File | Owns |
|---|---|
| `scripts/fetch-events.mjs` | Reads iCalendar and RSS feeds and the techporch.org events index, filters to local places, writes the snapshot |
| `scripts/check-place-rules.mjs` | Checks that the shared place, town and upcoming day rules match between `fetch-events.mjs` and `src/lib/events.ts` |
| `scripts/morning.mjs` | Local refresh, build, and Vercel deploy hook call for a Windows task, writes `logs/morning.log` (kept to 400 lines); exports `readHookFile`, `pickHookValue`, and `checkHookUrl` for tests |
| `tests/*.test.mjs` | Node built-in tests (`npm test`) for the iCalendar and RSS parsers, snapshot and day helpers in `fetch-events.mjs`, deploy hook parsing in `morning.mjs`, and live Colfax event parsing, snapshot loading, fetching, and merging in `src/lib/events.ts` |
| `.github/workflows/daily-events.yml` | Daily runs at 11:00 UTC and 15:00 UTC (about 3 and 7 am in Colfax, the second is a back up try), checks the saved events are for today, builds only, commits and deploys nothing; on failure opens or updates one GitHub issue titled `Daily events failed` |
| `.github/workflows/pull-request.yml` | Pull request checks against `main`: tests, place rules, fetch, and build only; commits and deploys nothing |
| `.github/workflows/deploy.yml` | Calls the Vercel deploy hook on push to `main`, after a successful Daily events run, and on manual dispatch |
| `vercel.json` | Vercel build command `npm run build`, output `dist`, and Git push deploys off |
| `daily-events-refresh/` and `daily-events-refresh.zip` | Older copies from an earlier change, not used by the app |

## Conventions

- Fetch scripts use Node built ins only, no dependencies. Log lines start with `[events]`.
- Sources live in the `SOURCES` array. Each has a `calendar` page URL. An iCalendar feed uses `kind: 'ics'`, an RSS events feed uses `kind: 'rss'`, and the county events index uses `kind: 'index'` with a `hosts` filter for Miners Foundry, the Center for the Arts and the Curious Forge. The Colfax Area Chamber uses `kind: 'rss'` with its Modern Events Calendar feed. Events save `sourceName` and `sourceUrl` so the page can link to the calendar when the event has no direct link.
- All dates go through `pacificParts` or `pacificDay` so they read in Colfax time. A date with no time is a Colfax day, not UTC midnight.
- The town, nearby place, closure and routine patterns match `src/lib/events.ts`. Change both files together and run `npm run check:places`. The `prebuild` step, the daily workflow, and `morning.mjs` run this check first.
- All iCalendar events use Trumba's `City / Town / Region` field for the town when it is present. Go Nevada County and KNCO cover the whole region, so their events also use that field, or the venue address, for the local place check. A missing or unknown place is dropped there. A single-town feed can keep a venue-only listing through its source town.
- A calendar that fails is logged as a warning, skipped, and named in the snapshot `failedSources` list so the page can show a quiet note. The build still succeeds. The daily workflow's check step prints a GitHub Actions `::warning` annotation for each name in `failedSources`, so a broken feed shows on the run page without failing the run.

## Gotchas

- If no calendar can be read at all, the script exits without touching the snapshot, so the last good events stay. A real fault (broken parser, write error) exits with code 1 and also leaves the saved file alone.
- The snapshot holds all local events found for today and the next five days (`upcomingDays`: tomorrow through four days later). Each saved event has an `endMinutes` value when the calendar gives an end time on the same day (else `null`); the page uses it to move finished events last. The page shows the first three for today, puts the rest behind "More today", and shows a short "Next few days" list under it grouped by day with up to two events per day and the rest behind "More in the next few days". `groupUpcomingDays` in `src/lib/events.ts` shows an event that runs on several days with the same title, town and time once, on its first day, with the other days in `alsoDays` (shown as "also Wed, Thu").
- The GitHub workflow runs `npm run check:places` as its own step, then `npm run build --ignore-scripts` after its own fetch step. The `--ignore-scripts` flag stops the prebuild from fetching a second time, so the check must stay a separate step there.
- The daily workflow does not commit or push the snapshot, because the file is ignored by git. Vercel runs `npm run build` itself on every deploy, which fetches fresh events in the prebuild step.
- GitHub can start scheduled runs hours late, so the daily workflow has two crons (11:00 and 15:00 UTC). Each successful run is followed by the Deploy workflow, so there can be two fresh deploys a day. A separate alert job with `if: always() && needs.refresh.result != 'success'` opens one issue with the exact title `Daily events failed`, or adds a comment to the open one with that exact title, using the workflow token (`issues: write`); no new secret is needed. The alert job needs no checkout and passes `--repo`, so it also reports a timeout, a cancel, or a checkout failure. The refresh run fails when the saved snapshot day is not today in Colfax time, so a fetch that keeps an old file shows up as an alert.
- The Deploy workflow holds the only secret, `VERCEL_DEPLOY_HOOK_URL`. It passes the URL through an environment variable, never in logs, and has `permissions: {}`. If the hook fails or times out, the job fails and the last good Vercel deployment stays live.
- `morning.mjs` mentions `scripts/install-morning-job.ps1`, but that file is not in the repo.
- `morning.mjs` reads the deploy hook URL from the `VERCEL_DEPLOY_HOOK_URL` environment variable or from `.env.deploy` at the project root (ignored by `.gitignore`, never logged). It accepts only an `https` URL on `vercel.com`. If the URL is missing, the local build still passes and the log says the live site was not updated. A failed hook call exits with code 1 and leaves the last good deployment live.

_Drafted by /audit from the repo, worth a quick human pass. Edit freely: once a line stops matching this draft, later runs treat it as curated and will flag rather than overwrite it._
