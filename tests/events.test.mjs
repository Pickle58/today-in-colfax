import test from 'node:test';
import assert from 'node:assert/strict';
import {
  EMPTY_SNAPSHOT,
  combineEvents,
  fetchEventsForDay,
  fetchEventsForDays,
  groupUpcomingDays,
  hasEnded,
  orderTodayEvents,
  parseTribe,
  snapshotEvents,
  snapshotUpcomingEvents,
} from '../src/lib/events.ts';

// Node has no DOMParser. The parser only needs the text from simple HTML.
globalThis.DOMParser ??= class {
  parseFromString(html) {
    const text = String(html)
      .replace(/<br\s*\/?>/gi, ' ')
      .replace(/<\/p>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/&nbsp;/g, ' ');
    return { body: { textContent: text } };
  }
};

const colfaxSource = {
  name: 'City of Colfax',
  url: 'https://colfax-ca.gov/wp-json/tribe/events/v1/events',
  calendar: 'https://colfax-ca.gov/events/',
  town: 'Colfax',
};

test('parseTribe reads live Colfax events in Colfax wall time', () => {
  const data = {
    events: [
      {
        title: 'Colfax City Council Meeting',
        description: '<p>Open meeting at City Hall.</p>',
        url: 'https://colfax-ca.gov/event/council',
        start_date: '2026-12-23 18:00:00',
        end_date: '2026-12-23 20:00:00',
        all_day: false,
        venue: { venue: 'Colfax City Hall', city: 'Colfax', address: '' },
      },
      {
        title: 'Late Planning Meeting',
        description: '',
        url: '',
        start_date: '2026-12-23 23:30:00',
        end_date: '2026-12-24 00:30:00',
        all_day: false,
        venue: { venue: 'Colfax City Hall', city: 'Colfax', address: '' },
      },
      {
        title: 'Holiday Fair',
        description: '',
        url: '',
        start_date: '2026-12-23 00:00:00',
        end_date: '2026-12-23 00:00:00',
        all_day: true,
        venue: { venue: 'Colfax', city: 'Colfax', address: '' },
      },
      {
        title: 'Tomorrow Event',
        description: '',
        url: '',
        start_date: '2026-12-24 10:00:00',
        end_date: '2026-12-24 11:00:00',
        all_day: false,
        venue: { venue: 'Colfax', city: 'Colfax', address: '' },
      },
    ],
  };

  const parsed = parseTribe(data, colfaxSource, '2026-12-23');
  assert.equal(parsed.length, 3);

  const council = parsed[0];
  assert.equal(council.title, 'Colfax City Council Meeting');
  assert.equal(council.town, 'Colfax');
  assert.equal(council.timeLabel, '6:00 pm – 8:00 pm');
  assert.equal(council.endMinutes, 20 * 60);
  assert.equal(council.sortMinutes, 18 * 60);
  assert.equal(council.note, 'Open meeting at City Hall.');
  assert.equal(council.url, 'https://colfax-ca.gov/event/council');
  assert.equal(council.sourceName, 'City of Colfax');
  assert.equal(council.sourceUrl, 'https://colfax-ca.gov/events/');

  const late = parsed[1];
  assert.equal(late.timeLabel, '11:30 pm');
  assert.equal(late.sortMinutes, 23 * 60 + 30);

  const fair = parsed[2];
  assert.equal(fair.timeLabel, 'All day');
  assert.equal(fair.sortMinutes, 24 * 60);
  assert.equal(fair.endMinutes, null);
});

test('parseTribe drops events with no local place or a bad payload', () => {
  const data = {
    events: [
      {
        title: 'Tahoe Trip',
        start_date: '2026-12-23 10:00:00',
        end_date: '2026-12-23 11:00:00',
        venue: { venue: 'Truckee', city: 'Truckee', address: '' },
      },
      {
        title: 'Colfax Story Time',
        start_date: '2026-12-23 10:00:00',
        end_date: '2026-12-23 10:30:00',
        venue: { venue: 'Colfax Library', city: 'Colfax', address: '' },
      },
    ],
  };
  assert.deepEqual(
    parseTribe(data, colfaxSource, '2026-12-23').map((item) => item.title),
    ['Colfax Story Time'],
  );
  assert.deepEqual(parseTribe({}, colfaxSource, '2026-12-23'), []);
  assert.deepEqual(parseTribe(null, colfaxSource, '2026-12-23'), []);
});

