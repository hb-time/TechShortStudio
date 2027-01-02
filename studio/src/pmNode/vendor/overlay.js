// Browser Annotation / Takeover / Tracking overlay for PM Web SDK & Bridge.
// Mirrors the Android AAR action names so the same pack can control a web page:
// annotationDraw / annotationRemote / annotationTakeover /
// annotationTakeoverAnnotation / annotationClear / annotationTracking /
// annotationState / annotationFocus / annotationNext.

const LAYER_Z = Object.freeze({
  annotation: 10,
  takeover: 20,
  takeoverAnnotation: 30,
});

let overlaySeq = 0;
let annotationSeq = 0;

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function clamp01(value, fallback = 0) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.max(0, Math.min(1, number));
}

function readDuration(args, defaultMs = -1) {
  for (const key of ["durationMs", "duration"]) {
    if (args && args[key] !== undefined && args[key] !== null) {
      const number = Number(args[key]);
      if (Number.isFinite(number)) return number < 0 ? -1 : number;
    }
  }
  return defaultMs;
}

function readDelay(args, defaultMs = 0) {
  for (const key of ["delayMs", "delay"]) {
    if (args && args[key] !== undefined && args[key] !== null) {
      const number = Number(args[key]);
      if (Number.isFinite(number)) return Math.max(0, number);
    }
  }
  return defaultMs;
}

function normalizeAnnotation(raw, defaults = {}) {
  const source = raw && typeof raw === "object" ? { ...raw } : {};
  const kind = String(source.kind || source.type || "text").toLowerCase();
  const uid = `ann-${++annotationSeq}`;
  const durationMs = readDuration(source, readDuration(defaults, -1));
  const delayMs = readDelay(source, readDelay(defaults, 0));
  return {
    ...source,
    kind,
    id: source.id !== undefined && source.id !== null ? String(source.id) : uid,
    _uid: uid,
    durationMs,
    delayMs,
  };
}

function pointOf(value) {
  if (Array.isArray(value)) return { x: Number(value[0]) || 0, y: Number(value[1]) || 0 };
  if (value && typeof value === "object") {
    return { x: Number(value.x) || 0, y: Number(value.y) || 0 };
  }
  return { x: 0, y: 0 };
}

