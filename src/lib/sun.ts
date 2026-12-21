/**
 * Sunrise and sunset for a latitude and longitude.
 * Uses the NOAA solar position equations. No network, no third party page.
 * The day is always the Colfax day in Colfax time, whatever the visitor's
 * clock says, so the page reads the same from any time zone.
 */

export const COLFAX = {
  name: 'Colfax',
  state: 'CA',
  latitude: 39.1007,
  longitude: -120.9536,
  timeZone: 'America/Los_Angeles',
} as const;

const RAD = Math.PI / 180;

export type SunTimes = {
  sunrise: Date | null;
  sunset: Date | null;
  /** Length of the day in minutes. */
  daylightMinutes: number | null;
};

function dayOfYear(year: number, month: number, day: number): number {
  const start = Date.UTC(year, 0, 0);
  const now = Date.UTC(year, month - 1, day);
  return Math.round((now - start) / 86_400_000);
}

/** Sunrise or sunset in UTC minutes after midnight for the given UTC calendar day. */
function solarEventMinutes(
  year: number,
  month: number,
  day: number,
  latitude: number,
  longitude: number,
  sunrise: boolean,
): number | null {
  const doy = dayOfYear(year, month, day);
  const gamma = ((2 * Math.PI) / 365) * (doy - 1 + (12 - 12) / 24);

  const eqTime =
    229.18 *
    (0.000075 +
      0.001868 * Math.cos(gamma) -
      0.032077 * Math.sin(gamma) -
      0.014615 * Math.cos(2 * gamma) -
      0.040849 * Math.sin(2 * gamma));

  const decl =
    0.006918 -
    0.399912 * Math.cos(gamma) +
    0.070257 * Math.sin(gamma) -
    0.006758 * Math.cos(2 * gamma) +
    0.000907 * Math.sin(2 * gamma) -
    0.002697 * Math.cos(3 * gamma) +
    0.00148 * Math.sin(3 * gamma);

  const lat = latitude * RAD;
  const zenith = 90.833 * RAD; // standard sunrise/sunset with refraction
  const cosHourAngle =
    Math.cos(zenith) / (Math.cos(lat) * Math.cos(decl)) - Math.tan(lat) * Math.tan(decl);

  if (cosHourAngle > 1 || cosHourAngle < -1) return null; // no sunrise or sunset that day

  const hourAngle = (Math.acos(cosHourAngle) / RAD) * (sunrise ? 1 : -1);
  // longitude is positive east in this formula's convention
  const minutes = 720 - 4 * (longitude + hourAngle) - eqTime;
  return minutes;
}

export function getSunTimes(
  date: Date,
  latitude: number = COLFAX.latitude,
  longitude: number = COLFAX.longitude,
  timeZone: string = COLFAX.timeZone,
): SunTimes {
  // Read the calendar day in Colfax, not in the place the visitor is.
  const dayParts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const part = (type: string) => Number(dayParts.find((item) => item.type === type)?.value ?? 0);

  const year = part('year');
  const month = part('month');
  const day = part('day');

  const riseMin = solarEventMinutes(year, month, day, latitude, longitude, true);
  const setMin = solarEventMinutes(year, month, day, latitude, longitude, false);

  const toDate = (minutes: number | null) =>
    minutes === null ? null : new Date(Date.UTC(year, month - 1, day) + minutes * 60_000);

  const sunrise = toDate(riseMin);
  const sunset = toDate(setMin);

  return {
    sunrise,
    sunset,
    daylightMinutes:
      riseMin !== null && setMin !== null ? Math.round(setMin - riseMin) : null,
  };
}

/** "7:12 am" in the Colfax time zone. */
export function formatTime(date: Date | null, timeZone: string = COLFAX.timeZone): string {
  if (!date) return '—';
  return new Intl.DateTimeFormat('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
    timeZone,
  })
    .format(date)
    .toLowerCase();
}

/** "Friday, December 11, 2026" */
export function formatLongDate(date: Date, timeZone: string = COLFAX.timeZone): string {
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    timeZone,
  }).format(date);
}

/** Calendar day (YYYY-MM-DD) in a time zone. */
export function dayKey(date: Date, timeZone: string = COLFAX.timeZone): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    timeZone,
  }).formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

/** Minutes after midnight in a time zone. */
export function minutesOfDay(date: Date, timeZone: string = COLFAX.timeZone): number {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  const get = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? 0);
  return get('hour') * 60 + get('minute');
}

/** Offset of a time zone from UTC in milliseconds at the given instant. */
function zoneOffset(ms: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(ms));
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  const asUtc = Date.UTC(
    get('year'),
    get('month') - 1,
    get('day'),
    get('hour'),
    get('minute'),
    get('second'),
  );
  return asUtc - Math.floor(ms / 1000) * 1000;
}

/** Milliseconds from `date` until the next midnight in the given time zone. */
export function msUntilNextDay(date: Date = new Date(), timeZone: string = COLFAX.timeZone): number {
  const now = date.getTime();
  const [year, month, day] = dayKey(date, timeZone).split('-').map(Number);
  const nextMidnightUtc = Date.UTC(year, month - 1, day + 1);
  // Use the offset at the target to get midnight right on daylight saving changes.
  let target = nextMidnightUtc - zoneOffset(now, timeZone);
  target = nextMidnightUtc - zoneOffset(target, timeZone);
  return Math.max(0, target - now);
}

export function formatDaylight(minutes: number | null): string {
  if (minutes === null) return '—';
  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;
  return `${hours} hr ${mins} min`;
}
