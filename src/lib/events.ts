/**
 * Local events for today and the next few days, in Colfax, Grass Valley
 * and Nevada City.
 *
 * There is no free events API for this area, so this module reads public
 * local calendars. Every network call, every parser and every fallback link
 * lives here. The page reads the City of Colfax calendar on every visit,
 * because only that calendar lets a browser read it. The town calendars that
 * do not are read when the page is built, by scripts/fetch-events.mjs. A
 * calendar that fails is reported as failed, and the page shows the calm
 * fallback with the links below. It never invents an event.
 */

export type LocalEvent = {
  title: string;
  /** Town name, or "Nevada County" when the source does not say. */
  town: string;
  /** "7:00 pm", "3:30 – 6:30 pm" or "All day". */
  timeLabel: string;
  /** Minutes after midnight when it ends on the same day, or null when unknown. */
  endMinutes: number | null;
  /** One short line about the event. */
  note: string;
  url: string | null;
  /** Calendar the event came from, for events with no direct link. */
  sourceName: string;
  sourceUrl: string | null;
  /** YYYY-MM-DD day for events in a multi-day glance. */
  day?: string;
  /** Minutes after midnight, for sorting. All-day events sort last. */
  sortMinutes: number;
  townRank: number;
  /** True for weekly repeats and long runs, which sort after one-time events. */
  routine: boolean;
  /** Other days the same listing runs, set by groupUpcomingDays. */
  alsoDays?: string[];
};

export type EventFetchResult = {
  events: LocalEvent[];
  /** Names of sources that could not be read (offline, blocked, changed). */
  failedSources: string[];
};

export type EventLink = { label: string; url: string };

/** One event as saved by the build script. */
export type SnapshotEvent = {
  /** YYYY-MM-DD day, saved for the next few days list. */
  day?: string;
  title: string;
  town: string;
  timeLabel: string;
  /** Optional, so older snapshot files still load. */
  endMinutes?: number | null;
  note: string;
  url: string | null;
  sourceName?: string;
  sourceUrl?: string | null;
  sortMinutes: number;
  /** True when the build saw a repeat or a long run in the full text. */
  routine?: boolean;
};

/** The file written at build time by scripts/fetch-events.mjs. */
export type EventsSnapshot = {
  generatedAt: string | null;
  day: string | null;
  sources: string[];
  failedSources?: string[];
  events: SnapshotEvent[];
  upcomingEvents?: SnapshotEvent[];
};

/** An empty snapshot, used when the build has not written one yet. */
export const EMPTY_SNAPSHOT: EventsSnapshot = {
  generatedAt: null,
  day: null,
  sources: [],
  failedSources: [],
  events: [],
  upcomingEvents: [],
};

/** Calendars James can check by hand. Always shown when no event is found. */
export const EVENT_LINKS: EventLink[] = [
  { label: 'Historic Colfax events', url: 'https://historiccolfax.com/events/' },
  { label: 'Colfax Chamber calendar', url: 'https://colfaxchamber.com/calendar' },
  { label: 'City of Colfax events', url: 'https://colfax-ca.gov/events/' },
  { label: 'Go Nevada County calendar', url: 'https://gonevadacounty.com/community-calendar/' },
  { label: 'Grass Valley Downtown calendar', url: 'https://downtowngrassvalley.com/community-calendar/' },
  { label: 'Nevada City events', url: 'https://nevadacityca.gov/calendar.aspx?CID=24' },
  { label: 'Nevada County calendar', url: 'https://www.nevadacountyca.gov/calendar.aspx' },
];

const TOWN_ORDER = ['Colfax', 'Grass Valley', 'Nevada City'];

/** Towns and places close enough for a quick trip from Colfax. */
const NEARBY = /colfax|grass valley|nevada city|penn valley|alta sierra|rough and ready|chicago park|meadow vista|auburn|north san juan|dutch flat|weimar/i;

/** Places too far for "around Colfax", used to drop county-wide listings. */
const FAR_AWAY = /truckee|tahoe|donner|soda springs|olympic valley|kingvale|sierra city|downieville|cisco grove|emigrant gap|norden/i;

/**
 * A place is local when it names a nearby town and no far town. A feed that
 * covers one town (sourceTown) may also list a venue without the town name.
 * Regional feeds pass no sourceTown, so an unknown or empty place is dropped.
 */
