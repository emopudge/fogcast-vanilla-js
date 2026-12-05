import { getCurrentPosition } from "./geolocation.js";
import { getForecastByCoords } from "./weatherApi.js";
import { fogCanvas } from "./fogCanvas.js";
import {
  hideStates,
  renderWeather,
  showErrorState,
  showLoadingState,
} from "./weatherUi.js";

const refreshButton = document.querySelector("#refresh-button");
const retryButton = document.querySelector("#retry-button");
const wipeHint = document.querySelector("#wipe-hint");

if (!(refreshButton instanceof HTMLButtonElement)) {
  throw new Error("Не найдена кнопка обновления прогноза.");
}
if (!(retryButton instanceof HTMLButtonElement)) {
  throw new Error("Не найдена кнопка повторной загрузки.");
}
if (!(wipeHint instanceof HTMLElement)) {
  throw new Error("Не найдена подсказка о запотевшем стекле.");
}

let isLoading = false;

async function loadWeather({ refog = false } = {}) {
  if (isLoading) {
    return;
  }

  isLoading = true;
  refreshButton.disabled = true;
  wipeHint.hidden = true;
  showLoadingState();

  try {
    if (refog) {
      await fogCanvas.refog();
    }

    const { latitude, longitude } = await getCurrentPosition();
    const forecast = await getForecastByCoords(latitude, longitude);
    renderWeather(forecast);
    hideStates();
    fogCanvas.showWipeHint();
  } catch (error) {
    console.error("Не удалось обновить погоду.", error);
    const message = error instanceof Error
      ? error.message
      : "Не удалось обновить погоду. Попробуйте ещё раз.";
    showErrorState(message);
  } finally {
    isLoading = false;
    refreshButton.disabled = false;
  }
}

refreshButton.addEventListener("click", () => loadWeather({ refog: true }));
retryButton.addEventListener("click", () => loadWeather());
loadWeather();
