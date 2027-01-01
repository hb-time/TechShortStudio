/**
 * Safe numeric parameter bindings.
 *
 * Expressions are parsed by a small recursive-descent evaluator; no eval,
 * Function constructor, property access or dynamic imports are involved.
 * Supported: numbers, identifiers (other binding ids), + - * / % ^, unary
 * +/-, comparisons, && / ||, ternary ?:, parentheses and a fixed whitelist of
 * math functions. Dependencies are evaluated in topological order; cycles,
 * missing targets, invalid syntax and non-finite results become diagnostics
 * and never leave a partially-written target.
 */
import type { VideoSpec } from "../schema/spec";
import type { BindingTarget, ParameterBinding } from "../schema/bindings";
import type { Diagnostic } from "../schema/diagnostics";
import type { SceneSpec } from "../schema/scene";
import type { SvgElement } from "../schema/elements";

export interface BindingResolution {
  ok: boolean;
  spec: VideoSpec;
  diagnostics: Diagnostic[];
  values: Record<string, number>;
  order: string[];
  refs: Record<string, string[]>;
}

const CONSTANTS: Record<string, number> = {
  pi: Math.PI,
  e: Math.E,
  tau: Math.PI * 2,
};

const FUNCTIONS: Record<string, (...args: number[]) => number> = {
  abs: (x) => Math.abs(x),
  ceil: (x) => Math.ceil(x),
  floor: (x) => Math.floor(x),
  round: (x, digits = 0) => {
    const factor = 10 ** Math.trunc(digits);
    return Math.round(x * factor) / factor;
  },
  sqrt: (x) => Math.sqrt(x),
  pow: (x, y) => x ** y,
  min: (...values) => Math.min(...values),
  max: (...values) => Math.max(...values),
  clamp: (x, lo, hi) => Math.min(hi, Math.max(lo, x)),
  sin: (x) => Math.sin(x),
  cos: (x) => Math.cos(x),
  tan: (x) => Math.tan(x),
  atan2: (y, x) => Math.atan2(y, x),
  sign: (x) => Math.sign(x),
  lerp: (a, b, t) => a + (b - a) * t,
};

type Token =
  | { kind: "number"; value: number; pos: number }
  | { kind: "ident"; value: string; pos: number }
  | { kind: "op"; value: string; pos: number }
  | { kind: "end"; pos: number };

function tokenize(source: string): Token[] {
  const tokens: Token[] = [];
  let index = 0;
  while (index < source.length) {
    const ch = source[index] as string;
    if (/\s/.test(ch)) {
      index += 1;
      continue;
    }
    if (/[0-9.]/.test(ch)) {
      const match = /^(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/.exec(source.slice(index));
      if (!match) throw new Error(`位置 ${index} 的数字格式无效`);
      const value = Number(match[0]);
      if (!Number.isFinite(value)) throw new Error(`位置 ${index} 的数字不是有限值`);
      tokens.push({ kind: "number", value, pos: index });
      index += match[0].length;
      continue;
    }
    if (/[A-Za-z_]/.test(ch)) {
      const match = /^[A-Za-z_][A-Za-z0-9_]*/.exec(source.slice(index));
      const value = match![0];
      tokens.push({ kind: "ident", value, pos: index });
      index += value.length;
      continue;
    }
    const two = source.slice(index, index + 2);
    if (["<=", ">=", "==", "!=", "&&", "||"].includes(two)) {
      tokens.push({ kind: "op", value: two, pos: index });
      index += 2;
      continue;
    }
    if ("+-*/%^()<>!?:,".includes(ch)) {
      tokens.push({ kind: "op", value: ch, pos: index });
      index += 1;
      continue;
    }
    throw new Error(`位置 ${index} 出现不支持的字符 "${ch}"`);
  }
  tokens.push({ kind: "end", pos: source.length });
  return tokens;
}


/** Statically collect identifier references (excluding constants and function calls). */
export function expressionReferences(source: string): string[] {
  const tokens = tokenize(source);
  const refs = new Set<string>();
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index] as Token;
    if (token.kind !== "ident") continue;
    if (Object.prototype.hasOwnProperty.call(CONSTANTS, token.value)) continue;
    const next = tokens[index + 1];
    if (next && next.kind === "op" && next.value === "(") continue;
    refs.add(token.value);
  }
  return [...refs];
}

export interface ParsedExpression {
  value: number;
  refs: string[];
}

