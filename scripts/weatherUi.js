import { DEFAULT_DAY_START_TIME } from "./storage.js";

const WEATHER_PRESENTATIONS = new Map([
  [0, { scene: "clear", label: "Ясно", icon: "sun" }],
  [1, { scene: "partly-cloudy", label: "Небольшая облачность", icon: "partly-cloudy" }],
  [2, { scene: "partly-cloudy", label: "Переменная облачность", icon: "partly-cloudy" }],
  [3, { scene: "overcast", label: "Облачно", icon: "cloud" }],
  [45, { scene: "fog", label: "Туман", icon: "fog" }],
  [48, { scene: "fog", label: "Изморозь и туман", icon: "fog" }],
  [51, { scene: "drizzle", label: "Морось", icon: "rain" }],
  [53, { scene: "drizzle", label: "Морось", icon: "rain" }],
  [55, { scene: "drizzle", label: "Сильная морось", icon: "rain" }],
  [56, { scene: "drizzle", label: "Ледяная морось", icon: "rain" }],
  [57, { scene: "drizzle", label: "Сильная ледяная морось", icon: "rain" }],
  [61, { scene: "rain", label: "Небольшой дождь", icon: "rain" }],
  [63, { scene: "rain", label: "Дождь", icon: "rain" }],
  [65, { scene: "rain", label: "Сильный дождь", icon: "rain" }],
  [66, { scene: "rain", label: "Ледяной дождь", icon: "rain" }],
  [67, { scene: "rain", label: "Сильный ледяной дождь", icon: "rain" }],
  [71, { scene: "snow", label: "Небольшой снег", icon: "snow" }],
  [73, { scene: "snow", label: "Снег", icon: "snow" }],
  [75, { scene: "snow", label: "Сильный снег", icon: "snow" }],
  [77, { scene: "snow", label: "Снежные зёрна", icon: "snow" }],
  [80, { scene: "rain", label: "Кратковременный дождь", icon: "rain" }],
  [81, { scene: "rain", label: "Ливень", icon: "rain" }],
  [82, { scene: "rain", label: "Сильный ливень", icon: "rain" }],
  [85, { scene: "snow", label: "Снегопад", icon: "snow" }],
  [86, { scene: "snow", label: "Сильный снегопад", icon: "snow" }],
  [95, { scene: "thunderstorm", label: "Гроза", icon: "thunder" }],
  [96, { scene: "thunderstorm", label: "Гроза с градом", icon: "thunder" }],
  [99, { scene: "thunderstorm", label: "Сильная гроза с градом", icon: "thunder" }],
]);

const WEATHER_ICON_IDS = {
  sun: "icon-sun",
  moon: "icon-moon",
  cloud: "icon-cloud",
  "partly-cloudy": "icon-partly-cloudy",
  fog: "icon-fog",
  rain: "icon-rain",
  snow: "icon-snow",
  thunder: "icon-thunder",
};

const TEMPERATURE_TINT_STOPS = [
  { temperature: -20, channels: [67, 133, 205] },
  { temperature: 0, channels: [105, 180, 218] },
  { temperature: 15, channels: [170, 207, 196] },
  { temperature: 25, channels: [241, 194, 105] },
  { temperature: 38, channels: [232, 112, 77] },
];

const TEMPERATURE_TEXT_COLORS = [
  { max: 0, light: "#155e99", dark: "#b5d8ff" },
  { max: 10, light: "#087487", dark: "#a5e0ec" },
  { max: 20, light: "#28725e", dark: "#b8e3d1" },
  { max: 28, light: "#915a08", dark: "#ffda92" },
  { max: Infinity, light: "#a13b2c", dark: "#ffb1a3" },
];

let currentCityClockCleanup = null;

function getElement(selector) {
  const element = document.querySelector(selector);
  if (!element) {
    throw new Error(`Не найден элемент интерфейса: ${selector}`);
  }
  return element;
}

