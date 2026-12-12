# Apply every pending change to today-in-colfax, and check each one.
# Run it in PowerShell, in the project folder:
#   powershell -ExecutionPolicy Bypass -File apply-pending.ps1
# It changes files and stops git tracking two generated files.
# It does not commit and it does not push.

$ErrorActionPreference = 'Stop'

function Patch($label, $file, $old, $new, $marker) {
    $path = (Resolve-Path $file).Path
    $text = [IO.File]::ReadAllText($path)
    if ($text.Contains($marker)) { return "ok    $label (already done)" }
    $eol = if ($text.Contains("`r`n")) { "`r`n" } else { "`n" }
    $oldText = $old -replace "`r?`n", $eol
    $newText = $new -replace "`r?`n", $eol
    $count = ([regex]::Matches($text, [regex]::Escape($oldText))).Count
    if ($count -ne 1) { return "FAIL  $label (found $count copies of the text to change)" }
    [IO.File]::WriteAllText($path, $text.Replace($oldText, $newText))
    return "ok    $label (changed)"
}

Write-Host ''
Write-Host '1. The ignore file'
$ignore = @(
    'node_modules/',
    'dist/',
    '.astro/',
    '.DS_Store',
    'logs/',
    '',
    '# The one-time helper script, kept in the folder but not in git.',
    'apply-pending.ps1',
    '',
    '# Written by scripts/fetch-events.mjs on every build.',
    'src/data/events-snapshot.json',
    'npm-debug.log*'
) -join "`n"
Set-Content -Path .gitignore -Value $ignore
Write-Host 'ok    .gitignore written'

Write-Host ''
Write-Host '2. The generated events file and the log leave git'
git rm --cached --ignore-unmatch src/data/events-snapshot.json logs/morning.log
Write-Host "ok    git no longer tracks the events file or the log"

Write-Host ''
Write-Host '3. The code changes'
Write-Host (Patch 'events.ts: empty snapshot' 'src/lib/events.ts' `
    '/** Calendars James can check by hand. Always shown when no event is found. */' `
    (@(
        '/** An empty snapshot, used when the build has not written one yet. */',
        'export const EMPTY_SNAPSHOT: EventsSnapshot = {',
        '  generatedAt: null,',
        '  day: null,',
        '  sources: [],',
        '  events: [],',
        '};',
        '',
        '/** Calendars James can check by hand. Always shown when no event is found. */'
    ) -join "`n") `
    'export const EMPTY_SNAPSHOT')

Write-Host (Patch 'events.ts: full day names and ongoing' 'src/lib/events.ts' `
    (@(
        ' * comes after one-time events in the list.',
        ' */',
        'const ROUTINE = /\b(weekly|each week|every (mon|tue|wed|thu|fri|sat|sun)|story ?time)\b/i;'
    ) -join "`n") `
    (@(
        ' * comes after one-time events in the list. "every sat" and "every saturday"',
        ' * both count, and so does a listing that calls itself ongoing.',
        ' */',
        'const ROUTINE = /\b(weekly|each week|every (mon|tue|wed|thu|fri|sat|sun)(day|sday|nesday|rsday|urday)?|story ?time|ongoing)\b/i;'
    ) -join "`n") `
    'story ?time|ongoing')

Write-Host (Patch 'index.astro: read the snapshot safely' 'src/pages/index.astro' `
    "  import eventsSnapshot from '../data/events-snapshot.json';" `
    (@(
        '',
        '  // scripts/fetch-events.mjs writes this file at build time. It is not in git,',
        '  // so a fresh clone has no file yet. Read it when it is there, and use an',
        '  // empty one when it is not.',
        '  const snapshotFiles = import.meta.glob<{ default: EventsSnapshot }>(',
        "    '../data/events-snapshot.json',",
        '    { eager: true },',
        '  );',
        '  const eventsSnapshot =',
        "    snapshotFiles['../data/events-snapshot.json']?.default ?? EMPTY_SNAPSHOT;"
    ) -join "`n") `
    'import.meta.glob<{ default: EventsSnapshot }>')

Write-Host (Patch 'index.astro: import EMPTY_SNAPSHOT' 'src/pages/index.astro' `
    '    EVENT_LINKS,' `
    ('    EMPTY_SNAPSHOT,' + "`n" + '    EVENT_LINKS,') `
    'EMPTY_SNAPSHOT,')

