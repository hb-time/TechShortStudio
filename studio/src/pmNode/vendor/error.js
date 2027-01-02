// Mirrors PmWebError from PM Node web SDK (hb-pm-node/web/src/index.js).
export class PmWebError extends Error {
  constructor(code, message, details = undefined, envelope = undefined) {
    super(message || code || "PM Web error");
    this.name = "PmWebError";
    this.code = code || "error";
    this.details = details;
    this.envelope = envelope;
  }
}