export function setIcon(element, iconName) {
  if (!(element instanceof SVGElement)) {
    throw new Error("Не найден значок погоды.");
  }

  let use = element.querySelector("use");
  if (!use) {
    use = document.createElementNS("http://www.w3.org/2000/svg", "use");
    element.append(use);
  }
  use.setAttribute("href", `#${WEATHER_ICON_IDS[iconName]}`);
}

export function setTemperatureTint(element, temperature) {
  if (!Number.isFinite(temperature)) {
    throw new TypeError("Не удалось определить температурный оттенок.");
  }

  const clampedTemperature = Math.min(
    TEMPERATURE_TINT_STOPS[TEMPERATURE_TINT_STOPS.length - 1].temperature,
    Math.max(TEMPERATURE_TINT_STOPS[0].temperature, temperature),
  );
  const upperIndex = TEMPERATURE_TINT_STOPS.findIndex(
    ({ temperature: stopTemperature }) => stopTemperature >= clampedTemperature,
  );
  const lower = TEMPERATURE_TINT_STOPS[Math.max(0, upperIndex - 1)];
  const upper = TEMPERATURE_TINT_STOPS[Math.max(0, upperIndex)];
  const progress = upper.temperature === lower.temperature
    ? 0
    : (clampedTemperature - lower.temperature) / (upper.temperature - lower.temperature);
  const channels = lower.channels.map((channel, index) => (
    Math.round(channel + (upper.channels[index] - channel) * progress)
  ));

  element.style.setProperty("--temperature-tint", channels.join(" "));
}

export function setTemperatureColor(element, temperature, darkSurface = false) {
  if (!Number.isFinite(temperature)) {
    throw new TypeError("Не удалось определить цвет температуры.");
  }

  const color = TEMPERATURE_TEXT_COLORS.find(({ max }) => temperature <= max);
  element.classList.add("temperature-value");
  element.style.setProperty(
    "--temperature-ink",
    darkSurface ? color.dark : color.light,
  );
}

/**
 * @param {HTMLTimeElement} element
 * @param {string} timezone
 * @returns {() => void}
 */