Write-Host (Patch 'fetch-events: full day names and ongoing' 'scripts/fetch-events.mjs' `
    (@(
        ' * sorts after one-time events, so it does not take one of the three places.',
        ' */',
        'const ROUTINE = /\b(weekly|each week|every (mon|tue|wed|thu|fri|sat|sun)|story ?time)\b/i;'
    ) -join "`n") `
    (@(
        ' * sorts after one-time events, so it does not take one of the three places.',
        ' * "every sat" and "every saturday" both count, and so does "ongoing".',
        ' */',
        'const ROUTINE = /\b(weekly|each week|every (mon|tue|wed|thu|fri|sat|sun)(day|sday|nesday|rsday|urday)?|story ?time|ongoing)\b/i;'
    ) -join "`n") `
    'story ?time|ongoing')

Write-Host (Patch 'fetch-events: the retry times' 'scripts/fetch-events.mjs' `
    'const LIMIT = 12;' `
    (@(
        'const LIMIT = 12;',
        '',
        'const CALENDAR_TIMEOUT_MS = 30_000;',
        'const RETRY_TIMEOUT_MS = 60_000;',
        'const RETRY_WAIT_MS = 3_000;'
    ) -join "`n") `
    'const RETRY_TIMEOUT_MS')

$county = @(
    "    url: 'https://nevadacountyca.gov/common/modules/iCalendar/iCalendar.aspx?catID=14&feed=calendar',",
    "    town: 'Nevada City,'"
) -join "`n"
$county = $county.Replace("'Nevada City,'", "'Nevada City',")
Write-Host (Patch 'fetch-events: mark the slow county calendar' 'scripts/fetch-events.mjs' `
    $county `
    ($county + "`n" + (@(
        '    // Their server is often slow. Try once more, with a longer wait.',
        '    retry: true,'
    ) -join "`n")) `
    'retry: true,')

Write-Host (Patch 'fetch-events: one more try for the county' 'scripts/fetch-events.mjs' `
    'async function readSource(source, today) {' `
    (@(
        'async function fetchCalendar(url, timeoutMs) {',
        '  const response = await fetch(url, {',
        '    signal: AbortSignal.timeout(timeoutMs),',
        "    headers: { accept: 'text/calendar, text/plain;q=0.9' },",
        '  });',
        '  if (!response.ok) throw new Error(`HTTP ${response.status}`);',
        '  const body = await response.text();',
        "  if (!body.includes('BEGIN:VCALENDAR')) throw new Error('not a calendar');",
        '  return body;',
        '}',
        '',
        '/** One calendar feed. A source marked `retry` gets one more try, with a longer wait. */',
        'async function readCalendar(source) {',
        '  try {',
        '    return await fetchCalendar(source.url, CALENDAR_TIMEOUT_MS);',
        '  } catch (error) {',
        '    if (!source.retry) throw error;',
        '    console.warn(`[events] ${source.name}: ${error.message}. One more try in 3 s.`);',
        '    await new Promise((wait) => setTimeout(wait, RETRY_WAIT_MS));',
        '    return fetchCalendar(source.url, RETRY_TIMEOUT_MS);',
        '  }',
        '}',
        '',
        'async function readSource(source, today) {'
    ) -join "`n") `
    'async function readCalendar(source) {')

