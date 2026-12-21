#!/usr/bin/env node
/**
 * Fetch local calendars at build time.
 *
 * Sources:
 *  - Nevada County main calendar (iCalendar)
 *  - Nevada County Library, all branches (iCalendar)
 *  - Grass Valley Downtown Association (iCalendar, hosted by Trumba)
 *  - Go Nevada County and KNCO community calendars (iCalendar, hosted by Trumba)
 *  - City of Grass Valley and City of Nevada City events calendars (iCalendar)
 *  - Nevada City Chamber and Nevada County Arts Council (iCalendar, hosted by Trumba)
 *  - Colfax Area Chamber of Commerce (RSS, Modern Events Calendar)
 *  - Nevada Theatre events (RSS)
 *  - First Baptist Church in Grass Valley (iCalendar)
 *  - Miners Foundry, the Center for the Arts and the Curious Forge, taken from
 *    the public county events index at techporch.org and filtered to those
 *    venues. Their own sites block a build server (Cloudflare) or send an empty
 *    page, so the index is the only way to read them.
 *
 * The City of Colfax calendar is read live by the page in the browser, so it is
 * not listed here.
 *
 * The script keeps the events for the build day, the next day, and the weekend
 * days after tomorrow in Colfax time and writes src/data/events-snapshot.json.
 * The page shows them while the build is still for "today", and falls back to
 * the live Colfax calendar and the calendar links when the page gets old.
 *
 * Closure notices are dropped. Weekly repeats and long runs are kept, but put
 * after one-time events, so they do not take the three places on the page.
 *
 * A network problem never fails the build. A source that fails is listed in
 * failedSources, so the page can show a quiet note. If no calendar can be read
 * at all, the previous snapshot is kept so today's events are not erased by a
 * blip. The town rules match src/lib/events.ts.
 */

import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const TZ = 'America/Los_Angeles';
const OUT = resolve(dirname(fileURLToPath(import.meta.url)), '../src/data/events-snapshot.json');

const CALENDAR_TIMEOUT_MS = 30_000;
const RETRY_TIMEOUT_MS = 60_000;
const RETRY_WAIT_MS = 3_000;

const SOURCES = [
  {
    name: 'Nevada County',
    kind: 'ics',
    url: 'https://nevadacountyca.gov/common/modules/iCalendar/iCalendar.aspx?catID=14&feed=calendar',
    calendar: 'https://www.nevadacountyca.gov/calendar.aspx',
    town: 'Nevada City',
    // Their server is often slow. Try once more, with a longer wait.
    retry: true,
  },
  {
    name: 'Nevada County Library',
    kind: 'ics',
    url: 'https://nevadacountyca.libcal.com/ical_subscribe.php?src=p&cid=20247',
    calendar: 'https://nevadacountyca.libcal.com/calendar',
    town: '',
  },
  {
    name: 'Grass Valley Downtown',
    kind: 'ics',
    url: 'https://www.trumba.com/calendars/gvda.ics',
    calendar: 'https://downtowngrassvalley.com/community-calendar/',
    town: 'Grass Valley',
    // Seen to fail now and then. Try once more.
    retry: true,
  },
  // These two community calendars overlap, but each lists events the other lacks.
  // They cover the whole region, so each event needs its own local place.
  {
    name: 'Go Nevada County',
    kind: 'ics',
    url: 'https://www.trumba.com/calendars/explore-nevada-county.ics',
    calendar: 'https://gonevadacounty.com/community-calendar/',
    town: '',
    regional: true,
  },
  {
    name: 'KNCO community calendar',
    kind: 'ics',
    url: 'https://www.trumba.com/calendars/knco.ics',
    calendar: 'https://knco.com/community/community-calendar/',
    town: '',
    regional: true,
  },
  {
    name: 'City of Grass Valley',
    kind: 'ics',
    url: 'https://www.trumba.com/calendars/the-city-of-grass-valley.ics',
    calendar: 'https://www.grassvalleyca.gov/calendar-events',
    town: 'Grass Valley',
  },
  {
    name: 'City of Nevada City',
    kind: 'ics',
    url: 'https://nevadacityca.gov/common/modules/iCalendar/iCalendar.aspx?catID=24&feed=calendar',
    calendar: 'https://nevadacityca.gov/calendar.aspx?CID=24',
    town: 'Nevada City',
  },
  // The Chamber's site uses Modern Events Calendar. Its RSS feed lists the next
  // events with the event time as the date, including the Colfax library and
  // City Council. Its monthly calendar page is a script, so RSS is the clean feed.
  {
    name: 'Colfax Area Chamber',
    kind: 'rss',
    url: 'https://colfaxchamber.com/events/feed/',
    calendar: 'https://colfaxchamber.com/calendar/',
    town: 'Colfax',
  },
  {
    name: 'Nevada City Chamber',
    kind: 'ics',
    url: 'https://www.trumba.com/calendars/nevada-city-chamber.ics',
    calendar: 'https://nevadacitychamber.com/nevada-city-events/calendar-of-events/',
    town: '',
    regional: true,
  },
  {
    name: 'Nevada County Arts Council',
    kind: 'ics',
    url: 'https://www.trumba.com/calendars/nevada-county-arts-council.ics',
    calendar: 'https://nevadacountyarts.org/calendar',
    town: '',
    regional: true,
  },
  {
    name: 'Nevada Theatre',
    kind: 'rss',
    url: 'https://nevadatheatre.com/events/feed/',
    calendar: 'https://nevadatheatre.com/events/',
    town: 'Nevada City',
  },
  {
    name: 'First Baptist Church',
    kind: 'ics',
    url: 'https://www.firstbaptistgv.com/events.ics',
    calendar: 'https://www.firstbaptistgv.com/events',
    town: 'Grass Valley',
  },
  {
    name: 'Local arts venues',
    kind: 'index',
    url: 'https://techporch.org/api/events?from=',
    calendar: 'https://techporch.org/events',
    town: 'Grass Valley',
    hosts: [
      { host: 'minersfoundry.org', town: 'Nevada City' },
      { host: 'thecentergv.org', town: 'Grass Valley' },
      { host: 'thecuriousforge.org', town: 'Nevada City' },
    ],
  },
];

