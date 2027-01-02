/* eslint-disable no-useless-assignment */
// PM Node Web Remote Bridge: connect a website page to a running PM Node
// over an outbound HTTP long-poll session, so `kind: app` matters can dispatch
// page actions / approval requests to JavaScript without running WASM locally.
//
// Browser action handlers are awaited, so unlike the local WASM SDK they may
// be async functions (fetch, animations, etc.).

import { PmWebError } from "./error.js";

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function normalizeError(err) {
  if (err && typeof err === "object") {
    const out = {
      code: err.code || "app_action_error",
      message: err.message || String(err),
    };
    if (err.details !== undefined) out.details = err.details;
    return out;
  }
  return { code: "app_action_error", message: String(err) };
}

export class PmWebBridge {
  /**
   * @param {object} options
   * @param {string} options.url PM Node base URL, e.g. http://127.0.0.1:8787
   * @param {string} [options.token] node bearer token (`--token`)
   * @param {string} [options.siteId]
   * @param {number} [options.pollWaitMs] long-poll wait (<= 25000, default 20000)
   * @param {object} [options.headers] extra request headers
   * @param {function} [options.onError] error callback
   * @param {function} [options.onState] connection state callback `(state, detail)`
   * @param {function} [options.onJob] optional job observer `(job)`
   */
  constructor(options = {}) {
    if (!options.url) {
      throw new PmWebError(
        "config_error",
        "PmWebBridge requires options.url (PM Node base URL)"
      );
    }
    this.url = String(options.url).replace(/\/+$/, "");
    this.token = options.token || options.nodeToken || "";
    this.siteId = options.siteId || options.site_id || "";
    this.headers = { ...(options.headers || {}) };
    this.pollWaitMs = Math.min(
      Math.max(Number(options.pollWaitMs ?? 20000), 0),
      25000
    );
    this.onError = options.onError || null;
    this.onState = options.onState || null;
    this.onJob = options.onJob || null;
    this.actions = new Map();
    let allowedActions = null;
    if (options.allowedActions instanceof Set) {
      allowedActions = new Set(options.allowedActions);
    } else if (Array.isArray(options.allowedActions)) {
      allowedActions = new Set(options.allowedActions);
    }
    this.allowedActions =
      allowedActions && allowedActions.size > 0 ? allowedActions : null;
    this.approvalHandler = null;
    this.sessionId = null;
    this.serverInfo = null;
    this.running = false;
    this._destroyed = false;
    this._pollAbort = null;
    this._pollPromise = null;
    this._reconnectAttempts = 0;
    this._unloadBound = false;
    this._unloadHandler = null;
  }

  _headers(extra = {}) {
    const headers = { ...this.headers, ...extra };
    if (this.token) headers.Authorization = `Bearer ${this.token}`;
    return headers;
  }