function isLocalPlace(place: string, sourceTown = ''): boolean {
  if (FAR_AWAY.test(place)) return false;
  if (NEARBY.test(place)) return true;
  return Boolean(sourceTown);
}

/**
 * A title that says a place is shut. These are notices, not things to go to.
 * Only the title is checked: a note may say "the gate is closed at dusk".
 */
const CLOSURE = /\b(closed|closure|no school|cancell?ed)\b/i;

/**
 * A weekly repeat. It is real, but it is not the reason to go out today, so it
 * comes after one-time events in the list. "every sat" and "every saturday"
 * both count, and so does a listing that calls itself ongoing.
 */
const ROUTINE = /\b(weekly|each week|every (mon|tue|wed|thu|fri|sat|sun)(day|sday|nesday|rsday|urday)?|story ?time|ongoing)\b/i;

/** A weekly repeat, or a run that lasts more than a day ("Through Jan 9"). */
function isRoutine(text: string, timeLabel: string): boolean {
  return timeLabel.startsWith('Through') || ROUTINE.test(text);
}

type RawEvent = {
  /** YYYY-MM-DD day the event starts on. */
  day: string;
  title: string;
  town: string;
  timeLabel: string;
  endMinutes: number | null;
  note: string;
  url: string | null;
  sourceName: string;
  sourceUrl: string;
  sortMinutes: number;
};

type Source = {
  name: string;
  url: string;
  /** Public calendar page, used when an event has no direct link. */
  calendar: string;
  /** Town to use when the source only covers one town. */
  town: string;
};

/**
 * Calendars the page reads when it opens. Only the City of Colfax calendar
 * lets a browser read it, so it is the only one here. The town calendars that
 * do not are read at build time by scripts/fetch-events.mjs.
 */
function sources(startDay: string, endDay = startDay): Source[] {
  return [
    {
      name: 'City of Colfax',
      url: `https://colfax-ca.gov/wp-json/tribe/events/v1/events?start_date=${startDay}&end_date=${endDay}&per_page=50`,
      calendar: 'https://colfax-ca.gov/events/',
      town: 'Colfax',
    },
  ];
}

/* ------------------------------------------------------------------ */
/* small helpers                                                       */
/* ------------------------------------------------------------------ */

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

function toText(html: unknown): string {
  if (typeof html !== 'string') return '';
  // Line breaks separate sentences; keep a space where they were.
  const spaced = html.replace(/<br\s*\/?>/gi, ' ').replace(/<\/p>/gi, ' ');
  const doc = new DOMParser().parseFromString(spaced, 'text/html');
  return (doc.body.textContent ?? '').replace(/\s+/g, ' ').trim();
}

function shorten(text: string, limit = 140): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= limit) return clean;
  const cut = clean.slice(0, limit);
  const lastSpace = cut.lastIndexOf(' ');
  return `${cut.slice(0, lastSpace > 60 ? lastSpace : limit).trim()}…`;
}

/**
 * One readable line about an event. Drops bare links, drops a repeat of the
 * title, and stops at a word, so no line ends in "Rev.".
 */
function cleanNote(text: string, title: string): string {
  const withoutLinks = text.replace(/https?:\/\/\S+/g, ' ').replace(/\s+/g, ' ').trim();
  let body = withoutLinks;
  if (body.toLowerCase().startsWith(title.toLowerCase())) {
    body = body.slice(title.length).replace(/^[\s:–—.-]+/, '');
  }
  if (body.length < 20) return '';
  return shorten(body);
}

/** Minutes after midnight to "7:05 pm". */
function clockLabel(minutes: number): string {
  const total = ((minutes % 1440) + 1440) % 1440;
  const hour24 = Math.floor(total / 60);
  const min = total % 60;
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  const suffix = hour24 < 12 ? 'am' : 'pm';
  return `${hour12}:${pad(min)} ${suffix}`;
}

function timeRange(startMinutes: number, endMinutes: number | null, allDay: boolean): string {
  if (allDay) return 'All day';
  if (endMinutes !== null && endMinutes > startMinutes && endMinutes - startMinutes <= 12 * 60) {
    return `${clockLabel(startMinutes)} – ${clockLabel(endMinutes)}`;
  }
  return clockLabel(startMinutes);
}