/* ---------- dates in Colfax time ---------- */

const pad = (value) => String(value).padStart(2, '0');

function pacificParts(date) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  const get = (type) => Number(parts.find((part) => part.type === type)?.value ?? 0);
  return {
    dayKey: `${get('year')}-${pad(get('month'))}-${pad(get('day'))}`,
    minutes: get('hour') * 60 + get('minute'),
  };
}

function clockLabel(minutes) {
  const total = ((minutes % 1440) + 1440) % 1440;
  const hour24 = Math.floor(total / 60);
  const minute = total % 60;
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  return `${hour12}:${pad(minute)} ${hour24 < 12 ? 'am' : 'pm'}`;
}

function timeRange(start, end, allDay) {
  if (allDay) return 'All day';
  if (end !== null && end > start && end - start <= 12 * 60) {
    return `${clockLabel(start)} – ${clockLabel(end)}`;
  }
  return clockLabel(start);
}

/** "Dec 19" for a YYYY-MM-DD day. */
function shortDate(dayKey) {
  const [year, month, day] = dayKey.split('-').map(Number);
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(year, month - 1, day)));
}

/** Move a YYYY-MM-DD day by a number of days. */
function addDays(dayKey, days) {
  const [year, month, day] = dayKey.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + days));
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

/** Weekend days after tomorrow: Saturday and Sunday, or just Sunday on Friday. */
function weekendDays(today) {
  const dow = new Date(`${today}T00:00:00Z`).getUTCDay();
  if (dow === 0 || dow === 6) return [];
  const saturday = addDays(today, 6 - dow);
  const tomorrow = addDays(today, 1);
  return [saturday, addDays(saturday, 1)].filter((day) => day > tomorrow);
}

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * A date or a date-time from the events index, read in Colfax time.
 * A date on its own is a Colfax day, not UTC midnight.
 */
