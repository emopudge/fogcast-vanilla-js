/**
 * @typedef {"network" | "timeout" | "http" | "invalid-response"} WeatherApiErrorCode
 */

const FORECAST_ENDPOINT = "https://api.open-meteo.com/v1/forecast";
const GEOCODING_ENDPOINT = "https://geocoding-api.open-meteo.com/v1/search";
const REVERSE_GEOCODING_ENDPOINT = "https://api.bigdatacloud.net/data/reverse-geocode-client";
const REQUEST_TIMEOUT_MS = 10000;

export class WeatherApiError extends Error {
  /**
   * @param {string} message
   * @param {WeatherApiErrorCode} code
   */
  constructor(message, code) {
    super(message);
    this.name = "WeatherApiError";
    this.code = code;
  }
}

/**
 * @param {URL} url
 * @param {string} [serviceName]
 * @returns {Promise<Object>}
 */
async function fetchJson(url, serviceName = "Open-Meteo") {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) {
      throw new WeatherApiError(
        `${serviceName} вернул ошибку HTTP ${response.status}.`,
        "http",
      );
    }

    return await response.json();
  } catch (error) {
    if (error instanceof WeatherApiError) {
      throw error;
    }
    if (error?.name === "AbortError") {
      throw new WeatherApiError(
        `Запрос к ${serviceName} занял слишком много времени. Попробуйте ещё раз.`,
        "timeout",
      );
    }
    if (error instanceof SyntaxError) {
      throw new WeatherApiError(
        `${serviceName} вернул ответ в неизвестном формате.`,
        "invalid-response",
      );
    }

    throw new WeatherApiError(
      `Не удалось связаться с ${serviceName}. Проверьте подключение к интернету.`,
      "network",
    );
  } finally {
    clearTimeout(timeoutId);
  }
}

function validateCoordinates(latitude, longitude) {
  if (
    !Number.isFinite(latitude)
    || latitude < -90
    || latitude > 90
    || !Number.isFinite(longitude)
    || longitude < -180
    || longitude > 180
  ) {
    throw new RangeError("Укажите корректные широту и долготу.");
  }
}

/**
 * @param {number} latitude
 * @param {number} longitude
 * @param {{name?: string, country?: string} | null} [location]
 * @returns {Promise<{
 *   city: string,
 *   country: string | null,
 *   timezone: string | null,
 *   current: {temperature: number, apparentTemperature: number, relativeHumidity: number, isDay: boolean, weatherCode: number, windSpeed: number},
 *   today: {date: string, sunset: string | null, temperatureMax: number, temperatureMin: number, weatherCode: number},
 *   tomorrow: {date: string, sunset: string | null, temperatureMax: number, temperatureMin: number, weatherCode: number},
 *   dayAfterTomorrow: {date: string, sunset: string | null, temperatureMax: number, temperatureMin: number, weatherCode: number}
 *   }>}
 */
