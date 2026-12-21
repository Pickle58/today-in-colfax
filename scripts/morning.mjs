#!/usr/bin/env node
/**
 * Refresh today's events, build the site, then ask Vercel to publish a fresh
 * build by calling its deploy hook. Nothing is committed and nothing is pushed.
 *
 * The hook URL comes from the VERCEL_DEPLOY_HOOK_URL environment variable, or
 * from a line like `VERCEL_DEPLOY_HOOK_URL=https://...` in .env.deploy at the
 * project root. That file is ignored by git. The URL is never printed or
 * logged. If no hook URL is set, the build and local site still work, and the
 * log says the live site was not updated.
 *
 * Run it in a terminal:  npm run morning
 * A Windows task starts this file with node, so the task needs no npm on PATH.
 * See scripts/install-morning-job.ps1.
 */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const LOG_FILE = join(ROOT, 'logs', 'morning.log');
const HOOK_FILE = join(ROOT, '.env.deploy');
const ASTRO = join(ROOT, 'node_modules', 'astro', 'bin', 'astro.mjs');
const KEEP_LINES = 400;
const DEPLOY_TIMEOUT_MS = 15_000;

const pad = (value) => String(value).padStart(2, '0');

function stamp() {
  const now = new Date();
  const day = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  return `${day} ${pad(now.getHours())}:${pad(now.getMinutes())}`;
}

/** Run a node script from the project folder. Returns its exit code and output. */
function runNode(args) {
  return new Promise((done) => {
    const child = spawn(process.execPath, args, { cwd: ROOT, windowsHide: true });
    let text = '';
    const keep = (chunk) => {
      text += chunk;
      process.stdout.write(chunk);
    };
    child.stdout.on('data', keep);
    child.stderr.on('data', keep);
    child.on('error', (error) => done({ code: 1, text: `${text}${error.message}\n` }));
    child.on('close', (code) => done({ code: code ?? 1, text }));
  });
}

