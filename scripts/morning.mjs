#!/usr/bin/env node
/**
 * Refresh today's events, then build the site. Nothing is committed and
 * nothing is pushed.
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
const ASTRO = join(ROOT, 'node_modules', 'astro', 'bin', 'astro.mjs');
const KEEP_LINES = 400;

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
  console.log(`Built. Log: ${LOG_FILE}`);
}

await main();
