/**
 * Active weather alerts for Colfax from the National Weather Service.
 * Free, no key, fetched in the browser.
 * https://www.weather.gov/documentation/services-web-api
 */

import { COLFAX_WEATHER, type Place } from './weather';

export type WeatherAlert = {
  /** Short name, such as "Wind Advisory". */
  event: string;
  /** One plain line about the alert. */
  headline: string;
  /** End time as an ISO string, or empty when the feed has none. */
  ends: string;
};

type NwsFeature = {
  properties?: {
    event?: string;
    headline?: string;
    ends?: string | null;
    expires?: string | null;
    status?: string;
  };
};

export function alertsUrl(place: Place): string {
  return `https://api.weather.gov/alerts/active?point=${place.latitude},${place.longitude}`;
}

/**
 * Active alerts for a place. Never shows a test message, drops repeats, and
 * keeps at most three so the banner stays short. Throws on a network or feed
 * error; the page hides the banner in that case.
 */
export async function fetchAlerts(place: Place = COLFAX_WEATHER): Promise<WeatherAlert[]> {
  const response = await fetch(alertsUrl(place), {
    cache: 'no-store',
    credentials: 'omit',
    headers: { accept: 'application/geo+json' },
  });
  if (!response.ok) {
    throw new Error(`National Weather Service returned ${response.status}`);
  }

  const data = (await response.json()) as { features?: NwsFeature[] };
  const seen = new Set<string>();
  const alerts: WeatherAlert[] = [];

  for (const feature of data.features ?? []) {
    const props = feature.properties;
    const event = String(props?.event ?? '').trim();
    if (!event) continue;
    if (props?.status && props.status !== 'Actual') continue;

    const key = event.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);

    const headline = String(props?.headline ?? '')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    alerts.push({
      event,
      headline: headline || event,
      ends: String(props?.ends ?? props?.expires ?? ''),
    });
  }

  return alerts.slice(0, 3);
}

/** "Tue, Dec 22, 10:00 PM" in Colfax time, or "" when the time is bad. */
export function formatAlertEnd(iso: string): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'America/Los_Angeles',
  }).format(date);
}
