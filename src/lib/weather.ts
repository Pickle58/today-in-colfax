/**
 * Weather from Open-Meteo. Free, no key, fetched in the browser.
 * https://open-meteo.com/
 */

export type Place = {
  name: string;
  latitude: number;
  longitude: number;
  timeZone: string;
};

export const COLFAX_WEATHER: Place = {
  name: 'Colfax',
  latitude: 39.1007,
  longitude: -120.9536,
  timeZone: 'America/Los_Angeles',
};

export const NEARBY_PLACES: Place[] = [
  { name: 'Grass Valley', latitude: 39.2191, longitude: -121.0608, timeZone: 'America/Los_Angeles' },
  { name: 'Nevada City', latitude: 39.2616, longitude: -121.0161, timeZone: 'America/Los_Angeles' },
];

export type CurrentWeather = {
  temperature: number;
  feelsLike: number;
  humidity: number;
  windMph: number;
  /** Wind gusts in mph, or null when the feed has none. */
  windGustMph: number | null;
  /** Compass point the wind comes from, such as "SE", or empty. */
  windFrom: string;
  code: number;
  isDay: boolean;
  time: string;
};

export type DailyWeather = {
  date: string;
  code: number;
  high: number;
  low: number;
  rainChance: number;
};

export type WeatherSnapshot = {
  current: CurrentWeather;
  daily: DailyWeather[];
};

export type PlaceWeather = {
  place: Place;
  current: CurrentWeather;
};

type OpenMeteoResponse = {
  current?: {
    time?: string;
    temperature_2m?: number;
    apparent_temperature?: number;
    relative_humidity_2m?: number;
    wind_speed_10m?: number;
    wind_gusts_10m?: number;
    wind_direction_10m?: number;
    weather_code?: number;
    is_day?: number;
  };
  daily?: {
    time?: string[];
    weather_code?: number[];
    temperature_2m_max?: number[];
    temperature_2m_min?: number[];
    precipitation_probability_max?: (number | null)[];
  };
};

function buildUrl(place: Place): string {
  const params = new URLSearchParams({
    latitude: String(place.latitude),
    longitude: String(place.longitude),
    current:
      'temperature_2m,apparent_temperature,relative_humidity_2m,wind_speed_10m,wind_gusts_10m,wind_direction_10m,weather_code,is_day',
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max',
    temperature_unit: 'fahrenheit',
    wind_speed_unit: 'mph',
    precipitation_unit: 'inch',
    timezone: place.timeZone,
    forecast_days: '4',
  });
  return `https://api.open-meteo.com/v1/forecast?${params.toString()}`;
}

async function getJson(place: Place): Promise<OpenMeteoResponse> {
  const response = await fetch(buildUrl(place), { cache: 'no-store' });
  if (!response.ok) {
    throw new Error(`Open-Meteo returned ${response.status}`);
  }
  return (await response.json()) as OpenMeteoResponse;
}

function toSnapshot(data: OpenMeteoResponse): WeatherSnapshot {
  const current = data.current;
  const daily = data.daily;
  if (!current || !daily?.time?.length) {
    throw new Error('Open-Meteo sent no weather for this place');
  }

  return {
    current: {
      temperature: Math.round(current.temperature_2m ?? 0),
      feelsLike: Math.round(current.apparent_temperature ?? current.temperature_2m ?? 0),
      humidity: Math.round(current.relative_humidity_2m ?? 0),
      windMph: Math.round(current.wind_speed_10m ?? 0),
      windGustMph:
        typeof current.wind_gusts_10m === 'number' ? Math.round(current.wind_gusts_10m) : null,
      windFrom: windCompass(current.wind_direction_10m),
      code: current.weather_code ?? 0,
      isDay: (current.is_day ?? 1) === 1,
      time: current.time ?? new Date().toISOString(),
    },
    daily: daily.time.map((date, index) => ({
      date,
      code: daily.weather_code?.[index] ?? 0,
      high: Math.round(daily.temperature_2m_max?.[index] ?? 0),
      low: Math.round(daily.temperature_2m_min?.[index] ?? 0),
      rainChance: Math.round(daily.precipitation_probability_max?.[index] ?? 0),
    })),
  };
}

