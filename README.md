# Today in Colfax

A small, calm start page for Colfax, California. It shows the date, sunrise and
sunset, today's weather, a short forecast, and three things on today in Colfax,
Grass Valley and Nevada City.

Live data comes from free, public sources. There are no API keys and no
accounts.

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

The page reads the weather (Open-Meteo) and the City of Colfax calendar in your
browser on every visit. Sunrise and sunset are computed from Colfax's latitude
and longitude, so that works with no network.

## Build

```
npm run build
```

The static site goes to `dist/`. The build first runs `scripts/fetch-events.mjs`,
which saves that day's events from the county, library and Grass Valley
calendars into `src/data/events-snapshot.json`. That file is not in git: the
build creates it, and the page also builds when it is missing.

To refresh only the saved events, without a full build:

```
npm run events:build
```

## Daily refresh on GitHub

`.github/workflows/daily-events.yml` runs every morning at 14:00 UTC, which is
about 6 in the morning in Colfax in winter and 7 in summer. It fetches the
calendars, builds the site, and saves the new events back to the repo as a
commit. It does not deploy anything.

To run it by hand: open the repo on GitHub, go to Actions, open "Daily events",
and click "Run workflow". If you pushed a change since it started, it rebases
before it pushes its own commit. Only one run happens at a time.

## How the events work

- At build time: Nevada County, Nevada County Library, Grass Valley Downtown,
  and Miners Foundry plus the Center for the Arts. Miners Foundry and the Center
  do not allow a build server to read their own pages, so their events are
  taken from the public county events index at techporch.org and filtered to
  those venues.
- On every visit: the City of Colfax calendar, read in the browser.
- Saved events are shown only when the build is for today. An older page shows
  no saved events, so a stale event is never shown as today's.
- If nothing can be read, the page shows a calm message and links to local
  calendars to check.

A build with no network still succeeds. If no calendar can be read at all, the
last saved events stay in the file. A broken feed never erases today's events.

## Files

```
astro.config.mjs          Astro config (static site)
package.json              scripts and dependencies
src/pages/index.astro     the page, markup and browser script
src/layouts/Layout.astro  shared HTML shell
src/styles/global.css     all styling, light and dark
src/lib/sun.ts            sunrise and sunset, always in Colfax time
src/lib/weather.ts        Open-Meteo weather and forecast
src/lib/events.ts         event parsing, live Colfax fetch, fallback links
src/data/events-snapshot.json   events saved by the last build (not in git)
scripts/fetch-events.mjs  build-time event fetch
```
