import {
  getDaylightState,
  getWeatherPresentation,
  setTemperatureColor,
  setTemperatureTint,
  startLocalClock,
} from "./weatherUi.js";
import {
  DEFAULT_DAY_START_TIME,
  loadAddedCities,
  saveAddedCities,
} from "./storage.js";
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
    const detailDialog = document.querySelector("#city-detail-dialog");
    const detailTitle = document.querySelector("#city-detail-title");
    const detailLocation = document.querySelector("#city-detail-location");
    const detailTime = document.querySelector("#city-detail-time");
    const detailContent = document.querySelector("#city-detail-content");
    const detailCloseButton = document.querySelector("#city-detail-close");
    const submitButton = form?.querySelector('button[type="submit"]');

    if (
      !(form instanceof HTMLFormElement)
      || !(input instanceof HTMLInputElement)
      || !(listbox instanceof HTMLUListElement)
      || !(error instanceof HTMLElement)
      || !(container instanceof HTMLElement)
      || !(title instanceof HTMLElement)
      || !(hint instanceof HTMLElement)
      || !(detailDialog instanceof HTMLDialogElement)
      || !(detailTitle instanceof HTMLElement)
      || !(detailLocation instanceof HTMLElement)
      || !(detailTime instanceof HTMLTimeElement)
      || !(detailContent instanceof HTMLElement)
      || !(detailCloseButton instanceof HTMLButtonElement)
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
    this.detailDialog = detailDialog;
    this.detailTitle = detailTitle;
    this.detailLocation = detailLocation;
    this.detailTime = detailTime;
    this.detailContent = detailContent;
    this.detailCloseButton = detailCloseButton;
    this.submitButton = submitButton;
    this.search = search;
    this.cities = [];
    this.forecasts = new Map();
    this.suggestions = [];
    this.selectedCity = null;
    this.activeIndex = -1;
    this.searchTimer = null;
    this.searchSequence = 0;
    this.cityClockCleanup = null;
    this.stickerClockCleanups = new Map();
    this.activeDetailCityId = null;
    this.dayStartTime = DEFAULT_DAY_START_TIME;
    this.isManualLocationMode = false;
    this.onCurrentLocationSelect = null;
    this.isInitialized = false;

    this.handleInput = this.handleInput.bind(this);
    this.handleKeyDown = this.handleKeyDown.bind(this);
    this.handleSubmit = this.handleSubmit.bind(this);
    this.handleSuggestionPointerDown = this.handleSuggestionPointerDown.bind(this);
    this.handleStickerClick = this.handleStickerClick.bind(this);
    this.handleOutsidePointerDown = this.handleOutsidePointerDown.bind(this);
    this.handleDetailBackdropClick = this.handleDetailBackdropClick.bind(this);
    this.handleDetailKeyDown = this.handleDetailKeyDown.bind(this);
    this.handleDetailClose = this.handleDetailClose.bind(this);
    this.handleDetailCloseButton = this.handleDetailCloseButton.bind(this);
  }

  init() {
    if (this.isInitialized) {
      return;
    }

    this.input.addEventListener("input", this.handleInput);
    this.input.addEventListener("keydown", this.handleKeyDown);
    this.form.addEventListener("submit", this.handleSubmit);
    this.listbox.addEventListener("pointerdown", this.handleSuggestionPointerDown);
    this.container.addEventListener("click", this.handleStickerClick);
    document.addEventListener("pointerdown", this.handleOutsidePointerDown, true);
    this.detailDialog.addEventListener("click", this.handleDetailBackdropClick);
    this.detailDialog.addEventListener("keydown", this.handleDetailKeyDown);
    this.detailDialog.addEventListener("close", this.handleDetailClose);
    this.detailCloseButton.addEventListener("click", this.handleDetailCloseButton);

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
    this.container.removeEventListener("click", this.handleStickerClick);
    document.removeEventListener("pointerdown", this.handleOutsidePointerDown, true);
    this.detailDialog.removeEventListener("click", this.handleDetailBackdropClick);
    this.detailDialog.removeEventListener("keydown", this.handleDetailKeyDown);
    this.detailDialog.removeEventListener("close", this.handleDetailClose);
    this.detailCloseButton.removeEventListener("click", this.handleDetailCloseButton);

    clearTimeout(this.searchTimer);
    this.clearCityClock();
    this.clearStickerClocks();
    this.searchSequence += 1;
    this.isInitialized = false;
  }

  setDayStartTime(dayStartTime) {
    this.dayStartTime = dayStartTime;
    this.renderCities();
  }

  updateDaylight() {
    let updateDetails = false;
    this.cities.forEach((city) => {
      const cityForecast = this.forecasts.get(city.id);
      if (cityForecast?.status !== "success") {
        return;
      }

      const forecast = cityForecast.forecast;
      const isDay = getDaylightState(forecast, this.dayStartTime);
      const daylight = isDay ? "day" : "night";
      const presentation = getWeatherPresentation(
        forecast.current.weatherCode,
        isDay,
      );
      const sticker = this.container.querySelector(
        `.city-sticker[data-city-id="${city.id}"]`,
      );
      if (sticker) {
        sticker.dataset.weather = presentation.scene;
        sticker.dataset.daylight = daylight;
      }

      if (
        this.activeDetailCityId === city.id
        && this.detailDialog.open
        && this.detailDialog.dataset.daylight !== daylight
      ) {
        updateDetails = true;
      }
    });

    if (updateDetails) {
      this.renderCityDetails();
    }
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
  handleStickerClick(event) {
    if (!(event.target instanceof Element)) {
      return;
    }

    const removeButton = event.target.closest("[data-remove-city]");
    if (removeButton && this.container.contains(removeButton)) {
      const cityId = Number(removeButton.dataset.removeCity);
      this.cities = this.cities.filter(({ id }) => id !== cityId);
      this.forecasts.delete(cityId);
      this.persistCities();
      this.renderCities();
      this.updateCityLimit();
      return;
    }

    const currentButton = event.target.closest("[data-current-city]");
    if (currentButton && this.container.contains(currentButton)) {
      const cityId = Number(currentButton.dataset.currentCity);
      const city = this.cities.find(({ id }) => id === cityId);
      if (!city) {
        return;
      }
      if (typeof this.onCurrentLocationSelect !== "function") {
        this.setError("Не удалось выбрать основной город. Попробуйте ещё раз.");
        return;
      }

      this.clearError();
      this.onCurrentLocationSelect(city);
      return;
    }

    const openButton = event.target.closest("[data-open-city]");
    if (openButton && this.container.contains(openButton)) {
      this.openCityDetails(Number(openButton.dataset.openCity));
    }
  }

  /**
   * @param {number} cityId
   */
  openCityDetails(cityId) {
    const city = this.cities.find(({ id }) => id === cityId);
    if (!city) {
      return;
    }

    this.activeDetailCityId = cityId;
    this.renderCityDetails();
    if (!this.detailDialog.open) {
      this.detailDialog.showModal();
    }
  }

  handleDetailBackdropClick(event) {
    if (
      event.target === this.detailDialog
      || event.target === this.detailDialog.firstElementChild
    ) {
      this.detailDialog.close();
    }
  }

  handleDetailKeyDown(event) {
    if (event.key === "Escape") {
      event.preventDefault();
      this.detailDialog.close();
    }
  }

  handleDetailCloseButton() {
    this.detailDialog.close();
  }

  handleDetailClose() {
    this.clearCityClock();
    const cityId = this.activeDetailCityId;
    this.activeDetailCityId = null;
    if (cityId === null) {
      return;
    }

    const trigger = [...this.container.querySelectorAll("[data-open-city]")]
      .find((button) => Number(button.dataset.openCity) === cityId);
    trigger?.focus();
  }

  createWeatherIcon(iconName) {
    const icon = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    icon.classList.add("weather-icon", "city-detail__icon");
    icon.setAttribute("aria-hidden", "true");

    const use = document.createElementNS("http://www.w3.org/2000/svg", "use");
    use.setAttribute("href", `#icon-${iconName}`);
    icon.append(use);
    return icon;
  }

  updateCityClock(timezone) {
    this.clearCityClock();
    try {
      this.cityClockCleanup = startLocalClock(this.detailTime, timezone);
    } catch (error) {
      if (!(error instanceof RangeError)) {
        throw error;
      }
      console.error("Не удалось определить местное время города.", error);
      this.detailTime.removeAttribute("datetime");
      this.detailTime.textContent = "Недоступно";
    }
  }

  clearCityClock() {
    this.cityClockCleanup?.();
    this.cityClockCleanup = null;
  }

  clearStickerClocks() {
    this.stickerClockCleanups.forEach((cleanup) => cleanup());
    this.stickerClockCleanups.clear();
  }

  renderCityDetails() {
    const city = this.cities.find(({ id }) => id === this.activeDetailCityId);
    if (!city) {
      return;
    }

    this.detailTitle.textContent = city.name;
    this.detailLocation.textContent = [city.admin1, city.country]
      .filter(Boolean)
      .join(", ");
    this.detailContent.replaceChildren();
    this.clearCityClock();
    this.detailTime.removeAttribute("datetime");
    this.detailTime.textContent = "—";
    delete this.detailDialog.dataset.weather;
    delete this.detailDialog.dataset.daylight;
    this.detailDialog.style.removeProperty("--temperature-tint");

    const cityForecast = this.forecasts.get(city.id);
    if (cityForecast?.status === "loading") {
      const loading = document.createElement("p");
      loading.setAttribute("role", "status");
      loading.textContent = "Загружаем прогноз…";
      this.detailContent.append(loading);
      return;
    }
    if (cityForecast?.status === "error") {
      this.detailTime.textContent = "Недоступно";
      const error = document.createElement("p");
      error.setAttribute("role", "alert");
      error.textContent = cityForecast.message;
      this.detailContent.append(error);
      return;
    }
    if (cityForecast?.status !== "success") {
      return;
    }

    const forecast = cityForecast.forecast;
    const isDay = getDaylightState(forecast, this.dayStartTime);
    setTemperatureTint(this.detailDialog, forecast.current.temperature);
    const currentPresentation = getWeatherPresentation(
      forecast.current.weatherCode,
      isDay,
    );
    this.detailDialog.dataset.weather = currentPresentation.scene;
    this.detailDialog.dataset.daylight = isDay ? "day" : "night";
    if (forecast.timezone) {
      this.updateCityClock(forecast.timezone);
    } else {
      this.detailTime.textContent = "Недоступно";
    }
    const current = document.createElement("section");
    current.className = "city-detail__current";
    current.setAttribute("aria-label", "Текущая погода");

    const currentSummary = document.createElement("div");
    currentSummary.className = "city-detail__summary";
    const condition = document.createElement("p");
    condition.className = "city-detail__condition";
    condition.textContent = currentPresentation.label;
    const temperature = document.createElement("p");
    temperature.className = "city-detail__temperature temperature-value";
    temperature.textContent = `${Math.round(forecast.current.temperature)}°`;
    const darkSurface = !isDay || currentPresentation.scene === "thunderstorm";
    setTemperatureColor(temperature, forecast.current.temperature, darkSurface);
    currentSummary.append(condition, temperature);
    current.append(this.createWeatherIcon(currentPresentation.icon), currentSummary);
    this.detailContent.append(current);

    const metrics = document.createElement("dl");
    metrics.className = "city-detail__metrics";
    [
      [
        "Ощущается",
        `${Math.round(forecast.current.apparentTemperature)}°`,
        forecast.current.apparentTemperature,
      ],
      ["Ветер", `${Math.round(forecast.current.windSpeed)} м/с`, null],
      ["Влажность", `${Math.round(forecast.current.relativeHumidity)}%`, null],
    ].forEach(([label, value, temperatureValue]) => {
      const metric = document.createElement("div");
      const term = document.createElement("dt");
      term.textContent = label;
      const definition = document.createElement("dd");
      definition.textContent = value;
      if (Number.isFinite(temperatureValue)) {
        setTemperatureColor(definition, temperatureValue, darkSurface);
      }
      metric.append(term, definition);
      metrics.append(metric);
    });
    this.detailContent.append(metrics);

    const outlook = document.createElement("section");
    outlook.className = "city-detail__forecast";
    outlook.setAttribute("aria-label", "Прогноз на три дня");
    [
      ["Сегодня", forecast.today],
      ["Завтра", forecast.tomorrow],
      ["Послезавтра", forecast.dayAfterTomorrow],
    ].forEach(([label, day]) => {
      const presentation = getWeatherPresentation(day.weatherCode);
      const card = document.createElement("article");
      card.className = "city-detail__day";
      card.dataset.weather = presentation.scene;
      const heading = document.createElement("h3");
      heading.textContent = label;
      const dayCondition = document.createElement("p");
      dayCondition.textContent = presentation.label;
      const temperatures = document.createElement("p");
      temperatures.className = "city-detail__day-temperatures";
      const high = document.createElement("span");
      high.textContent = `${Math.round(day.temperatureMax)}°`;
      const low = document.createElement("span");
      low.textContent = `${Math.round(day.temperatureMin)}°`;
      temperatures.append(high, " / ", low);
      const darkSurface = presentation.scene === "thunderstorm";
      setTemperatureColor(high, day.temperatureMax, darkSurface);
      setTemperatureColor(low, day.temperatureMin, darkSurface);
      setTemperatureTint(card, (day.temperatureMax + day.temperatureMin) / 2);
      card.append(
        heading,
        this.createWeatherIcon(presentation.icon),
        dayCondition,
        temperatures,
      );
      outlook.append(card);
    });
    this.detailContent.append(outlook);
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
    this.clearStickerClocks();
    this.container.replaceChildren();
    if (this.cities.length === 0) {
      const emptyState = document.createElement("p");
      emptyState.className = "empty-state";
      emptyState.textContent = "Пока здесь тихо — добавьте ещё один город.";
      this.container.append(emptyState);
      this.renderCityDetails();
      return;
    }

    this.cities.forEach((city) => {
      const sticker = document.createElement("article");
      sticker.className = "city-sticker";
      sticker.dataset.cityId = String(city.id);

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
      let localTimeLabel = null;
      const cityForecast = this.forecasts.get(city.id);
      if (cityForecast?.status === "loading") {
        weather.textContent = "Загружаем прогноз…";
      } else if (cityForecast?.status === "error") {
        weather.textContent = cityForecast.message;
        weather.classList.add("city-sticker__weather--error");
      } else if (cityForecast?.status === "success") {
        const forecast = cityForecast.forecast;
        const isDay = getDaylightState(forecast, this.dayStartTime);
        const presentation = getWeatherPresentation(
          forecast.current.weatherCode,
          isDay,
        );
        setTemperatureTint(sticker, forecast.current.temperature);
        sticker.dataset.weather = presentation.scene;
        sticker.dataset.daylight = isDay ? "day" : "night";
        const darkSurface = !isDay || presentation.scene === "thunderstorm";
        const currentTemperature = document.createElement("span");
        currentTemperature.textContent = `${Math.round(forecast.current.temperature)}°`;
        setTemperatureColor(
          currentTemperature,
          forecast.current.temperature,
          darkSurface,
        );
        weather.append(`${presentation.label} · `, currentTemperature);

        localTimeLabel = document.createElement("p");
        localTimeLabel.className = "city-sticker__time";
        localTimeLabel.append("Местное время");
        const time = document.createElement("time");
        time.textContent = "Недоступно";
        if (forecast.timezone) {
          try {
            this.stickerClockCleanups.set(
              city.id,
              startLocalClock(time, forecast.timezone),
            );
          } catch (error) {
            if (!(error instanceof RangeError)) {
              throw error;
            }
            console.error(`Не удалось определить местное время города ${city.name}.`, error);
          }
        }
        localTimeLabel.append(time);

        outlook = document.createElement("p");
        outlook.className = "city-sticker__outlook";
        [
          ["Сегодня", forecast.today],
          ["Завтра", forecast.tomorrow],
          ["Послезавтра", forecast.dayAfterTomorrow],
        ].forEach(([label, day], index) => {
          if (index > 0) {
            outlook.append(" · ");
          }

          outlook.append(`${label}: `);
          const high = document.createElement("span");
          high.textContent = `${Math.round(day.temperatureMax)}°`;
          const low = document.createElement("span");
          low.textContent = `${Math.round(day.temperatureMin)}°`;
          setTemperatureColor(high, day.temperatureMax, darkSurface);
          setTemperatureColor(low, day.temperatureMin, darkSurface);
          outlook.append(high, " / ", low);
        });
      } else {
        weather.textContent = "Прогноз пока недоступен.";
      }

      const removeButton = document.createElement("button");
      removeButton.className = "city-sticker__remove";
      removeButton.type = "button";
      removeButton.dataset.removeCity = String(city.id);
      removeButton.setAttribute("aria-label", `Удалить город ${city.name}`);
      removeButton.textContent = "×";

      details.append(name, location);
      if (localTimeLabel) {
        details.append(localTimeLabel);
      }
      details.append(weather);
      if (outlook) {
        details.append(outlook);
      }
      const openButton = document.createElement("button");
      openButton.className = "city-sticker__open";
      openButton.type = "button";
      openButton.dataset.openCity = String(city.id);
      openButton.setAttribute("aria-haspopup", "dialog");
      openButton.setAttribute("aria-controls", "city-detail-dialog");
      openButton.setAttribute("aria-label", `Открыть подробный прогноз для города ${city.name}`);
      openButton.append(details);
      header.append(openButton, removeButton);

      const currentButton = document.createElement("button");
      currentButton.className = "button button--location city-sticker__primary";
      currentButton.type = "button";
      currentButton.dataset.currentCity = String(city.id);
      currentButton.setAttribute("aria-label", `Сделать город ${city.name} основным`);
      currentButton.textContent = "Сделать основным";

      sticker.append(header, currentButton);
      this.container.append(sticker);
    });
    this.renderCityDetails();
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
