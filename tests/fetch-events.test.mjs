import test from 'node:test';
import assert from 'node:assert/strict';
import { parseIcs, parseRss, pickEvents, upcomingDays } from '../scripts/fetch-events.mjs';

function event(overrides = {}) {
  return {
    dayKey: '2026-12-21',
    title: 'Sample event',
    town: 'Colfax',
    timeLabel: '7:00 pm',
    note: '',
    url: null,
    sortMinutes: 19 * 60,
    endMinutes: null,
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

function calendar(...events) {
  return `BEGIN:VCALENDAR\r\n${events.join('')}END:VCALENDAR\r\n`;
}

function vevent(lines) {
  return `BEGIN:VEVENT\r\n${lines.join('\r\n')}\r\nEND:VEVENT\r\n`;
}

test('parseIcs converts UTC times to Colfax time, even across a day', () => {
  const ics = calendar(
    vevent([
      'SUMMARY:Evening Show',
      'DTSTART:20261222T033000Z',
      'DTEND:20261222T053000Z',
      'LOCATION:Nevada Theatre\\, Nevada City',
    ]),
  );
  const [parsed] = parseIcs(ics, { town: 'Nevada City' });
  assert.equal(parsed.dayKey, '2026-12-21');
  assert.equal(parsed.timeLabel, '7:30 pm – 9:30 pm');
  assert.equal(parsed.endMinutes, 21 * 60 + 30);
  assert.equal(parsed.sortMinutes, 19 * 60 + 30);
  assert.equal(parsed.town, 'Nevada City');
});

test('parseIcs uses the daylight offset for a summer UTC time', () => {
  const ics = calendar(
    vevent([
      'SUMMARY:Summer Evening Show',
      'DTSTART:20260715T023000Z',
      'DTEND:20260715T043000Z',
      'LOCATION:Nevada Theatre\\, Nevada City',
    ]),
  );
  const [parsed] = parseIcs(ics, { town: 'Nevada City' });
  assert.equal(parsed.dayKey, '2026-07-14');
  assert.equal(parsed.timeLabel, '7:30 pm – 9:30 pm');
  assert.equal(parsed.sortMinutes, 19 * 60 + 30);
});

test('parseIcs keeps floating times as local Colfax times', () => {
  const ics = calendar(
    vevent([
      'SUMMARY:Local Class',
      'DTSTART:20261222T190000',
      'DTEND:20261222T210000',
      'LOCATION:Colfax',
    ]),
  );
  const [parsed] = parseIcs(ics, { town: 'Colfax' });
  assert.equal(parsed.dayKey, '2026-12-22');
  assert.equal(parsed.timeLabel, '7:00 pm – 9:00 pm');
  assert.equal(parsed.town, 'Colfax');
});

test('parseIcs reads all-day events with and without VALUE=DATE', () => {
  const ics = calendar(
    vevent(['SUMMARY:Christmas Day', 'DTSTART;VALUE=DATE:20261225', 'LOCATION:Colfax']),
    vevent(['SUMMARY:Holiday Fair', 'DTSTART:20261226', 'LOCATION:Colfax']),
  );
  const parsed = parseIcs(ics, { town: 'Colfax' });
  assert.equal(parsed.length, 2);
  for (const item of parsed) {
    assert.equal(item.timeLabel, 'All day');
    assert.equal(item.endMinutes, null);
    assert.equal(item.sortMinutes, 24 * 60);
  }
  assert.deepEqual(
    parsed.map((item) => item.dayKey),
    ['2026-12-25', '2026-12-26'],
  );
});

test('parseIcs skips an alarm and ignores an end on another day', () => {
  const ics = calendar(
    vevent([
      'SUMMARY:Main Event',
      'DTSTART:20261222T190000',
      'DTEND:20261223T010000',
      'LOCATION:Grass Valley',
      'BEGIN:VALARM',
      'SUMMARY:Reminder',
      'DESCRIPTION:Do not overwrite the event',
      'END:VALARM',
    ]),
  );
  const [parsed] = parseIcs(ics, { town: 'Grass Valley' });
  assert.equal(parsed.title, 'Main Event');
  assert.equal(parsed.timeLabel, '7:00 pm');
  assert.equal(parsed.endMinutes, null);
});

test('parseIcs filters regional feeds by town and keeps local events', () => {
  const ics = calendar(
    vevent([
      'SUMMARY:Local Concert',
      'DTSTART:20261222T190000',
      'LOCATION:Seven Stars Gallery',
      'DESCRIPTION:Category: Music<br>City / Town / Region: Grass Valley',
    ]),
    vevent([
      'SUMMARY:Snowshoe Tour',
      'DTSTART:20261222T190000',
      'LOCATION:Truckee',
      'DESCRIPTION:Category: Outdoors<br>City / Town / Region: Truckee',
    ]),
  );
  const parsed = parseIcs(ics, { town: '', regional: true });
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].title, 'Local Concert');
  assert.equal(parsed[0].town, 'Grass Valley');
});