/** Current weather plus a 4 day outlook (today and the next 3 days). */
export async function fetchWeather(place: Place = COLFAX_WEATHER): Promise<WeatherSnapshot> {
  return toSnapshot(await getJson(place));
}

/** Current conditions only, for the small nearby-town lines. Never throws. */
export async function fetchNearby(): Promise<PlaceWeather[]> {
  const results = await Promise.allSettled(NEARBY_PLACES.map((place) => getJson(place)));
  const out: PlaceWeather[] = [];
  results.forEach((result, index) => {
    if (result.status === 'fulfilled') {
      try {
        out.push({ place: NEARBY_PLACES[index], current: toSnapshot(result.value).current });
      } catch {
        // skip this town
      }
    }
  });
  return out;
}

/** "N", "SE" and so on for a wind direction in degrees. */
function windCompass(degrees: number | undefined): string {
  if (typeof degrees !== 'number' || !Number.isFinite(degrees)) return '';
  const points = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  return points[Math.round((((degrees % 360) + 360) % 360) / 45) % 8];
}

export type Conditions = { label: string; icon: string };

/** WMO weather code to a plain word and a small icon. */
export function conditions(code: number, isDay = true): Conditions {
  const table: Record<number, Conditions> = {
    0: { label: 'Clear', icon: isDay ? '☀️' : '🌙' },
    1: { label: 'Mostly clear', icon: isDay ? '🌤️' : '🌙' },
    2: { label: 'Partly cloudy', icon: isDay ? '⛅' : '☁️' },
    3: { label: 'Cloudy', icon: '☁️' },
    45: { label: 'Fog', icon: '🌫️' },
    48: { label: 'Freezing fog', icon: '🌫️' },
    51: { label: 'Light drizzle', icon: '🌦️' },
    53: { label: 'Drizzle', icon: '🌦️' },
    55: { label: 'Heavy drizzle', icon: '🌧️' },
    56: { label: 'Freezing drizzle', icon: '🌧️' },
    57: { label: 'Freezing drizzle', icon: '🌧️' },
    61: { label: 'Light rain', icon: '🌦️' },
    63: { label: 'Rain', icon: '🌧️' },
    65: { label: 'Heavy rain', icon: '🌧️' },
    66: { label: 'Freezing rain', icon: '🌧️' },
    67: { label: 'Freezing rain', icon: '🌧️' },
    71: { label: 'Light snow', icon: '🌨️' },
    73: { label: 'Snow', icon: '🌨️' },
    75: { label: 'Heavy snow', icon: '❄️' },
    77: { label: 'Snow grains', icon: '🌨️' },
    80: { label: 'Light showers', icon: '🌦️' },
    81: { label: 'Showers', icon: '🌧️' },
    82: { label: 'Heavy showers', icon: '🌧️' },
    85: { label: 'Snow showers', icon: '🌨️' },
    86: { label: 'Heavy snow showers', icon: '❄️' },
    95: { label: 'Thunderstorm', icon: '⛈️' },
    96: { label: 'Thunderstorm with hail', icon: '⛈️' },
    99: { label: 'Thunderstorm with hail', icon: '⛈️' },
  };
  return table[code] ?? { label: 'Mixed weather', icon: '🌥️' };
}

/** "Friday" for a YYYY-MM-DD string, or "Today" for the current day. */
export function dayName(dateString: string, todayString: string): string {
  if (dateString === todayString) return 'Today';
  const [year, month, day] = dateString.split('-').map(Number);
  return new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone: 'UTC' }).format(
    new Date(Date.UTC(year, month - 1, day)),
  );
}