  async _request(path, { method = "GET", body, timeoutMs = 10000, keepalive = false } = {}) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const headers = this._headers(
        body !== undefined ? { "Content-Type": "application/json" } : {}
      );
      const response = await fetch(`${this.url}${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: controller.signal,
        keepalive,
      });
      const text = await response.text();
      let data = null;
      if (text.trim()) {
        try {
          data = JSON.parse(text);
        } catch {
          throw new PmWebError(
            "bridge_bad_response",
            `invalid JSON from PM Node (${method} ${path})`
          );
        }
      }
      if (!response.ok || (data && data.ok === false && data.error)) {
        const error = (data && data.error) || {};
        throw new PmWebError(
          error.code || `http_${response.status}`,
          error.message || `HTTP ${response.status} from PM Node`,
          error.details,
          data
        );
      }
      return data;
    } catch (err) {
      if (err && err.name === "AbortError") {
        throw new PmWebError("bridge_timeout", `request timed out: ${method} ${path}`);
      }
      if (err instanceof PmWebError) throw err;
      throw new PmWebError(
        "bridge_unreachable",
        `cannot reach PM Node at ${this.url}: ${err?.message || String(err)}`
      );
    } finally {
      clearTimeout(timer);
    }
  }

  registerAction(name, handler) {
    if (typeof name !== "string" || !name.trim()) {
      throw new PmWebError("invalid_request", "action name must not be empty");
    }
    if (typeof handler !== "function") {
      throw new PmWebError("invalid_request", "action handler must be a function");
    }
    const actionName = name.trim();
    if (this.allowedActions && !this.allowedActions.has(actionName)) {
      throw new PmWebError(
        "action_not_allowed",
        `web bridge action '${actionName}' is not in the allowedActions list`
      );
    }
    this.actions.set(actionName, handler);
    if (this.sessionId) {
      this._syncActions().catch((err) => this._reportError(err));
    }
    return this;
  }

  unregisterAction(name) {
    const removed = this.actions.delete(String(name ?? "").trim());
    if (this.sessionId) {
      this._syncActions().catch((err) => this._reportError(err));
    }
    return removed;
  }

  clearActions() {
    this.actions.clear();
    if (this.sessionId) {
      this._syncActions().catch((err) => this._reportError(err));
    }
    return this;
  }

  /** Alias for compatibility with registerDomActions(node). */
  action(name, handler) {
    return this.registerAction(name, handler);
  }

  registerApprovalHandler(handler) {
    if (typeof handler !== "function") {
      throw new PmWebError("invalid_request", "approval handler must be a function");
    }
    this.approvalHandler = handler;
    if (this.sessionId) {
      this._syncActions().catch((err) => this._reportError(err));
    }
    return this;
  }

  clearApprovalHandler() {
    this.approvalHandler = null;
    if (this.sessionId) {
      this._syncActions().catch((err) => this._reportError(err));
    }
    return this;
  }

  async _register() {
    const data = await this._request("/v1/web/bridge/register", {
      method: "POST",
      body: {
        actions: [...this.actions.keys()],
        approval: typeof this.approvalHandler === "function",
        siteId: this.siteId || undefined,
      },
    });
    this.sessionId = data.session_id;
    this.serverInfo = {
      node_id: data.node_id,
      pack: data.pack,
      app_actions: data.app_actions || [],
      ttl_ms: data.ttl_ms,
      poll_wait_ms_default: data.poll_wait_ms_default,
    };
    return data;
  }

  async _syncActions() {
    if (!this.sessionId) return;
    await this._request(
      `/v1/web/bridge/${encodeURIComponent(this.sessionId)}/actions`,
      {
        method: "POST",
        body: {
          actions: [...this.actions.keys()],
          approval: typeof this.approvalHandler === "function",
        },
      }
    );
  }

  /**
   * Connect the site to PM Node and start the long-poll loop.
   * Registered actions/approval at call time are included in the handshake.
   */
  async connect({ actions, approvalHandler } = {}) {
    if (actions && typeof actions === "object") {
      for (const [name, handler] of Object.entries(actions)) {
        this.registerAction(name, handler);
      }
    }
    if (typeof approvalHandler === "function") {
      this.registerApprovalHandler(approvalHandler);
    }
    if (this._destroyed) {
      throw new PmWebError("bridge_destroyed", "this PmWebBridge was destroyed");
    }
    if (this.sessionId) return this.info();
    const data = await this._register();
    this.running = true;
    this._reconnectAttempts = 0;
    this._emitState("connected", data);
    this._bindUnload();
    this._pollPromise = this._pollLoop();
    return this.info();
  }

  /** Convenience: create + connect. */
  static async connect(options = {}) {
    const bridge = new PmWebBridge(options);
    await bridge.connect({
      actions: options.actions,
      approvalHandler: options.approvalHandler,
    });
    return bridge;
  }

  info() {
    return {
      connected: Boolean(this.running && this.sessionId),
      session_id: this.sessionId,
      node_id: this.serverInfo?.node_id,
      pack: this.serverInfo?.pack,
      app_actions: this.serverInfo?.app_actions || [],
      actions: [...this.actions.keys()],
      allowed_actions: this.allowedActions ? [...this.allowedActions] : null,
      approval: typeof this.approvalHandler === "function",
    };
  }

  _emitState(state, detail) {
    try {
      this.onState?.(state, detail);
    } catch {
      // ignore observer errors
    }
  }

  _reportError(err) {
    try {
      this.onError?.(err);
    } catch {
      // ignore observer errors
    }
  }

  async _pollOnce() {
    const controller = new AbortController();
    this._pollAbort = controller;
    try {
      const response = await fetch(
        `${this.url}/v1/web/bridge/${encodeURIComponent(this.sessionId)}/poll?wait_ms=${this.pollWaitMs}`,
        {
          method: "GET",
          headers: this._headers(),
          signal: controller.signal,
        }
      );
      const text = await response.text();
      let data = null;
      if (text.trim()) {
        try {
          data = JSON.parse(text);
        } catch {
          throw new PmWebError("bridge_bad_response", "invalid JSON from bridge poll");
        }
      }
      if (!response.ok || (data && data.ok === false && data.error)) {
        const error = (data && data.error) || {};
        throw new PmWebError(
          error.code || `http_${response.status}`,
          error.message || `HTTP ${response.status} from bridge poll`,
          error.details,
          data
        );
      }
      return data?.job || null;
    } catch (err) {
      if (err && err.name === "AbortError") {
        throw new PmWebError("aborted", "poll aborted");
      }
      if (err instanceof PmWebError) throw err;
      throw new PmWebError(
        "bridge_unreachable",
        `bridge poll failed: ${err?.message || String(err)}`
      );
    } finally {
      if (this._pollAbort === controller) this._pollAbort = null;
    }
  }

  async _pollLoop() {
    while (this.running && !this._destroyed) {
      let job = null;
      try {
        if (!this.sessionId) {
          const data = await this._register();
          this._emitState("reconnected", data);
        }
        job = await this._pollOnce();
        this._reconnectAttempts = 0;
      } catch (err) {
        if (!this.running || this._destroyed || err?.code === "aborted") break;
        this._reportError(err);
        if (
          err?.code === "web_bridge_session_not_found" ||
          err?.code === "not_found" ||
          err?.code === "http_404"
        ) {
          this.sessionId = null;
        }
        this._emitState("reconnecting", err);
        const delay = Math.min(
          500 * Math.pow(2, Math.min(this._reconnectAttempts, 5)),
          15000
        );
        this._reconnectAttempts += 1;
        await sleep(delay);
        continue;
      }
      if (job) {
        await this._handleJob(job);
      }
    }
    this._emitState("stopped");
  }

  async _handleJob(job) {
    try {
      this.onJob?.(job);
    } catch {
      // ignore observer errors
    }
    const jobId = job.job_id;
    const ctx = { bridge: this, job, action: job.action };
    try {
      if (job.type === "approval") {
        if (typeof this.approvalHandler !== "function") {
          throw new PmWebError(
            "approval_unavailable",
            "no approval handler registered in the browser bridge"
          );
        }
        const result = await this.approvalHandler(job.action, job.args || {}, ctx);
        await this._postResult({
          job_id: jobId,
          ok: true,
          output: Boolean(result),
        });
        return;
      }
      if (this.allowedActions && !this.allowedActions.has(job.action)) {
        throw new PmWebError(
          "action_not_allowed",
          `web bridge action '${job.action}' is not allowed`
        );
      }
      const handler = this.actions.get(job.action);
      if (!handler) {
        throw new PmWebError(
          "app_action_not_registered",
          `web bridge action '${job.action}' is not registered`
        );
      }
      const result = await handler(job.args || {}, ctx);
      if (
        result &&
        typeof result === "object" &&
        result.ok === false &&
        result.error
      ) {
        await this._postResult({
          job_id: jobId,
          ok: false,
          error: normalizeError(result.error),
        });
      } else {
        await this._postResult({
          job_id: jobId,
          ok: true,
          output: result === undefined ? null : result,
        });
      }
    } catch (err) {
      const error =
        job.type === "approval"
          ? {
              ...normalizeError(err),
              code: "approval_error",
            }
          : normalizeError(err);
      try {
        await this._postResult({ job_id: jobId, ok: false, error });
      } catch (postErr) {
        this._reportError(postErr);
      }
    }
  }

  async _postResult(payload) {
    if (!this.sessionId) return;
    await this._request(
      `/v1/web/bridge/${encodeURIComponent(this.sessionId)}/result`,
      { method: "POST", body: payload }
    );
  }

  /** Convenience: invoke a matter on this PM Node via `/v1/execute`. */
  async invoke(matter, args = {}, options = {}) {
    return await this._request("/v1/execute", {
      method: "POST",
      body: {
        apiVersion: "pm.exec/v1",
        request_id: options.requestId,
        matter,
        args,
      },
    });
  }

  async disconnect({ unregister = true } = {}) {
    this.running = false;
    if (this._pollAbort) {
      try {
        this._pollAbort.abort();
      } catch {
        // ignore
      }
      this._pollAbort = null;
    }
    const id = this.sessionId;
    this.sessionId = null;
    this._unbindUnload();
    if (id && unregister) {
      try {
        await this._request(
          `/v1/web/bridge/${encodeURIComponent(id)}/unregister`,
          { method: "POST", body: {}, timeoutMs: 3000 }
        );
      } catch {
        // best effort
      }
    }
    this._emitState("disconnected");
  }

  async destroy() {
    if (this._destroyed) return;
    await this.disconnect();
    this._destroyed = true;
    this.actions.clear();
    this.approvalHandler = null;
  }

  _bindUnload() {
    if (this._unloadBound || typeof window === "undefined") return;
    this._unloadBound = true;
    this._unloadHandler = () => this._sendUnregisterOnUnload();
    window.addEventListener("pagehide", this._unloadHandler);
  }

  _unbindUnload() {
    if (!this._unloadBound || typeof window === "undefined") return;
    if (this._unloadHandler) {
      window.removeEventListener("pagehide", this._unloadHandler);
    }
    this._unloadBound = false;
    this._unloadHandler = null;
  }

  _sendUnregisterOnUnload() {
    const id = this.sessionId;
    if (!id) return;
    this.running = false;
    this.sessionId = null;
    try {
      fetch(`${this.url}/v1/web/bridge/${encodeURIComponent(id)}/unregister`, {
        method: "POST",
        headers: this._headers({ "Content-Type": "application/json" }),
        body: "{}",
        keepalive: true,
      });
    } catch {
      // best effort
    }
  }
}

export async function connectPmWebBridge(options = {}) {
  return await PmWebBridge.connect(options);
}