function localEvent(overrides = {}) {
  return {
    title: 'Sample event',
    town: 'Colfax',
    timeLabel: '7:00 pm',
    endMinutes: null,
    note: '',
    url: null,
    sourceName: 'Test source',
    sourceUrl: null,
    sortMinutes: 19 * 60,
    townRank: 0,
    routine: false,
    ...overrides,
  };
}

test('combineEvents removes repeats between saved and live lists', () => {
  const saved = [
    localEvent({
      title: 'Colfax City Council Meeting',
      sourceName: 'Colfax Area Chamber',
      sourceUrl: 'https://colfaxchamber.com/calendar/',
    }),
    localEvent({
      title: 'LeGacy Presents "Little Women"',
      town: 'Nevada City',
      townRank: 2,
      sortMinutes: 19 * 60 + 30,
      sourceName: 'Nevada County Arts Council',
    }),
  ];
  const live = [
    localEvent({ title: 'Colfax City Council Meeting', sourceName: 'City of Colfax' }),
    localEvent({
      title: 'LeGacy presents Little Women',
      town: 'Nevada City',
      townRank: 2,
      sortMinutes: 19 * 60 + 30,
      sourceName: 'Nevada Theatre',
    }),
    localEvent({
      title: 'Colfax City Council Meeting',
      town: 'Grass Valley',
      townRank: 1,
      sourceName: 'City of Grass Valley',
    }),
  ];

  const merged = combineEvents(saved, live);
  assert.equal(merged.length, 3);
  const council = merged.filter((item) => item.title === 'Colfax City Council Meeting');
  assert.equal(council.length, 2);
  assert.deepEqual(
    council.map((item) => item.town),
    ['Colfax', 'Grass Valley'],
  );
  assert.equal(
    merged.find((item) => item.title.startsWith('LeGacy'))?.sourceName,
    'Nevada County Arts Council',
  );
});

test('combineEvents merges the same event from two calendars and keeps its end time', () => {
  const saved = [
    localEvent({
      day: '2026-12-23',
      title: 'Colfax City Council Meeting',
      town: 'Colfax',
      timeLabel: '6:00 pm',
      sortMinutes: 18 * 60,
      url: 'https://colfaxchamber.com/events/colfax-city-council-meeting/',
      sourceName: 'Colfax Area Chamber',
    }),
    localEvent({
      day: '2026-12-23',
      title: 'Morning Yoga',
      timeLabel: '9:00 am',
      sortMinutes: 9 * 60,
      url: 'https://example.test/yoga',
    }),
    localEvent({
      day: '2026-12-23',
      title: 'Open Mic',
      timeLabel: '7:00 pm',
      sortMinutes: 19 * 60,
      url: 'https://example.test/event/1/',
    }),
  ];
  const live = [
    localEvent({
      day: '2026-12-23',
      title: 'City Council Meeting',
      town: 'Colfax',
      timeLabel: '6:00 pm – 8:00 pm',
      endMinutes: 20 * 60,
      sortMinutes: 18 * 60,
      url: 'https://colfax-ca.gov/event/council',
      sourceName: 'City of Colfax',
    }),
    localEvent({
      day: '2026-12-23',
      title: 'Gentle Yoga',
      timeLabel: '9:00 am',
      sortMinutes: 9 * 60,
      url: 'https://example.test/gentle-yoga',
    }),
    localEvent({
      day: '2026-12-23',
      title: 'Open Mic Night',
      town: 'Grass Valley',
      townRank: 1,
      timeLabel: '8:00 pm',
      sortMinutes: 20 * 60,
      url: 'http://www.example.test/event/1#details',
    }),
  ];

  const merged = combineEvents(saved, live);
  assert.deepEqual(
    merged.map((item) => item.title),
        ['Morning Yoga', 'Gentle Yoga', 'City Council Meeting', 'Open Mic'],
  );
  assert.equal(merged.filter((item) => item.title.startsWith('Open Mic')).length, 1);
  const council = merged.find((item) => item.sourceName === 'City of Colfax');
  assert.equal(council.timeLabel, '6:00 pm – 8:00 pm');
  assert.equal(council.endMinutes, 20 * 60);
});