export async function getForecastByCoords(
  latitude,
  longitude,
  location = null,
) {
  validateCoordinates(latitude, longitude);

  const url = new URL(FORECAST_ENDPOINT);
  url.search = new URLSearchParams({
    latitude: String(latitude),
    longitude: String(longitude),
    current: "temperature_2m,apparent_temperature,relative_humidity_2m,is_day,weather_code,wind_speed_10m",
    daily: "temperature_2m_max,temperature_2m_min,weather_code,sunset",
    wind_speed_unit: "ms",
    timezone: "auto",
    forecast_days: "3",
  });

  const payload = await fetchJson(url);
  const current = payload?.current;
  const daily = payload?.daily;
  const currentFields = [
    current?.temperature_2m,
    current?.apparent_temperature,
    current?.relative_humidity_2m,
    current?.is_day,
    current?.weather_code,
    current?.wind_speed_10m,
  ];
  const dailyFields = [
    daily?.time,
    daily?.temperature_2m_max,
    daily?.temperature_2m_min,
    daily?.weather_code,
    daily?.sunset,
  ];

  if (
    currentFields.some((field) => !Number.isFinite(field))
    || ![0, 1].includes(current.is_day)
    || dailyFields.some(
      (field) => !Array.isArray(field) || field.length < 3,
    )
    || ![0, 1, 2].every((index) => (
      typeof daily.time[index] === "string"
      && Number.isFinite(daily.temperature_2m_max[index])
      && Number.isFinite(daily.temperature_2m_min[index])
      && Number.isFinite(daily.weather_code[index])
      && (
        daily.sunset[index] === null
        || (
          typeof daily.sunset[index] === "string"
          && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(daily.sunset[index])
        )
      )
    ))
  ) {
    throw new WeatherApiError(
      "Open-Meteo не вернул текущую погоду и прогноз на три дня.",
      "invalid-response",
    );
  }

  const getDay = (index) => ({
    date: daily.time[index],
    sunset: daily.sunset[index],
    temperatureMax: daily.temperature_2m_max[index],
    temperatureMin: daily.temperature_2m_min[index],
    weatherCode: daily.weather_code[index],
  });

  return {
    city: location?.name ?? "Текущее местоположение",
    country: location?.country ?? null,
    timezone: typeof payload.timezone === "string" && payload.timezone.trim()
      ? payload.timezone.trim()
      : null,
    current: {
      temperature: current.temperature_2m,
      apparentTemperature: current.apparent_temperature,
      relativeHumidity: current.relative_humidity_2m,
      isDay: current.is_day === 1,
      weatherCode: current.weather_code,
      windSpeed: current.wind_speed_10m,
    },
    today: getDay(0),
    tomorrow: getDay(1),
    dayAfterTomorrow: getDay(2),
  };
}

/**
 * @param {number} latitude
 * @param {number} longitude
 * @returns {Promise<{name: string}>}
 */
export async function getCityNameByCoords(latitude, longitude) {
  validateCoordinates(latitude, longitude);

  const url = new URL(REVERSE_GEOCODING_ENDPOINT);
  url.search = new URLSearchParams({
    latitude: String(latitude),
    longitude: String(longitude),
    localityLanguage: "ru",
  });

  const payload = await fetchJson(url, "BigDataCloud");
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new WeatherApiError(
      "BigDataCloud вернул ответ в неизвестном формате.",
      "invalid-response",
    );
  }

  const name = [payload.city, payload.locality].find(
    (value) => typeof value === "string" && value.trim(),
  );
  if (!name) {
    throw new WeatherApiError(
      "BigDataCloud не смог определить название города.",
      "invalid-response",
    );
  }

  return { name: name.trim() };
}

/**
 * @param {string} query
 * @returns {Promise<Array<{
 *   id: number,
 *   name: string,
 *   country: string,
 *   admin1: string,
 *   latitude: number,
 *   longitude: number
 *   }>>}
 */
export async function searchCity(query) {
  if (typeof query !== "string") {
    throw new TypeError("Название города должно быть строкой.");
  }

  const name = query.trim();
  if (!name) {
    return [];
  }

  const url = new URL(GEOCODING_ENDPOINT);
  url.search = new URLSearchParams({
    name,
    count: "10",
    language: "ru",
    format: "json",
  });

  const payload = await fetchJson(url);
  if (
    !payload
    || typeof payload !== "object"
    || Array.isArray(payload)
    || !("results" in payload)
  ) {
    throw new WeatherApiError(
      "Open-Meteo вернул список городов в неизвестном формате.",
      "invalid-response",
    );
  }
  if (payload.results === null) {
    return [];
  }
  if (!Array.isArray(payload.results)) {
    throw new WeatherApiError(
      "Open-Meteo вернул список городов в неизвестном формате.",
      "invalid-response",
    );
  }

  return payload.results.map((city) => {
    if (
      !city
      || typeof city !== "object"
      || !Number.isFinite(city.id)
      || typeof city.name !== "string"
      || !Number.isFinite(city.latitude)
      || !Number.isFinite(city.longitude)
    ) {
      throw new WeatherApiError(
        "Open-Meteo вернул неполные данные о городе.",
        "invalid-response",
      );
    }

    return {
      id: city.id,
      name: city.name,
      country: city.country ?? "",
      admin1: city.admin1 ?? "",
      latitude: city.latitude,
      longitude: city.longitude,
    };
  });
}
