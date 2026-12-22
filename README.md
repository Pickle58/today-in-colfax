# Today in Colfax

A small, calm start page for Colfax, California. It shows the date, sunrise and
sunset, today's weather, a short forecast, and what is on today and in the next
few days in Colfax, Grass Valley and Nevada City.

Live site: https://today-in-colfax.vercel.app

Live data comes from free, public sources. There are no API keys and no
accounts in the page.

## Node version

Node 22 or newer. The project was built and tested with Node 24.

## Setup

```
npm install
```

## Run

```
npm run dev
```

Open http://localhost:4321.

The page reads the weather and air quality (Open-Meteo), active weather alerts
(National Weather Service) and the City of Colfax calendar in your browser on
every visit. Air quality shows the US AQI, fine smoke particles (PM2.5), and the
highest pollen reading when the feed reports one. Wind shows the direction and
gusts. If the air quality feed cannot be read, the small line stays hidden and
the rest of the page works as usual. Sunrise and sunset are computed from
Colfax's latitude and longitude, so that works with no network.

The alert banner shows when the National Weather Service has an active alert
for Colfax. It also gets a short calm note when the Open-Meteo air quality
reading is poor (US AQI 101 or higher, or PM2.5 35.5 µg/m³ or higher), with no
alert needed. With no alert and clean air, or when both feeds cannot be read,
the banner stays hidden and the rest of the page works as usual.

## Build

```
npm run build
```

The static site goes to `dist/`. The build first runs the shared place rule
check, then `scripts/fetch-events.mjs`, which saves the events from the local
calendars into `src/data/events-snapshot.json`. That file is not in git: the
build creates it, and the page also builds when it is missing.

To refresh only the saved events, without a full build:

```
npm run events:build
```

To check that the shared place and upcoming day rules in the build script and page still match:

```
npm run check:places
```

To run the small Node test suite for the iCalendar and RSS parsers, snapshot helpers, upcoming day rules, deploy hook parsing, and live Colfax event parsing, snapshot loading, fetching, and merging:

```
npm test
```

## Deploy

Vercel (a free website host) builds the site from the GitHub repo and serves it
at https://today-in-colfax.vercel.app. It runs `npm run build` with Node 22.x,
so the prebuild event fetch runs on every deploy.

A separate Deploy workflow starts every production deploy by calling a Vercel
deploy hook. It runs on a push to `main`, after a successful Daily events run,
and on a manual button. Vercel's own push deploys are off in `vercel.json`, so
each change deploys once.

One time setup (already done for this repo):

1. In Vercel, import the GitHub repo as project `today-in-colfax` so the
   address is https://today-in-colfax.vercel.app. Keep the repo connected to
   Git, because deploy hooks need that connection.
2. In the project settings, set Node.js to 22.x and the production branch to
   `main`. Framework preset is Astro.
3. In Settings, open Git, then Deploy Hooks. Make a hook for branch `main` and
   copy its URL.
4. In the GitHub repo, open Settings, then Secrets and variables, then Actions.
   Add a repository secret named `VERCEL_DEPLOY_HOOK_URL` with the hook URL.

The local morning refresh also deploys. `npm run morning` refreshes the events,
builds into `dist/`, then calls the same Vercel deploy hook when the build
succeeds, so the live site updates without waiting for the GitHub schedule. Put
the hook URL in a file named `.env.deploy` in the project root, on one line:

```
VERCEL_DEPLOY_HOOK_URL=https://api.vercel.com/v1/integrations/deploy/...
```

The `VERCEL_DEPLOY_HOOK_URL` environment variable also works and wins over the
file. `.env.deploy` is ignored by git, and the URL is never printed or logged.
If the URL is missing, the local build still works and the log says the live
site was not updated. If the call fails, the log says so and the last good site
stays live.

If the hook URL is empty or the call fails, the Deploy workflow fails and the
last good site stays live. A failed Vercel build also leaves the last good site
live. To fix a bad but ready deployment, revert the bad commit on `main` (this
triggers a new deploy), or use Instant Rollback in the Vercel dashboard. The
manual Run workflow button only rebuilds current `main`. Build logs and deploy
history live in the Vercel dashboard.