test('orderTodayEvents puts finished events last', () => {
  const events = [
    localEvent({
      title: 'Morning class',
      timeLabel: '9:00 am – 10:00 am',
      sortMinutes: 9 * 60,
      endMinutes: 10 * 60,
    }),
    localEvent({ title: 'All day fair', timeLabel: 'All day', sortMinutes: 24 * 60 }),
    localEvent({
      title: 'Lunch talk',
      timeLabel: '12:00 pm – 1:00 pm',
      sortMinutes: 12 * 60,
      endMinutes: 13 * 60,
    }),
  ];
  const ordered = orderTodayEvents(events, 12 * 60 + 30);
  assert.deepEqual(
    ordered.map((item) => item.title),
    ['All day fair', 'Lunch talk', 'Morning class'],
  );
  assert.equal(hasEnded(ordered[0], 12 * 60 + 30), false);
  assert.equal(hasEnded(ordered[2], 12 * 60 + 30), true);
});

test('combineEvents puts one-time events first, then routines, each in time order', () => {
  const merged = combineEvents([
    localEvent({ title: 'Routine morning', timeLabel: '9:00 am', sortMinutes: 9 * 60, routine: true }),
    localEvent({ title: 'All day fair', timeLabel: 'All day', sortMinutes: 24 * 60 }),
    localEvent({ title: 'Evening show', timeLabel: '7:00 pm', sortMinutes: 19 * 60 }),
    localEvent({ title: 'Morning walk', timeLabel: '8:00 am', sortMinutes: 8 * 60 }),
  ]);
  assert.deepEqual(
    merged.map((item) => item.title),
    ['Morning walk', 'Evening show', 'All day fair', 'Routine morning'],
  );
});

test('combineEvents breaks a time tie with the nearer town', () => {
  const merged = combineEvents([
    localEvent({ title: 'Nevada City event', town: 'Nevada City', townRank: 2 }),
    localEvent({ title: 'Grass Valley event', town: 'Grass Valley', townRank: 1 }),
    localEvent({ title: 'Colfax event', town: 'Colfax', townRank: 0 }),
  ]);
  assert.deepEqual(
    merged.map((item) => item.town),
    ['Colfax', 'Grass Valley', 'Nevada City'],
  );
});

test('groupUpcomingDays shows a daily listing once on its first day', () => {
  const days = ['2026-12-22', '2026-12-23', '2026-12-24'];
  const events = [
    localEvent({ day: '2026-12-22', title: 'Daily Zumba', timeLabel: '9:00 am', sortMinutes: 540 }),
    localEvent({ day: '2026-12-22', title: 'One-time fair', timeLabel: '10:00 am', sortMinutes: 600 }),
    localEvent({ day: '2026-12-23', title: 'Daily Zumba', timeLabel: '9:00 am', sortMinutes: 540 }),
    localEvent({
      day: '2026-12-23',
      title: 'Daily Zumba',
      town: 'Grass Valley',
      townRank: 1,
      timeLabel: '9:00 am',
      sortMinutes: 540,
    }),
    localEvent({ day: '2026-12-24', title: 'Daily Zumba', timeLabel: '9:00 am', sortMinutes: 540 }),
    localEvent({ day: '2026-12-24', title: 'Daily Zumba', timeLabel: '6:00 pm', sortMinutes: 1080 }),
  ];

  const groups = groupUpcomingDays(events, days);
  assert.deepEqual(
    groups.map((group) => group.day),
    ['2026-12-22', '2026-12-23', '2026-12-24'],
  );

  const [tue, wed, thu] = groups;
  assert.deepEqual(
    tue.events.map((event) => event.title),
    ['Daily Zumba', 'One-time fair'],
  );
  assert.deepEqual(tue.events[0].alsoDays, ['2026-12-23', '2026-12-24']);
  assert.equal(tue.events[1].alsoDays, undefined);
  assert.deepEqual(
    wed.events.map((event) => [event.title, event.town]),
    [['Daily Zumba', 'Grass Valley']],
  );
  assert.deepEqual(
    thu.events.map((event) => [event.title, event.timeLabel]),
    [['Daily Zumba', '6:00 pm']],
  );
  assert.deepEqual(groupUpcomingDays([], days), []);
});