function pacificDay(value) {
  if (typeof value !== 'string' || !value.trim()) return null;
  if (DATE_ONLY.test(value.trim())) {
    return { dayKey: value.trim(), minutes: 0 };
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return pacificParts(date);
}

/* ---------- text ---------- */

function decodeEntities(text) {
  return text
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#0?39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_match, code) => String.fromCodePoint(Number(code)));
}

function plainText(html) {
  if (typeof html !== 'string') return '';
  return decodeEntities(html.replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

function shorten(text, limit = 140) {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= limit) return clean;
  const cut = clean.slice(0, limit);
  const lastSpace = cut.lastIndexOf(' ');
  return `${cut.slice(0, lastSpace > 60 ? lastSpace : limit).trim()}…`;
}

/**
 * Trumba puts "Category: ... <br> Price: ... <br><br>" fields before the real
 * text. Drop that block so the line starts with the description.
 */
function stripLeadingFields(html) {
  const split = html.match(/<br\s*\/?>\s*<br\s*\/?>/i);
  if (!split || split.index === undefined) return html;
  const head = html.slice(0, split.index);
  if (!/(Category|City \/ Town \/ Region|Price|Age range|Online Location|Link)\s*:/i.test(head)) {
    return html;
  }
  return html.slice(split.index + split[0].length);
}

function cleanNote(text, title) {
  const withoutLinks = plainText(stripLeadingFields(text))
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  let body = withoutLinks;
  if (body.toLowerCase().startsWith(title.toLowerCase())) {
    body = body.slice(title.length).replace(/^[\s:–—.-]+/, '');
  }
  if (body.length < 20) return '';
  return shorten(body);
}

/* ---------- towns ---------- */

const NEARBY =
  /colfax|grass valley|nevada city|penn valley|alta sierra|rough and ready|chicago park|meadow vista|auburn|north san juan|dutch flat|weimar/i;
const FAR_AWAY =
  /truckee|tahoe|donner|soda springs|olympic valley|kingvale|sierra city|downieville|cisco grove|emigrant gap|norden/i;

/** Library branch names that do not carry the town in their text. */
const BRANCHES = [
  [/madelyn helling/i, 'Nevada City'],
  [/grass valley library/i, 'Grass Valley'],
  [/penn valley/i, 'Penn Valley'],
  [/bear river/i, 'South County'],
];

function detectTown(text, fallback = '') {
  for (const [pattern, town] of BRANCHES) {
    if (pattern.test(text)) return town;
  }
  if (/grass valley/i.test(text)) return 'Grass Valley';
  if (/nevada city/i.test(text)) return 'Nevada City';
  if (/colfax/i.test(text)) return 'Colfax';
  if (/penn valley/i.test(text)) return 'Penn Valley';
  if (/alta sierra/i.test(text)) return 'Alta Sierra';
  if (/rough and ready/i.test(text)) return 'Rough and Ready';
  if (/chicago park/i.test(text)) return 'Chicago Park';
  if (/meadow vista/i.test(text)) return 'Meadow Vista';
  if (/north san juan/i.test(text)) return 'North San Juan';
  if (/dutch flat/i.test(text)) return 'Dutch Flat';
  if (/weimar/i.test(text)) return 'Weimar';
  if (/auburn/i.test(text)) return 'Auburn';
  return fallback;
}

/**
 * A place is local when it names a nearby town and no far town. A feed that
 * covers one town (sourceTown) may also list a venue without the town name.
 * Regional feeds pass no sourceTown, so an unknown or empty place is dropped.
 */
function isLocalPlace(place, sourceTown = '') {
  if (FAR_AWAY.test(place)) return false;
  if (NEARBY.test(place)) return true;
  return Boolean(sourceTown);
}

/** Trumba's own town field inside a description, when the feed has one. */
function trumbaRegion(description) {
  const plain = plainText(description.replace(/<br\s*\/?>/gi, ' | '));
  const match = plain.match(/City\s*\/\s*Town\s*\/\s*Region\s*:\s*([^|]+)/i);
  return match ? match[1].trim() : '';
}

/* ---------- closures and routines ---------- */

/**
 * A title that says a place is shut. These are notices, not things to go to.
 * Only the title is checked: a note may say "the gate is closed at dusk".
 */
const CLOSURE = /\b(closed|closure|no school|cancell?ed)\b/i;

/**
 * A weekly repeat, or a run that lasts more than a day. It is kept, but it
 * sorts after one-time events, so it does not take one of the three places.
 * "every sat" and "every saturday" both count, and so does "ongoing".
 */
const ROUTINE = /\b(weekly|each week|every (mon|tue|wed|thu|fri|sat|sun)(day|sday|nesday|rsday|urday)?|story ?time|ongoing)\b/i;

/** 0 for a one-time event, 1 for a weekly repeat or a long run. */
function tier(event) {
  if (event.timeLabel.startsWith('Through')) return 1;
  return event.routine ? 1 : 0;
}

/**
 * True when the full text calls the event a repeat or a long run. This reads
 * the whole description, before cleanNote cuts it to one line.
 */
function saysRoutine(title, text) {
  return ROUTINE.test(`${title} ${plainText(stripLeadingFields(String(text ?? '')))}`);
}

/* ---------- iCalendar ---------- */

function unescapeIcs(value) {
  return decodeEntities(
    value
      .replace(/\\n/gi, ' ')
      .replace(/\\,/g, ',')
      .replace(/\\;/g, ';')
      .replace(/\\\\/g, '\\'),
  ).trim();
}

function parseIcsDate(rawValue, params) {
  const value = rawValue.trim();
  if (!value) return null;

  const dateOnly = /VALUE=DATE(?!-TIME)/i.test(params) || /^\d{8}$/.test(value);
  const dayMatch = value.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (dateOnly && dayMatch) {
    return {
      dayKey: `${dayMatch[1]}-${dayMatch[2]}-${dayMatch[3]}`,
      minutes: 0,
      allDay: true,
    };
  }

  const dateTime = value.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?(Z)?$/);
  if (!dateTime) return null;
  const [, year, month, day, hour, minute, , utc] = dateTime;

  if (utc === 'Z') {
    const date = new Date(
      Date.UTC(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute)),
    );
    const parts = pacificParts(date);
    return { dayKey: parts.dayKey, minutes: parts.minutes, allDay: false };
  }

  return {
    dayKey: `${year}-${month}-${day}`,
    minutes: Number(hour) * 60 + Number(minute),
    allDay: false,
  };
}