/** Drop the colour codes that node and Astro can add to their output. */
const plain = (text) => text.replace(/\u001b\[[0-9;]*[A-Za-z]/g, '');

/** One short line for the log when the build works. */
function buildSummary(text) {
  const line = plain(text)
    .split('\n')
    .map((row) => row.trim())
    .find((row) => /page\(s\) built in/.test(row));
  if (!line) return 'Build ok.';
  // "17:03:04 [build] 1 page(s) built in 353ms" becomes "1 page(s) built in 353ms".
  const short = line.replace(/^[0-9:.]+\s+/, '').replace(/^\[[a-z]+\]\s*/i, '');
  return `Build ok: ${short}`;
}

/** The hook URL from a .env.deploy file text, or empty when it has none. */
export function readHookFile(text) {
  for (const row of String(text ?? '').split(/\r?\n/)) {
    const match = row.trim().match(/^VERCEL_DEPLOY_HOOK_URL\s*=\s*(.*)$/);
    if (match) return match[1].trim().replace(/^['"]|['"]$/g, '');
  }
  return '';
}

/** The hook URL value: the environment variable wins over the file. */
export function pickHookValue(envValue, fileText) {
  const env = String(envValue ?? '').trim();
  return env || readHookFile(fileText);
}

/**
 * Check a hook URL value. Only an https URL on vercel.com is used, so a bad
 * file cannot send the request to some other host. The reason never contains
 * the URL.
 */
export function checkHookUrl(value) {
  const raw = String(value ?? '').trim();
  if (!raw) return { ok: false, reason: 'missing' };

  let url;
  try {
    url = new URL(raw);
  } catch {
    return { ok: false, reason: 'the hook URL is not a valid URL' };
  }
  if (url.protocol !== 'https:' || !/(^|\.)vercel\.com$/i.test(url.hostname)) {
    return { ok: false, reason: 'the hook URL must be https on vercel.com' };
  }
  return { ok: true, url };
}

/**
 * Ask Vercel to build and publish the latest main.
 * The hook URL comes from VERCEL_DEPLOY_HOOK_URL, or from .env.deploy when the
 * variable is not set. The URL is never printed or logged.
 * Returns { ok: true } when the hook accepts the call, { ok: false, reason:
 * 'missing' } when no URL is set, or { ok: false, reason: 'text' } with a
 * short cause (bad URL, timeout, network error, HTTP status).
 */
async function deploy() {
  let fileText = '';
  if (!(process.env.VERCEL_DEPLOY_HOOK_URL ?? '').trim() && existsSync(HOOK_FILE)) {
    fileText = await readFile(HOOK_FILE, 'utf8');
  }
  const checked = checkHookUrl(pickHookValue(process.env.VERCEL_DEPLOY_HOOK_URL, fileText));
  if (!checked.ok) return checked;
  const url = checked.url;

  try {
    const response = await fetch(url, {
      method: 'POST',
      signal: AbortSignal.timeout(DEPLOY_TIMEOUT_MS),
    });
    if (response.ok) return { ok: true };
    return { ok: false, reason: `the hook answered with HTTP ${response.status}` };
  } catch (error) {
    // Do not use error.message: it can include the hook URL.
    if (error?.name === 'TimeoutError' || error?.name === 'AbortError') {
      return { ok: false, reason: `the hook call timed out after ${DEPLOY_TIMEOUT_MS / 1000} s` };
    }
    return { ok: false, reason: 'the hook call failed with a network error' };
  }
}

/** Add lines to the log, and keep the log short. */
async function addToLog(lines) {
  const before = existsSync(LOG_FILE) ? await readFile(LOG_FILE, 'utf8') : '';
  const kept = `${before}${lines.join('\n')}\n`.split('\n').slice(-KEEP_LINES).join('\n');
  await mkdir(dirname(LOG_FILE), { recursive: true });
  await writeFile(LOG_FILE, kept, 'utf8');
}

async function main() {
  if (!existsSync(ASTRO)) {
    // The task that starts this file cannot show a message, so write it down.
    const message = 'Astro is not installed. Run `npm install` in the project folder, then try again.';
    console.error(message);
    await addToLog([`--- ${stamp()} ---`, message, '--- build failed ---']);
    process.exitCode = 1;
    return;
  }

  const log = [`--- ${stamp()} refresh and build ---`];

  // A drift between the shared place rules should stop the build.
  const check = await runNode([join(ROOT, 'scripts', 'check-place-rules.mjs')]);
  log.push(plain(check.text));
  if (check.code !== 0) {
    log.push('--- build failed ---');
    await addToLog(log.map((line) => line.trim()).filter(Boolean));
    console.error(`Place rule check failed. Log: ${LOG_FILE}`);
    process.exitCode = 1;
    return;
  }

  // The fetch prints one line when it works. Keep all of it only when it fails.
  const fetch = await runNode([join(ROOT, 'scripts', 'fetch-events.mjs')]);
  log.push(plain(fetch.text));
  if (fetch.code !== 0) {
    // Keep going. The build uses the events saved by the last good morning.
    log.push('(the event fetch failed, so the build uses the saved events)');
  }

  // The build prints about 20 lines. Keep all of them only when it fails.
  const build = await runNode([ASTRO, 'build']);
  log.push(build.code === 0 ? buildSummary(build.text) : plain(build.text));
  log.push(`--- ${build.code === 0 ? 'done' : 'build failed'} ${stamp()} ---`);

  await addToLog(log.map((line) => line.trim()).filter(Boolean));

  if (build.code !== 0) {
    console.error(`Build failed. Log: ${LOG_FILE}`);
    process.exitCode = 1;
    return;
  }

  // A good build is on disk. Now ask Vercel to publish the latest main.
  // Vercel runs its own build and event fetch, so this does not upload dist.
  const deployResult = await deploy();
  if (deployResult.ok) {
    await addToLog([`--- ${stamp()} deploy started ---`, 'Asked Vercel to build and publish main.']);
    console.log(`Built. Log: ${LOG_FILE}. Live site deploy started.`);
  } else if (deployResult.reason === 'missing') {
    await addToLog([
      `--- ${stamp()} deploy skipped ---`,
      'No deploy hook set. Add VERCEL_DEPLOY_HOOK_URL to .env.deploy to update the live site.',
    ]);
    console.log(`Built. Log: ${LOG_FILE}. Live site not updated: no deploy hook set.`);
  } else {
    const line = `The Vercel deploy hook did not answer with success (${deployResult.reason}). The last good site stays live.`;
    await addToLog([`--- ${stamp()} deploy failed ---`, line]);
    console.error(`Built, but the deploy hook failed (${deployResult.reason}). Log: ${LOG_FILE}`);
    process.exitCode = 1;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main().catch((error) => {
    console.error(error?.message ?? error);
    process.exitCode = 1;
  });
}
