import { searchCity } from "./weatherApi.js";

const AUTOCOMPLETE_DELAY_MS = 300;
const MAX_ADDITIONAL_CITIES = 5;

/**
 * Управляет поиском, выбором и удалением дополнительных городов.
 */
export class CityManager {
  constructor({ search = searchCity } = {}) {
    const form = document.querySelector("#city-form");
    const input = document.querySelector("#city-input");
    const listbox = document.querySelector("#city-suggestions");
    const error = document.querySelector("#city-error");
    const container = document.querySelector("#city-stickers");
    const submitButton = form?.querySelector('button[type="submit"]');

    if (
      !(form instanceof HTMLFormElement)
      || !(input instanceof HTMLInputElement)
      || !(listbox instanceof HTMLUListElement)
      || !(error instanceof HTMLElement)
      || !(container instanceof HTMLElement)
      || !(submitButton instanceof HTMLButtonElement)
    ) {
      throw new Error("Не найдены элементы формы дополнительных городов.");
    }

    this.form = form;
    this.input = input;
    this.listbox = listbox;
    this.error = error;
    this.container = container;
    this.submitButton = submitButton;
    this.search = search;
    this.cities = [];
    this.suggestions = [];
    this.selectedCity = null;
    this.activeIndex = -1;
    this.searchTimer = null;
    this.searchSequence = 0;
    this.isInitialized = false;

    this.handleInput = this.handleInput.bind(this);
    this.handleKeyDown = this.handleKeyDown.bind(this);
    this.handleSubmit = this.handleSubmit.bind(this);
    this.handleSuggestionPointerDown = this.handleSuggestionPointerDown.bind(this);
    this.handleRemoveClick = this.handleRemoveClick.bind(this);
    this.handleOutsidePointerDown = this.handleOutsidePointerDown.bind(this);
  }

  /**
   * Подключает обработчики формы и отрисовывает начальное состояние.
   */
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

    this.renderCities();
    this.updateCityLimit();
    this.isInitialized = true;
  }

  /**
   * Отсоединяет обработчики и отменяет ожидающий поиск.
   */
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
   * Возвращает копии добавленных городов для последующего хранения.
   * @returns {Array<object>} Добавленные города.
   */
  getCities() {
    return this.cities.map((city) => ({ ...city }));
  }

  /**
   * Сбрасывает выбранный вариант и запускает поиск с debounce.
   */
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

  /**
   * Отменяет debounce и делает ответы предыдущего ввода неактуальными.
   */
  cancelPendingSearch() {
    this.searchSequence += 1;
    clearTimeout(this.searchTimer);
    this.searchTimer = null;
    this.input.removeAttribute("aria-busy");
  }

  /**
   * Загружает варианты и игнорирует ответы от устаревших запросов.
   * @param {string} query Поисковый запрос.
   * @param {number} sequence Номер актуального ввода.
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

  /**
   * Отрисовывает доступный список вариантов или сообщение об отсутствии городов.
   */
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
   * Обновляет видимость списка и состояние combobox для скринридеров.
   * @param {boolean} visible Нужно ли показывать список.
   */
  setSuggestionsVisible(visible) {
    this.listbox.hidden = !visible;
    this.input.setAttribute("aria-expanded", String(visible));
  }

  /**
   * Скрывает список вариантов и сбрасывает клавиатурный выбор.
   */
  hideSuggestions() {
    this.setSuggestionsVisible(false);
    this.suggestions = [];
    this.activeIndex = -1;
    this.input.removeAttribute("aria-activedescendant");
  }

  /**
   * Выбирает вариант стрелками и подтверждает его клавишей Enter.
   * @param {KeyboardEvent} event Событие клавиатуры.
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

  /**
   * Обновляет активный вариант и aria-activedescendant.
   */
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
   * Обрабатывает выбор варианта мышью или касанием.
   * @param {PointerEvent} event Событие указателя.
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
   * Запоминает только город, выбранный из списка.
   * @param {number} index Индекс варианта.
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
   * Проверяет выбор и добавляет город в список стикеров.
   * @param {SubmitEvent} event Событие отправки формы.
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
    if (this.cities.length >= MAX_ADDITIONAL_CITIES) {
      this.hideSuggestions();
      this.setError("Можно добавить не более пяти городов.");
      return;
    }
    if (this.cities.some(({ id }) => id === this.selectedCity.id)) {
      this.hideSuggestions();
      this.setError("Этот город уже добавлен.");
      return;
    }

    this.cities.push(this.selectedCity);
    this.input.value = "";
    this.selectedCity = null;
    this.suggestions = [];
    this.hideSuggestions();
    this.clearError();
    this.renderCities();
    this.updateCityLimit();
  }

  /**
   * Удаляет город по нажатию на крестик его стикера.
   * @param {MouseEvent} event Событие нажатия.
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
    this.renderCities();
    this.updateCityLimit();
  }

  /**
   * Закрывает список при нажатии за пределами формы.
   * @param {PointerEvent} event Событие указателя.
   */
  handleOutsidePointerDown(event) {
    if (event.target instanceof Node && !this.form.contains(event.target)) {
      this.cancelPendingSearch();
      this.hideSuggestions();
    }
  }

  /**
   * Отрисовывает добавленные города или начальное пустое состояние.
   */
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

      const removeButton = document.createElement("button");
      removeButton.className = "city-sticker__remove";
      removeButton.type = "button";
      removeButton.dataset.removeCity = String(city.id);
      removeButton.setAttribute("aria-label", `Удалить город ${city.name}`);
      removeButton.textContent = "×";

      details.append(name, location);
      header.append(details, removeButton);
      sticker.append(header);
      this.container.append(sticker);
    });
  }

  /**
   * Обновляет лимит добавления городов.
   */
  updateCityLimit() {
    this.submitButton.disabled = this.cities.length >= MAX_ADDITIONAL_CITIES;
  }

  /**
   * Показывает ошибку формы под полем ввода.
   * @param {string} message Текст ошибки.
   */
  setError(message) {
    this.error.textContent = message;
  }

  /**
   * Очищает сообщение об ошибке.
   */
  clearError() {
    this.error.textContent = "";
  }
}

const cityManager = new CityManager();
cityManager.init();
