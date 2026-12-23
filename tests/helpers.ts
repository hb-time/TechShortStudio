import { compileSpec } from "../src/compiler/compile";
import type { Timeline } from "../src/compiler/timeline";
import { formatDiagnostics, type Diagnostic } from "../src/schema/diagnostics";
import codeExecution from "../examples/code-execution.json";
import comparison from "../examples/comparison.json";
import dataStory from "../examples/data-story.json";
import productDemo from "../examples/product-demo.json";
import restApi from "../examples/rest-api.json";
import v02Features from "../examples/v02-features.json";

export const EXAMPLES = {
  "rest-api": restApi,
  comparison,
  "code-execution": codeExecution,
  "product-demo": productDemo,
  "data-story": dataStory,
  "v02-features": v02Features,
} as const;

export type ExampleName = keyof typeof EXAMPLES;

export function clone<T>(value: T): T {
  return structuredClone(value) as T;
}

export function compileOk(raw: unknown): Timeline {
  const result = compileSpec(raw);
  if (!result.ok) {
    throw new Error(`expected ok:\n${formatDiagnostics(result.diagnostics)}`);
  }
  return result.timeline;
}

export function compileDiagnostics(raw: unknown): Diagnostic[] {
  const result = compileSpec(raw);
  return result.diagnostics;
}

export function expectOk(raw: unknown): void {
  const result = compileSpec(raw);
  if (!result.ok) {
    throw new Error(formatDiagnostics(result.diagnostics));
  }
}

/** Deep-typed access to a JSON example without losing its shape. */
export function example<T extends ExampleName>(name: T): (typeof EXAMPLES)[T] {
  return EXAMPLES[name];
}