function parseIcs(text, source) {
  const sourceTown = source.town;
  const events = [];
  let fields = null;
  let inAlarm = false;

  for (const line of text.replace(/\r?\n[ \t]/g, '').split(/\r?\n/)) {
    if (line.startsWith('BEGIN:VEVENT')) {
      fields = {};
      continue;
    }

    // A reminder inside an event has its own SUMMARY and DESCRIPTION.
    // Skip it, or it would overwrite the event's own text.
    if (line.startsWith('BEGIN:VALARM')) {
      inAlarm = true;
      continue;
    }
    if (line.startsWith('END:VALARM')) {
      inAlarm = false;
      continue;
    }
    if (inAlarm) continue;

    if (line.startsWith('END:VEVENT')) {
      const current = fields;
      fields = null;
      if (!current) continue;

      const start = parseIcsDate(current.DTSTART ?? '', current['DTSTART@'] ?? '');
      const end = parseIcsDate(current.DTEND ?? '', current['DTEND@'] ?? '');
      if (!start) continue;

      const title = unescapeIcs(current.SUMMARY ?? '');
      if (!title) continue;

      const location = unescapeIcs(current.LOCATION ?? '');
      const description = unescapeIcs(current.DESCRIPTION ?? '');
      const url = unescapeIcs(current.URL ?? '');
      const linkInText = description.match(/Link:\s*(https?:\/\/[^\s<]+)/i)?.[1] ?? '';
      const directUrl = description.trim().match(/^https?:\/\/\S+/i)?.[0] ?? '';
      const region = trumbaRegion(description);
      const place = source.regional
        ? [region, location].filter(Boolean).join(' ')
        : location || description;
      if (!isLocalPlace(place, sourceTown)) continue;
      const eventUrl = /EID=|\/event\//i.test(url) ? url : (linkInText || directUrl);

      events.push({
        title: title.replace(/\s+/g, ' '),
        town: detectTown(region, '') || detectTown(place, sourceTown),
        timeLabel: timeRange(
          start.minutes,
          end && end.dayKey === start.dayKey ? end.minutes : null,
          start.allDay,
        ),
        note: cleanNote(description, title),
        routine: saysRoutine(title, description),
        url: /^https?:\/\//.test(eventUrl) ? eventUrl : null,
        dayKey: start.dayKey,
        sortMinutes: start.allDay ? 24 * 60 : start.minutes,
        place,
      });
      continue;
    }

    if (!fields) continue;
    const colon = line.indexOf(':');
    if (colon < 0) continue;
    const rawName = line.slice(0, colon);
    const name = rawName.split(';')[0].toUpperCase();
    fields[name] = line.slice(colon + 1);
    fields[`${name}@`] = rawName;
  }

  return events;
}