function annotationHtml(raw, defaultColor) {
  const a = raw;
  const kind = a.kind || "text";
  const color = a.color || defaultColor || "#38bdf8";
  const x = clamp01(a.x, 0.5);
  const y = clamp01(a.y, 0.5);
  const w = clamp01(a.w, 0.1);
  const h = clamp01(a.h, 0.05);
  const label =
    a.label !== undefined
      ? String(a.label)
      : kind === "text"
      ? String(a.text ?? "")
      : a.text !== undefined
      ? String(a.text)
      : "";
  const labelHtml =
    label && kind !== "text"
      ? `<div style="position:absolute;left:${x * 100}%;top:${y * 100}%;transform:translateY(-115%);background:rgba(15,23,42,.88);color:#f8fafc;font-size:12px;line-height:1.2;padding:2px 6px;border-radius:4px;white-space:nowrap;border:1px solid ${escapeHtml(color)};pointer-events:none;">${escapeHtml(label)}</div>`
      : "";

  if (kind === "text") {
    const anchor = String(a.anchor || a.align || "top_left").toLowerCase();
    const transform =
      anchor.includes("center") && !anchor.includes("left") && !anchor.includes("right")
        ? "translateX(-50%)"
        : anchor.includes("right")
        ? "translateX(-100%)"
        : "none";
    const text = a.text ?? a.label ?? "";
    const fontSize = Number(a.fontSize ?? a.textSizeSp ?? 14) || 14;
    return `<div data-pm-annotation-id="${escapeHtml(a.id)}" style="position:absolute;left:${x * 100}%;top:${y * 100}%;transform:${transform};max-width:70vw;background:rgba(15,23,42,.88);color:${escapeHtml(color)};border:1px solid ${escapeHtml(color)};border-radius:6px;padding:6px 10px;font-size:${fontSize}px;line-height:1.35;white-space:pre-wrap;pointer-events:none;">${escapeHtml(text)}</div>`;
  }

  if (kind === "line" || kind === "arrow" || kind === "path") {
    const x2 = clamp01(a.x2 ?? (a.to && a.to.x), x);
    const y2 = clamp01(a.y2 ?? (a.to && a.to.y), y);
    const strokeWidth = Number(a.strokeWidth ?? a.width ?? 3) || 3;
    let shape = "";
    if (kind === "path") {
      const points = Array.isArray(a.points) ? a.points : [];
      if (points.length >= 2) {
        const coords = points
          .map((p) => {
            const pt = pointOf(p);
            return `${clamp01(pt.x) * 1000},${clamp01(pt.y) * 1000}`;
          })
          .join(" ");
        shape = `<polyline points="${coords}" fill="none" stroke="${escapeHtml(color)}" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round" />`;
      }
    } else {
      const x1 = x * 1000;
      const y1 = y * 1000;
      const px2 = x2 * 1000;
      const py2 = y2 * 1000;
      shape = `<line x1="${x1}" y1="${y1}" x2="${px2}" y2="${py2}" stroke="${escapeHtml(color)}" stroke-width="${strokeWidth}" stroke-linecap="round" />`;
      if (kind === "arrow") {
        const angle = Math.atan2(py2 - y1, px2 - x1);
        const head = 20;
        const spread = Math.PI / 7;
        const bx = px2 - head * Math.cos(angle);
        const by = py2 - head * Math.sin(angle);
        const lx = bx + head * Math.cos(angle - spread);
        const ly = by + head * Math.sin(angle - spread);
        const rx = bx + head * Math.cos(angle + spread);
        const ry = by + head * Math.sin(angle + spread);
        shape += `<polygon points="${px2},${py2} ${lx},${ly} ${rx},${ry}" fill="${escapeHtml(color)}" />`;
      }
    }
    return `<div data-pm-annotation-id="${escapeHtml(a.id)}" style="position:absolute;inset:0;pointer-events:none;"><svg viewBox="0 0 1000 1000" preserveAspectRatio="none" style="position:absolute;inset:0;width:100%;height:100%;overflow:visible;pointer-events:none;">${shape}</svg></div>${labelHtml}`;
  }

  if (kind === "circle") {
    return `<div data-pm-annotation-id="${escapeHtml(a.id)}" style="position:absolute;left:${x * 100}%;top:${y * 100}%;width:${w * 100}%;height:${h * 100}%;border:2px solid ${escapeHtml(color)};border-radius:50%;box-sizing:border-box;pointer-events:none;"></div>${labelHtml}`;
  }

  if (kind === "marker") {
    const badge = String(a.text ?? a.label ?? a.number ?? "!");
    return `<div data-pm-annotation-id="${escapeHtml(a.id)}" style="position:absolute;left:${x * 100}%;top:${y * 100}%;transform:translate(-50%,-50%);min-width:24px;height:24px;padding:0 6px;border-radius:12px;background:${escapeHtml(color)};color:#0f172a;font-size:12px;font-weight:700;display:flex;align-items:center;justify-content:center;box-sizing:border-box;pointer-events:none;">${escapeHtml(badge)}</div>`;
  }

  // rect / highlight / default box
  const background =
    a.background ??
    (kind === "highlight" ? "rgba(250,204,21,.22)" : "rgba(14,165,233,.08)");
  const border = kind === "highlight" ? a.color || "#facc15" : color;
  return `<div data-pm-annotation-id="${escapeHtml(a.id)}" style="position:absolute;left:${x * 100}%;top:${y * 100}%;width:${w * 100}%;height:${h * 100}%;box-sizing:border-box;border:2px solid ${escapeHtml(border)};background:${escapeHtml(background)};border-radius:6px;pointer-events:none;"></div>${labelHtml}`;
}

export class PmWebOverlay {
  constructor(options = {}) {
    this.document = options.document ?? globalThis.document;
    this.window = options.window ?? globalThis.window ?? globalThis;
    if (!this.document || typeof this.document.createElement !== "function") {
      throw new Error("PmWebOverlay requires a DOM document (browser or options.document)");
    }
    this.id = `pm-web-overlay-${++overlaySeq}`;
    this.visible = true;
    this.takeover = false;
    this.takeoverHint = "";
    this.status = { title: "", subtitle: "" };
    this.annotations = [];
    this.takeoverAnnotations = [];
    this.trackingMode = false;
    this.focus = null;
    this.trackingConfig = {
      dwellMs: 1200,
      transitionMs: 450,
      pulseMs: 450,
      maxQueue: 16,
    };
    this.drawMode = "append";
    this.drawQueue = [];
    this.drawStep = null;
    this._timers = new Map();
    this._destroyed = false;
    this._onKeyDown = (event) => {
      if (!this.takeover || this._destroyed) return;
      try {
        event.preventDefault();
        event.stopPropagation();
      } catch {
        // ignore
      }
    };
    this._buildDom();
    this._installObservers();
  }

