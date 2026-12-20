# 0001. Live site and deploy

**Date**: 2026-12-20
**Status**: Accepted

## Summary

This spec puts Today in Colfax on the public internet at https://today-in-colfax.vercel.app. Vercel (a website hosting service) builds the site from the GitHub repo and serves it over HTTPS. A new Deploy workflow in GitHub calls a private deploy link when code reaches `main` and after each morning events run, while Vercel's own push deploys stay off so each change deploys once. When a build or a deploy call fails, Vercel keeps the last good site live, and the morning workflow stops trying to commit the ignored events file.

## Context

Today in Colfax is a static Astro page that is built only on the owner's computer. The date and sun card, the weather card, the events card, and the morning event refresh already work, but the page has no public address. The first slice in the scope is to put the current page on a free host so the owner can open it each morning, and to publish every push and every morning refresh without manual steps.

The forces in play: hosting must cost nothing, there is no custom domain, and there is no analytics. The page still owns the project rule of no API keys and no accounts for its data. The host must build the same site with `npm run build`, which runs `scripts/fetch-events.mjs` in the prebuild step and writes `src/data/events-snapshot.json` before Astro builds. That snapshot file is ignored by git and is not tracked, so a fresh build on a host starts without it, fetches events itself, and must still build when every calendar fetch fails.

One existing mismatch affects the morning path. The Daily events workflow ends with a "Save the new events" step that commits `src/data/events-snapshot.json`, but commit 252ba18 removed that file from git and added it to `.gitignore`. Because git does not track the file, the step's `git diff --quiet` sees no change, prints "No change in the saved events.", and exits 0 before it reaches `git add`; the run stays green and never commits. A forced add of the ignored file would fail, and tracking the file again would bring back the merge conflicts that commit removed. So the morning run currently produces a build but no commit, and nothing deploys.

> ⚠️ Premise note: The project rule says "No API keys and no accounts". This feature adds a free Vercel account (signed in with GitHub) and one GitHub secret (the deploy hook URL). The rule stays true for the page itself: the site reads only free public sources, has no sign in, and stores no keys. Only the deploy pipeline holds a secret, and only GitHub holds it. Also, the scope says the morning workflow deploys after its commit. Since that save step never commits today, this spec removes it instead: Daily events fetches and builds only, and the Deploy workflow runs after each successful daily run, where Vercel fetches fresh events during its own build. The scope wording for feature D needs a small update after this ships.

## Requirements

**User stories**:

- As the owner, I want the page at a stable public HTTPS address so I can open it each morning from any device.
- As the owner, I want every push to `main` to reach the live site without manual steps so the page keeps up with changes.
- As the owner, I want the morning events refresh to reach the live site automatically so today's saved events appear.
- As the owner, I want a failed deploy or a failed data source to leave a working page up so a bad morning never takes the site down.

**Acceptance criteria** (the contract, each criterion is IDed and independently checkable):

- **AC-1**: The page is reachable over HTTPS at `https://today-in-colfax.vercel.app` and shows today's date in Colfax, sun times, weather, and events working; when a live data source fails, the page still loads with the existing calm fallback message and event links.
- **AC-2**: A push to `main` triggers the Deploy workflow, which calls the Vercel deploy hook and results in a new Vercel production deployment of that commit.
- **AC-3**: After a successful Daily events run, the Deploy workflow runs automatically and triggers a Vercel production build, whether or not the morning run produced a new commit; the Daily events workflow no longer tries to commit or push the ignored snapshot.
- **AC-4**: Vercel does not create its own deployments from pushes (`vercel.json` sets `git.deploymentEnabled` to `false`); only the Deploy workflow's hook call starts a production deploy, and each trigger causes one production deploy.
- **AC-5**: A failed Vercel build or a failed hook call leaves the last good production deployment live at the site address; a hook call that returns an HTTP error or times out fails the Deploy workflow; the hook URL lives only in the GitHub secret `VERCEL_DEPLOY_HOOK_URL` and never appears in the repo or in logs.
- **AC-6**: Vercel builds the site with Node 22.x using `npm run build`, so the prebuild event fetch runs on every deploy; the build succeeds when no snapshot exists or every calendar fetch fails, using the existing empty snapshot and fallback behavior.
- **AC-7**: The Deploy workflow runs on push to `main`, on `workflow_run` completion of the Daily events workflow on `main` when its conclusion is `success`, and on manual `workflow_dispatch`; it has no pull request trigger and no preview environment, and its job calls the hook once, with no type check step.
- **AC-8**: README, `scripts/AGENTS.md`, and the comments in both workflows describe the live URL, the deploy flow, and the daily run's fetch and build role accurately; README has a short Deploy section with the one time setup steps and how to recover from a bad but ready deployment; the daily workflow no longer tries to save or deploy anything by commit.

