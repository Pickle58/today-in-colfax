# Scope: Today in Colfax

A calm start page for Colfax, California: the date, sun, local weather, and what is on today and in the next few days. Built for me, and shared with a few people.

**Build approach:** Tracer Bullet (one real thread through every layer first: get the current page live on a free host, then add the share icon and preview on top).
**Workflow:** Alpha (after /develop, run /check verify on the real app). The project default level of rigor. `/architect` is the recommended first stop for a feature with a real decision, but skippable when you already know the build. Any feature can carry its own tag (e.g. `· GA`) to do more or less.

_These are recommendations to keep your build orderly, not requirements. Skip anything that does not fit: if you already know how to build a feature, use `/develop` and skip `/architect`. You decide when a feature is `done`._

## At a glance

| # | Feature | Phase | Status |
|---|---------|-------|--------|
| A | Date and sun card | Existing | existing |
| B | Weather card | Existing | existing |
| C | Today's events card | Existing | existing |
| D | Morning event refresh | Existing | existing |
| 1 | Live site and deploy | Slice 1 | done |
| 2 | Favicon and link preview | Slice 2 | done |

## Existing

### A. Date and sun card · existing
Shows today's date in Colfax, with sunrise, sunset and daylight length computed locally. code in `src/lib/sun.ts`, `src/pages/index.astro`

### B. Weather card · existing
Current conditions, a short forecast, and nearby town lines from Open-Meteo, loaded in the browser. code in `src/lib/weather.ts`, `src/pages/index.astro`

### C. Today's events card · existing
Today's real events and a short "Next few days" list from the saved build data and the live Colfax calendar. The first three events for today show at once, and the rest sit behind a "More today" toggle. "Next few days" groups events under each of the next five days after today, with up to two compact events per day and the rest behind "More in the next few days". An event that runs on several days with the same title, town and time shows once, on its first day, with the other days named after the time. Finished events move below current events and show "ended". The same event from two calendars shows once. Calm fallback links stay when none are found today. code in `src/lib/events.ts`, `scripts/fetch-events.mjs`, `src/pages/index.astro`

### D. Morning event refresh · existing
Daily GitHub workflow that fetches the calendars and builds the site as a health check, then the Deploy workflow asks Vercel to publish a fresh build. code in `.github/workflows/daily-events.yml`, `.github/workflows/deploy.yml`, `scripts/fetch-events.mjs`, `scripts/morning.mjs`

## Slice 1: Live site and deploy

### 1. Live site and deploy · done
The current page online at a free public HTTPS address. Every push to main deploys, and the morning events run deploys its fresh build too.
**Done when:** the page is reachable at a public HTTPS URL with today's date, weather and events working; a push to main updates the live site; the morning workflow deploys after its commit; a failed deploy leaves the last good site up.
spec [0001](../specs/0001-live-site-and-deploy.md) · code in `vercel.json`, `.github/workflows/deploy.yml`, `.github/workflows/daily-events.yml`
- [x] Design it (spec): `/architect live site and deploy`
- [x] Build it: /develop live site and deploy
  - [x] Vercel project setup, deploy hook secret, and `vercel.json` (AC-1, AC-4, AC-6)
  - [x] Deploy workflow with push, after daily run, and manual triggers (AC-2, AC-3, AC-5, AC-7)
  - [x] Daily events drops the save step and keeps fetch and build only (AC-3, AC-8)
  - [x] README and `scripts/AGENTS.md` deploy and recovery docs (AC-8)
- [x] Verify it: /check verify live site and deploy
- [ ] Known gap: the failed Vercel build case (AC-5) was not exercised. Test it safely outside production, or accept the gap.

## Slice 2: Favicon and link preview

### 2. Favicon and link preview · done
A proper icon and link preview so a shared link looks finished and reads well in chat and search.
**Done when:** the site serves a favicon and a home screen icon, a shared link shows the right title, description and preview image, and no icon request fails.
spec [0002](../specs/0002-favicon-and-link-preview.md) · code in `public/`, `src/layouts/Layout.astro`
- [x] Design it (spec): `/architect favicon and link preview`
- [x] Build it: /develop favicon and link preview
  - [x] Add favicon, home screen icons, and manifest (AC-1, AC-3, AC-4)
  - [x] Add title, description, preview image, and social tags (AC-2)
  - [x] Update README files list (AC-4)
- [x] Verify it: /check verify favicon and link preview

## Deferred

Out of scope for the current build pass, kept so the plan stays honest.
- **Custom domain**: a domain name of my own for the site · needs a decision
- **Visitor counts**: small privacy friendly visit counts · needs a decision
- **Add to phone home screen**: install as a full screen app · needs a decision
- **More event coverage**: add or fix more local calendars · needs a decision
- **More local info**: another card such as air quality or road conditions · needs a decision

## Legend

**The decision box.** Every feature carries exactly one, the sub-task whose label ends with `(spec)`. Its wording varies (`Design it (spec)` normally, `Decide the stack (spec)` on Stack & architecture), so skills locate it by that `(spec)` suffix, never by an exact label. Every other box is an execution box and `/architect` never ticks one.

**Feature lifecycle**: the scope updates as a feature moves; each row is what it shows and who sets it:

| State | Set by | The feature shows |
|---|---|---|
| `planned` · needs a decision | `/scope` | one box: `Design it (spec): /architect <feature>` |
| `in-progress` (designed) | **`/architect` at spec capture** | `Design it` ticked; spec linked; `Build it: /develop <feature>` + **2 to 5 milestones**; the tier's closing boxes (`Verify it` Alpha+, `Test it` Beta+, `Review it` + `Document it` GA); any surfaced follow-up enrolled |
| `in-progress` (building) | `/develop` | milestone sub-boxes tick one by one; code pointer filled |
| `in-progress` (verified) | `/check verify` | `Build it` + milestones ticked; `Verify it` ticked |
| `done` | **you, when you decide it is** (any skill sets it when you say so); `/sync` reconciles | boxes you ran ticked, skipped ones marked skipped; the tier's last stage (`Prototype` → after `/develop`; `Alpha` → after `/check verify`; `Beta`/`GA` → after `/test`) is the suggested point to call it done; `/sync` captures conventions |

- **Next step** = the first unticked box (always a command or a tracked milestone).
- **needs a decision** = run `/architect` first; otherwise straight to `/develop` (or `/audit` for standards & tooling). The tag drops once the spec is captured.
- **Atomic build tasks live in the spec's `## Build plan`, not here**: the scope carries only the milestone rollup.
- **Status** `planned` → `in-progress` → `done`, plus `existing` (pre-workflow) and `dropped` (de-scoped, kept for history).
- **Approach tag** beside a heading (e.g. `· Facade`) overrides the project default for that feature; no tag = inherits it.
- **Workflow tier tag** beside a heading (e.g. `· GA`, `· Prototype`) sets that one feature's rigor above or below the project default; no tag inherits the default. It decides the feature's check boxes and each skill's next suggestion.
- **Workflow** (header line) is the project default, what runs after `/develop`: **Prototype** = nothing (trust develop's own build time self check); **Alpha** = `/check verify`; **Beta** = `/check verify` then `/test`; **GA** = adds a fresh model `/check review` then `/document`. A feature built on an unratified decision (an `Assumed` spec) stays flagged, but that never blocks `done`.
- **Pointer line** (`spec <n> · code in <path>`): the spec link added by `/architect`, the code path by `/develop`.