  _buildDom() {
    const doc = this.document;
    const root = doc.createElement("div");
    root.id = this.id;
    root.setAttribute("data-pm-overlay", "root");
    root.style.cssText =
      "position:fixed;inset:0;width:100vw;height:100vh;pointer-events:none;z-index:2147483000;font-family:system-ui,-apple-system,sans-serif;overflow:hidden;";
    const annotationLayer = doc.createElement("div");
    annotationLayer.setAttribute("data-pm-overlay", "annotation");
    annotationLayer.style.cssText =
      "position:absolute;inset:0;pointer-events:none;overflow:hidden;z-index:10;";
    const takeoverLayer = doc.createElement("div");
    takeoverLayer.setAttribute("data-pm-overlay", "takeover");
    takeoverLayer.style.cssText =
      "position:absolute;inset:0;background:rgba(15,23,42,.38);display:none;pointer-events:none;z-index:20;";
    const takeoverAnnotationLayer = doc.createElement("div");
    takeoverAnnotationLayer.setAttribute("data-pm-overlay", "takeoverAnnotation");
    takeoverAnnotationLayer.style.cssText =
      "position:absolute;inset:0;pointer-events:none;overflow:hidden;display:none;z-index:30;";
    root.appendChild(annotationLayer);
    root.appendChild(takeoverLayer);
    root.appendChild(takeoverAnnotationLayer);
    const parent = doc.body || doc.documentElement;
    if (!parent) {
      throw new Error("PmWebOverlay cannot find document.body/documentElement");
    }
    parent.appendChild(root);
    this.root = root;
    this.annotationLayer = annotationLayer;
    this.takeoverLayer = takeoverLayer;
    this.takeoverAnnotationLayer = takeoverAnnotationLayer;
    this._blockPointer = (event) => {
      if (!this.takeover) return;
      event.preventDefault();
      event.stopPropagation();
    };
    for (const type of ["pointerdown", "mousedown", "touchstart", "click", "dblclick", "contextmenu"]) {
      takeoverLayer.addEventListener(type, this._blockPointer, { passive: false });
    }
    takeoverLayer.addEventListener(
      "wheel",
      (event) => {
        if (!this.takeover) return;
        event.preventDefault();
        event.stopPropagation();
      },
      { passive: false }
    );
  }

  _installObservers() {
    const doc = this.document;
    if (doc.addEventListener) {
      doc.addEventListener("keydown", this._onKeyDown, true);
    }
  }

  _setTimer(key, fn, ms) {
    this._clearTimer(key);
    const timer = setTimeout(() => {
      this._timers.delete(key);
      if (!this._destroyed) fn();
    }, Math.max(0, ms));
    this._timers.set(key, timer);
  }

  _clearTimer(key) {
    const existing = this._timers.get(key);
    if (existing !== undefined) {
      clearTimeout(existing);
      this._timers.delete(key);
    }
  }

  _clearTimers(prefix) {
    for (const key of [...this._timers.keys()]) {
      if (key.startsWith(prefix)) this._clearTimer(key);
    }
  }