## Options considered

### Option 1: Vercel with a Deploy workflow calling a deploy hook, and Vercel Git auto deploys off

The repo is connected to a Vercel project named `today-in-colfax`. A `vercel.json` sets `git.deploymentEnabled` to `false`, so Vercel does not deploy on pushes by itself. A new `.github/workflows/deploy.yml` runs on push to `main`, after a successful Daily events run, and on a manual button; it only calls the project's deploy hook URL, which is kept in the GitHub secret `VERCEL_DEPLOY_HOOK_URL`. Vercel pulls `main` and builds the site with `npm run build` and Node 22.x. Daily events drops its commit step and only fetches and builds to prove the morning fetch works.

**Pros**:
- One small workflow is the single place that decides when a production deploy starts, including the manual button.
- No Vercel token or project IDs in GitHub; the deploy hook URL is the only secret.
- Vercel builds the same way every time, with its own build logs and its rollback behavior on failure.
- The daily workflow drops its dead save step and the snapshot stays out of git, so pull requests stop conflicting on that file.

**Cons**:
- The deploy workflow depends on the Vercel project staying connected to Git, because deploy hooks exist only for Git connected projects.
- Build failures are diagnosed in Vercel, not in the GitHub workflow log; the workflow only shows whether the hook accepted the request.
- Node version and framework settings live in the Vercel dashboard, outside the repo, though `vercel.json` does cover the Git deploy switch.

### Option 2: Vercel Git integration only (no Deploy workflow)

Connect the repo to Vercel and let its Git integration deploy on every push to `main`. No workflow and no secret are needed.

**Pros**:
- Fewest moving parts: nothing to write beyond the Vercel project setup.
- Vercel shows the commit and preview link for each deploy in GitHub.

**Cons**:
- No separate Deploy workflow, which the engineer chose on purpose.
- No manual redeploy button in GitHub, and a quiet morning with no commit would never trigger a rebuild.
- Depends on Vercel's Git app receiving the bot's push webhook, which is less visible than a GitHub Actions run.

### Option 3: Vercel CLI deploy from the Deploy workflow

The Deploy workflow checks out the repo, sets up Node 22, runs `npm ci` and `npm run build`, and deploys `dist/` with the Vercel command line tool using a `VERCEL_TOKEN` secret plus project and org IDs. `vercel.json` still turns off Git auto deploys.

**Pros**:
- The build runs in GitHub Actions, so build logs and Node version sit with the rest of the repo's automation.
- The workflow can run a check before deploying.

**Cons**:
- Three Vercel secrets and a longer workflow to maintain, for a site whose build is one static page.
- Duplicate builds are easy: the workflow must deploy with `--prebuilt` and still keep Git auto deploys off.
- A Vercel token usually comes with a broader scope than a single branch deploy hook.

### Option 4: GitHub Pages with an Actions deployment

Use the existing GitHub account and deploy a built `dist/` folder to GitHub Pages from a workflow, using the Pages artifact and deploy actions, with `base` set in `astro.config.mjs` for the repository path.

**Pros**:
- No new hosting account and no secrets at all; everything stays inside GitHub.
- Free for public repositories and well documented.

**Cons**:
- The public address becomes `https://pickle58.github.io/today-in-colfax/`, a path under the owner's GitHub name, not a dedicated project address; internal links and assets need the base path.
- Pages must be enabled and its source set to GitHub Actions once in the repo settings.
- The workflow must build the site itself, so it carries Node setup, install, and fetch steps that the host would otherwise own.

## Decision

**Chosen option**: Option 1: Vercel with a Deploy workflow calling a deploy hook, and Vercel Git auto deploys off