test('parseIcs keeps a known direct event link in the URL field', () => {
  const ics = calendar(
    vevent([
      'SUMMARY:Show',
      'DTSTART:20261222T190000',
      'LOCATION:Nevada City',
      'URL:https://nevadatheatre.com/event/show/',
      'DESCRIPTION:Link: https://other.test/show',
    ]),
  );
  const [parsed] = parseIcs(ics, { town: 'Nevada City' });
  assert.equal(parsed.url, 'https://nevadatheatre.com/event/show/');
});

function rssItem({ title, pubDate, description = '', link = '' }) {
  return `<item><title>${title}</title><pubDate>${pubDate}</pubDate><description><![CDATA[${description}]]></description><link>${link}</link></item>`;
}

function rss(...items) {
  return `<rss><channel>${items.join('')}</channel></rss>`;
}

test('parseRss converts pubDate to Colfax time and reads the event link', () => {
  const xml = rss(
    rssItem({
      title: 'Evening Show',
      pubDate: 'Tue, 22 Dec 2026 03:30:00 +0000',
      link: 'https://nevadatheatre.com/event/show/',
    }),
  );
  const [parsed] = parseRss(xml, { town: 'Nevada City' });
  assert.equal(parsed.dayKey, '2026-12-21');
  assert.equal(parsed.timeLabel, '7:30 pm');
  assert.equal(parsed.sortMinutes, 19 * 60 + 30);
  assert.equal(parsed.url, 'https://nevadatheatre.com/event/show/');
});

test('parseRss takes the town from the title or description, then the source', () => {
  const xml = rss(
    rssItem({
      title: 'Colfax Library: Baby Lapsit',
      pubDate: 'Wed, 23 Dec 2026 10:30:00 -0800',
    }),
    rssItem({
      title: 'Mohjong Mondays at the Dutch Flat Hotel',
      pubDate: 'Mon, 21 Dec 2026 14:00:00 -0800',
    }),
    rssItem({
      title: 'Community Potluck',
      pubDate: 'Mon, 21 Dec 2026 16:00:00 -0800',
      description: 'Held at a hall in Grass Valley.',
    }),
    rssItem({
      title: 'Community Dance',
      pubDate: 'Mon, 21 Dec 2026 18:00:00 -0800',
      description: 'All welcome.',
    }),
  );
  const parsed = parseRss(xml, { town: 'Colfax' });
  assert.deepEqual(
    parsed.map((item) => item.town),
    ['Colfax', 'Dutch Flat', 'Grass Valley', 'Colfax'],
  );
  assert.equal(parsed[0].timeLabel, '10:30 am');
});

test('parseRss defaults the town to Nevada City and skips bad items', () => {
  const xml = rss(
    rssItem({ title: 'Community Dance', pubDate: 'Mon, 21 Dec 2026 18:00:00 -0800' }),
    rssItem({ title: 'No Date', pubDate: '' }),
    rssItem({ title: 'Bad Date', pubDate: 'not a date' }),
    rssItem({ title: '', pubDate: 'Mon, 21 Dec 2026 18:00:00 -0800' }),
  );
  const parsed = parseRss(xml, { town: '' });
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].town, 'Nevada City');
});