function savedEvent(overrides = {}) {
  return {
    day: '2026-12-21',
    title: 'Saved event',
    town: 'Colfax',
    timeLabel: '7:00 pm',
    endMinutes: null,
    note: '',
    url: null,
    sourceName: 'City of Colfax',
    sourceUrl: 'https://colfax-ca.gov/events/',
    sortMinutes: 19 * 60,
    ...overrides,
  };
}

test('snapshotEvents loads saved events only for today and drops closures', () => {
  const snapshot = {
    generatedAt: '2026-12-21T11:00:00Z',
    day: '2026-12-21',
    sources: ['City of Colfax'],
    events: [
      savedEvent({
        title: 'Colfax City Council Meeting',
        endMinutes: 20 * 60,
        note: 'Open meeting at City Hall.',
      }),
      savedEvent({ title: 'Library Closed', timeLabel: 'All day', sortMinutes: 24 * 60 }),
      savedEvent({
        title: 'Story Time',
        town: '',
        timeLabel: '10:00 am',
        sortMinutes: undefined,
        routine: undefined,
        url: null,
        sourceName: '',
        sourceUrl: null,
      }),
    ],
    upcomingEvents: [],
  };

  const events = snapshotEvents(snapshot, '2026-12-21');
  assert.equal(events.length, 2);
  assert.equal(events[0].title, 'Colfax City Council Meeting');
  assert.equal(events[0].day, '2026-12-21');
  assert.equal(events[0].townRank, 0);
  assert.equal(events[0].routine, false);
  assert.equal(events[0].endMinutes, 20 * 60);

  const old = events[1];
  assert.equal(old.title, 'Story Time');
  assert.equal(old.town, 'Nevada County');
  assert.equal(old.sortMinutes, 24 * 60);
  assert.equal(old.endMinutes, null);
  assert.equal(old.routine, true);
  assert.equal(old.url, null);
  assert.equal(old.sourceName, '');

  assert.deepEqual(snapshotEvents(snapshot, '2026-12-22'), []);
  assert.deepEqual(snapshotEvents(EMPTY_SNAPSHOT, '2026-12-21'), []);
});

test('snapshotUpcomingEvents keeps only the next five days of a fresh snapshot', () => {
  const snapshot = {
    generatedAt: '2026-12-21T11:00:00Z',
    day: '2026-12-21',
    sources: ['City of Colfax'],
    events: [],
    upcomingEvents: [
      savedEvent({ day: '2026-12-21', title: 'Today Repeat' }),
      savedEvent({ day: '2026-12-22', title: 'Tomorrow Fair', town: 'Grass Valley' }),
      savedEvent({ day: '2026-12-23', title: 'Senior Center Closed' }),
      savedEvent({ day: '2026-12-26', title: 'Fifth Day Show', town: 'Nevada City' }),
      savedEvent({ day: '2026-12-27', title: 'Too Far' }),
    ],
  };

  const upcoming = snapshotUpcomingEvents(snapshot, '2026-12-21');
  assert.deepEqual(
    upcoming.map((item) => [item.day, item.title, item.town]),
    [
      ['2026-12-22', 'Tomorrow Fair', 'Grass Valley'],
      ['2026-12-26', 'Fifth Day Show', 'Nevada City'],
    ],
  );
  assert.deepEqual(snapshotUpcomingEvents(snapshot, '2026-12-22'), []);
  assert.deepEqual(snapshotUpcomingEvents(EMPTY_SNAPSHOT, '2026-12-21'), []);
});

