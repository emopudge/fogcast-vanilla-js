/**
 * @typedef {"network" | "timeout" | "http" | "invalid-response"} WeatherApiErrorCode
 */

const FORECAST_ENDPOINT = "https://api.open-meteo.com/v1/forecast";
const GEOCODING_ENDPOINT = "https://geocoding-api.open-meteo.com/v1/search";
const REQUEST_TIMEOUT_MS = 10000;

/**
 * Ошибка запроса к Open-Meteo с кодом для отображения в интерфейсе.
 */
export class WeatherApiError extends Error {
  /**
   * @param {string} message Понятное описание ошибки.
   * @param {WeatherApiErrorCode} code Машиночитаемый тип ошибки.
   */
  constructor(message, code) {
    super(message);
    this.name = "WeatherApiError";
    this.code = code;
  }
}

/**
 * Загружает JSON и различает сетевые ошибки, тайм-аут и неверный ответ API.
 * @param {URL} url Адрес запроса Open-Meteo.
 * @returns {Promise<Object>} Ответ API.
 */
async function fetchJson(url) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) {
      throw new WeatherApiError(
        `Open-Meteo вернул ошибку HTTP ${response.status}.`,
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
        "Запрос к Open-Meteo занял слишком много времени. Попробуйте ещё раз.",
        "timeout",
      );
    }
    if (error instanceof SyntaxError) {
      throw new WeatherApiError(
        "Open-Meteo вернул ответ в неизвестном формате.",
        "invalid-response",
      );
    }

    throw new WeatherApiError(
      "Не удалось связаться с Open-Meteo. Проверьте подключение к интернету.",
      "network",
    );
  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * Загружает прогноз на три дня по координатам.
 * @param {number} latitude Широта от -90 до 90.
 * @param {number} longitude Долгота от -180 до 180.
 * @param {{name?: string, country?: string} | null} [location] Название города, если оно известно.
 * @returns {Promise<{
 *   city: string,
 *   country: string | null,
 *   today: {date: string, temperatureMax: number, temperatureMin: number, weatherCode: number},
 *   tomorrow: {date: string, temperatureMax: number, temperatureMin: number, weatherCode: number},
 *   dayAfterTomorrow: {date: string, temperatureMax: number, temperatureMin: number, weatherCode: number}
 * }>} Прогноз и сведения о местоположении.
 */
export async function getForecastByCoords(
  latitude,
  longitude,
  location = null,
) {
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

  const url = new URL(FORECAST_ENDPOINT);
  url.search = new URLSearchParams({
    latitude: String(latitude),
    longitude: String(longitude),
    daily: "temperature_2m_max,temperature_2m_min,weather_code",
    timezone: "auto",
    forecast_days: "3",
  });

  const payload = await fetchJson(url);
  const daily = payload?.daily;
  const dailyFields = [
    daily?.time,
    daily?.temperature_2m_max,
    daily?.temperature_2m_min,
    daily?.weather_code,
  ];

  if (
    dailyFields.some(
      (field) => !Array.isArray(field) || field.length < 3,
    )
    || ![0, 1, 2].every((index) => (
      typeof daily.time[index] === "string"
      && Number.isFinite(daily.temperature_2m_max[index])
      && Number.isFinite(daily.temperature_2m_min[index])
      && Number.isFinite(daily.weather_code[index])
    ))
  ) {
    throw new WeatherApiError(
      "Open-Meteo не вернул прогноз на три дня.",
      "invalid-response",
    );
  }

  const getDay = (index) => ({
    date: daily.time[index],
    temperatureMax: daily.temperature_2m_max[index],
    temperatureMin: daily.temperature_2m_min[index],
    weatherCode: daily.weather_code[index],
  });

  return {
    city: location?.name ?? "Текущее местоположение",
    country: location?.country ?? null,
    today: getDay(0),
    tomorrow: getDay(1),
    dayAfterTomorrow: getDay(2),
  };
}

/**
 * Ищет города для списка автодополнения.
 * @param {string} query Название для поиска.
 * @returns {Promise<Array<{
 *   id: number,
 *   name: string,
 *   country: string,
 *   admin1: string,
 *   latitude: number,
 *   longitude: number
 * }>>} Список найденных мест.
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