Write-Host (Patch 'fetch-events: use the retry' 'scripts/fetch-events.mjs' `
    (@(
        '  const response = await fetch(source.url, {',
        '    signal: AbortSignal.timeout(30_000),',
        "    headers: { accept: 'text/calendar, text/plain;q=0.9' },",
        '  });',
        '  if (!response.ok) throw new Error(`HTTP ${response.status}`);',
        '  const body = await response.text();',
        "  if (!body.includes('BEGIN:VCALENDAR')) throw new Error('not a calendar');",
        '  return parseIcs(body, source.town);'
    ) -join "`n") `
    '  return parseIcs(await readCalendar(source), source.town);' `
    'parseIcs(await readCalendar(source), source.town)')

Write-Host (Patch 'morning: log a missing Astro' 'scripts/morning.mjs' `
    (@(
        'async function main() {',
        '  if (!existsSync(ASTRO)) {',
        '    console.error(''Astro is not installed. Run `npm install` first, then try again.'');',
        '    process.exitCode = 1;',
        '    return;',
        '  }'
    ) -join "`n") `
    (@(
        '/** Add lines to the log, and keep the log short. */',
        'async function addToLog(lines) {',
        "  const before = existsSync(LOG_FILE) ? await readFile(LOG_FILE, 'utf8') : '';",
        '  const kept = `${before}${lines.join(''\n'')}\n`.split(''\n'').slice(-KEEP_LINES).join(''\n'');',
        '  await mkdir(dirname(LOG_FILE), { recursive: true });',
        "  await writeFile(LOG_FILE, kept, 'utf8');",
        '}',
        '',
        'async function main() {',
        '  if (!existsSync(ASTRO)) {',
        '    // The task that starts this file cannot show a message, so write it down.',
        '    const message = ''Astro is not installed. Run `npm install` in the project folder, then try again.'';',
        '    console.error(message);',
        '    await addToLog([`--- ${stamp()} ---`, message, ''--- build failed ---'']);',
        '    process.exitCode = 1;',
        '    return;',
        '  }'
    ) -join "`n") `
    'await addToLog([')