export function startLocalClock(element, timezone) {
  const formatter = new Intl.DateTimeFormat("ru-RU", {
    timeZone: timezone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const update = () => {
    const now = new Date();
    element.dateTime = now.toISOString();
    element.textContent = formatter.format(now);
  };

  update();
  const timer = window.setInterval(update, 60_000);
  return () => window.clearInterval(timer);
}

export function getWeatherPresentation(weatherCode, isDay = true) {
  const presentation = WEATHER_PRESENTATIONS.get(weatherCode)
    ?? { scene: "overcast", label: "Переменная погода", icon: "cloud" };
  const icon = presentation.scene === "clear" && !isDay
    ? "moon"
    : presentation.icon;

  return { ...presentation, icon };
}

export function getDaylightState(
  forecast,
  dayStartTime = DEFAULT_DAY_START_TIME,
) {
  const startMatch = /^(?:([01]\d|2[0-3])):([0-5]\d)$/.exec(dayStartTime);
  if (!startMatch) {
    throw new TypeError("Укажите корректное время начала дня.");
  }
  if (!forecast.timezone || !forecast.today?.sunset) {
    return forecast.current.isDay;
  }

  const sunsetMatch = /T(\d{2}):(\d{2})/.exec(forecast.today.sunset);
  if (!sunsetMatch) {
    return forecast.current.isDay;
  }

  let localTimeParts;
  try {
    localTimeParts = new Intl.DateTimeFormat("en-GB", {
      timeZone: forecast.timezone,
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(new Date());
  } catch (error) {
    if (!(error instanceof RangeError)) {
      throw error;
    }
    console.error("Не удалось применить часовой пояс для расчёта времени суток.", error);
    return forecast.current.isDay;
  }

  const timeParts = Object.fromEntries(
    localTimeParts.map(({ type, value }) => [type, value]),
  );
  const currentMinute = Number(timeParts.hour) * 60 + Number(timeParts.minute);
  const startMinute = Number(startMatch[1]) * 60 + Number(startMatch[2]);
  const sunsetMinute = Number(sunsetMatch[1]) * 60 + Number(sunsetMatch[2]);

  return currentMinute >= startMinute && currentMinute < sunsetMinute;
}

export function renderWeather(
  forecast,
  dayStartTime = DEFAULT_DAY_START_TIME,
) {
  const isDay = getDaylightState(forecast, dayStartTime);
  const currentPresentation = getWeatherPresentation(
    forecast.current.weatherCode,
    isDay,
  );
  setTemperatureTint(document.body, forecast.current.temperature);
  document.body.dataset.weather = currentPresentation.scene;
  document.body.dataset.daylight = isDay ? "day" : "night";

  if (currentCityClockCleanup) {
    currentCityClockCleanup();
    currentCityClockCleanup = null;
  }
  const cityTime = getElement("#current-city-time");
  if (!(cityTime instanceof HTMLTimeElement)) {
    throw new Error("Не найдено поле местного времени.");
  }
  cityTime.removeAttribute("datetime");
  cityTime.textContent = "Недоступно";
  if (forecast.timezone) {
    try {
      currentCityClockCleanup = startLocalClock(cityTime, forecast.timezone);
    } catch (error) {
      if (!(error instanceof RangeError)) {
        throw error;
      }
      console.error("Не удалось определить местное время текущего города.", error);
    }
  }

  getElement("#current-city-name").textContent = forecast.city;
  getElement("#current-condition").textContent = currentPresentation.label;
  const currentTemperature = getElement("#current-temperature");
  currentTemperature.textContent = `${Math.round(forecast.current.temperature)}°`;
  setTemperatureColor(currentTemperature, forecast.current.temperature);
  const apparentTemperature = getElement("#apparent-temperature");
  apparentTemperature.textContent = `${Math.round(forecast.current.apparentTemperature)}°`;
  setTemperatureColor(apparentTemperature, forecast.current.apparentTemperature);
  getElement("#wind-speed").textContent = `${Math.round(forecast.current.windSpeed)} м/с`;
  getElement("#humidity").textContent = `${Math.round(forecast.current.relativeHumidity)}%`;
  setIcon(getElement("#current-weather-icon"), currentPresentation.icon);

  const days = [forecast.today, forecast.tomorrow, forecast.dayAfterTomorrow];
  const cards = document.querySelectorAll(".forecast-day");
  if (cards.length !== days.length) {
    throw new Error("Не удалось отобразить прогноз на три дня.");
  }

  days.forEach((day, index) => {
    const card = cards[index];
    const presentation = getWeatherPresentation(day.weatherCode);
    card.dataset.weather = presentation.scene;
    const temperature = card.querySelector(".forecast-day__temperature");
    const high = temperature?.querySelector(".forecast-day__high");
    const low = temperature?.querySelector(".forecast-day__low");
    const condition = card.querySelector(".forecast-day__condition");
    const icon = card.querySelector(".forecast-day__icon");

    if (
      !(temperature instanceof HTMLElement)
      || !(high instanceof HTMLElement)
      || !(low instanceof HTMLElement)
      || !(condition instanceof HTMLElement)
      || !(icon instanceof SVGElement)
    ) {
      throw new Error("Не удалось отобразить прогноз на три дня.");
    }

    high.textContent = `${Math.round(day.temperatureMax)}° `;
    low.textContent = `/ ${Math.round(day.temperatureMin)}°`;
    const darkSurface = presentation.scene === "thunderstorm";
    setTemperatureColor(high, day.temperatureMax, darkSurface);
    setTemperatureColor(low, day.temperatureMin, darkSurface);
    condition.textContent = presentation.label;
    setTemperatureTint(card, (day.temperatureMax + day.temperatureMin) / 2);
    setIcon(icon, presentation.icon);
  });
}

export function showLoadingState() {
  getElement("#loading-state").hidden = false;
  getElement("#error-state").hidden = true;
}

export function showErrorState(message) {
  getElement("#loading-state").hidden = true;
  getElement("#error-message").textContent = message;
  getElement("#error-state").hidden = false;
}

export function hideStates() {
  getElement("#loading-state").hidden = true;
  getElement("#error-state").hidden = true;
}