/** Parse and evaluate a restricted numeric expression against a variable map. */
export function evaluateExpression(source: string, variables: Record<string, number> = {}): ParsedExpression {
  const tokens = tokenize(source);
  let cursor = 0;
  const refs = new Set<string>();
  const peek = (): Token => tokens[cursor] as Token;
  const consume = (): Token => tokens[cursor++] as Token;
  const isOp = (value: string): boolean => {
    const token = peek();
    return token.kind === "op" && token.value === value;
  };
  const expectOp = (value: string): void => {
    if (!isOp(value)) throw new Error(`缺少 "${value}"`);
    consume();
  };

  const parseTernary = (): number => {
    const condition = parseOr();
    if (isOp("?")) {
      consume();
      const yes = parseTernary();
      expectOp(":");
      const no = parseTernary();
      return condition ? yes : no;
    }
    return condition;
  };
  const parseOr = (): number => {
    let left = parseAnd();
    while (isOp("||")) {
      consume();
      const right = parseAnd();
      left = left !== 0 || right !== 0 ? 1 : 0;
    }
    return left;
  };
  const parseAnd = (): number => {
    let left = parseComparison();
    while (isOp("&&")) {
      consume();
      const right = parseComparison();
      left = left !== 0 && right !== 0 ? 1 : 0;
    }
    return left;
  };
  const parseComparison = (): number => {
    let left = parseAdditive();
    while (peek().kind === "op" && ["<", "<=", ">", ">=", "==", "!="].includes((peek() as { value: string }).value)) {
      const op = (consume() as { value: string }).value;
      const right = parseAdditive();
      if (op === "<") left = left < right ? 1 : 0;
      else if (op === "<=") left = left <= right ? 1 : 0;
      else if (op === ">") left = left > right ? 1 : 0;
      else if (op === ">=") left = left >= right ? 1 : 0;
      else if (op === "==") left = left === right ? 1 : 0;
      else left = left !== right ? 1 : 0;
    }
    return left;
  };
  const parseAdditive = (): number => {
    let left = parseMultiplicative();
    while (isOp("+") || isOp("-")) {
      const op = (consume() as { value: string }).value;
      const right = parseMultiplicative();
      left = op === "+" ? left + right : left - right;
    }
    return left;
  };
  const parseMultiplicative = (): number => {
    let left = parseUnary();
    while (isOp("*") || isOp("/") || isOp("%")) {
      const op = (consume() as { value: string }).value;
      const right = parseUnary();
      if ((op === "/" || op === "%") && right === 0) throw new Error("除数不能为 0");
      left = op === "*" ? left * right : op === "/" ? left / right : left % right;
    }
    return left;
  };
  const parseUnary = (): number => {
    if (isOp("+")) {
      consume();
      return parseUnary();
    }
    if (isOp("-")) {
      consume();
      return -parseUnary();
    }
    if (isOp("!")) {
      consume();
      return parseUnary() === 0 ? 1 : 0;
    }
    return parsePower();
  };
  const parsePower = (): number => {
    const base = parsePrimary();
    if (isOp("^")) {
      consume();
      const exponent = parseUnary();
      return base ** exponent;
    }
    return base;
  };
  const parsePrimary = (): number => {
    const token = consume();
    switch (token.kind) {
      case "number":
        return token.value;
      case "ident": {
        if (isOp("(")) {
          consume();
          const args: number[] = [];
          if (!isOp(")")) {
            for (;;) {
              args.push(parseTernary());
              if (isOp(",")) {
                consume();
                continue;
              }
              break;
            }
          }
          expectOp(")");
          const fn = FUNCTIONS[token.value];
          if (!fn) throw new Error(`未知函数 ${token.value}`);
          const value = fn(...args);
          if (!Number.isFinite(value)) throw new Error(`${token.value} 的结果不是有限值`);
          return value;
        }
        const name = token.value;
        if (Object.prototype.hasOwnProperty.call(CONSTANTS, name)) return CONSTANTS[name] as number;
        if (Object.prototype.hasOwnProperty.call(variables, name)) {
          refs.add(name);
          const value = variables[name] as number;
          if (!Number.isFinite(value)) throw new Error(`变量 ${name} 不是有限值`);
          return value;
        }
        throw new Error(`未知变量 ${name}`);
      }
      case "op": {
        if (token.value === "(") {
          const value = parseTernary();
          expectOp(")");
          return value;
        }
        throw new Error(`位置 ${token.pos} 出现意外的 "${token.value}"`);
      }
      case "end":
        throw new Error("表达式不完整");
    }
  };

  const value = parseTernary();
  if (peek().kind !== "end") throw new Error(`位置 ${peek().pos} 有多余内容`);
  if (!Number.isFinite(value)) throw new Error("表达式结果不是有限值");
  return { value, refs: [...refs] };
}

function findScene(spec: VideoSpec, sceneId: string): SceneSpec | undefined {
  return spec.scenes.find((scene) => scene.id === sceneId);
}

