/**
 * Local events for today, in Colfax, Grass Valley and Nevada City.
 *
 * There is no free events API for this area, so this module reads public
 * local calendars. Every network call, every parser and every fallback link
 * lives here. Only sources that a browser may read directly are used. A
 * calendar that blocks the browser is reported as failed, and the page shows
 * the calm fallback with the links below. It never invents an event.
 */

const TZ = 'America/Los_Angeles';

export type LocalEvent = {
  title: string;
  /** Town name, or "Nevada County" when the source does not say. */
  town: string;
  /** "7:00 pm", "3:30 – 6:30 pm" or "All day". */
  timeLabel: string;
  /** One short line about the event. */
  note: string;
  url: string | null;
  /** Minutes after midnight, for sorting. All-day events sort last. */
  sortMinutes: number;
  townRank: number;
  /** True for weekly repeats and long runs, which sort after one-time events. */
  routine: boolean;
};

export type EventFetchResult = {
  events: LocalEvent[];
  /** Names of sources that could not be read (offline, blocked, changed). */
  failedSources: string[];
};

export type EventLink = { label: string; url: string };

/** One event as saved by the build script. */
export type SnapshotEvent = {
  title: string;
  town: string;
  timeLabel: string;
  note: string;
  url: string | null;
  sortMinutes: number;
  /** True when the build saw a repeat or a long run in the full text. */
  routine?: boolean;
};

/** The file written at build time by scripts/fetch-events.mjs. */
export type EventsSnapshot = {
  generatedAt: string | null;
  day: string | null;
  sources: string[];
  events: SnapshotEvent[];
};

