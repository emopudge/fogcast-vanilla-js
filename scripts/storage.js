const CURRENT_LOCATION_KEY = "fogcast-current-location";
const ADDED_CITIES_KEY = "fogcast-added-cities";
const MAX_ADDITIONAL_CITIES = 5;
const MISSING_VALUE = Symbol("missing-storage-value");

function isCity(value) {
  return (
    value !== null
    && typeof value === "object"
    && Number.isFinite(value.id)
    && typeof value.name === "string"
    && typeof value.country === "string"
    && typeof value.admin1 === "string"
    && Number.isFinite(value.latitude)
    && Number.isFinite(value.longitude)
  );
}

function readJson(key) {
  const value = localStorage.getItem(key);
  if (value === null) {
    return MISSING_VALUE;
  }

  try {
    return JSON.parse(value);
  } catch (error) {
    throw new Error(`Не удалось прочитать сохранённые данные (${key}).`, {
      cause: error,
    });
  }
}

export function loadCurrentLocation() {
  const location = readJson(CURRENT_LOCATION_KEY);
  if (location === MISSING_VALUE) {
    return null;
  }
  if (
    location === null
    || typeof location !== "object"
    || Array.isArray(location)
  ) {
    throw new Error("Сохранённое местоположение повреждено.");
  }
  if (location.type === "geolocation") {
    return location;
  }
  if (location.type === "city" && isCity(location.city)) {
    return location;
  }

  throw new Error("Сохранённое местоположение повреждено.");
}

export function saveCurrentLocation(location) {
  if (
    location?.type !== "geolocation"
    && !(location?.type === "city" && isCity(location.city))
  ) {
    throw new TypeError("Невозможно сохранить некорректное местоположение.");
  }

  localStorage.setItem(CURRENT_LOCATION_KEY, JSON.stringify(location));
}

export function loadAddedCities() {
  const cities = readJson(ADDED_CITIES_KEY);
  if (cities === MISSING_VALUE) {
    return [];
  }
  if (
    !Array.isArray(cities)
    || cities.length > MAX_ADDITIONAL_CITIES
    || !cities.every(isCity)
    || new Set(cities.map(({ id }) => id)).size !== cities.length
  ) {
    throw new Error("Список сохранённых городов повреждён.");
  }

  return cities;
}

export function saveAddedCities(cities) {
  if (
    !Array.isArray(cities)
    || cities.length > MAX_ADDITIONAL_CITIES
    || !cities.every(isCity)
    || new Set(cities.map(({ id }) => id)).size !== cities.length
  ) {
    throw new TypeError("Невозможно сохранить некорректный список городов.");
  }

  localStorage.setItem(ADDED_CITIES_KEY, JSON.stringify(cities));
}