## Daily refresh on GitHub

`.github/workflows/daily-events.yml` runs every morning at 11:00 UTC (about 3
am in Colfax in winter, 4 in summer) and again at 15:00 UTC (about 7 am in
winter, 8 in summer) as a back up try, because GitHub can start scheduled runs
hours late. It fetches the calendars, checks that the saved events are for
today in Colfax time, and builds the site as a health check. It commits
nothing and pushes nothing. When it succeeds, the Deploy workflow runs and asks
Vercel to publish a fresh build, which fetches its own events.

If the daily refresh fails, times out, or is cancelled, a separate alert job
in the same workflow opens a GitHub issue titled exactly "Daily events failed"
with a link to the run, or adds a comment to the already open issue. No new
secret or account is needed. Fix the cause, then run the workflow
again and close the issue when the site is fresh.

To run it by hand: open the repo on GitHub, go to Actions, open "Daily events",
and click "Run workflow". Only one run happens at a time.

## How the events work

- At build time: Nevada County, Nevada County Library (all branches), Grass
  Valley Downtown, Go Nevada County, KNCO community calendar, City of Grass
  Valley, City of Nevada City events, Nevada City Chamber, Nevada County Arts
  Council, Colfax Area Chamber (including Colfax library storytimes and City
  Council), Nevada Theatre, and First Baptist Church. Miners Foundry, the
  Center for the Arts, and the Curious Forge do not allow a build server to
  read their own pages, so their events are taken from the public county
  events index at techporch.org and filtered to those venues. The build saves
  events for today and the next five days.
- Reviewed but not added: Historic Colfax and Crossroads Church block the
  build server with Cloudflare; Sierra College's feed had no local campus
  events in the next two months; the separate county library branch feeds
  repeat the all-branch feed; school district feeds list mostly closures and
  internal school notices. The City of Colfax calendar is read live instead.
- On every visit: the City of Colfax calendar for today and the next five days,
  read in the browser. The next few days use one request for the whole range,
  and more requests only when the calendar has more than one page of results.
- The page shows the first three events for today. The rest sit behind a
  "More today" toggle. An event that has already ended (its end time is known
  and has passed in Colfax time) moves below current events and shows "ended"
  after the time, with a lighter look. A short "Next few days" list below groups up to two
  events under each of the next five days, with more behind "More in the next
  few days". An event that runs on several days with the same title, town and
  time shows once, on its first day, with the other days listed after the time
  (for example "also Wed, Thu").
- Saved events are shown only when the build is for today and fall on today or
  the next five days. An older page shows no saved events, so a stale event is
  never shown as today's.
- The same event listed by two calendars shows once. Listings match on the same
  day when they share a link, or have the same title in the same town, or have
  the same town and start time with all meaningful words of the shorter title
  in the longer one (two or more words). One shared word is not enough.
- An event with no direct link shows a quiet link to the calendar it came from,
  so every event has somewhere useful to go.
- If a calendar fails during the build or a live check fails, the page still
  shows other events and adds a quiet line under the events card naming the
  calendars it could not check.
- If nothing can be read, the page shows a calm message and links to local
  calendars to check.

A build with no network still succeeds. If no calendar can be read at all, the
last saved events stay in the file. A broken feed never erases today's events.

## Files

```
astro.config.mjs          Astro config (static site)
package.json              scripts and dependencies
public/                   favicon, app icons, manifest, and link preview image
src/pages/index.astro     the page, markup and browser script
src/layouts/Layout.astro  shared HTML shell and link preview tags
src/styles/global.css     all styling, light and dark
src/lib/sun.ts            sunrise and sunset, always in Colfax time
src/lib/weather.ts        Open-Meteo weather and forecast
src/lib/air.ts            Open-Meteo air quality, smoke, and pollen
src/lib/events.ts         event parsing, live Colfax fetch, fallback links
src/data/events-snapshot.json   events saved by the last build (not in git)
scripts/fetch-events.mjs  build-time event fetch
tests/                    Node built-in tests for scripts and event helpers
```
