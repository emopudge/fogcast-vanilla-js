import { getWeatherPresentation } from "./weatherUi.js";
import { loadAddedCities, saveAddedCities } from "./storage.js";
import { getForecastByCoords, searchCity } from "./weatherApi.js";

const AUTOCOMPLETE_DELAY_MS = 300;
const MAX_ADDITIONAL_CITIES = 5;

export class CityManager {
  constructor({ search = searchCity } = {}) {
    const form = document.querySelector("#city-form");
    const input = document.querySelector("#city-input");
    const listbox = document.querySelector("#city-suggestions");
    const error = document.querySelector("#city-error");
    const container = document.querySelector("#city-stickers");
    const title = document.querySelector("#add-city-title");
    const hint = document.querySelector("#city-form-hint");
    const submitButton = form?.querySelector('button[type="submit"]');

    if (
      !(form instanceof HTMLFormElement)
      || !(input instanceof HTMLInputElement)
      || !(listbox instanceof HTMLUListElement)
      || !(error instanceof HTMLElement)
      || !(container instanceof HTMLElement)
      || !(title instanceof HTMLElement)
      || !(hint instanceof HTMLElement)
      || !(submitButton instanceof HTMLButtonElement)
    ) {
      throw new Error("Не найдены элементы формы дополнительных городов.");
    }

    this.form = form;
    this.input = input;
    this.listbox = listbox;
    this.error = error;
    this.container = container;
    this.title = title;
    this.hint = hint;
    this.submitButton = submitButton;
    this.search = search;
    this.cities = [];
    this.forecasts = new Map();
    this.suggestions = [];
    this.selectedCity = null;
    this.activeIndex = -1;
    this.searchTimer = null;
    this.searchSequence = 0;
    this.isManualLocationMode = false;
    this.onCurrentLocationSelect = null;
    this.isInitialized = false;

    this.handleInput = this.handleInput.bind(this);
    this.handleKeyDown = this.handleKeyDown.bind(this);
    this.handleSubmit = this.handleSubmit.bind(this);
    this.handleSuggestionPointerDown = this.handleSuggestionPointerDown.bind(this);
    this.handleRemoveClick = this.handleRemoveClick.bind(this);
    this.handleOutsidePointerDown = this.handleOutsidePointerDown.bind(this);
  }

  init() {
    if (this.isInitialized) {
      return;
    }

    this.input.addEventListener("input", this.handleInput);
    this.input.addEventListener("keydown", this.handleKeyDown);
    this.form.addEventListener("submit", this.handleSubmit);
    this.listbox.addEventListener("pointerdown", this.handleSuggestionPointerDown);
    this.container.addEventListener("click", this.handleRemoveClick);
    document.addEventListener("pointerdown", this.handleOutsidePointerDown, true);

    try {
      this.cities = loadAddedCities();
      this.cities.forEach((city) => {
        this.forecasts.set(city.id, { status: "loading" });
      });
    } catch (error) {
      console.error("Не удалось восстановить сохранённые города.", error);
      this.setError("Не удалось восстановить список городов из браузера.");
    }

    this.renderCities();
    this.updateCityLimit();
    this.isInitialized = true;
  }

  destroy() {
    if (!this.isInitialized) {
      return;
    }

    this.input.removeEventListener("input", this.handleInput);
    this.input.removeEventListener("keydown", this.handleKeyDown);
    this.form.removeEventListener("submit", this.handleSubmit);
    this.listbox.removeEventListener("pointerdown", this.handleSuggestionPointerDown);
    this.container.removeEventListener("click", this.handleRemoveClick);
    document.removeEventListener("pointerdown", this.handleOutsidePointerDown, true);

    clearTimeout(this.searchTimer);
    this.searchSequence += 1;
    this.isInitialized = false;
  }

  /**
   * @returns {Array<object>}
   */
  getCities() {
    return this.cities.map((city) => ({ ...city }));
  }

