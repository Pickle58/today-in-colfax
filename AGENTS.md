# Today in Colfax

## Stack

- **Language / Runtime**: TypeScript and Astro components, Node 22 or newer (built on Node 24)
- **Framework**: Astro 7, static output (`output: 'static'`), no UI framework
- **Key dependencies**: `astro` only. `@astrojs/check` and `typescript` are dev tools.
- **Package manager**: npm

## Build approach

Tracer Bullet (one real thread through every layer first: get the current page live on a free host, then add the share icon and preview on top).

## Commands

```bash
# Install
npm install
# Dev server (http://localhost:4321)
npm run dev
# Build (prebuild runs check:places then scripts/fetch-events.mjs, then astro build)
npm run build
# Refresh saved events only / morning refresh and build
npm run events:build
npm run morning
# Check shared place, town and upcoming day rules
npm run check:places
# Tests (Node built in test runner)
npm test
```

Type check: `npx astro check`. `npm test` runs the Node built-in test runner for the iCalendar and RSS parsers, snapshot helpers, upcoming day rules, deploy hook parsing, and live Colfax event parsing, snapshot loading, fetching, and merging. `npm run check:places` checks the shared place and upcoming day rules. Specs live in `docs/specs/` (`NNNN-title.md`), starting with `0001-live-site-and-deploy.md`.

## Rules

- No API keys and no accounts. External data comes only from free public sources. The deploy pipeline holds one GitHub secret, `VERCEL_DEPLOY_HOOK_URL`, for the Vercel deploy hook; the page itself has no keys.
- Weather, wind details, and air quality (Open-Meteo, free, no key), active weather alerts (National Weather Service, free, no key) and the City of Colfax calendar load in the browser on each visit. Sunrise and sunset are computed locally in `src/lib/sun.ts`. The alert banner also shows a short smoke/air note when US AQI is 101 or higher or PM2.5 is 35.5 µg/m³ or higher (`airAdvisory` in `src/lib/air.ts`). A failed alert fetch hides the alert part, a failed air quality fetch hides its line and note, and neither breaks the page.
- Dates and times always use Colfax time (`America/Los_Angeles`, `dayKey` in `src/lib/sun.ts`), never the visitor's time zone. A page left open reloads at midnight in Colfax time (`msUntilNextDay`), and checks for a new Colfax day when the tab becomes visible again.
- A network failure never fails the build or breaks the page. Show a calm fallback message and `EVENT_LINKS`. Never invent an event.
- `src/data/events-snapshot.json` is written by the build and is not in git. The page must build without it (`EMPTY_SNAPSHOT`), and saved events show only when `snapshot.day` equals today in Colfax and fall on today or the next five days.
- Closure notices are dropped. Weekly repeats and long runs (`routine`) sort after one time events. Finished events on today's list move below current events and show "ended" (needs `endMinutes`). The same event from two calendars shows once (`sameEvent` in `src/lib/events.ts`).
- The town and place rules in `scripts/fetch-events.mjs` must match `src/lib/events.ts`.
- Keep the page calm and accessible: `aria-live` regions, a `<noscript>` fallback, light and dark themes. User facing text is plain and short.

## Agent skills

Installed in `.agents/skills/` (symlinked for Claude Code):

- [astro](.agents/skills/astro/): `astrolicious/agent-skills`, Astro components, layouts, content and config conventions
- [deploy-to-vercel](.agents/skills/deploy-to-vercel/): `vercel-labs/agent-skills`, deploy apps and sites to Vercel
- [vercel-cli](.agents/skills/vercel-cli/): `vercel/vercel`, Vercel CLI operations and troubleshooting
- [github-actions](.agents/skills/github-actions/): `callstackincubator/agent-skills`, workflow structure, caching and security
- [architect](.agents/skills/architect/): `jsmastery-pro/skills`, design decisions and specs
- [audit](.agents/skills/audit/): `jsmastery-pro/skills`, writes and gap fills `AGENTS.md` files
- [check](.agents/skills/check/): `jsmastery-pro/skills`, verify and review before merge
- [debug](.agents/skills/debug/): `jsmastery-pro/skills`, root cause bug fixes
- [develop](.agents/skills/develop/): `jsmastery-pro/skills`, build features from a spec
- [document](.agents/skills/document/): `jsmastery-pro/skills`, PR, changelog and release prose
- [scope](.agents/skills/scope/): `jsmastery-pro/skills`, product scope in `docs/scope/`
- [sync](.agents/skills/sync/): `jsmastery-pro/skills`, keeps context files current after a change
- [test](.agents/skills/test/): `jsmastery-pro/skills`, writes tests for a change
- [vercel-cli-with-tokens](.agents/skills/vercel-cli-with-tokens/): `vercel-labs/agent-skills`, Vercel CLI with token authentication

## Context files

- [scripts/AGENTS.md](scripts/AGENTS.md): build time event fetch, morning refresh, and the daily workflow

_Drafted by /audit from the repo, worth a quick human pass. Edit freely: once a line stops matching this draft, later runs treat it as curated and will flag rather than overwrite it._
