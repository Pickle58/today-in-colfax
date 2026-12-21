import test from 'node:test';
import assert from 'node:assert/strict';
import { combineEvents, parseTribe } from '../src/lib/events.ts';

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