Use Vercel's free Hobby plan for a public static site at `https://today-in-colfax.vercel.app`. Add a separate Deploy workflow that only calls a Vercel deploy hook on branch `main` for production, on push to `main`, after a successful Daily events run, and on manual dispatch. Turn off Vercel's own push deployments with `vercel.json`, pin Node 22.x in the Vercel project settings, and remove the commit and push steps from Daily events.

**Implementation skills**: `deploy-to-vercel` (`vercel-labs/agent-skills`, `.agents/skills/deploy-to-vercel/`) · `vercel-cli` (`vercel/vercel`, `.agents/skills/vercel-cli/`) · `vercel-cli-with-tokens` (`vercel-labs/agent-skills`, `.agents/skills/vercel-cli-with-tokens/`) · `github-actions` (`callstackincubator/agent-skills`, `.agents/skills/github-actions/`)

## Rationale

The engineer chose Vercel for hosting and a separate Deploy workflow, main only, with no type check gating the publish. A deploy hook keeps that shape while adding almost nothing to maintain: the workflow is a few lines, has no checkout or build steps, and needs no Vercel token. A hook call is also idempotent in the way that matters here, because Vercel always builds the latest `main`; two triggers close together still publish the current code.

Option 2 is the simplest possible setup, but once the morning workflow stops committing, its after-run trigger is what lets a quiet morning rebuild with fresh fetched events, and the owner asked for a dedicated workflow with a manual button. Option 3 moves the build into GitHub Actions at the cost of three secrets and a larger workflow, which is more than a single static page needs. Option 4 avoids a new account but produces a less fitting address under another repository path and requires base path changes and rebuilding in Actions. Turning off Vercel's Git auto deploy in `vercel.json` is what keeps Option 1 from deploying every push twice, and it keeps the deploy hook working because the Git connection itself stays in place.

## Feature design

**Data model sketch**:

None. This feature adds no application data, schema, or stored entities. The only state is external: GitHub Actions workflow runs and Vercel deployments. No database migration is needed.

**State transitions**:

- Vercel deployment: `Queued` → `Building` → `Ready` (the production address moves to it) or `Error` or `Canceled` (the production address stays on the last `Ready` deployment).
- GitHub Actions Deploy run: `queued` → `in_progress` → `success` or `failure`; the job is `skipped` when a `workflow_run` trigger arrives with a conclusion other than `success`.

**API surface**:

This feature has no HTTP API of its own. Its interfaces are two GitHub Actions workflows and one outbound webhook call.

| Interface | Method | Key inputs | Key outputs | Auth | Key errors |
|---|---|---|---|---|---|
| Vercel deploy hook, URL created in the project's Git settings for branch `main` | POST | None; empty body | HTTP 2xx and the job is accepted; Vercel starts a production build | The URL itself is the secret | HTTP 4xx/5xx, network error, timeout at 10 s |
| GitHub `push` event on `main` | n/a | A commit lands on `main` | Deploy workflow run | Repo write access to push | None specific to this feature |
| GitHub `workflow_run` event | n/a | Daily events workflow completes | Deploy workflow run, only when conclusion is `success` | Same repo; no external caller | Run skipped when the daily run failed or was cancelled |
| GitHub `workflow_dispatch` event | n/a | A user clicks Run workflow | Deploy workflow run | Repo write access | None specific to this feature |
| Vercel production build | `npm run build` | Latest `main`, Node 22.x, network access to calendar feeds | Static `dist/` output, production deployment, updated `https://today-in-colfax.vercel.app` when `Ready` | Vercel project connection | Build error, in which case the prior deployment stays live |

**Value sourcing**:

