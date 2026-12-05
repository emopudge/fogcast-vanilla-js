const WIPE_HINT_STORAGE_KEY = "fogcast-wipe-hint-dismissed";
const FOG_ENABLED_STORAGE_KEY = "fogcast-fog-enabled";
const WIPE_RADIUS = 78;

export class FogCanvas {
  /**
   * @param {HTMLCanvasElement} canvas
   */
  constructor(canvas) {
    if (!(canvas instanceof HTMLCanvasElement)) {
      throw new TypeError("Для FogCanvas нужен HTMLCanvasElement.");
    }

    const context = canvas.getContext("2d");
    if (!context) {
      throw new Error("Не удалось создать 2D-контекст для canvas.");
    }

    this.canvas = canvas;
    this.context = context;
    this.window = canvas.ownerDocument.defaultView;
    this.document = canvas.ownerDocument;
    this.wipeHint = this.document.querySelector("#wipe-hint");
    this.wipeHintDismissButton = this.wipeHint?.querySelector("#wipe-hint-dismiss");
    this.fogEnabledToggle = this.document.querySelector("#fog-enabled-toggle");
    this.fogSettingStatus = this.document.querySelector("#fog-setting-status");
    if (!(this.fogEnabledToggle instanceof HTMLInputElement)) {
      throw new Error("Не найдена настройка тумана.");
    }
    if (!(this.fogSettingStatus instanceof HTMLElement)) {
      throw new Error("Не найдено сообщение о сохранении настройки тумана.");
    }
    this.resizeObserver = null;
    this.droplets = [];
    this.width = 0;
    this.height = 0;
    this.pixelRatio = 1;
    this.isWiping = false;
    this.activeTouchId = null;
    this.lastPoint = null;
    this.pendingPoint = null;
    this.wipeFrame = null;
    this.refogFrame = null;
    this.refogResolve = null;
    this.isInitialized = false;
    this.isFogEnabled = true;

    this.resize = this.resize.bind(this);
    this.handleMouseDown = this.handleMouseDown.bind(this);
    this.handleMouseMove = this.handleMouseMove.bind(this);
    this.handleMouseUp = this.handleMouseUp.bind(this);
    this.handleTouchStart = this.handleTouchStart.bind(this);
    this.handleTouchMove = this.handleTouchMove.bind(this);
    this.handleTouchEnd = this.handleTouchEnd.bind(this);
    this.dismissWipeHint = this.dismissWipeHint.bind(this);
    this.handleFogSettingChange = this.handleFogSettingChange.bind(this);
  }

  init() {
    if (this.isInitialized) {
      return;
    }

    const wrapper = this.canvas.parentElement;
    if (!wrapper) {
      throw new Error("Для fog canvas нужен родительский контейнер.");
    }

    this.isFogEnabled = this.readFogPreference();
    this.fogEnabledToggle.checked = this.isFogEnabled;
    this.fogEnabledToggle.addEventListener("change", this.handleFogSettingChange);

    const ResizeObserverClass = this.window?.ResizeObserver;
    if (ResizeObserverClass) {
      this.resizeObserver = new ResizeObserverClass(this.resize);
      this.resizeObserver.observe(wrapper);
    } else {
      this.window?.addEventListener("resize", this.resize);
    }

    this.document.addEventListener("mousedown", this.handleMouseDown, true);
    this.document.addEventListener("mousemove", this.handleMouseMove, true);
    this.document.addEventListener("mouseup", this.handleMouseUp, true);
    this.document.addEventListener("touchstart", this.handleTouchStart, {
      capture: true,
      passive: true,
    });
    this.document.addEventListener("touchmove", this.handleTouchMove, {
      capture: true,
      passive: true,
    });
    this.document.addEventListener("touchend", this.handleTouchEnd, true);
    this.document.addEventListener("touchcancel", this.handleTouchEnd, true);
    this.window?.addEventListener("blur", this.handleMouseUp);
    this.wipeHintDismissButton?.addEventListener("click", this.dismissWipeHint);
    this.document.body?.classList.toggle("fog-canvas-enabled", this.isFogEnabled);

    this.isInitialized = true;
    this.resize();
    this.showWipeHint();
  }

