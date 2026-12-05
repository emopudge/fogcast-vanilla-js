import { cityManager } from "./cityManager.js";
import { GeolocationError, getCurrentPosition } from "./geolocation.js";
import { getCityNameByCoords, getForecastByCoords } from "./weatherApi.js";
import { fogCanvas } from "./fogCanvas.js";
import { loadCurrentLocation, saveCurrentLocation } from "./storage.js";
import {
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

let isLoading = false;
let loadSequence = 0;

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
    if (sequence !== loadSequence) {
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
      if (sequence !== loadSequence) {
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

    if (sequence !== loadSequence) {
      return;
    }

    renderWeather(forecast);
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
    if (sequence !== loadSequence) {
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
    if (sequence === loadSequence) {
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
loadWeather();
void cityManager.refreshCities();