function detectTown(text: string, fallback = ''): string {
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

function townRank(town: string): number {
  const index = TOWN_ORDER.indexOf(town);
  return index === -1 ? 3 : index;
}

function addDays(day: string, days: number): string {
  const [year, month, date] = day.split('-').map(Number);
  const next = new Date(Date.UTC(year, month - 1, date + days));
  return `${next.getUTCFullYear()}-${pad(next.getUTCMonth() + 1)}-${pad(next.getUTCDate())}`;
}

/** The next few Colfax days after today: tomorrow and the four days after. */
export function upcomingDays(today: string): string[] {
  return Array.from({ length: 5 }, (_, index) => addDays(today, index + 1));
}

function savedEvents(list: SnapshotEvent[]): LocalEvent[] {
  const events: LocalEvent[] = [];
  for (const saved of list) {
    const title = String(saved.title ?? '').trim();
    if (!title || CLOSURE.test(title)) continue;
    const town = String(saved.town ?? '').trim() || 'Nevada County';
    const timeLabel = String(saved.timeLabel ?? '').trim();
    const endMinutes =
      typeof saved.endMinutes === 'number' && Number.isFinite(saved.endMinutes)
        ? saved.endMinutes
        : null;
    const note = String(saved.note ?? '').trim();
    events.push({
      title,
      town,
      timeLabel,
      endMinutes,
      note,
      url: saved.url ? String(saved.url) : null,
      sourceName: String(saved.sourceName ?? '').trim(),
      sourceUrl: saved.sourceUrl ? String(saved.sourceUrl) : null,
      day: typeof saved.day === 'string' ? saved.day : undefined,
      sortMinutes: Number.isFinite(saved.sortMinutes) ? Number(saved.sortMinutes) : 24 * 60,
      townRank: townRank(town),
      // Saved by the build from the full text. Older files have no flag.
      routine:
        typeof saved.routine === 'boolean'
          ? saved.routine || timeLabel.startsWith('Through')
          : isRoutine(`${title} ${note}`, timeLabel),
    });
  }
  return events;
}

/**
 * Events saved by the last build, but only when the build is for today.
 * An old page shows no saved events, so a stale event is never presented
 * as today's.
 */
export function snapshotEvents(snapshot: EventsSnapshot, today: string): LocalEvent[] {
  if (!snapshot || snapshot.day !== today || !Array.isArray(snapshot.events)) return [];
  return savedEvents(snapshot.events);
}

/** Saved events for the next few days, only when the snapshot is for today. */
export function snapshotUpcomingEvents(snapshot: EventsSnapshot, today: string): LocalEvent[] {
  if (!snapshot || snapshot.day !== today || !Array.isArray(snapshot.upcomingEvents)) return [];
  const days = upcomingDays(today);
  return savedEvents(snapshot.upcomingEvents.filter((event) => days.includes(event.day ?? '')));
}

/** Lowercase title with punctuation and extra spaces removed, for repeats. */
function titleKey(title: string): string {
  return title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

/** Link without protocol, "www.", a fragment or a trailing slash. */
function linkKey(url: string | null): string {
  if (!url) return '';
  return url
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .replace(/#.*$/, '')
    .replace(/\/+$/, '');
}

/** Words left out when comparing titles, so "Colfax City Council" matches "City Council". */
const TITLE_MINOR = new Set([
  'a',
  'an',
  'and',
  'at',
  'by',
  'for',
  'from',
  'in',
  'of',
  'on',
  'or',
  'presents',
  'presented',
  'the',
  'to',
  'with',
]);

function meaningfulTitleWords(title: string): string[] {
  return titleKey(title)
    .split(' ')
    .filter((word) => word && !TITLE_MINOR.has(word));
}

/**
 * True when two listings look like the same event on the same day: the same
 * link, the same title in the same town, or the same town and start time where
 * every meaningful word of the shorter title is in the longer one (two or more
 * words). One shared word is not enough, so "Morning Yoga" and "Gentle Yoga"
 * stay apart.
 */
function sameEvent(a: LocalEvent, b: LocalEvent): boolean {
  if (a.day !== b.day) return false;
  const aLink = linkKey(a.url);
  if (aLink && aLink === linkKey(b.url)) return true;
  if (a.town.toLowerCase() !== b.town.toLowerCase()) return false;
  if (titleKey(a.title) === titleKey(b.title)) return true;
  if (a.sortMinutes !== b.sortMinutes || a.sortMinutes >= 24 * 60) return false;
  const aWords = meaningfulTitleWords(a.title);
  const bWords = meaningfulTitleWords(b.title);
  const [shorter, longer] =
    aWords.length <= bWords.length ? [aWords, new Set(bWords)] : [bWords, new Set(aWords)];
  return shorter.length >= 2 && shorter.every((word) => longer.has(word));
}

/** Join event lists, drop repeats, and put the day in time order. */
export function combineEvents(...groups: LocalEvent[][]): LocalEvent[] {
  const all: LocalEvent[] = [];

  for (const group of groups) {
    for (const event of group) {
      const match = all.findIndex((other) => sameEvent(other, event));
      if (match === -1) {
        all.push(event);
      } else if (all[match].endMinutes == null && event.endMinutes != null) {
        // Keep the copy that knows when the event ends.
        all[match] = event;
      }
    }
  }

  // One-time events first, then the time of day, with all-day events last.
  // The nearer town breaks a tie.
  all.sort(
    (a, b) =>
      Number(a.routine) - Number(b.routine) ||
      a.sortMinutes - b.sortMinutes ||
      a.townRank - b.townRank,
  );
  return all;
}

/** True when the event has a known end time and it is at or before now. */
export function hasEnded(event: LocalEvent, minutesNow: number): boolean {
  return typeof event.endMinutes === 'number' && event.endMinutes <= minutesNow;
}

/** Today's events with finished ones last, so current events show first. */
export function orderTodayEvents(events: LocalEvent[], minutesNow: number): LocalEvent[] {
  return [
    ...events.filter((event) => !hasEnded(event, minutesNow)),
    ...events.filter((event) => hasEnded(event, minutesNow)),
  ];
}

/** Key for the same listing on other days: title, town and time. */
function repeatKey(event: LocalEvent): string {
  return `${titleKey(event.title)}|${event.town.toLowerCase()}|${event.timeLabel}`;
}

/**
 * Group upcoming events by day for the next few days list, in the given day
 * order. An event that runs on several days with the same title, town and time
 * shows once, on its first day, and lists its other days in `alsoDays`, so one
 * daily listing does not take a place every day.
 */
export function groupUpcomingDays(
  events: LocalEvent[],
  days: string[],
): { day: string; events: LocalEvent[] }[] {
  const byDay = new Map<string, { event: LocalEvent; key: string }[]>();
  const daysByKey = new Map<string, string[]>();

  for (const event of events) {
    if (!event.day || !days.includes(event.day)) continue;
    const key = repeatKey(event);
    const entries = byDay.get(event.day) ?? [];
    entries.push({ event, key });
    byDay.set(event.day, entries);
    const runDays = daysByKey.get(key) ?? [];
    if (!runDays.includes(event.day)) runDays.push(event.day);
    daysByKey.set(key, runDays);
  }

  const groups: { day: string; events: LocalEvent[] }[] = [];
  for (const day of days) {
    const entries = byDay.get(day);
    if (!entries) continue;
    const dayEvents: LocalEvent[] = [];
    for (const { event, key } of entries) {
      const runDays = daysByKey.get(key) ?? [];
      if (runDays[0] !== day) continue;
      dayEvents.push(runDays.length > 1 ? { ...event, alsoDays: runDays.slice(1) } : event);
    }
    groups.push({ day, events: dayEvents });
  }
  return groups;
}

function buildEvent(raw: RawEvent): LocalEvent | null {
  const title = raw.title.replace(/\s+/g, ' ').trim();
  if (!title || CLOSURE.test(title)) return null;
  return {
    day: raw.day,
    title,
    town: raw.town || 'Nevada County',
    timeLabel: raw.timeLabel,
    endMinutes: raw.endMinutes,
    note: cleanNote(raw.note, title),
    url: raw.url,
    sourceName: raw.sourceName,
    sourceUrl: raw.sourceUrl,
    sortMinutes: raw.sortMinutes,
    townRank: townRank(raw.town),
    routine: isRoutine(`${title} ${raw.note}`, raw.timeLabel),
  };
}

/* ------------------------------------------------------------------ */
/* WordPress "The Events Calendar" JSON                                */
/* ------------------------------------------------------------------ */

type TribeEvent = {
  title?: string;
  description?: string;
  url?: string;
  start_date?: string;
  end_date?: string;
  all_day?: boolean;
  venue?: { venue?: string; city?: string; address?: string };
};

export function parseTribe(
  data: unknown,
  source: Source,
  days: string | string[],
): RawEvent[] {
  const payload = data as { events?: TribeEvent[] } | null;
  if (!payload?.events) return [];
  const allowed = Array.isArray(days) ? days : [days];
  const out: RawEvent[] = [];
  const sourceTown = source.town;

  for (const item of payload.events) {
    const start = String(item.start_date ?? '');
    const day = start.slice(0, 10);
    if (!allowed.includes(day)) continue;
    const startTime = start.split(' ')[1] ?? '';
    const [hour, minute] = startTime.split(':').map(Number);
    const minutes = Number.isFinite(hour) ? hour * 60 + (minute || 0) : 0;

    const end = String(item.end_date ?? '');
    let endMinutes: number | null = null;
    if (end.startsWith(day) && end.split(' ')[1]) {
      const [endHour, endMinute] = end.split(' ')[1].split(':').map(Number);
      if (Number.isFinite(endHour)) endMinutes = endHour * 60 + (endMinute || 0);
    }

    const place = [item.venue?.venue, item.venue?.city, item.venue?.address].filter(Boolean).join(' ');
    if (!isLocalPlace(place, sourceTown)) continue;
    const allDay = Boolean(item.all_day);
    out.push({
      day,
      title: toText(item.title),
      town: detectTown(`${place} ${toText(item.description)}`, sourceTown),
      timeLabel: allDay ? 'All day' : timeRange(minutes, endMinutes, false),
      endMinutes: allDay ? null : endMinutes,
      note: toText(item.description),
      url: item.url ?? null,
      sourceName: source.name,
      sourceUrl: source.calendar,
      sortMinutes: allDay ? 24 * 60 : minutes,
    });
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* fetching                                                            */
/* ------------------------------------------------------------------ */

async function fetchText(url: string, timeoutMs = 9000): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      cache: 'no-store',
      // Calendars are public; send no credentials.
      credentials: 'omit',
    });
    if (!response.ok) throw new Error(`${response.status}`);
    return await response.text();
  } finally {
    clearTimeout(timer);
  }
}

type TribeResponse = {
  events?: TribeEvent[];
  total_pages?: number;
};

async function readSource(source: Source, days: string[]): Promise<RawEvent[]> {
  const events: RawEvent[] = [];
  let page = 1;
  let totalPages = 1;
  do {
    const url = page === 1 ? source.url : `${source.url}&page=${page}`;
    const data = JSON.parse(await fetchText(url)) as TribeResponse | null;
    events.push(...parseTribe(data, source, days));
    const reported = Number(data?.total_pages);
    if (reported > 20) throw new Error('too many pages');
    totalPages = reported > 1 ? reported : 1;
    page += 1;
  } while (page <= totalPages);
  return events;
}

/**
 * Find all real events for a list of days with one calendar request. Never
 * throws. A source that fails is reported by name, not hidden. Each event keeps
 * the day it starts on.
 */
export async function fetchEventsForDays(days: string[]): Promise<EventFetchResult> {
  if (days.length === 0) return { events: [], failedSources: [] };
  const range = [...days].sort();
  const list = sources(range[0], range[range.length - 1]);
  const results = await Promise.allSettled(list.map((source) => readSource(source, days)));

  const found: RawEvent[] = [];
  const failedSources: string[] = [];

  results.forEach((result, index) => {
    if (result.status === 'fulfilled') found.push(...result.value);
    else failedSources.push(list[index].name);
  });

  const resolved: LocalEvent[] = [];
  for (const raw of found) {
    const event = buildEvent(raw);
    if (event) resolved.push(event);
  }

  return {
    events: combineEvents(resolved),
    failedSources,
  };
}

/** Find all real events for one day. Never throws. */
export async function fetchEventsForDay(day: string): Promise<EventFetchResult> {
  return fetchEventsForDays([day]);
}