  /**
   * @param {number} x
   * @param {number} y
   * @param {number} radius
   */
  wipe(x, y, radius = WIPE_RADIUS) {
    if (!this.isFogEnabled) {
      return;
    }

    const gradient = this.context.createRadialGradient(
      x,
      y,
      radius * 0.08,
      x,
      y,
      radius,
    );
    gradient.addColorStop(0, "rgba(0, 0, 0, 1)");
    gradient.addColorStop(0.68, "rgba(0, 0, 0, 0.88)");
    gradient.addColorStop(1, "rgba(0, 0, 0, 0)");

    this.context.save();
    this.context.globalCompositeOperation = "destination-out";
    this.context.fillStyle = gradient;
    this.context.beginPath();
    this.context.arc(x, y, radius, 0, Math.PI * 2);
    this.context.fill();
    this.context.restore();
  }

  /**
   * @param {number} duration
   * @returns {Promise<void>}
   */
  refog(duration = 1200) {
    this.cancelRefog();

    if (!this.isFogEnabled) {
      this.renderFog(0);
      return Promise.resolve();
    }

    const prefersReducedMotion = this.window?.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    if (prefersReducedMotion || duration <= 0) {
      this.renderFog(1);
      return Promise.resolve();
    }

    return new Promise((resolve) => {
      let startTime;
      this.refogResolve = resolve;

      const animate = (timestamp) => {
        startTime ??= timestamp;
        const progress = Math.min((timestamp - startTime) / duration, 1);
        const easedProgress = 1 - (1 - progress) ** 3;
        this.renderFog(easedProgress);

        if (progress < 1) {
          this.refogFrame = this.window.requestAnimationFrame(animate);
          return;
        }

        this.refogFrame = null;
        this.refogResolve = null;
        resolve();
      };

      this.refogFrame = this.window.requestAnimationFrame(animate);
    });
  }

  destroy() {
    if (!this.isInitialized) {
      return;
    }

    this.resizeObserver?.disconnect();
    this.window?.removeEventListener("resize", this.resize);
    this.window?.removeEventListener("blur", this.handleMouseUp);
    this.document.removeEventListener("mousedown", this.handleMouseDown, true);
    this.document.removeEventListener("mousemove", this.handleMouseMove, true);
    this.document.removeEventListener("mouseup", this.handleMouseUp, true);
    this.document.removeEventListener("touchstart", this.handleTouchStart, true);
    this.document.removeEventListener("touchmove", this.handleTouchMove, true);
    this.document.removeEventListener("touchend", this.handleTouchEnd, true);
    this.document.removeEventListener("touchcancel", this.handleTouchEnd, true);
    this.wipeHintDismissButton?.removeEventListener("click", this.dismissWipeHint);
    this.fogEnabledToggle.removeEventListener("change", this.handleFogSettingChange);
    this.document.body?.classList.remove("fog-canvas-enabled");
    this.cancelWipeFrame();
    this.cancelRefog();
    this.isInitialized = false;
  }

  showWipeHint() {
    if (!(this.wipeHint instanceof HTMLElement)) {
      return;
    }
    if (!this.isFogEnabled) {
      this.wipeHint.hidden = true;
      return;
    }

    try {
      this.wipeHint.hidden = (
        this.window.localStorage.getItem(WIPE_HINT_STORAGE_KEY) === "true"
      );
    } catch (error) {
      this.window.console.error("Не удалось прочитать состояние подсказки.", error);
      this.wipeHint.hidden = false;
    }
  }

  dismissWipeHint() {
    if (!(this.wipeHint instanceof HTMLElement) || this.wipeHint.hidden) {
      return;
    }

    this.wipeHint.hidden = true;
    try {
      this.window.localStorage.setItem(WIPE_HINT_STORAGE_KEY, "true");
    } catch (error) {
      this.window.console.error("Не удалось сохранить состояние подсказки.", error);
    }
  }

  readFogPreference() {
    try {
      this.fogSettingStatus.textContent = "";
      return this.window.localStorage.getItem(FOG_ENABLED_STORAGE_KEY) !== "false";
    } catch (error) {
      this.reportFogPreferenceError(error);
      return true;
    }
  }