  /**
   * @param {boolean} enabled
   */
  setManualLocationMode(enabled) {
    const wasEnabled = this.isManualLocationMode;
    this.isManualLocationMode = enabled;
    this.title.textContent = enabled
      ? "Указать город для погоды"
      : "Заглянуть в другое окно";
    this.hint.textContent = enabled
      ? "Выберите город из списка — геолокация не нужна."
      : "Можно добавить до пяти городов";
    this.submitButton.textContent = enabled ? "Показать погоду" : "Добавить город";
    this.input.placeholder = enabled ? "Ваш город" : "Например, Казань";

    if (wasEnabled && !enabled) {
      this.input.value = "";
      this.selectedCity = null;
      this.clearError();
      this.hideSuggestions();
    }

    this.updateCityLimit();
  }

  async refreshCities() {
    const cities = this.getCities();
    cities.forEach((city) => {
      this.forecasts.set(city.id, { status: "loading" });
    });
    this.renderCities();
    await Promise.all(cities.map((city) => this.refreshCity(city)));
  }

  /**
   * @param {{
   *   id: number,
   *   name: string,
   *   country: string,
   *   admin1: string,
   *   latitude: number,
   *   longitude: number
   * }} city
   */
  async refreshCity(city) {
    try {
      const forecast = await getForecastByCoords(
        city.latitude,
        city.longitude,
        city,
      );
      if (this.cities.some(({ id }) => id === city.id)) {
        this.forecasts.set(city.id, { status: "success", forecast });
      }
    } catch (error) {
      if (this.cities.some(({ id }) => id === city.id)) {
        const message = error instanceof Error
          ? error.message
          : "Не удалось обновить погоду.";
        this.forecasts.set(city.id, { status: "error", message });
      }
    }

    this.renderCities();
  }

  handleInput() {
    this.selectedCity = null;
    this.clearError();
    this.cancelPendingSearch();
    this.hideSuggestions();

    const query = this.input.value.trim();
    if (query.length < 2) {
      return;
    }

    this.input.setAttribute("aria-busy", "true");
    const sequence = this.searchSequence;
    this.searchTimer = setTimeout(() => {
      this.searchTimer = null;
      this.loadSuggestions(query, sequence);
    }, AUTOCOMPLETE_DELAY_MS);
  }

  cancelPendingSearch() {
    this.searchSequence += 1;
    clearTimeout(this.searchTimer);
    this.searchTimer = null;
    this.input.removeAttribute("aria-busy");
  }

  /**
   * @param {string} query
   * @param {number} sequence
   */
  async loadSuggestions(query, sequence) {
    try {
      const cities = await this.search(query);
      if (sequence !== this.searchSequence || query !== this.input.value.trim()) {
        return;
      }

      this.suggestions = cities;
      this.renderSuggestions();
    } catch {
      if (sequence !== this.searchSequence) {
        return;
      }

      this.hideSuggestions();
      this.setError("Не удалось загрузить список городов. Проверьте соединение и попробуйте ещё раз.");
    } finally {
      if (sequence === this.searchSequence) {
        this.input.removeAttribute("aria-busy");
      }
    }
  }

  renderSuggestions() {
    this.listbox.replaceChildren();
    this.activeIndex = -1;
    this.input.removeAttribute("aria-activedescendant");

    if (this.suggestions.length === 0) {
      const emptyOption = document.createElement("li");
      emptyOption.setAttribute("role", "option");
      emptyOption.setAttribute("aria-disabled", "true");
      emptyOption.textContent = "Город не найден";
      this.listbox.append(emptyOption);
      this.setSuggestionsVisible(true);
      return;
    }

    this.suggestions.forEach((city, index) => {
      const option = document.createElement("li");
      option.id = `${this.input.id}-option-${index}`;
      option.dataset.cityIndex = String(index);
      option.setAttribute("role", "option");
      option.setAttribute("aria-selected", "false");

      const details = [city.admin1, city.country].filter(Boolean).join(", ");
      option.textContent = details ? `${city.name} — ${details}` : city.name;
      this.listbox.append(option);
    });

    this.setSuggestionsVisible(true);
  }

