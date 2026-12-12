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

async function main() {
  if (!existsSync(ASTRO)) {
    console.error('Astro is not installed. Run `npm install` first, then try again.');
    process.exitCode = 1;
    return;
  }

  const log = [`--- ${stamp()} refresh and build ---`];

  const fetch = await runNode([join(ROOT, 'scripts', 'fetch-events.mjs')]);
  log.push(fetch.text);
  if (fetch.code !== 0) {
    // Keep going. The build uses the events saved by the last good morning.
    log.push('(the event fetch failed, so the build uses the saved events)');
  }

  const build = await runNode([ASTRO, 'build']);
  log.push(build.text, `--- ${build.code === 0 ? 'done' : 'build failed'} ${stamp()} ---`);

  // Keep the log short. The last 400 lines are plenty for a daily build.
  const before = existsSync(LOG_FILE) ? await readFile(LOG_FILE, 'utf8') : '';
  const kept = `${before}${log.join('\n')}\n`.split('\n').slice(-KEEP_LINES).join('\n');
  await mkdir(dirname(LOG_FILE), { recursive: true });
  await writeFile(LOG_FILE, kept, 'utf8');

  if (build.code !== 0) {
    console.error(`Build failed. Log: ${LOG_FILE}`);
    process.exitCode = 1;
    return;
  }
  console.log(`Built. Log: ${LOG_FILE}`);
}

await main();