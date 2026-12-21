import test from 'node:test';
import assert from 'node:assert/strict';
import { pickEvents, upcomingDays } from '../scripts/fetch-events.mjs';

function event(overrides = {}) {
  return {
    dayKey: '2026-12-21',
    title: 'Sample event',
    town: 'Colfax',
    timeLabel: '7:00 pm',
    note: '',
    url: null,
    sortMinutes: 19 * 60,
    routine: false,
    sourceName: 'Test calendar',
    sourceUrl: 'https://example.test/calendar',
    ...overrides,
  };
}

test('upcomingDays returns tomorrow and the next four days', () => {
  assert.deepEqual(upcomingDays('2026-12-21'), [
    '2026-12-22',
    '2026-12-23',
    '2026-12-24',
    '2026-12-25',
    '2026-12-26',
  ]);
});

test('upcomingDays works across a year end and leap day', () => {
  assert.deepEqual(upcomingDays('2026-12-31'), [
    '2027-01-01',
    '2027-01-02',
    '2027-01-03',
    '2027-01-04',
    '2027-01-05',
  ]);
  assert.deepEqual(upcomingDays('2028-02-28'), [
    '2028-02-29',
    '2028-03-01',
    '2028-03-02',
    '2028-03-03',
    '2028-03-04',
  ]);
});

test('upcomingDays still returns five days on a weekend', () => {
  assert.deepEqual(upcomingDays('2026-12-26'), [
    '2026-12-27',
    '2026-12-28',
    '2026-12-29',
    '2026-12-30',
    '2026-12-31',
  ]);
});

test('pickEvents drops closures and keeps only the asked day', () => {
  const found = [
    event({ title: 'City Hall Closed' }),
    event({ title: 'Library Closure' }),
    event({ title: 'No School' }),
    event({ title: 'Winter Concert' }),
    event({ title: 'Other Day', dayKey: '2026-12-22' }),
  ];
  const picked = pickEvents(found, '2026-12-21');
  assert.deepEqual(
    picked.map((item) => item.title),
    ['Winter Concert'],
  );
  assert.equal(picked[0].day, '2026-12-21');
});

test('pickEvents drops repeats that differ only by case or punctuation', () => {
  const found = [
    event({ title: 'LeGacy Presents "Little Women"' }),
    event({ title: 'LeGacy presents Little Women' }),
    event({ title: 'LeGacy presents Little Women', town: 'Grass Valley' }),
  ];
  const picked = pickEvents(found, '2026-12-21');
  assert.equal(picked.length, 2);
  assert.deepEqual(
    picked.map((item) => item.town),
    ['Colfax', 'Grass Valley'],
  );
});

test('pickEvents puts one-time events first by time, then routines, then all day', () => {
  const found = [
    event({ title: 'Routine morning', timeLabel: '9:00 am', sortMinutes: 9 * 60, routine: true }),
    event({ title: 'All day fair', timeLabel: 'All day', sortMinutes: 24 * 60 }),
    event({ title: 'Evening show', timeLabel: '7:00 pm', sortMinutes: 19 * 60 }),
    event({
      title: 'Through run',
      timeLabel: 'Through Dec 31',
      sortMinutes: 8 * 60,
      routine: false,
    }),
    event({ title: 'Morning walk', timeLabel: '8:00 am', sortMinutes: 8 * 60 }),
  ];
  const picked = pickEvents(found, '2026-12-21');
  assert.deepEqual(
    picked.map((item) => item.title),
    ['Morning walk', 'Evening show', 'All day fair', 'Through run', 'Routine morning'],
  );
  const through = picked.find((item) => item.title === 'Through run');
  assert.equal(through.routine, true);
});

test('pickEvents uses Nevada County when a source gives no town', () => {
  const picked = pickEvents([event({ town: '' })], '2026-12-21');
  assert.equal(picked[0].town, 'Nevada County');
});
