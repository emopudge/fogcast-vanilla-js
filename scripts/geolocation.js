/**
 * @typedef {"permission-denied" | "position-unavailable" | "timeout" | "unsupported" | "unknown"} GeolocationErrorCode
 */

const GEOLOCATION_OPTIONS = {
  enableHighAccuracy: false,
  timeout: 10000,
  maximumAge: 60000,
};

const GEOLOCATION_ERRORS = new Map([
  [1, {
    code: "permission-denied",
    message: "Доступ к геолокации запрещён. Разрешите его или укажите город вручную.",
  }],
  [2, {
    code: "position-unavailable",
    message: "Не удалось определить местоположение. Попробуйте ещё раз или укажите город.",
  }],
  [3, {
    code: "timeout",
    message: "Время ожидания геолокации истекло. Попробуйте ещё раз.",
  }],
]);

/**
 * Ошибка определения местоположения с кодом для обработки в интерфейсе.
 */
export class GeolocationError extends Error {
  /**
   * @param {string} message Понятное пользователю описание ошибки.
   * @param {GeolocationErrorCode} code Машиночитаемый тип ошибки.
   */
  constructor(message, code) {
    super(message);
    this.name = "GeolocationError";
    this.code = code;
  }
}

/**
 * Запрашивает координаты устройства через браузерную геолокацию.
 * @returns {Promise<{latitude: number, longitude: number}>} Координаты устройства.
 */
export function getCurrentPosition() {
  const geolocation = globalThis.navigator?.geolocation;
  if (!geolocation) {
    return Promise.reject(
      new GeolocationError(
        "Геолокация недоступна в этом браузере. Укажите город вручную.",
        "unsupported",
      ),
    );
  }

  return new Promise((resolve, reject) => {
    geolocation.getCurrentPosition(
      ({ coords }) => {
        resolve({
          latitude: coords.latitude,
          longitude: coords.longitude,
        });
      },
      (error) => {
        const details = GEOLOCATION_ERRORS.get(error.code);
        reject(
          new GeolocationError(
            details?.message ?? "Не удалось определить местоположение. Укажите город вручную.",
            details?.code ?? "unknown",
          ),
        );
      },
      GEOLOCATION_OPTIONS,
    );
  });
}
