#!/usr/bin/env node
/**
 * Refresh today's events, then build the site. Nothing is committed and
 * nothing is pushed.
 *
 * Run it in a normal terminal, on Windows, macOS or Linux:
 *   npm run morning
 *
 * A Windows scheduled task starts this file with node, so the task does not
 * need npm on its PATH. See scripts/install-morning-job.ps1.
 */
import { spawn } from 'node:child_process';
import { access, mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const LOG_DIR = join(ROOT, 'logs');
const LOG_FILE = join(LOG_DIR, 'morning.log');
const KEEP_LINES = 400;
const ASTRO = join(ROOT, 'node_modules', 'astro', 'bin', 'astro.mjs');

function stamp(date = new Date()) {
  const pad = (value) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(
    date.getHours(),
  )}:${pad(date.getMinutes())}`;
}

async function exists(path) {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

/** Run a node script from the project folder and show its output. */
function runNode(args) {
  return new Promise((done) => {
    const output = [];
    const child = spawn(process.execPath, args, { cwd: ROOT, windowsHide: true });

    const onData = (chunk) => {
      const text = chunk.toString();
      output.push(text);
      process.stdout.write(text);
    };

    child.stdout.on('data', onData);
    child.stderr.on('data', onData);
    child.on('error', (error) => {
      output.push(`${error.message}\n`);
      done({ code: 1, text: output.join('') });
    });
    child.on('close', (code) => done({ code: code ?? 1, text: output.join('') }));
  });
}

async function main() {
  if (!(await exists(ASTRO))) {
    console.error('Astro is not installed. Run `npm install` first, then try again.');
    process.exitCode = 1;
    return;
  }

  await mkdir(LOG_DIR, { recursive: true });
  const lines = [`--- ${stamp()} refresh and build ---`];

  const fetch = await runNode([join(ROOT, 'scripts', 'fetch-events.mjs')]);
  lines.push(fetch.text);

  if (fetch.code !== 0) {
    // Keep going. The build uses the events saved by the last good run.
    const note = '(the event fetch failed, so the build uses the saved events)\n';
    console.warn(note.trim());
    lines.push(note);
  }

  const build = await runNode([ASTRO, 'build']);
  lines.push(build.text);
  lines.push(`--- ${build.code === 0 ? 'done' : 'build failed'} ${stamp()} ---`);

  // Keep the log short: the last 400 lines are plenty for a daily build.
  const before = (await exists(LOG_FILE)) ? await readFile(LOG_FILE, 'utf8') : '';
  const kept = `${before}${lines.join('\n')}\n`.split('\n').slice(-KEEP_LINES).join('\n');
  await writeFile(LOG_FILE, kept, 'utf8');

  if (build.code !== 0) {
    console.error(`Build failed. Log: ${LOG_FILE}`);
    process.exitCode = 1;
    return;
  }

  console.log(`Built. Log: ${LOG_FILE}`);
}

await main();