/* ---------- county events index (Miners Foundry, Center for the Arts) ---------- */

function parseIndex(payload, source, days) {
  if (!payload || !Array.isArray(payload.events)) throw new Error('no event list');

  const allowedDays = new Set(days);
  const events = [];
  for (const item of payload.events) {
    if (!item || !allowedDays.has(item.day)) continue;

    const host = String(item.sourceHost ?? '');
    const match = (source.hosts ?? []).find((entry) => host.includes(entry.host));
    if (!match) continue;

    const title = String(item.title ?? '').trim();
    if (!title) continue;

    // Judge the place by the venue only: a summary may mention Tahoe in passing.
    const venue = String(item.venueName ?? '').trim();
    if (!isLocalPlace(venue, match.town)) continue;

    const start = pacificDay(item.startIso);
    const end = pacificDay(item.endIso);
    const endIsDateOnly = typeof item.endIso === 'string' && DATE_ONLY.test(item.endIso.trim());

    const ongoing = Boolean(item.ongoing);
    const allDay = Boolean(item.allDay) || ongoing;
    let timeLabel = 'All day';
    if (ongoing && end) {
      // A plain end date marks the first day after the run, so step back one.
      const lastDay = endIsDateOnly ? addDays(end.dayKey, -1) : end.dayKey;
      timeLabel = `Through ${shortDate(lastDay)}`;
    } else if (!allDay && start) {
      timeLabel = timeRange(
        start.minutes,
        end && end.dayKey === start.dayKey ? end.minutes : null,
        false,
      );
    }

    events.push({
      title: title.replace(/\s+/g, ' '),
      town: detectTown(venue, match.town),
      timeLabel,
      note: cleanNote(String(item.summary ?? ''), title),
      routine: saysRoutine(title, item.summary),
      url: typeof item.url === 'string' && /^https?:/.test(item.url) ? item.url : null,
      dayKey: item.day,
      sortMinutes: allDay || !start ? 24 * 60 : start.minutes,
      place: venue,
    });
  }

  return events;
}

/* ---------- RSS events (Nevada Theatre) ---------- */