  _renderBase() {
    const parts = [];
    if (this.status.title || this.status.subtitle) {
      parts.push(
        `<div data-pm-overlay="status" style="position:absolute;left:16px;top:16px;max-width:70vw;background:rgba(15,23,42,.9);color:#f8fafc;border:1px solid rgba(56,189,248,.7);border-radius:8px;padding:8px 12px;box-shadow:0 8px 24px rgba(0,0,0,.25);pointer-events:none;">` +
          (this.status.title
            ? `<div style="font-size:14px;font-weight:700;line-height:1.3;">${escapeHtml(this.status.title)}</div>`
            : "") +
          (this.status.subtitle
            ? `<div style="font-size:12px;opacity:.85;margin-top:2px;line-height:1.3;">${escapeHtml(this.status.subtitle)}</div>`
            : "") +
          `</div>`
      );
    }
    for (const annotation of this.annotations) {
      parts.push(annotationHtml(annotation, "#38bdf8"));
    }
    if (this.trackingMode && this.focus) {
      const f = this.focus;
      parts.push(
        `<div data-pm-overlay="focus" style="position:absolute;left:${clamp01(f.x) * 100}%;top:${clamp01(f.y) * 100}%;width:${clamp01(f.w) * 100}%;height:${clamp01(f.h) * 100}%;box-sizing:border-box;border:2px solid #22c55e;border-radius:6px;box-shadow:0 0 0 4px rgba(34,197,94,.18);pointer-events:none;">` +
          `<div style="position:absolute;left:0;top:0;transform:translateY(-110%);background:#16a34a;color:white;font-size:12px;line-height:1.2;padding:2px 6px;border-radius:4px;white-space:nowrap;">${escapeHtml(
            `跟踪 · ${f.label || f.resource || "focus"}${f.detail ? ` · ${f.detail}` : ""}`
          )}</div></div>`
      );
    }
    this.annotationLayer.style.display = this.visible ? "block" : "none";
    this.annotationLayer.innerHTML = parts.join("");
  }

  _renderTop() {
    const parts = [];
    for (const annotation of this.takeoverAnnotations) {
      parts.push(annotationHtml(annotation, "#fbbf24"));
    }
    if (this.takeoverHint) {
      parts.push(
        `<div data-pm-overlay="hint" style="position:absolute;left:50%;bottom:24px;transform:translateX(-50%);background:rgba(15,23,42,.92);color:#f8fafc;border:1px solid rgba(251,191,36,.75);border-radius:999px;padding:6px 14px;font-size:13px;white-space:nowrap;pointer-events:none;">${escapeHtml(
          this.takeoverHint
        )}</div>`
      );
    }
    this.takeoverLayer.style.display = this.takeover ? "block" : "none";
    this.takeoverLayer.style.pointerEvents = this.takeover ? "auto" : "none";
    const showTop =
      this.takeover && (parts.length > 0 || this.takeoverAnnotations.length > 0);
    this.takeoverAnnotationLayer.style.display = showTop ? "block" : "none";
    this.takeoverAnnotationLayer.innerHTML = parts.join("");
  }

  render() {
    if (this._destroyed) return;
    this._renderBase();
    this._renderTop();
  }

  _pushAnnotation(item, target) {
    const list = target === "takeover" ? this.takeoverAnnotations : this.annotations;
    if (item.delayMs > 0) {
      this._setTimer(`${target}:delay:${item._uid}`, () => {
        list.push(item);
        if (item.durationMs >= 0) {
          this._setTimer(`${target}:remove:${item._uid}`, () => {
            this._removeByUid(item._uid, target);
          }, item.durationMs);
        }
        this.render();
      }, item.delayMs);
      return;
    }
    list.push(item);
    if (item.durationMs >= 0) {
      this._setTimer(`${target}:remove:${item._uid}`, () => {
        this._removeByUid(item._uid, target);
      }, item.durationMs);
    }
  }

  _removeByUid(uid, target) {
    this._clearTimer(`${target}:remove:${uid}`);
    this._clearTimer(`${target}:delay:${uid}`);
    const key = target === "takeover" ? "takeoverAnnotations" : "annotations";
    const list = this[key];
    const index = list.findIndex((item) => item._uid === uid);
    if (index >= 0) {
      list.splice(index, 1);
      this.render();
      return true;
    }
    return false;
  }

  _clearBaseAnnotations() {
    this._clearTimers("base:");
    this._clearTimer("stack:step");
    this.annotations = [];
  }

  _clearTakeoverAnnotations() {
    this._clearTimers("takeover:");
    this.takeoverAnnotations = [];
  }

  setVisible(visible) {
    this.visible = Boolean(visible);
    this.render();
    return this;
  }

  showAnnotationLayer() {
    this.visible = true;
    this.render();
    return this;
  }

  hideAnnotationLayer() {
    this.visible = false;
    this.render();
    return this;
  }

  setStatus(title, subtitle = "") {
    this.status = { title: String(title ?? ""), subtitle: String(subtitle ?? "") };
    this.render();
    return this;
  }

