import { cityManager } from "./cityManager.js";
import { GeolocationError, getCurrentPosition } from "./geolocation.js";
import { getCityNameByCoords, getForecastByCoords } from "./weatherApi.js";
import { fogCanvas } from "./fogCanvas.js";
import {
  DEFAULT_DAY_START_TIME,
  loadCurrentLocation,
  loadDayStartTime,
  saveCurrentLocation,
  saveDayStartTime,
} from "./storage.js";
import {
  getDaylightState,
  hideStates,
  renderWeather,
  showErrorState,
  showLoadingState,
} from "./weatherUi.js";

const refreshButton = document.querySelector("#refresh-button");
const retryButton = document.querySelector("#retry-button");
const wipeHint = document.querySelector("#wipe-hint");
const changeLocationButton = document.querySelector("#change-location-button");
const detectLocationButton = document.querySelector("#detect-location-button");
const dayStartInput = document.querySelector("#day-start-time");
const dayStartStatus = document.querySelector("#day-start-status");

if (!(refreshButton instanceof HTMLButtonElement)) {
  throw new Error("Не найдена кнопка обновления прогноза.");
}
if (!(retryButton instanceof HTMLButtonElement)) {
  throw new Error("Не найдена кнопка повторной загрузки.");
}
if (!(wipeHint instanceof HTMLElement)) {
  throw new Error("Не найдена подсказка о запотевшем стекле.");
}
if (!(changeLocationButton instanceof HTMLButtonElement)) {
  throw new Error("Не найдена кнопка смены города.");
}
if (!(detectLocationButton instanceof HTMLButtonElement)) {
  throw new Error("Не найдена кнопка повторного определения местоположения.");
}
if (!(dayStartInput instanceof HTMLInputElement) || !(dayStartStatus instanceof HTMLElement)) {
  throw new Error("Не найдена настройка времени начала дня.");
}

let isLoading = false;
let loadSequence = 0;
let currentForecast = null;
let currentDaylight = null;
let dayStartTime = DEFAULT_DAY_START_TIME;

function isCurrentSequence(sequence) {
  return sequence === loadSequence;
}

try {
  dayStartTime = loadDayStartTime();
} catch (error) {
  console.error("Не удалось загрузить время начала дня.", error);
  dayStartStatus.textContent = "Не удалось загрузить сохранённое время. Используется 04:00.";
}
dayStartInput.value = dayStartTime;
cityManager.setDayStartTime(dayStartTime);

async function loadWeather({
  refog = false,
  city = null,
  forceCurrentLocation = false,
} = {}) {
  if (isLoading && !city) {
    return;
  }

  const sequence = ++loadSequence;
  isLoading = true;
  refreshButton.disabled = true;
  changeLocationButton.disabled = true;
  detectLocationButton.disabled = true;
  wipeHint.hidden = true;
  showLoadingState();

  try {
    if (refog) {
      await fogCanvas.refog();
    }
    if (!isCurrentSequence(sequence)) {
      return;
    }

    const storedLocation = city || forceCurrentLocation
      ? null
      : loadCurrentLocation();
    const selectedCity = city
      ?? (storedLocation?.type === "city" ? storedLocation.city : null);
    let forecast;
    let hasReverseGeocodedCityName = false;

    if (selectedCity) {
      if (city) {
        saveCurrentLocation({ type: "city", city });
      }
      forecast = await getForecastByCoords(
        selectedCity.latitude,
        selectedCity.longitude,
        selectedCity,
      );
    } else {
      const { latitude, longitude } = await getCurrentPosition();
      if (!isCurrentSequence(sequence)) {
        return;
      }

      saveCurrentLocation({ type: "geolocation" });
      const [weatherForecast, cityLocation] = await Promise.all([
        getForecastByCoords(latitude, longitude),
        getCityNameByCoords(latitude, longitude).catch((error) => {
          console.warn("Не удалось определить название города.", error);
          return null;
        }),
      ]);
      forecast = weatherForecast;
      if (cityLocation) {
        forecast.city = cityLocation.name;
        hasReverseGeocodedCityName = true;
      }
    }

    if (!isCurrentSequence(sequence)) {
      return;
    }

    currentForecast = forecast;
    renderWeather(forecast, dayStartTime);
    currentDaylight = getDaylightState(forecast, dayStartTime);
    const updatedLabel = document.querySelector("#weather-updated");
    if (updatedLabel) {
      updatedLabel.textContent = selectedCity
        ? "Прогноз для выбранного города"
        : hasReverseGeocodedCityName
          ? "Погода по вашему местоположению · название от BigDataCloud"
          : "Погода по вашему местоположению";
    }
    cityManager.setManualLocationMode(false);
    hideStates();
    fogCanvas.showWipeHint();
  } catch (error) {
    if (!isCurrentSequence(sequence)) {
      return;
    }

    console.error("Не удалось обновить погоду.", error);
    if (error instanceof GeolocationError) {
      cityManager.setManualLocationMode(true);
    }
    const message = error instanceof Error
      ? error.message
      : "Не удалось обновить погоду. Попробуйте ещё раз.";
    showErrorState(message);
  } finally {
    if (isCurrentSequence(sequence)) {
      isLoading = false;
      refreshButton.disabled = false;
      changeLocationButton.disabled = false;
      detectLocationButton.disabled = false;
    }
  }
}

cityManager.onCurrentLocationSelect = (city) => {
  void loadWeather({ city });
};

refreshButton.addEventListener("click", () => {
  void cityManager.refreshCities();
  void loadWeather({ refog: true });
});
changeLocationButton.addEventListener("click", () => {
  cityManager.setManualLocationMode(true);
  cityManager.form.scrollIntoView({ behavior: "smooth", block: "center" });
  cityManager.input.focus({ preventScroll: true });
});
detectLocationButton.addEventListener("click", () => {
  void loadWeather({ forceCurrentLocation: true });
});
retryButton.addEventListener("click", () => loadWeather());
dayStartInput.addEventListener("change", () => {
  const nextDayStartTime = dayStartInput.value;
  try {
    saveDayStartTime(nextDayStartTime);
  } catch (error) {
    console.error("Не удалось сохранить время начала дня.", error);
    dayStartStatus.textContent = "Не удалось сохранить время начала дня.";
    dayStartInput.value = dayStartTime;
    return;
  }

  dayStartTime = nextDayStartTime;
  dayStartStatus.textContent = "";
  cityManager.setDayStartTime(dayStartTime);
  if (currentForecast) {
    renderWeather(currentForecast, dayStartTime);
    currentDaylight = getDaylightState(currentForecast, dayStartTime);
  }
});
window.setInterval(() => {
  if (currentForecast) {
    const daylight = getDaylightState(currentForecast, dayStartTime);
    if (daylight !== currentDaylight) {
      renderWeather(currentForecast, dayStartTime);
      currentDaylight = daylight;
    }
  }
  cityManager.updateDaylight();
}, 60_000);
loadWeather();
void cityManager.refreshCities();
