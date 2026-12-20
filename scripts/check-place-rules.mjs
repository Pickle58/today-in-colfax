#!/usr/bin/env node
/**
 * Check that the shared town and place rules in the build script and the page
 * have not drifted apart. Uses Node built ins only.
 */

import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FILES = [
  { path: 'scripts/fetch-events.mjs' },
  { path: 'src/lib/events.ts' },
];

function fail(message) {
  console.error(`[places] ${message}`);
  process.exitCode = 1;
}

function rule(source, name, file) {
  const match = source.match(new RegExp(`const ${name} =\\s*(\\/[^\\n]+\\/[a-z]*);`));
  if (!match) throw new Error(`${file}: ${name} not found`);
  return match[1];
}

function localPlaceBody(source, file) {
  const match = source.match(/function isLocalPlace\([^)]*\)[^{]*\{([\s\S]*?)\r?\n\}/);
  if (!match) throw new Error(`${file}: isLocalPlace not found`);
  return match[1].replace(/\s+/g, ' ').trim();
}

function detectTownRules(source, file) {
  const match = source.match(/function detectTown\([\s\S]*?\r?\n\}/);
  if (!match) throw new Error(`${file}: detectTown not found`);
  const start = match[0].indexOf('if (/grass valley/i');
  if (start < 0) throw new Error(`${file}: detectTown town rules not found`);
  return match[0].slice(start).replace(/\s+/g, ' ').trim();
}

const cases = [
  ['Grass Valley', '', true],
  ['Nevada City', '', true],
  ['Auburn', '', true],
  ['Truckee', '', false],
  ['Truckee Library', '', false],
  ['Grass Valley and Truckee', '', false],
  ['Sacramento', '', false],
  ['', '', false],
  ['Some Venue', 'Grass Valley', true],
  ['Some Venue', '', false],
];

try {
  const [build, page] = await Promise.all(
    FILES.map(async (file) => ({
      ...file,
      source: await readFile(resolve(ROOT, file.path), 'utf8'),
    })),
  );

  for (const name of ['NEARBY', 'FAR_AWAY']) {
    if (rule(build.source, name, build.path) !== rule(page.source, name, page.path)) {
      fail(`${name} differs between ${build.path} and ${page.path}`);
    }
  }

  const buildBody = localPlaceBody(build.source, build.path);
  if (buildBody !== localPlaceBody(page.source, page.path)) {
    fail(`isLocalPlace differs between ${build.path} and ${page.path}`);
  }

  if (detectTownRules(build.source, build.path) !== detectTownRules(page.source, page.path)) {
    fail(`detectTown differs between ${build.path} and ${page.path}`);
  }

  const isLocalPlace = new Function(
    `const NEARBY = ${rule(build.source, 'NEARBY', build.path)};` +
      `const FAR_AWAY = ${rule(build.source, 'FAR_AWAY', build.path)};` +
      `function isLocalPlace(place, sourceTown = '') {${buildBody}}` +
      'return isLocalPlace;',
  )();

  for (const [place, sourceTown, expected] of cases) {
    if (isLocalPlace(place, sourceTown) !== expected) {
      fail(
        `isLocalPlace(${JSON.stringify(place)}, ${JSON.stringify(sourceTown)}) should be ${expected}`,
      );
    }
  }
} catch (error) {
  fail(error.message);
}

if (!process.exitCode) {
  console.log(`[places] shared place and town rules match (${cases.length} cases passed)`);
}