  clearStatus() {
    this.status = { title: "", subtitle: "" };
    this.render();
    return this;
  }

  setTakeover(enabled) {
    this.takeover = Boolean(enabled);
    this.render();
    return this;
  }

  setTakeoverHint(hint) {
    this.takeoverHint = String(hint ?? "");
    this.render();
    return this;
  }

  clearTakeoverAnnotations() {
    this._clearTakeoverAnnotations();
    this.render();
    return this;
  }

  setTakeoverAnnotations(rawList) {
    this._clearTakeoverAnnotations();
    const list = Array.isArray(rawList) ? rawList : [];
    for (const raw of list) {
      const annotation = normalizeAnnotation(raw, { durationMs: -1 });
      annotation.durationMs = -1;
      this._pushAnnotation(annotation, "takeover");
    }
    this.render();
    return this;
  }

  addTakeoverAnnotation(raw) {
    const annotation = normalizeAnnotation(raw, { durationMs: -1 });
    annotation.durationMs = -1;
    this._pushAnnotation(annotation, "takeover");
    this.render();
    return this;
  }

  setDrawMode(mode) {
    const next = String(mode ?? "append").toLowerCase();
    if (!["append", "clear", "replace", "stack"].includes(next)) {
      throw new Error(`unsupported draw mode: ${mode}`);
    }
    this.drawMode = next === "replace" ? "clear" : next;
    return this;
  }

  getDrawMode() {
    return this.drawMode;
  }

  clearScreen() {
    this._clearBaseAnnotations();
    this._clearTimer("stack:step");
    this.drawQueue = [];
    this.drawStep = null;
    this.status = { title: "", subtitle: "" };
    this.render();
    return this;
  }

  clearAll() {
    this._clearBaseAnnotations();
    this._clearTakeoverAnnotations();
    this._clearTimer("stack:step");
    this.drawQueue = [];
    this.drawStep = null;
    this.status = { title: "", subtitle: "" };
    this.takeover = false;
    this.takeoverHint = "";
    this.trackingMode = false;
    this.focus = null;
    this.visible = true;
    this.render();
    return this;
  }

  submitDraw(items, hasStatus, status, subtitle, durationMs = -1) {
    const list = Array.isArray(items) ? items : [];
    if (this.drawMode === "stack") {
      this.drawQueue.push({
        items: list.map((item) => ({ ...item })),
        hasStatus,
        status,
        subtitle,
        durationMs,
      });
      if (!this.drawStep) this._nextStackStep();
      else this.render();
      return this;
    }
    if (this.drawMode === "clear") {
      this._clearBaseAnnotations();
      this.status = { title: "", subtitle: "" };
    }
    const defaults = { durationMs };
    for (const raw of list) {
      const annotation = normalizeAnnotation(raw, defaults);
      this._pushAnnotation(annotation, "base");
    }
    if (hasStatus) {
      this.status = {
        title: String(status ?? ""),
        subtitle: String(subtitle ?? ""),
      };
    }
    this.render();
    return this;
  }

  _nextStackStep() {
    this._clearTimer("stack:step");
    this._clearBaseAnnotations();
    this.status = { title: "", subtitle: "" };
    if (this.drawQueue.length === 0) {
      this.drawStep = null;
      this.render();
      return;
    }
    const step = this.drawQueue.shift();
    this.drawStep = step;
    for (const raw of step.items) {
      const annotation = normalizeAnnotation(raw, { durationMs: -1 });
      this._pushAnnotation(annotation, "base");
    }
    if (step.hasStatus) {
      this.status = {
        title: String(step.status ?? ""),
        subtitle: String(step.subtitle ?? ""),
      };
    }
    if (step.durationMs >= 0) {
      this._setTimer("stack:step", () => this._nextStackStep(), step.durationMs);
    }
    this.render();
  }

  advanceDraw() {
    if (!this.drawStep && this.drawQueue.length === 0) return this;
    this._nextStackStep();
    return this;
  }

  setTrackingMode(enabled) {
    this.trackingMode = Boolean(enabled);
    if (!this.trackingMode) this.focus = null;
    this.render();
    return this;
  }