/** An empty snapshot, used when the build has not written one yet. */
export const EMPTY_SNAPSHOT: EventsSnapshot = {
  generatedAt: null,
  day: null,
  sources: [],
  events: [],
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

/** A listing with no place at all is kept: the calendar may cover only one town. */
function isLocalPlace(place: string): boolean {
  if (!place.trim()) return true;
  if (NEARBY.test(place)) return true;
  return !FAR_AWAY.test(place);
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
  title: string;
  town: string;
  timeLabel: string;
  note: string;
  url: string | null;
  dayKey: string;
  sortMinutes: number;
};

type Source = {
  name: string;
  kind: 'tribe' | 'trumba' | 'ics';
  url: string;
  /** Town to use when the source only covers one town. */
  town: string;
};

function sources(today: string): Source[] {
  return [
    {
      name: 'Go Nevada County',
      kind: 'trumba',
      url: 'https://www.trumba.com/calendars/explore-nevada-county.json',
      town: '',
    },
    {
      name: 'City of Colfax',
      kind: 'tribe',
      url: `https://colfax-ca.gov/wp-json/tribe/events/v1/events?start_date=${today}&end_date=${today}&per_page=20`,
      town: 'Colfax',
    },
    {
      name: 'Nevada City',
      kind: 'ics',
      url: 'https://nevadacityca.gov/common/modules/iCalendar/iCalendar.aspx?catID=24&feed=calendar',
      town: 'Nevada City',
    },
    {
      name: 'Nevada County',
      kind: 'ics',
      url: 'https://nevadacountyca.gov/common/modules/iCalendar/iCalendar.aspx?catID=14&feed=calendar',
      town: 'Nevada City',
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

/** Pacific calendar day and clock for a real Date. */
function pacificParts(date: Date): { dayKey: string; minutes: number } {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  const get = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? 0);
  return {
    dayKey: `${get('year')}-${pad(get('month'))}-${pad(get('day'))}`,
    minutes: get('hour') * 60 + get('minute'),
  };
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

/**
 * Events saved by the last build, but only when the build is for today.
 * An old page shows no saved events, so a stale event is never presented
 * as today's.
 */
export function snapshotEvents(snapshot: EventsSnapshot, today: string): LocalEvent[] {
  if (!snapshot || snapshot.day !== today || !Array.isArray(snapshot.events)) return [];

  const events: LocalEvent[] = [];
  for (const saved of snapshot.events) {
    const title = String(saved.title ?? '').trim();
    if (!title || CLOSURE.test(title)) continue;
    const town = String(saved.town ?? '').trim() || 'Nevada County';
    const timeLabel = String(saved.timeLabel ?? '').trim();
    const note = String(saved.note ?? '').trim();
    events.push({
      title,
      town,
      timeLabel,
      note,
      url: saved.url ? String(saved.url) : null,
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

/** Join event lists, drop repeats, and put the day in time order. */
export function combineEvents(...groups: LocalEvent[][]): LocalEvent[] {
  const seen = new Set<string>();
  const all: LocalEvent[] = [];

  for (const group of groups) {
    for (const event of group) {
      const key = `${event.title.toLowerCase()}|${event.town.toLowerCase()}`;
      if (seen.has(key)) continue;
      seen.add(key);
      all.push(event);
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

function buildEvent(raw: RawEvent): LocalEvent | null {
  const title = raw.title.replace(/\s+/g, ' ').trim();
  if (!title || CLOSURE.test(title)) return null;
  return {
    title,
    town: raw.town || 'Nevada County',
    timeLabel: raw.timeLabel,
    note: cleanNote(raw.note, title),
    url: raw.url,
    sortMinutes: raw.sortMinutes,
    townRank: townRank(raw.town),
    routine: isRoutine(`${title} ${raw.note}`, raw.timeLabel),
  };
}

/* ------------------------------------------------------------------ */
/* iCalendar (ICS)                                                     */
/* ------------------------------------------------------------------ */

function unfoldIcs(text: string): string[] {
  return text.replace(/\r?\n[ \t]/g, '').split(/\r?\n/);
}

function unescapeIcs(value: string): string {
  return value
    .replace(/\\n/gi, ' ')
    .replace(/\\,/g, ',')
    .replace(/\\;/g, ';')
    .replace(/\\\\/g, '\\')
    .trim();
}

type IcsWhen = { dayKey: string; minutes: number; allDay: boolean };

function parseIcsDate(rawValue: string, params: string): IcsWhen | null {
  const value = rawValue.trim();
  if (!value) return null;

  const isDateOnly = /VALUE=DATE(?!-TIME)/i.test(params) || /^\d{8}$/.test(value);
  const dateMatch = value.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (isDateOnly && dateMatch) {
    return {
      dayKey: `${dateMatch[1]}-${dateMatch[2]}-${dateMatch[3]}`,
      minutes: 0,
      allDay: true,
    };
  }

  const dateTimeMatch = value.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?(Z)?$/);
  if (!dateTimeMatch) return null;

  const [, year, month, day, hour, minute, , utcSuffix] = dateTimeMatch;

  if (utcSuffix === 'Z') {
    const date = new Date(
      Date.UTC(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute)),
    );
    const parts = pacificParts(date);
    return { dayKey: parts.dayKey, minutes: parts.minutes, allDay: false };
  }

  // No time zone suffix: treat the value as Pacific wall-clock time.
  return {
    dayKey: `${year}-${month}-${day}`,
    minutes: Number(hour) * 60 + Number(minute),
    allDay: false,
  };
}

function parseIcs(text: string, sourceTown: string, today: string): RawEvent[] {
  const events: RawEvent[] = [];
  let fields: Record<string, string> | null = null;

  for (const line of unfoldIcs(text)) {
    if (line.startsWith('BEGIN:VEVENT')) {
      fields = {};
      continue;
    }
    if (line.startsWith('END:VEVENT')) {
      const current = fields;
      fields = null;
      if (!current) continue;

      const start = parseIcsDate(current.DTSTART ?? '', current['DTSTART@'] ?? '');
      const end = parseIcsDate(current.DTEND ?? '', current['DTEND@'] ?? '');
      if (!start || start.dayKey !== today) continue;

      if (!isLocalPlace(current.LOCATION ?? '')) continue;
      const place = `${current.LOCATION ?? ''} ${current.DESCRIPTION ?? ''}`;
      events.push({
        title: unescapeIcs(current.SUMMARY ?? ''),
        town: detectTown(place, sourceTown),
        timeLabel: timeRange(
          start.minutes,
          end?.dayKey === start.dayKey ? end.minutes : null,
          start.allDay,
        ),
        note: unescapeIcs(current.DESCRIPTION ?? ''),
        url: null,
        dayKey: start.dayKey,
        sortMinutes: start.allDay ? 24 * 60 : start.minutes,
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

function parseTribe(data: unknown, sourceTown: string, today: string): RawEvent[] {
  const payload = data as { events?: TribeEvent[] } | null;
  if (!payload?.events) return [];
  const out: RawEvent[] = [];

  for (const item of payload.events) {
    const start = String(item.start_date ?? '');
    if (!start.startsWith(today)) continue;
    const startTime = start.split(' ')[1] ?? '';
    const [hour, minute] = startTime.split(':').map(Number);
    const minutes = Number.isFinite(hour) ? hour * 60 + (minute || 0) : 0;

    const end = String(item.end_date ?? '');
    let endMinutes: number | null = null;
    if (end.startsWith(today) && end.split(' ')[1]) {
      const [endHour, endMinute] = end.split(' ')[1].split(':').map(Number);
      if (Number.isFinite(endHour)) endMinutes = endHour * 60 + (endMinute || 0);
    }

    const place = [item.venue?.venue, item.venue?.city, item.venue?.address].filter(Boolean).join(' ');
    if (!isLocalPlace(place)) continue;
    const allDay = Boolean(item.all_day);
    out.push({
      title: toText(item.title),
      town: detectTown(`${place} ${toText(item.description)}`, sourceTown),
      timeLabel: allDay ? 'All day' : timeRange(minutes, endMinutes, false),
      note: toText(item.description),
      url: item.url ?? null,
      dayKey: today,
      sortMinutes: allDay ? 24 * 60 : minutes,
    });
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Trumba (Go Nevada County) JSON                                      */
/* ------------------------------------------------------------------ */

type TrumbaEvent = {
  title?: string;
  description?: string;
  startDateTime?: string;
  endDateTime?: string;
  location?: string;
  permaLinkUrl?: string;
  allDay?: boolean;
  customFields?: { label?: string; value?: string }[];
};

function parseTrumba(data: unknown, today: string): RawEvent[] {
  if (!Array.isArray(data)) return [];
  const out: RawEvent[] = [];

  for (const item of data as TrumbaEvent[]) {
    const start = String(item.startDateTime ?? '');
    if (!start.startsWith(today)) continue;

    const startClock = start.split('T')[1] ?? '';
    const [hour, minute] = startClock.split(':').map(Number);
    if (!Number.isFinite(hour)) continue;
    const minutes = hour * 60 + (minute || 0);

    let endMinutes: number | null = null;
    const end = String(item.endDateTime ?? '');
    if (end.startsWith(today) && end.includes('T')) {
      const [endHour, endMinute] = end.split('T')[1].split(':').map(Number);
      if (Number.isFinite(endHour)) endMinutes = endHour * 60 + (endMinute || 0);
    }

    const region = (item.customFields ?? [])
      .filter((field) => /town|city|region/i.test(String(field.label ?? '')))
      .map((field) => toText(field.value))
      .join(' ');
    const place = `${toText(item.location)} ${region}`;
    if (!isLocalPlace(place)) continue;
    const allDay = Boolean(item.allDay);

    out.push({
      title: toText(item.title),
      town: detectTown(place, 'Nevada County'),
      timeLabel: allDay ? 'All day' : timeRange(minutes, endMinutes, false),
      note: toText(item.description),
      url: item.permaLinkUrl ?? null,
      dayKey: today,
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

async function readSource(source: Source, today: string): Promise<RawEvent[]> {
  const body = await fetchText(source.url);

  if (source.kind === 'ics') {
    if (!body.includes('BEGIN:VCALENDAR')) throw new Error('not a calendar');
    return parseIcs(body, source.town, today);
  }
  const data = JSON.parse(body) as unknown;
  if (source.kind === 'tribe') return parseTribe(data, source.town, today);
  return parseTrumba(data, today);
}

/**
 * Find up to `limit` real events for today. Never throws.
 * A source that fails is reported by name, not hidden.
 */
export async function fetchTodaysEvents(
  today: string,
  limit = 3,
): Promise<EventFetchResult> {
  const list = sources(today);
  const results = await Promise.allSettled(list.map((source) => readSource(source, today)));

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
    events: combineEvents(resolved).slice(0, limit),
    failedSources,
  };
}