| Action | Value produced / displayed | Source |
|---|---|---|
| Open the live site | Site address `https://today-in-colfax.vercel.app` | Vercel project name `today-in-colfax`, checked at setup |
| Deploy workflow calls the hook | Hook URL | GitHub repository secret `VERCEL_DEPLOY_HOOK_URL`, copied from the Vercel project's deploy hook for `main` |
| Deploy workflow triggers | When to deploy | `on.push.branches: [main]`, `on.workflow_run` with `workflows: [Daily events]`, `types: [completed]`, `branches: [main]`, plus a job condition on `github.event.workflow_run.conclusion == 'success'`, and `on.workflow_dispatch` |
| Vercel build | Node version | Vercel project setting Node.js 22.x |
| Vercel build | Build command and output directory | `vercel.json` fields `buildCommand: npm run build` and `outputDirectory: dist`, matching `package.json` and `astro.config.mjs` |
| Vercel build | Which commit is deployed | Latest commit on `main` when the deploy hook is called; Vercel builds that branch for the hook |
| Vercel build | Saved events in the page | `scripts/fetch-events.mjs` run by the `prebuild` script during the Vercel build, writing `src/data/events-snapshot.json`; the page shows them only when `snapshot.day` equals today in Colfax |
| Open the live site | Date, sun times, weather, live Colfax events | Existing code paths: Colfax time in `src/lib/sun.ts`, Open-Meteo and the City of Colfax calendar fetched in the browser by `src/pages/index.astro` |
| Inspect a deploy | Run status and link to Vercel | GitHub Actions run page; Vercel dashboard deployment record |

**Key invariants**:

- Every production deploy is started by one call to the Vercel deploy hook from the Deploy workflow. Vercel never starts a production deploy from a push on its own (`git.deploymentEnabled` is `false`).
- The deploy hook runs only from the default branch context: push to `main`, a successful Daily events run on `main`, or a manual dispatch. No pull request trigger exists.
- The `workflow_run` filter matches the workflow name `Daily events` and branch `main`; if that workflow is renamed, the filter in `deploy.yml` must change with it.
- The deploy hook URL appears only in the GitHub secret `VERCEL_DEPLOY_HOOK_URL`; it is passed to the step through an environment variable and never printed.
- If the hook URL is empty, missing, or the HTTP call fails or takes longer than 10 seconds, the Deploy workflow fails. It does not retry.
- Daily events never commits or pushes the snapshot again; it fetches events and builds as a health check only.
- A failed Vercel build, or a failed Deploy workflow, never changes the production address away from the last `Ready` deployment.
- The site builds with no snapshot and with some or all calendar sources failing, using the existing empty snapshot and fallback behavior.

**Security model**:

The site is public and read only; anyone with the address can load the page, and there is no private data in it. The repo is public. The only sensitive value is the deploy hook URL: anyone who has it can ask Vercel to rebuild the project's `main` branch, so it is stored as a GitHub Actions secret. GitHub does not expose repository secrets to workflows triggered by pull requests from forks, and the Deploy workflow has no `pull_request` trigger anyway. The Deploy workflow sets `permissions: {}`, so its `GITHUB_TOKEN` can do nothing; it needs only the secret. The workflow runs on `ubuntu-latest` and uses `curl` with the secret in an environment variable, never interpolated into the run script. Daily events keeps only `contents: read` for its checkout. No compliance scope applies.

**Configuration required**:

- `VERCEL_DEPLOY_HOOK_URL`: GitHub Actions repository secret holding the Vercel deploy hook URL for branch `main`. There are no new app environment variables.
- Vercel account on the free Hobby plan, signed in with the GitHub account that owns `Pickle58/today-in-colfax`. Import the repo as project `today-in-colfax` so its production address is `https://today-in-colfax.vercel.app`. If that name is taken, stop and choose another name, then update the address in this spec.
- Vercel project settings: framework preset Astro, Node.js version 22.x, production branch `main`, default install command. Keep the repo connected to Git, because deploy hooks need that connection.
- Vercel deploy hook on branch `main` in Settings → Git → Deploy Hooks, named for example `deploy-workflow`. Copy its URL into the GitHub secret above.
- New file `vercel.json` at the repo root with `git.deploymentEnabled` set to `false`, `buildCommand` set to `npm run build`, and `outputDirectory` set to `dist`. Pinning the build command in the repo means a later dashboard edit cannot silently stop the prebuild event fetch.
- New workflow `.github/workflows/deploy.yml`, name `Deploy`, with the triggers and job described below.
- Changes to `.github/workflows/daily-events.yml`: remove the "Save the new events" step and the commit and push commands, reduce permissions to `contents: read`, drop `fetch-depth: 0`, and update its header comment.

Reference shape for `.github/workflows/deploy.yml`:

```yaml
name: Deploy

on:
  push:
    branches: [main]
  workflow_run:
    workflows: [Daily events]
    types: [completed]
    branches: [main]
  workflow_dispatch:

permissions: {}

concurrency:
  group: deploy
  cancel-in-progress: false

jobs:
  deploy:
    if: github.event_name != 'workflow_run' || github.event.workflow_run.conclusion == 'success'
    runs-on: ubuntu-latest
    timeout-minutes: 5
    steps:
      - name: Trigger the Vercel deploy hook
        env:
          VERCEL_DEPLOY_HOOK_URL: ${{ secrets.VERCEL_DEPLOY_HOOK_URL }}
        run: |
          test -n "$VERCEL_DEPLOY_HOOK_URL"
          curl --fail --silent --show-error --max-time 10 --request POST "$VERCEL_DEPLOY_HOOK_URL"
```

Reference shape for `vercel.json`:

```json
{
  "$schema": "https://openapi.vercel.sh/vercel.json",
  "buildCommand": "npm run build",
  "outputDirectory": "dist",
  "git": {
    "deploymentEnabled": false
  }
}
```

Deploy hook URL note: the Vercel deploy hook URL is created for branch `main`; the hook triggers a production deployment for that branch. No Vercel token, org ID, or project ID is needed.

**Critical test scenarios** (each maps to an acceptance criterion in `## Requirements`):