  setTrackingConfig(config = {}) {
    for (const key of ["dwellMs", "transitionMs", "pulseMs", "maxQueue"]) {
      if (config[key] !== undefined && config[key] !== null) {
        const number = Number(config[key]);
        if (Number.isFinite(number)) this.trackingConfig[key] = number;
      }
    }
    return this;
  }

  trackFocus(focus) {
    if (!focus) {
      this.focus = null;
      this.render();
      return null;
    }
    const normalized = {
      label: String(focus.label || focus.resource || "focus"),
      detail: String(focus.detail || ""),
      resource: String(focus.resource || ""),
      source: String(focus.source || "manual"),
      hasBounds: true,
      x: clamp01(focus.x, 0),
      y: clamp01(focus.y, 0),
      w: clamp01(focus.w, 0.1),
      h: clamp01(focus.h, 0.05),
    };
    this.focus = normalized;
    if (this.trackingMode) this.render();
    return normalized;
  }

  clearFocus() {
    this.focus = null;
    this.render();
    return this;
  }

  focusFromSelector(selector, label, detail = "") {
    if (!selector || typeof this.document.querySelector !== "function") return null;
    const element = this.document.querySelector(String(selector));
    if (!element || typeof element.getBoundingClientRect !== "function") return null;
    const rect = element.getBoundingClientRect();
    const docEl = this.document.documentElement;
    const width =
      this.window?.innerWidth || docEl?.clientWidth || 0;
    const height =
      this.window?.innerHeight || docEl?.clientHeight || 0;
    if (width <= 0 || height <= 0) return null;
    return this.trackFocus({
      label: label || String(selector),
      detail,
      resource: String(selector),
      source: "web-dom",
      x: rect.left / width,
      y: rect.top / height,
      w: rect.width / width,
      h: rect.height / height,
    });
  }

  applyRemote(args = {}) {
    if (args.mode !== undefined) this.setDrawMode(args.mode);
    if (args.clear === true) this.clearScreen();
    const items = [];
    if (Array.isArray(args.annotations)) {
      for (const obj of args.annotations) {
        if (obj && typeof obj === "object") items.push({ ...obj });
      }
    }
    if (args.annotation && typeof args.annotation === "object") {
      items.push({ ...args.annotation });
    } else if (typeof args.text === "string" && args.text.length > 0) {
      items.push({ ...args, kind: "text", x: 0.5, y: 0.075, anchor: "top_center" });
    }
    const hasStatus =
      Object.prototype.hasOwnProperty.call(args, "status") ||
      Object.prototype.hasOwnProperty.call(args, "subtitle");
    const durationMs = readDuration(args, -1);
    this.submitDraw(
      items,
      hasStatus,
      args.status ?? "",
      args.subtitle ?? "",
      durationMs
    );
    if (Object.prototype.hasOwnProperty.call(args, "hint")) {
      this.setTakeoverHint(args.hint ?? "");
    }
    if (Object.prototype.hasOwnProperty.call(args, "takeover")) {
      this.setTakeover(Boolean(args.takeover));
    }
    if (Object.prototype.hasOwnProperty.call(args, "visible")) {
      this.setVisible(Boolean(args.visible));
    } else {
      this.showAnnotationLayer();
    }
    return this.state();
  }

  applyTakeover(args = {}) {
    if (Object.prototype.hasOwnProperty.call(args, "hint")) {
      this.setTakeoverHint(args.hint ?? "");
    }
    if (args.annotations || args.annotation || args.text) {
      const items = [];
      if (Array.isArray(args.annotations)) {
        for (const obj of args.annotations) {
          if (obj && typeof obj === "object") items.push(obj);
        }
      }
      if (args.annotation && typeof args.annotation === "object") {
        items.push(args.annotation);
      } else if (typeof args.text === "string" && args.text) {
        items.push({ kind: "text", text: args.text, x: 0.5, y: 0.075, anchor: "top_center" });
      }
      if (items.length) this.setTakeoverAnnotations(items);
    }
    if (args.clearAnnotations === true) this.clearTakeoverAnnotations();
    this.setTakeover(args.enabled !== false);
    return this.state();
  }

  applyTakeoverAnnotation(args = {}) {
    if (args.clear === true) {
      this.clearTakeoverAnnotations();
      return this.state();
    }
    if (Array.isArray(args.annotations)) {
      this.setTakeoverAnnotations(args.annotations);
    } else {
      const single = args.annotation && typeof args.annotation === "object" ? args.annotation : args;
      this.addTakeoverAnnotation(single);
    }
    return this.state();
  }