function parseRss(xml, source) {
  const events = [];
  const items = xml.match(/<item\b[\s\S]*?<\/item>/gi) ?? [];

  const tag = (item, name) => {
    const match = item.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)<\\/${name}>`, 'i'));
    return match
      ? match[1].replace(/^<!\[CDATA\[/, '').replace(/\]\]>$/, '').trim()
      : '';
  };

  for (const item of items) {
    const title = plainText(tag(item, 'title'));
    const pubDate = tag(item, 'pubDate');
    const date = new Date(pubDate);
    if (!title || !pubDate || Number.isNaN(date.getTime())) continue;

    const link = tag(item, 'link');
    const description = plainText(tag(item, 'description'));
    const when = pacificParts(date);
    const town = detectTown(`${title} ${description}`, source.town || 'Nevada City');

    events.push({
      title: title.replace(/\s+/g, ' '),
      town,
      timeLabel: clockLabel(when.minutes),
      note: cleanNote(description, title),
      routine: saysRoutine(title, description),
      url: /^https?:\/\//.test(link) ? link : null,
      dayKey: when.dayKey,
      sortMinutes: when.minutes,
      place: town,
    });
  }

  return events;
}

/* ---------- run ---------- */

async function fetchCalendar(url, timeoutMs) {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(timeoutMs),
    headers: { accept: 'text/calendar, text/plain;q=0.9' },
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const body = await response.text();
  if (!body.includes('BEGIN:VCALENDAR')) throw new Error('not a calendar');
  return body;
}

/** One calendar feed. A source marked `retry` gets one more try, with a longer wait. */
async function readCalendar(source) {
  try {
    return await fetchCalendar(source.url, CALENDAR_TIMEOUT_MS);
  } catch (error) {
    if (!source.retry) throw error;
    console.warn(`[events] ${source.name}: ${error.message}. One more try in 3 s.`);
    await new Promise((wait) => setTimeout(wait, RETRY_WAIT_MS));
    return fetchCalendar(source.url, RETRY_TIMEOUT_MS);
  }
}

async function readSource(source, days) {
  if (source.kind === 'index') {
    const response = await fetch(`${source.url}${days[0]}`, {
      signal: AbortSignal.timeout(25_000),
      headers: { accept: 'application/json' },
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return parseIndex(await response.json(), source, days);
  }

  if (source.kind === 'rss') {
    const response = await fetch(source.url, {
      signal: AbortSignal.timeout(CALENDAR_TIMEOUT_MS),
      headers: { accept: 'application/rss+xml, application/xml;q=0.9, text/xml;q=0.8' },
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const body = await response.text();
    if (!body.includes('<rss') && !body.includes('<item')) throw new Error('not an RSS feed');
    return parseRss(body, source);
  }

  return parseIcs(await readCalendar(source), source);
}

/** Lowercase title with punctuation and extra spaces removed, for repeats. */
function titleKey(title) {
  return title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

function pickEvents(found, day) {
  const seen = new Set();
  return found
    .filter((event) => event.dayKey === day)
    .filter((event) => !CLOSURE.test(event.title))
    .filter((event) => {
      const key = `${titleKey(event.title)}|${event.town.toLowerCase()}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((a, b) => tier(a) - tier(b) || a.sortMinutes - b.sortMinutes)
    .map(
      ({
        title,
        town,
        timeLabel,
        note,
        url,
        sortMinutes,
        routine,
        sourceName,
        sourceUrl,
      }) => ({
        day,
        title,
        town: town || 'Nevada County',
        timeLabel,
        note,
        url,
        sourceName,
        sourceUrl,
        sortMinutes,
        routine: Boolean(routine) || timeLabel.startsWith('Through'),
      }),
    );
}

async function main() {
  const today = pacificParts(new Date()).dayKey;
  const tomorrow = addDays(today, 1);
  const weekend = weekendDays(today);
  const results = await Promise.allSettled(
    SOURCES.map((source) => readSource(source, [today, tomorrow, ...weekend])),
  );

  const found = [];
  const sources = [];
  const failedSources = [];
  results.forEach((result, index) => {
    const source = SOURCES[index];
    if (result.status === 'fulfilled') {
      sources.push(source.name);
      found.push(
        ...result.value.map((event) => ({
          ...event,
          sourceName: source.name,
          sourceUrl: source.calendar,
        })),
      );
    } else {
      failedSources.push(source.name);
      console.warn(`[events] ${source.name}: ${result.reason?.message ?? 'failed'}`);
    }
  });

  if (sources.length === 0) {
    console.warn('[events] no calendar could be read; keeping the saved events');
    return;
  }

  const events = pickEvents(found, today);
  const tomorrowEvents = pickEvents(found, tomorrow);
  const weekendEvents = weekend.flatMap((day) => pickEvents(found, day));

  const snapshot = {
    generatedAt: new Date().toISOString(),
    day: today,
    tomorrow,
    sources,
    failedSources,
    events,
    tomorrowEvents,
    weekendEvents,
  };

  await mkdir(dirname(OUT), { recursive: true });
  await writeFile(OUT, `${JSON.stringify(snapshot, null, 2)}\n`, 'utf8');
  console.log(
    `[events] ${today}: ${events.length} event(s)` +
      (sources.length ? ` from ${sources.join(', ')}` : ' (no calendar could be read)') +
      `; tomorrow ${tomorrow}: ${tomorrowEvents.length} event(s)` +
      (weekend.length ? `; weekend: ${weekendEvents.length} event(s)` : '') +
      (failedSources.length ? `; could not read ${failedSources.join(', ')}` : ''),
  );
}

main().catch((error) => {
  // A real fault, such as a broken parser or a file that cannot be written.
  // Do not replace good saved events with an empty file.
  console.error(`[events] fetch failed: ${error?.message ?? error}`);
  process.exitCode = 1;
});