- Happy path: a push to `main` runs the Deploy workflow from the push trigger, the hook returns 2xx, Vercel builds with Node 22 and `npm run build`, and `https://today-in-colfax.vercel.app` serves today's date, sun, weather, and events, verifies **AC-1**, **AC-2**, **AC-4**, **AC-6**.
- Happy path morning: run Daily events by hand, or let the morning cron fire; the run completes successfully without committing, its `workflow_run` completion starts the Deploy workflow, the hook is called, and a new production deployment appears on Vercel, verifies **AC-3**, **AC-7**, **AC-8**.
- Happy path manual: click Run workflow on Deploy and see one Vercel production deployment, verifies **AC-7**.
- Single deploy check: after a push to `main` that comes after the commit adding `vercel.json`, exactly one Deploy workflow run and exactly one Vercel production deployment exist for that commit; Vercel's Git integration shows no separate automatic deployment. The project import makes one initial deploy and the first push that adds `vercel.json` may still auto deploy, so ignore those two; verifies **AC-4**.
- Failure case: set the hook secret to an invalid value or call a revoked hook URL; `curl --fail` exits non zero within 10 seconds, the Deploy workflow fails and the failed run is listed in GitHub Actions (notifications follow the owner's GitHub settings), and the previous production deployment stays live, verifies **AC-5**.
- Failure case: a Vercel build fails; the deployment ends in `Error` and `https://today-in-colfax.vercel.app` still serves the prior `Ready` deployment, verifies **AC-5**.
- Failure case: the daily run fails before completion; the `workflow_run` event carries a failure conclusion, the Deploy job is skipped, and the live site does not change, verifies **AC-3**, **AC-5**.
- Failure case: a Vercel build on a fresh clone starts with no snapshot and every calendar source fails; the fetch step exits cleanly, Astro builds with the empty snapshot, and the page shows the date, weather, live Colfax events, and calm fallback, verifies **AC-1**, **AC-6**.
- Auth/permission: a pull request from a fork cannot trigger the Deploy workflow or read the hook secret; the workflow token has no permissions; the hook URL is absent from the repo and masked in any log output, verifies **AC-5**, **AC-7**.

## Build plan

The build follows the project's Tracer Bullet approach: get one real deployment thread live first (Vercel project, hook, and workflow), then connect the morning run and finish the docs.

1. Complete the Vercel project setup as a prerequisite: create the free project `today-in-colfax` from the repo, set Node.js 22.x, keep the Git connection, create the `main` deploy hook, and store its URL as the GitHub secret `VERCEL_DEPLOY_HOOK_URL`. Add `vercel.json` at the repo root with `git.deploymentEnabled: false`, `buildCommand: npm run build`, and `outputDirectory: dist`, commit and push it, and confirm the project address is `https://today-in-colfax.vercel.app`; satisfies **AC-1**, **AC-4**, **AC-6**.
2. Add `.github/workflows/deploy.yml` with name `Deploy`, triggers for push to `main`, `workflow_run` of Daily events on `main` completed with the success condition, and `workflow_dispatch`. Set `permissions: {}`, concurrency group `deploy` with `cancel-in-progress: false`, a 5 minute timeout, and one step that checks the secret is set and calls the hook with `curl --fail --silent --show-error --max-time 10 --request POST`; no checkout, no Node setup, no type check, no retry. Confirm one real push deploys the live page; satisfies **AC-2**, **AC-3**, **AC-5**, **AC-7**.
3. Edit `.github/workflows/daily-events.yml`: remove the "Save the new events" step with its commit, rebase, and push commands; set `permissions: contents: read`; drop `fetch-depth: 0` from checkout; update the header comment to say it fetches events and builds as a health check, and that the Deploy workflow runs after it and publishes the fresh build from Vercel; satisfies **AC-3**, **AC-8**.
4. Update `README.md` and `scripts/AGENTS.md`: add the live address `https://today-in-colfax.vercel.app`, describe the Deploy workflow and the deploy hook secret, note that Vercel builds with Node 22 and runs the prebuild fetch, note that Vercel push deploys are off, and correct the daily workflow description so it no longer says it commits the snapshot or that it deploys nothing. Add a short Deploy section in README with the one time setup steps (project name, Node 22.x, deploy hook on `main`, secret name) and how to recover from a bad but ready deployment (revert the commit on `main`, or use Vercel Instant Rollback). Also correct the README line that says the snapshot is saved back to the repo by the daily run; satisfies **AC-8**.

## Consequences

**Positive**:
- The page gets a stable public HTTPS address that the owner can open each morning on any device.
- Every push to `main` deploys with no manual step, and the morning run deploys automatically after its successful build.
- The deploy pipeline needs one secret and one tiny workflow, so there is little to maintain or break.
- Daily events drops a save step that never ran and the snapshot stays out of git, so merge conflicts on that file do not return.

**Negative / tradeoffs**:
- A Vercel account and project now sit between the repo and the public site; the Vercel dashboard is the place to read build logs and see deployment history.
- The Deploy workflow cannot tell whether Vercel's build passed; it only knows the hook accepted the request, so a failed Vercel build shows up in Vercel and leaves the Deploy run green.
- Node version and framework preset live in the Vercel dashboard, so a change there is not visible in a pull request.
- The scope wording for feature D ("commits the new events file") becomes stale until it is reconciled.

**Neutral**:
- No change to `astro.config.mjs`, the page code, or the app's runtime data sources. The site still loads weather and the City of Colfax calendar in the browser and uses Colfax time.
- Deploy hooks require the Vercel project to stay connected to Git; if the repo is disconnected, the hook stops working.
- A ready deployment that turns out wrong is recovered by reverting the change on `main` (which triggers a new deploy) or with Vercel Instant Rollback in the Vercel dashboard; the manual Run workflow button only rebuilds current `main`.
- The Vercel project import makes one initial deployment, and the first push that adds `vercel.json` can still auto deploy before the setting is read.
- A burst of triggers can collapse into one rebuild of the latest `main`, which is the desired result for a single page.

## Follow-up

- [ ] AC-5 failed Vercel build case was not exercised during verify, because testing it on the live project could risk production. Test a failed build safely outside production, or accept the gap.
- [ ] Connect the Vercel MCP server in your MCP client settings (`https://mcp.vercel.com`, sign in with OAuth) so the agent can read projects, deployments, and build logs; its tools appear automatically once connected.
- [x] Root `AGENTS.md` needs four small updates (for `/sync` or the owner): change the specs line ("none yet") to point at this spec; note beside the no keys and no accounts rule that the deploy pipeline holds one GitHub secret for the Vercel deploy hook; add one `## Agent skills` bullet per installed Vercel skill with its location (`deploy-to-vercel` and `vercel-cli-with-tokens` from `vercel-labs/agent-skills`, `vercel-cli` from `vercel/vercel`, installed in `.agents/skills/` and symlinked in `.claude/skills/`); and add the compact `MCP servers:` line when the Vercel MCP server is connected.
- [x] Scope feature D still says the morning workflow commits the new events file; run `/sync` after this ships to reconcile that line with the fetch and build role.