  applyTracking(args = {}) {
    this.setTrackingConfig(args);
    this.setTrackingMode(args.enabled !== false);
    if (args.clearFocus === true) this.clearFocus();
    return this.state();
  }

  applyFocus(args = {}) {
    if (args.clear === true) {
      this.clearFocus();
      return this.state();
    }
    if (args.selector) {
      this.focusFromSelector(
        args.selector,
        args.label || args.resource || args.selector,
        args.detail || ""
      );
    } else {
      this.trackFocus({
        label: args.label || args.resource || "focus",
        detail: args.detail || "",
        resource: args.resource || "",
        source: args.source || "manual",
        x: args.x ?? 0,
        y: args.y ?? 0,
        w: args.w ?? 0.1,
        h: args.h ?? 0.05,
      });
    }
    return this.state();
  }

  state() {
    const focus = this.trackingMode ? this.focus : null;
    return {
      visible: this.visible,
      annotationVisible: this.visible,
      takeover: this.takeover,
      takeoverHint: this.takeoverHint,
      statusTitle: this.status.title,
      statusSubtitle: this.status.subtitle,
      annotationCount: this.annotations.length,
      annotationIds: this.annotations.map((a) => a.id),
      takeoverAnnotationCount: this.takeoverAnnotations.length,
      takeoverAnnotationIds: this.takeoverAnnotations.map((a) => a.id),
      takeoverAnnotationVisible:
        this.takeover &&
        (this.takeoverAnnotations.length > 0 || Boolean(this.takeoverHint)),
      trackingMode: this.trackingMode,
      focus,
      displayedFocus: focus,
      lastFocus: focus,
      focusQueueLength: 0,
      trackingPhase: focus ? "idle" : "idle",
      trackingConfig: { ...this.trackingConfig },
      drawMode: this.drawMode,
      drawQueueLength: this.drawQueue.length,
      drawStepActive: Boolean(this.drawStep),
      zOrder: { ...LAYER_Z },
      layerZ: { ...LAYER_Z },
    };
  }

  destroy() {
    if (this._destroyed) return;
    this._destroyed = true;
    this._clearTimers("");
    if (this.document.removeEventListener) {
      this.document.removeEventListener("keydown", this._onKeyDown, true);
    }
    if (this.root && this.root.parentNode) {
      this.root.parentNode.removeChild(this.root);
    }
  }
}

export const DEFAULT_OVERLAY_ACTION_NAMES = Object.freeze({
  draw: "annotationDraw",
  remote: "annotationRemote",
  takeover: "annotationTakeover",
  takeoverAnnotation: "annotationTakeoverAnnotation",
  clear: "annotationClear",
  tracking: "annotationTracking",
  state: "annotationState",
  focus: "annotationFocus",
  next: "annotationNext",
});

/**
 * Register overlay-driven action handlers on a PmNode, PmWebBridge, or any
 * object with `registerAction(name, handler)`.
 *
 * Returns the PmWebOverlay instance.
 */
export function registerOverlayActions(target, overlayOrOptions = {}) {
  const overlay =
    overlayOrOptions instanceof PmWebOverlay
      ? overlayOrOptions
      : new PmWebOverlay(overlayOrOptions);
  const names = {
    ...DEFAULT_OVERLAY_ACTION_NAMES,
    ...(overlayOrOptions?.names || {}),
  };
  target.registerAction(names.draw, (args) => overlay.applyRemote(args || {}));
  target.registerAction(names.remote, (args) => overlay.applyRemote(args || {}));
  target.registerAction(names.takeover, (args) => overlay.applyTakeover(args || {}));
  target.registerAction(names.takeoverAnnotation, (args) =>
    overlay.applyTakeoverAnnotation(args || {})
  );
  target.registerAction(names.clear, () => {
    overlay.clearAll();
    return overlay.state();
  });
  target.registerAction(names.tracking, (args) =>
    overlay.applyTracking(args || {})
  );
  target.registerAction(names.state, () => overlay.state());
  target.registerAction(names.focus, (args) => overlay.applyFocus(args || {}));
  target.registerAction(names.next, () => {
    overlay.advanceDraw();
    return overlay.state();
  });
  return overlay;
}
