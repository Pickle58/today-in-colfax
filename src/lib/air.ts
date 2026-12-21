/**
 * Air quality and pollen for Colfax from Open-Meteo.
 * Free, no key, fetched in the browser.
 * https://open-meteo.com/en/docs/air-quality-api
 */

import { COLFAX_WEATHER, type Place } from './weather';

export type AirQuality = {
  /** US Air Quality Index, or null when the feed has none. */
  aqi: number | null;
  /** Plain word for the AQI level, or empty when there is no AQI. */
  category: string;
  /** Fine smoke particles in µg/m³, or null when the feed has none. */
  pm25: number | null;
  /** Highest pollen reading, such as "Grass high", or empty when none is reported. */
  pollen: string;
};

type AirResponse = {
  current?: Record<string, number | null | undefined>;
};

const POLLEN_KEYS: [string, string][] = [
  ['alder_pollen', 'Alder'],
  ['birch_pollen', 'Birch'],
  ['grass_pollen', 'Grass'],
  ['mugwort_pollen', 'Mugwort'],
  ['ragweed_pollen', 'Ragweed'],
];

export function airUrl(place: Place): string {
  const params = new URLSearchParams({
    latitude: String(place.latitude),
    longitude: String(place.longitude),
    current: 'us_aqi,pm2_5,alder_pollen,birch_pollen,grass_pollen,mugwort_pollen,ragweed_pollen',
    timezone: place.timeZone,
  });
  return `https://air-quality-api.open-meteo.com/v1/air-quality?${params.toString()}`;
}

/** Plain word for a US AQI number. */
export function aqiCategory(aqi: number): string {
  if (aqi <= 50) return 'Good';
  if (aqi <= 100) return 'Moderate';
  if (aqi <= 150) return 'Unhealthy for sensitive groups';
  if (aqi <= 200) return 'Unhealthy';
  if (aqi <= 300) return 'Very unhealthy';
  return 'Hazardous';
}

function pollenLevel(value: number): string {
  if (value < 10) return 'low';
  if (value < 50) return 'moderate';
  if (value < 200) return 'high';
  return 'very high';
}

/**
 * Current air quality for a place. Throws on a network or feed error; the page
 * hides the line in that case.
 */
export async function fetchAirQuality(place: Place = COLFAX_WEATHER): Promise<AirQuality> {
  const response = await fetch(airUrl(place), { cache: 'no-store', credentials: 'omit' });
  if (!response.ok) {
    throw new Error(`Open-Meteo air quality returned ${response.status}`);
  }

  const data = (await response.json()) as AirResponse;
  const current = data.current;
  if (!current) throw new Error('Open-Meteo sent no air quality for this place');

  const reading = (key: string): number | null => {
    const value = current[key];
    return typeof value === 'number' && Number.isFinite(value) ? value : null;
  };

  const aqiValue = reading('us_aqi');
  const aqi = aqiValue === null ? null : Math.round(aqiValue);
  const pm25Value = reading('pm2_5');
  const pm25 = pm25Value === null ? null : Math.round(pm25Value * 10) / 10;

  let pollen = '';
  let top = 0;
  for (const [key, label] of POLLEN_KEYS) {
    const value = reading(key);
    if (value !== null && value > top) {
      top = value;
      pollen = `${label} ${pollenLevel(top)}`;
    }
  }

  if (aqi === null && pm25 === null && !pollen) {
    throw new Error('Open-Meteo sent no air readings for this place');
  }

  return {
    aqi,
    category: aqi === null ? '' : aqiCategory(aqi),
    pm25,
    pollen,
  };
}

/**
 * A short, calm note for the alert banner when smoke or poor air is likely.
 * Empty when the air is fine. Uses the US AQI and the fine particle (PM2.5)
 * reading, with the same breakpoint as AQI 101.
 */
export function airAdvisory(air: AirQuality): string {
  const aqi = air.aqi ?? 0;
  const pm25 = air.pm25 ?? 0;
  if (aqi >= 151 || pm25 >= 55.5) {
    return 'Air quality is unhealthy right now. Smoke or pollution may bother you. Limit time outside.';
  }
  if (aqi >= 101 || pm25 >= 35.5) {
    return 'Air quality is unhealthy for sensitive groups right now. Smoke or pollution may bother you. Take it easy outside.';
  }
  return '';
}