  handleFogSettingChange() {
    this.isFogEnabled = this.fogEnabledToggle.checked;

    if (this.isFogEnabled) {
      this.document.body?.classList.add("fog-canvas-enabled");
      this.renderFog(1);
      this.showWipeHint();
    } else {
      this.document.body?.classList.remove("fog-canvas-enabled");
      this.stopWiping();
      this.cancelRefog();
      this.renderFog(0);
      if (this.wipeHint instanceof HTMLElement) {
        this.wipeHint.hidden = true;
      }
    }

    try {
      this.window.localStorage.setItem(
        FOG_ENABLED_STORAGE_KEY,
        String(this.isFogEnabled),
      );
      this.fogSettingStatus.textContent = "";
    } catch (error) {
      this.reportFogPreferenceError(error);
    }
  }

  reportFogPreferenceError(error) {
    this.window?.console.error("Не удалось сохранить настройку тумана.", error);
    this.fogSettingStatus.textContent = "Не удалось сохранить настройку в этом браузере.";
  }

  /**
   * @param {EventTarget | null} target
   * @returns {boolean}
   */
  isHintDismissTarget(target) {
    return (
      target instanceof Node
      && this.wipeHintDismissButton?.contains(target) === true
    );
  }

  isInteractiveTarget(target) {
    return (
      target instanceof Element
      && target.closest(
        "button, input, select, textarea, label, summary, a, [role='option'], [contenteditable='true']",
      ) !== null
    );
  }

  resize() {
    const bounds = this.canvas.getBoundingClientRect();
    const width = bounds.width;
    const height = bounds.height;
    const pixelRatio = Math.min(this.window?.devicePixelRatio || 1, 2);

    if (
      width === this.width
      && height === this.height
      && pixelRatio === this.pixelRatio
    ) {
      return;
    }

    this.cancelRefog();
    this.width = width;
    this.height = height;
    this.pixelRatio = pixelRatio;
    this.canvas.width = Math.round(width * pixelRatio);
    this.canvas.height = Math.round(height * pixelRatio);
    this.context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    this.createDroplets();
    this.renderFog(this.isFogEnabled ? 1 : 0);
  }

  createDroplets() {
    const area = this.width * this.height;
    const count = Math.min(Math.max(Math.ceil(area / 3200), 140), 650);

    this.droplets = Array.from({ length: count }, () => ({
      x: Math.random() * this.width,
      y: Math.random() * this.height,
      radius: 5 + Math.random() * 20,
      opacity: 0.1 + Math.random() * 0.2,
      delay: Math.random() * 0.55,
    }));
  }

  /**
   * @param {number} progress
   */
  renderFog(progress) {
    const context = this.context;
    context.clearRect(0, 0, this.width, this.height);
    if (progress <= 0) {
      return;
    }

    context.save();
    context.globalAlpha = progress;
    const fogGradient = context.createLinearGradient(0, 0, this.width, this.height);
    fogGradient.addColorStop(0, "rgba(218, 231, 234, 0.95)");
    fogGradient.addColorStop(0.5, "rgba(226, 236, 238, 0.92)");
    fogGradient.addColorStop(1, "rgba(206, 222, 226, 0.94)");
    context.fillStyle = fogGradient;
    context.fillRect(0, 0, this.width, this.height);
    context.restore();

    this.droplets.forEach((droplet) => {
      const dropletProgress = Math.min(
        Math.max((progress - droplet.delay) / (1 - droplet.delay), 0),
        1,
      );
      if (dropletProgress === 0) {
        return;
      }

      const radius = droplet.radius * (0.25 + 0.75 * dropletProgress);
      const gradient = context.createRadialGradient(
        droplet.x - radius * 0.25,
        droplet.y - radius * 0.3,
        0,
        droplet.x,
        droplet.y,
        radius,
      );
      gradient.addColorStop(0, "rgba(255, 255, 255, 0.46)");
      gradient.addColorStop(0.45, "rgba(255, 255, 255, 0.14)");
      gradient.addColorStop(1, "rgba(255, 255, 255, 0)");

      context.save();
      context.globalAlpha = droplet.opacity * progress;
      context.fillStyle = gradient;
      context.beginPath();
      context.arc(droplet.x, droplet.y, radius, 0, Math.PI * 2);
      context.fill();
      context.restore();
    });
  }

  /**
   * @param {number} clientX
   * @param {number} clientY
   */
  startWiping(clientX, clientY) {
    if (!this.isFogEnabled) {
      return;
    }

    this.dismissWipeHint();
    this.isWiping = true;
    this.lastPoint = null;
    this.document.body?.classList.add("fog-canvas-wiping");
    this.wipeAt(clientX, clientY);
  }