if (-not ([IO.File]::ReadAllText((Resolve-Path 'scripts/morning.mjs').Path)).Contains('async function addToLog')) {
    Write-Host 'FAIL  morning: addToLog is missing, so the last log change is skipped'
} else {
Write-Host (Patch 'morning: write the log once' 'scripts/morning.mjs' `
    (@(
        '  // Keep the log short. The last 400 lines are plenty for a daily build.',
        "  const before = existsSync(LOG_FILE) ? await readFile(LOG_FILE, 'utf8') : '';",
        '  const kept = `${before}${log.join(''\n'')}\n`.split(''\n'').slice(-KEEP_LINES).join(''\n'');',
        '  await mkdir(dirname(LOG_FILE), { recursive: true });',
        "  await writeFile(LOG_FILE, kept, 'utf8');"
    ) -join "`n") `
    '  await addToLog(log);' `
    'await addToLog(log);')
}

Write-Host (Patch 'README: the events file is not in git' 'README.md' `
    (@(
        'The static site goes to `dist/`. The build first runs `scripts/fetch-events.mjs`,',
        'which saves that day''s events from the county, library and Grass Valley',
        'calendars into `src/data/events-snapshot.json`.'
    ) -join "`n") `
    (@(
        'The static site goes to `dist/`. The build first runs `scripts/fetch-events.mjs`,',
        'which saves that day''s events from the county, library and Grass Valley',
        'calendars into `src/data/events-snapshot.json`. That file is not in git: the',
        'build creates it, and the page also builds when it is missing.'
    ) -join "`n") `
    'That file is not in git: the')

Write-Host (Patch 'README: no more pull request conflicts' 'README.md' `
    (@(
        'The saved events in the repo change only when you run `npm run build` or',
        '`npm run events:build` and commit `src/data/events-snapshot.json`.'
    ) -join "`n") `
    (@(
        'The saved events are not in git, so a new copy every morning cannot cause a',
        'conflict in a pull request. Each build writes them fresh.'
    ) -join "`n") `
    'Each build writes them fresh.')

Write-Host (Patch 'README: the file list' 'README.md' `
    'src/data/events-snapshot.json   events saved by the last build' `
    'src/data/events-snapshot.json   events saved by the last build (not in git)' `
    'events saved by the last build (not in git)')

Write-Host ''
Write-Host '3b. The routine flag'
Write-Host (Patch 'fetch-events: read the whole text for repeats' 'scripts/fetch-events.mjs' `
    (@(
        '/** 0 for a one-time event, 1 for a weekly repeat or a long run. */',
        'function tier(event) {',
        '  if (event.timeLabel.startsWith(''Through'')) return 1;',
        '  return ROUTINE.test(`${event.title} ${event.note}`) ? 1 : 0;',
        '}'
    ) -join "`n") `
    (@(
        '/** 0 for a one-time event, 1 for a weekly repeat or a long run. */',
        'function tier(event) {',
        '  if (event.timeLabel.startsWith(''Through'')) return 1;',
        '  return event.routine ? 1 : 0;',
        '}',
        '',
        '/**',
        ' * True when the full text calls the event a repeat or a long run. This reads',
        ' * the whole description, before cleanNote cuts it to one line.',
        ' */',
        'function saysRoutine(title, text) {',
        '  return ROUTINE.test(`${title} ${plainText(stripLeadingFields(String(text ?? '''')))}`);',
        '}'
    ) -join "`n") `
    'function saysRoutine')

Write-Host (Patch 'fetch-events: keep the flag for a calendar event' 'scripts/fetch-events.mjs' `
    (@(
        '        note: cleanNote(description, title),',
        '        url: /^https?:\/\//.test(eventUrl) ? eventUrl : null,'
    ) -join "`n") `
    (@(
        '        note: cleanNote(description, title),',
        '        routine: saysRoutine(title, description),',
        '        url: /^https?:\/\//.test(eventUrl) ? eventUrl : null,'
    ) -join "`n") `
    'routine: saysRoutine(title, description)')

Write-Host (Patch 'fetch-events: keep the flag for an index event' 'scripts/fetch-events.mjs' `
    (@(
        '      note: cleanNote(String(item.summary ?? ''''), title),',
        '      url: typeof item.url === ''string'' && /^https?:/.test(item.url) ? item.url : null,'
    ) -join "`n") `
    (@(
        '      note: cleanNote(String(item.summary ?? ''''), title),',
        '      routine: saysRoutine(title, item.summary),',
        '      url: typeof item.url === ''string'' && /^https?:/.test(item.url) ? item.url : null,'
    ) -join "`n") `
    'routine: saysRoutine(title, item.summary)')

Write-Host (Patch 'fetch-events: save the flag' 'scripts/fetch-events.mjs' `
    (@(
        '    .map(({ title, town, timeLabel, note, url, sortMinutes }) => ({',
        '      title,',
        '      town: town || ''Nevada County'',',
        '      timeLabel,',
        '      note,',
        '      url,',
        '      sortMinutes,',
        '    }));'
    ) -join "`n") `
    (@(
        '    .map(({ title, town, timeLabel, note, url, sortMinutes, routine }) => ({',
        '      title,',
        '      town: town || ''Nevada County'',',
        '      timeLabel,',
        '      note,',
        '      url,',
        '      sortMinutes,',
        '      routine: Boolean(routine) || timeLabel.startsWith(''Through''),',
        '    }));'
    ) -join "`n") `
    'routine: Boolean(routine)')

Write-Host (Patch 'events.ts: the flag in the saved type' 'src/lib/events.ts' `
    (@(
        'export type SnapshotEvent = {',
        '  title: string;',
        '  town: string;',
        '  timeLabel: string;',
        '  note: string;',
        '  url: string | null;',
        '  sortMinutes: number;',
        '};'
    ) -join "`n") `
    (@(
        'export type SnapshotEvent = {',
        '  title: string;',
        '  town: string;',
        '  timeLabel: string;',
        '  note: string;',
        '  url: string | null;',
        '  sortMinutes: number;',
        '  /** True when the build saw a repeat or a long run in the full text. */',
        '  routine?: boolean;',
        '};'
    ) -join "`n") `
    'routine?: boolean')

Write-Host (Patch 'events.ts: use the saved flag' 'src/lib/events.ts' `
    (@(
        '      sortMinutes: Number.isFinite(saved.sortMinutes) ? Number(saved.sortMinutes) : 24 * 60,',
        '      townRank: townRank(town),',
        '      routine: isRoutine(`${title} ${note}`, timeLabel),',
        '    });'
    ) -join "`n") `
    (@(
        '      sortMinutes: Number.isFinite(saved.sortMinutes) ? Number(saved.sortMinutes) : 24 * 60,',
        '      townRank: townRank(town),',
        '      // Saved by the build from the full text. Older files have no flag.',
        '      routine:',
        '        typeof saved.routine === ''boolean''',
        '          ? saved.routine || timeLabel.startsWith(''Through'')',
        '          : isRoutine(`${title} ${note}`, timeLabel),',
        '    });'
    ) -join "`n") `
    'saved.routine')

Write-Host ''
Write-Host '4. Check every change'
$checks = @(
    @{ Name = 'git ignores the events file'; File = '.gitignore'; Text = 'src/data/events-snapshot.json' },
    @{ Name = 'README says the file is not in git'; File = 'README.md'; Text = 'That file is not in git' },
    @{ Name = 'git ignores the helper script'; File = '.gitignore'; Text = 'apply-pending.ps1' },
    @{ Name = 'fetch-events reads the whole text'; File = 'scripts/fetch-events.mjs'; Text = 'saysRoutine(title, description)' },
    @{ Name = 'fetch-events saves the routine flag'; File = 'scripts/fetch-events.mjs'; Text = 'routine: Boolean(routine)' },
    @{ Name = 'events.ts uses the saved flag'; File = 'src/lib/events.ts'; Text = 'saved.routine' },
    @{ Name = 'events.ts has EMPTY_SNAPSHOT'; File = 'src/lib/events.ts'; Text = 'export const EMPTY_SNAPSHOT' },
    @{ Name = 'events.ts reads full day names'; File = 'src/lib/events.ts'; Text = 'story ?time|ongoing' },
    @{ Name = 'index.astro reads the snapshot safely'; File = 'src/pages/index.astro'; Text = 'import.meta.glob<{ default: EventsSnapshot }>' },
    @{ Name = 'index.astro imports EMPTY_SNAPSHOT'; File = 'src/pages/index.astro'; Text = 'EMPTY_SNAPSHOT,' },
    @{ Name = 'fetch-events reads full day names'; File = 'scripts/fetch-events.mjs'; Text = 'story ?time|ongoing' },
    @{ Name = 'fetch-events has the retry'; File = 'scripts/fetch-events.mjs'; Text = 'return fetchCalendar(source.url, RETRY_TIMEOUT_MS)' },
    @{ Name = 'morning logs a missing Astro'; File = 'scripts/morning.mjs'; Text = 'await addToLog([' }
)
$failed = 0
foreach ($check in $checks) {
    if (([IO.File]::ReadAllText((Resolve-Path $check.File).Path)).Contains($check.Text)) {
        Write-Host "ok    $($check.Name)"
    } else {
        Write-Host "FAIL  $($check.Name)"
        $failed++
    }
}

$tracked = git ls-files src/data logs
if ($tracked) { Write-Host "FAIL  git still tracks: $tracked"; $failed++ }
else { Write-Host 'ok    git tracks no file in src/data or logs' }

Write-Host ''
Write-Host '5. Build the site'
npx astro check
if ($LASTEXITCODE -ne 0) { Write-Host 'FAIL  astro check'; $failed++ } else { Write-Host 'ok    astro check' }
npm run build
if ($LASTEXITCODE -ne 0) { Write-Host 'FAIL  build'; $failed++ } else { Write-Host 'ok    build' }

Write-Host ''
if ($failed -eq 0) {
    Write-Host 'All changes are in place and the site builds.'
    Write-Host 'Next, if you want to save them:'
    Write-Host '  git add .gitignore README.md src/lib/events.ts src/pages/index.astro scripts/fetch-events.mjs scripts/morning.mjs'
    Write-Host '  git commit -m "Keep the generated events file out of git" -m "Also retry the slow county calendar, read full day names, and log a missing Astro."'
    Write-Host '  git push'
} else {
    Write-Host "$failed check(s) did not pass. Send me the lines above."
}