test('fetchEventsForDay reports a failed live source and never throws', async () => {
  const realFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => {
      throw new Error('offline');
    };
    const offline = await fetchEventsForDay('2026-12-21');
    assert.deepEqual(offline.events, []);
    assert.deepEqual(offline.failedSources, ['City of Colfax']);

    globalThis.fetch = async () => ({ ok: false, status: 500, text: async () => '' });
    const httpError = await fetchEventsForDay('2026-12-21');
    assert.deepEqual(httpError.events, []);
    assert.deepEqual(httpError.failedSources, ['City of Colfax']);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('fetchEventsForDay asks for the Colfax day and adds it to live events', async () => {
  const realFetch = globalThis.fetch;
  try {
    globalThis.fetch = async (url) => {
      assert.match(String(url), /start_date=2026-12-21&end_date=2026-12-21/);
      return {
        ok: true,
        text: async () =>
          JSON.stringify({
            events: [
              {
                title: 'Colfax City Council Meeting',
                description: '',
                url: 'https://colfax-ca.gov/event/council',
                start_date: '2026-12-21 18:00:00',
                end_date: '2026-12-21 20:00:00',
                all_day: false,
                venue: { venue: 'Colfax City Hall', city: 'Colfax', address: '' },
              },
            ],
          }),
      };
    };
    const result = await fetchEventsForDay('2026-12-21');
    assert.deepEqual(result.failedSources, []);
    assert.equal(result.events.length, 1);
    assert.equal(result.events[0].title, 'Colfax City Council Meeting');
    assert.equal(result.events[0].day, '2026-12-21');
    assert.equal(result.events[0].timeLabel, '6:00 pm – 8:00 pm');
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('fetchEventsForDays reads several days with one request and keeps each day', async () => {
  const realFetch = globalThis.fetch;
  try {
    const urls = [];
    globalThis.fetch = async (url) => {
      urls.push(String(url));
      return {
        ok: true,
        text: async () =>
          JSON.stringify({
            events: [
              {
                title: 'Tuesday Talk',
                description: '',
                url: 'https://colfax-ca.gov/event/talk',
                start_date: '2026-12-22 10:00:00',
                end_date: '2026-12-22 11:00:00',
                all_day: false,
                venue: { venue: 'Colfax Library', city: 'Colfax', address: '' },
              },
              {
                title: 'Thursday Fair',
                description: '',
                url: 'https://colfax-ca.gov/event/fair',
                start_date: '2026-12-24 09:00:00',
                end_date: '2026-12-24 12:00:00',
                all_day: false,
                venue: { venue: 'Colfax', city: 'Colfax', address: '' },
              },
              {
                title: 'Outside Range',
                description: '',
                url: '',
                start_date: '2026-12-30 09:00:00',
                end_date: '2026-12-30 10:00:00',
                all_day: false,
                venue: { venue: 'Colfax', city: 'Colfax', address: '' },
              },
            ],
          }),
      };
    };
    const days = ['2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25', '2026-12-26'];
    const result = await fetchEventsForDays(days);
    assert.equal(urls.length, 1);
    assert.match(urls[0], /start_date=2026-12-22&end_date=2026-12-26/);
    assert.deepEqual(result.failedSources, []);
    assert.deepEqual(
      result.events
        .map((event) => [event.day, event.title])
        .sort((a, b) => a[0].localeCompare(b[0])),
      [
        ['2026-12-22', 'Tuesday Talk'],
        ['2026-12-24', 'Thursday Fair'],
      ],
    );
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('fetchEventsForDays follows extra calendar pages when the range has more results', async () => {
  const realFetch = globalThis.fetch;
  try {
    const urls = [];
    globalThis.fetch = async (url) => {
      urls.push(String(url));
      const page = String(url).includes('&page=2') ? 2 : 1;
      return {
        ok: true,
        text: async () =>
          JSON.stringify({
            total_pages: 2,
            events: [
              {
                title: `Page ${page} Fair`,
                description: '',
                url: `https://colfax-ca.gov/event/page-${page}`,
                start_date: '2026-12-22 10:00:00',
                end_date: '2026-12-22 11:00:00',
                all_day: false,
                venue: { venue: 'Colfax', city: 'Colfax', address: '' },
              },
            ],
          }),
      };
    };
    const result = await fetchEventsForDays(['2026-12-22', '2026-12-26']);
    assert.equal(urls.length, 2);
    assert.match(urls[1], /start_date=2026-12-22&end_date=2026-12-26&per_page=50&page=2/);
    assert.deepEqual(result.failedSources, []);
    assert.deepEqual(
      result.events.map((event) => event.title).sort(),
      ['Page 1 Fair', 'Page 2 Fair'],
    );
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('fetchEventsForDays reports a failed source once and never throws', async () => {
  const realFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => {
      throw new Error('offline');
    };
    const result = await fetchEventsForDays(['2026-12-22', '2026-12-23']);
    assert.deepEqual(result.events, []);
    assert.deepEqual(result.failedSources, ['City of Colfax']);
    assert.deepEqual(await fetchEventsForDays([]), { events: [], failedSources: [] });
  } finally {
    globalThis.fetch = realFetch;
  }
});