  /**
   * @param {number} clientX
   * @param {number} clientY
   */
  queueWipe(clientX, clientY) {
    this.pendingPoint = { clientX, clientY };
    if (this.wipeFrame !== null) {
      return;
    }

    this.wipeFrame = this.window.requestAnimationFrame(() => {
      this.wipeFrame = null;
      if (!this.pendingPoint || !this.isWiping) {
        return;
      }

      this.wipeAt(this.pendingPoint.clientX, this.pendingPoint.clientY);
      this.pendingPoint = null;
    });
  }

  /**
   * @param {number} clientX
   * @param {number} clientY
   */
  wipeAt(clientX, clientY) {
    if (!this.isFogEnabled) {
      return;
    }

    const bounds = this.canvas.getBoundingClientRect();
    const point = {
      x: clientX - bounds.left,
      y: clientY - bounds.top,
    };
    const radius = WIPE_RADIUS;

    if (this.lastPoint) {
      const distance = Math.hypot(
        point.x - this.lastPoint.x,
        point.y - this.lastPoint.y,
      );
      const steps = Math.ceil(distance / (radius * 0.4));
      for (let step = 1; step <= steps; step += 1) {
        const progress = step / steps;
        this.wipe(
          this.lastPoint.x + (point.x - this.lastPoint.x) * progress,
          this.lastPoint.y + (point.y - this.lastPoint.y) * progress,
          radius,
        );
      }
    } else {
      this.wipe(point.x, point.y, radius);
    }

    this.lastPoint = point;
  }

  stopWiping() {
    if (this.pendingPoint) {
      this.wipeAt(this.pendingPoint.clientX, this.pendingPoint.clientY);
    }

    this.isWiping = false;
    this.activeTouchId = null;
    this.lastPoint = null;
    this.pendingPoint = null;
    this.document.body?.classList.remove("fog-canvas-wiping");
    this.cancelWipeFrame();
  }

  cancelWipeFrame() {
    if (this.wipeFrame !== null) {
      this.window.cancelAnimationFrame(this.wipeFrame);
      this.wipeFrame = null;
    }
  }

  cancelRefog() {
    if (this.refogFrame !== null) {
      this.window.cancelAnimationFrame(this.refogFrame);
      this.refogFrame = null;
    }

    if (this.refogResolve) {
      this.refogResolve();
      this.refogResolve = null;
    }
  }

  /**
   * @param {MouseEvent} event
   */
  handleMouseDown(event) {
    if (
      !this.isFogEnabled
      || event.button !== 0
      || this.isHintDismissTarget(event.target)
      || this.isInteractiveTarget(event.target)
    ) {
      return;
    }

    this.startWiping(event.clientX, event.clientY);
  }

  /**
   * @param {MouseEvent} event
   */
  handleMouseMove(event) {
    if (this.isWiping && event.buttons === 1) {
      this.queueWipe(event.clientX, event.clientY);
    }
  }

  handleMouseUp() {
    if (this.activeTouchId === null) {
      this.stopWiping();
    }
  }

  /**
   * @param {TouchEvent} event
   */
  handleTouchStart(event) {
    if (
      !this.isFogEnabled
      || this.isWiping
      || event.changedTouches.length === 0
      || this.isHintDismissTarget(event.target)
      || this.isInteractiveTarget(event.target)
    ) {
      return;
    }

    const touch = event.changedTouches[0];
    this.activeTouchId = touch.identifier;
    this.startWiping(touch.clientX, touch.clientY);
  }

  /**
   * @param {TouchEvent} event
   */
  handleTouchMove(event) {
    if (this.activeTouchId === null) {
      return;
    }

    const touch = Array.from(event.changedTouches).find(
      ({ identifier }) => identifier === this.activeTouchId,
    );
    if (touch) {
      this.queueWipe(touch.clientX, touch.clientY);
    }
  }

  /**
   * @param {TouchEvent} event
   */
  handleTouchEnd(event) {
    if (
      this.activeTouchId !== null
      && Array.from(event.changedTouches).some(
        ({ identifier }) => identifier === this.activeTouchId,
      )
    ) {
      this.stopWiping();
    }
  }
}

const canvas = document.querySelector("#fog-canvas");
if (!canvas) {
  throw new Error("Не найден canvas для слоя тумана.");
}

export const fogCanvas = new FogCanvas(canvas);
fogCanvas.init();
