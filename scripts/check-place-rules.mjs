#!/usr/bin/env node
/**
 * Check that the shared town, place and weekend date rules in the build script
 * and the page have not drifted apart. Uses Node built ins only.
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

function functionSource(source, name, file) {
  const match = source.match(
    new RegExp(`(?:export\\s+)?function ${name}\\([\\s\\S]*?\\)[^{]*\\{[\\s\\S]*?\\r?\\n\\}`),
  );
  if (!match) throw new Error(`${file}: ${name} not found`);
  return match[0];
}

function functionBody(source, name, file) {
  const text = functionSource(source, name, file);
  return text.slice(text.indexOf('{') + 1, text.lastIndexOf('}')).replace(/\s+/g, ' ').trim();
}

/** Strip simple TypeScript annotations so the function can run in Node. */
function plainFunction(source, name, file) {
  return functionSource(source, name, file)
    .replace(/^export\s+/, '')
    .replace(/:\s*(?:string|number|boolean)(?:\[\])?/g, '');
}

function detectTownRules(source, file) {
  const text = functionSource(source, 'detectTown', file);
  const start = text.indexOf('if (/grass valley/i');
  if (start < 0) throw new Error(`${file}: detectTown town rules not found`);
  return text.slice(start).replace(/\s+/g, ' ').trim();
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

const weekendCases = [
  ['2026-12-21', ['2026-12-26', '2026-12-27']],
  ['2026-12-24', ['2026-12-26', '2026-12-27']],
  ['2026-12-25', ['2026-12-27']],
  ['2026-12-26', []],
  ['2026-12-27', []],
  ['2026-12-31', ['2027-01-02', '2027-01-03']],
  ['2027-01-01', ['2027-01-03']],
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

  const buildBody = functionBody(build.source, 'isLocalPlace', build.path);
  if (buildBody !== functionBody(page.source, 'isLocalPlace', page.path)) {
    fail(`isLocalPlace differs between ${build.path} and ${page.path}`);
  }

  if (detectTownRules(build.source, build.path) !== detectTownRules(page.source, page.path)) {
    fail(`detectTown differs between ${build.path} and ${page.path}`);
  }

  if (
    functionBody(build.source, 'weekendDays', build.path) !==
    functionBody(page.source, 'weekendDays', page.path)
  ) {
    fail(`weekendDays differs between ${build.path} and ${page.path}`);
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

  for (const file of [build, page]) {
    const weekendDays = new Function(
      "const pad = (value) => String(value).padStart(2, '0');" +
        plainFunction(file.source, 'addDays', file.path) +
        plainFunction(file.source, 'weekendDays', file.path) +
        'return weekendDays;',
    )();
    for (const [day, expected] of weekendCases) {
      const actual = weekendDays(day);
      if (JSON.stringify(actual) !== JSON.stringify(expected)) {
        fail(
          `weekendDays(${JSON.stringify(day)}) in ${file.path} should be ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`,
        );
      }
    }
  }
} catch (error) {
  fail(error.message);
}

if (!process.exitCode) {
  console.log(
    `[places] shared place, town and weekend rules match (${cases.length} place cases, ${weekendCases.length} weekend cases passed)`,
  );
}