  /**
   * @param {boolean} visible
   */
  setSuggestionsVisible(visible) {
    this.listbox.hidden = !visible;
    this.input.setAttribute("aria-expanded", String(visible));
  }

  hideSuggestions() {
    this.setSuggestionsVisible(false);
    this.suggestions = [];
    this.activeIndex = -1;
    this.input.removeAttribute("aria-activedescendant");
  }

  /**
   * @param {KeyboardEvent} event
   */
  handleKeyDown(event) {
    if (event.key === "Escape") {
      this.cancelPendingSearch();
      this.hideSuggestions();
      return;
    }
    if (this.suggestions.length === 0) {
      return;
    }

    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const direction = event.key === "ArrowDown" ? 1 : -1;
      const lastIndex = this.suggestions.length - 1;
      this.activeIndex = this.activeIndex + direction;
      if (this.activeIndex > lastIndex) {
        this.activeIndex = 0;
      } else if (this.activeIndex < 0) {
        this.activeIndex = lastIndex;
      }
      this.updateActiveOption();
      return;
    }

    if (event.key === "Enter" && this.activeIndex >= 0) {
      event.preventDefault();
      this.selectCity(this.activeIndex);
    }
  }

  updateActiveOption() {
    const options = this.listbox.querySelectorAll('[role="option"][data-city-index]');
    options.forEach((option, index) => {
      const isActive = index === this.activeIndex;
      option.setAttribute("aria-selected", String(isActive));
      if (isActive) {
        this.input.setAttribute("aria-activedescendant", option.id);
      }
    });
  }

  /**
   * @param {PointerEvent} event
   */
  handleSuggestionPointerDown(event) {
    if (!(event.target instanceof Element)) {
      return;
    }

    const option = event.target.closest("[data-city-index]");
    if (!option || !this.listbox.contains(option)) {
      return;
    }

    event.preventDefault();
    this.selectCity(Number(option.dataset.cityIndex));
  }

  /**
   * @param {number} index
   */
  selectCity(index) {
    const city = this.suggestions[index];
    if (!city) {
      return;
    }

    this.cancelPendingSearch();
    this.selectedCity = city;
    this.input.value = city.name;
    this.clearError();
    this.hideSuggestions();
  }

  /**
   * @param {SubmitEvent} event
   */
  handleSubmit(event) {
    event.preventDefault();
    this.cancelPendingSearch();
    const query = this.input.value.trim();

    if (
      !this.selectedCity
      || this.selectedCity.name !== query
    ) {
      this.hideSuggestions();
      this.setError("Выберите город из предложенного списка.");
      return;
    }

    const city = this.selectedCity;
    if (this.isManualLocationMode) {
      if (typeof this.onCurrentLocationSelect !== "function") {
        this.setError("Не удалось выбрать основной город. Попробуйте ещё раз.");
        return;
      }

      this.clearError();
      this.hideSuggestions();
      this.onCurrentLocationSelect(city);
      return;
    }

    if (this.cities.length >= MAX_ADDITIONAL_CITIES) {
      this.hideSuggestions();
      this.setError("Можно добавить не более пяти городов.");
      return;
    }
    if (this.cities.some(({ id }) => id === city.id)) {
      this.hideSuggestions();
      this.setError("Этот город уже добавлен.");
      return;
    }

    this.cities.push(city);
    this.forecasts.set(city.id, { status: "loading" });
    this.clearError();
    this.persistCities();
    this.input.value = "";
    this.selectedCity = null;
    this.suggestions = [];
    this.hideSuggestions();
    this.renderCities();
    this.updateCityLimit();
    void this.refreshCity(city);
  }

  /**
   * @param {MouseEvent} event
   */
  handleRemoveClick(event) {
    if (!(event.target instanceof Element)) {
      return;
    }

    const button = event.target.closest("[data-remove-city]");
    if (!button || !this.container.contains(button)) {
      return;
    }

    const cityId = Number(button.dataset.removeCity);
    this.cities = this.cities.filter(({ id }) => id !== cityId);
    this.forecasts.delete(cityId);
    this.persistCities();
    this.renderCities();
    this.updateCityLimit();
  }

  persistCities() {
    try {
      saveAddedCities(this.cities);
    } catch (error) {
      console.error("Не удалось сохранить список городов.", error);
      this.setError("Не удалось сохранить города в этом браузере.");
    }
  }

  /**
   * @param {PointerEvent} event
   */
  handleOutsidePointerDown(event) {
    if (event.target instanceof Node && !this.form.contains(event.target)) {
      this.cancelPendingSearch();
      this.hideSuggestions();
    }
  }

  renderCities() {
    this.container.replaceChildren();
    if (this.cities.length === 0) {
      const emptyState = document.createElement("p");
      emptyState.className = "empty-state";
      emptyState.textContent = "Пока здесь тихо — добавьте ещё один город.";
      this.container.append(emptyState);
      return;
    }

    this.cities.forEach((city) => {
      const sticker = document.createElement("article");
      sticker.className = "city-sticker";

      const header = document.createElement("header");
      header.className = "city-sticker__header";

      const details = document.createElement("div");
      const name = document.createElement("h3");
      name.className = "city-sticker__city";
      name.textContent = city.name;

      const location = document.createElement("p");
      location.className = "city-sticker__location";
      location.textContent = [city.admin1, city.country].filter(Boolean).join(", ");

      const weather = document.createElement("p");
      weather.className = "city-sticker__weather";
      let outlook = null;
      const cityForecast = this.forecasts.get(city.id);
      if (cityForecast?.status === "loading") {
        weather.textContent = "Загружаем прогноз…";
      } else if (cityForecast?.status === "error") {
        weather.textContent = cityForecast.message;
        weather.classList.add("city-sticker__weather--error");
      } else if (cityForecast?.status === "success") {
        const forecast = cityForecast.forecast;
        const presentation = getWeatherPresentation(
          forecast.current.weatherCode,
          forecast.current.isDay,
        );
        weather.textContent = `${presentation.label} · ${Math.round(forecast.current.temperature)}°`;

        outlook = document.createElement("p");
        outlook.className = "city-sticker__outlook";
        outlook.textContent = [
          ["Сегодня", forecast.today],
          ["Завтра", forecast.tomorrow],
          ["Послезавтра", forecast.dayAfterTomorrow],
        ].map(([label, day]) => (
          `${label}: ${Math.round(day.temperatureMax)}° / ${Math.round(day.temperatureMin)}°`
        )).join(" · ");
      } else {
        weather.textContent = "Прогноз пока недоступен.";
      }

      const removeButton = document.createElement("button");
      removeButton.className = "city-sticker__remove";
      removeButton.type = "button";
      removeButton.dataset.removeCity = String(city.id);
      removeButton.setAttribute("aria-label", `Удалить город ${city.name}`);
      removeButton.textContent = "×";

      details.append(name, location, weather);
      if (outlook) {
        details.append(outlook);
      }
      header.append(details, removeButton);
      sticker.append(header);
      this.container.append(sticker);
    });
  }

  updateCityLimit() {
    this.submitButton.disabled = (
      !this.isManualLocationMode
      && this.cities.length >= MAX_ADDITIONAL_CITIES
    );
  }

  /**
   * @param {string} message
   */
  setError(message) {
    this.error.textContent = message;
  }

  clearError() {
    this.error.textContent = "";
  }
}

export const cityManager = new CityManager();
cityManager.init();
