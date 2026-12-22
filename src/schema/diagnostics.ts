export type DiagnosticSeverity = "error" | "warning";

export interface Diagnostic {
  severity: DiagnosticSeverity;
  code: string;
  message: string;
  /** Dotted path into the raw JSON, e.g. scenes[2].actions[1].atFrame */
  path?: string;
  sceneId?: string;
  actionId?: string;
  elementId?: string;
}

export function formatDiagnostic(d: Diagnostic): string {
  const where = d.sceneId
    ? ` [scene ${d.sceneId}${d.actionId ? ` / action ${d.actionId}` : ""}${
        d.elementId ? ` / element ${d.elementId}` : ""
      }]`
    : "";
  const path = d.path ? ` (${d.path})` : "";
  return `${d.severity === "error" ? "ERROR" : "WARN "} ${d.code}${where}${path}: ${d.message}`;
}

export function formatDiagnostics(diagnostics: Diagnostic[]): string {
  return diagnostics.map(formatDiagnostic).join("\n");
}

export function hasErrors(diagnostics: Diagnostic[]): boolean {
  return diagnostics.some((d) => d.severity === "error");
}