function findSvg(scene: SceneSpec, elementId: string): SvgElement | null {
  const element = scene.elements.find((item) => item.id === elementId);
  return element?.type === "svg" ? element : null;
}

function findNode(nodes: SvgElement["nodes"], nodeId: string): SvgElement["nodes"][number] | null {
  for (const node of nodes) {
    if (node.id === nodeId) return node;
    const nested = findNode(node.children, nodeId);
    if (nested) return nested;
  }
  return null;
}

/** Read the current numeric value at a binding target, or null when missing/non-numeric. */
export function readBindingTarget(spec: VideoSpec, target: BindingTarget): number | null {
  const scene = findScene(spec, target.sceneId);
  if (!scene) return null;
  if (target.kind === "svgKeyframe") {
    const element = findSvg(scene, target.elementId);
    if (!element) return null;
    const track = element.tracks.find((item) => item.id === target.trackId);
    const key = track?.keyframes.find((item) => item.frame === target.frame);
    return key && typeof key.value === "number" && Number.isFinite(key.value) ? key.value : null;
  }
  if (target.kind === "svgNodeProperty") {
    const element = findSvg(scene, target.elementId);
    if (!element) return null;
    const node = findNode(element.nodes, target.nodeId);
    if (!node) return null;
    const value = node.transform[target.property];
    return typeof value === "number" && Number.isFinite(value) ? value : null;
  }
  const element = scene.elements.find((item) => item.id === target.elementId);
  if (!element) return null;
  const value = element.rect[target.property];
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** Write a numeric value to a binding target. Returns false when the target is missing. */
export function writeBindingTarget(spec: VideoSpec, target: BindingTarget, value: number): boolean {
  const scene = findScene(spec, target.sceneId);
  if (!scene) return false;
  if (target.kind === "svgKeyframe") {
    const element = findSvg(scene, target.elementId);
    if (!element) return false;
    const track = element.tracks.find((item) => item.id === target.trackId);
    const key = track?.keyframes.find((item) => item.frame === target.frame);
    if (!key || typeof key.value !== "number") return false;
    key.value = value;
    return true;
  }
  if (target.kind === "svgNodeProperty") {
    const element = findSvg(scene, target.elementId);
    if (!element) return false;
    const node = findNode(element.nodes, target.nodeId);
    if (!node) return false;
    node.transform[target.property] = value;
    return true;
  }
  const element = scene.elements.find((item) => item.id === target.elementId);
  if (!element) return false;
  if (target.property === "w" || target.property === "h") {
    if (value <= 0) return false;
  }
  element.rect[target.property] = value;
  return true;
}

function targetLabel(binding: ParameterBinding): string {
  const t = binding.target;
  if (t.kind === "svgKeyframe") return `${t.sceneId}/${t.elementId}/${t.trackId}@f${t.frame}`;
  if (t.kind === "svgNodeProperty") return `${t.sceneId}/${t.elementId}/${t.nodeId}.${t.property}`;
  return `${t.sceneId}/${t.elementId}.rect.${t.property}`;
}

function diagnostic(binding: ParameterBinding, code: string, message: string): Diagnostic {
  return {
    severity: "error",
    code,
    message: `${binding.id}: ${message}`,
    path: "bindings",
  };
}

/**
 * Resolve all enabled bindings on a cloned spec.
 *
 * Root bindings expose their target's current numeric value; derived bindings
 * evaluate their expression using already-resolved binding ids. Any error is
 * reported as a diagnostic and `ok` is false; valid bindings still resolve.
 */
export function resolveBindings(spec: VideoSpec): BindingResolution {
  const next = structuredClone(spec) as VideoSpec;
  const bindings = next.bindings ?? [];
  const diagnostics: Diagnostic[] = [];
  const values: Record<string, number> = {};
  const refs: Record<string, string[]> = {};
  const order: string[] = [];
  const byId = new Map<string, ParameterBinding>();
  const enabled = new Map<string, ParameterBinding>();

  for (const binding of bindings) {
    if (byId.has(binding.id)) {
      diagnostics.push(diagnostic(binding, "BINDING_DUPLICATE", "绑定 id 重复"));
      continue;
    }
    byId.set(binding.id, binding);
    if (binding.enabled !== false) enabled.set(binding.id, binding);
  }

  // Validate targets and parse expressions before graph resolution.
  const parsed = new Map<string, { refs: string[]; expression: string | null }>();
  for (const binding of enabled.values()) {
    const current = readBindingTarget(next, binding.target);
    if (current === null) {
      diagnostics.push(diagnostic(binding, "BINDING_TARGET", `目标不存在或不是数值: ${targetLabel(binding)}`));
      continue;
    }
    const expression = binding.expression?.trim() ?? "";
    if (!expression) {
      parsed.set(binding.id, { refs: [], expression: null });
      continue;
    }
    try {
      const tokenRefs = expressionReferences(expression);
      const unknown = tokenRefs.filter((ref) => !byId.has(ref) && !enabled.has(ref));
      if (unknown.length > 0) throw new Error(`未知绑定 ${unknown.join(", ")}`);
      const disabledRefs = tokenRefs.filter((ref) => !enabled.has(ref));
      if (disabledRefs.length > 0) throw new Error(`引用了已禁用绑定 ${disabledRefs.join(", ")}`);
      const probe: Record<string, number> = {};
      for (const other of enabled.keys()) probe[other] = 0;
      // Validate syntax/functions/arity path with zero-valued variables; the
      // real values are evaluated later in topological order.
      evaluateExpression(expression, probe);
      parsed.set(binding.id, { refs: tokenRefs, expression });
    } catch (error) {
      diagnostics.push(diagnostic(binding, "BINDING_EXPRESSION", (error as Error).message));
    }
  }

  // Cycle detection (three-color DFS) over parsed dependencies.
  const state = new Map<string, 0 | 1 | 2>();
  const visit = (id: string, stack: string[]): void => {
    const mark = state.get(id) ?? 0;
    if (mark === 2) return;
    if (mark === 1) {
      const start = stack.indexOf(id);
      const cycle = [...stack.slice(start), id].join(" → ");
      const binding = byId.get(id);
      if (binding) diagnostics.push(diagnostic(binding, "BINDING_CYCLE", `循环依赖: ${cycle}`));
      return;
    }
    state.set(id, 1);
    stack.push(id);
    for (const ref of parsed.get(id)?.refs ?? []) visit(ref, stack);
    stack.pop();
    state.set(id, 2);
  };
  for (const id of parsed.keys()) visit(id, []);

  const hasCycle = diagnostics.some((item) => item.code === "BINDING_CYCLE");
  if (hasCycle) {
    return { ok: false, spec: next, diagnostics, values, order, refs };
  }

  // Evaluate in topological order, writing valid results to the cloned spec.
  const done = new Set<string>();
  const resolveOne = (id: string): void => {
    if (done.has(id)) return;
    const binding = enabled.get(id);
    const entry = parsed.get(id);
    if (!binding || !entry) return;
    for (const ref of entry.refs) resolveOne(ref);
    const current = readBindingTarget(next, binding.target);
    if (current === null) return;
    let value = current;
    if (entry.expression !== null) {
      try {
        const variables: Record<string, number> = {};
        for (const ref of entry.refs) variables[ref] = values[ref] as number;
        value = evaluateExpression(entry.expression, variables).value;
      } catch (error) {
        diagnostics.push(diagnostic(binding, "BINDING_EXPRESSION", (error as Error).message));
        done.add(id);
        return;
      }
      if (!Number.isFinite(value)) {
        diagnostics.push(diagnostic(binding, "BINDING_NON_FINITE", "结果不是有限值"));
        done.add(id);
        return;
      }
      if (!writeBindingTarget(next, binding.target, value)) {
        diagnostics.push(diagnostic(binding, "BINDING_TARGET", `无法写入目标: ${targetLabel(binding)}`));
        done.add(id);
        return;
      }
    }
    values[id] = value;
    refs[id] = [...entry.refs];
    order.push(id);
    done.add(id);
  };
  for (const id of parsed.keys()) resolveOne(id);

  return {
    ok: !diagnostics.some((item) => item.severity === "error"),
    spec: next,
    diagnostics,
    values,
    order,
    refs,
  };
}

/** Build a deterministic dependency graph for the Studio dependency view. */
export function bindingGraph(spec: VideoSpec): {
  nodes: { id: string; label: string; value: number | null; expression: string | null; enabled: boolean; target: BindingTarget }[];
  edges: { from: string; to: string }[];
  diagnostics: Diagnostic[];
} {
  const resolution = resolveBindings(spec);
  const bindings = spec.bindings ?? [];
  const nodes = bindings.map((binding) => ({
    id: binding.id,
    label: binding.label ?? binding.id,
    value: resolution.values[binding.id] ?? readBindingTarget(spec, binding.target),
    expression: binding.expression?.trim() || null,
    enabled: binding.enabled !== false,
    target: binding.target,
  }));
  const edges: { from: string; to: string }[] = [];
  for (const [to, deps] of Object.entries(resolution.refs)) {
    for (const from of deps) edges.push({ from, to });
  }
  return { nodes, edges, diagnostics: resolution.diagnostics };
}
