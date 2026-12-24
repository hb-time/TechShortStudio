import type { SvgDefs, SvgElementData, SvgGradient, SvgMask, SvgNode, SvgStyle, SvgTransform } from "../schema/svg";
import { parsePathData, parsePoints } from "./path";

/**
 * Safe local SVG importer.
 *
 * Parses the supported SVG subset into the editable node tree, strips scripts,
 * event handlers, CSS/SMIL animation, external references and foreign content,
 * and rejects malformed or dangerous input instead of trusting it.
 */
export class SvgImportError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SvgImportError";
  }
}

interface XmlNode {
  tag: string;
  attrs: Record<string, string>;
  children: XmlNode[];
  text: string;
  parent: XmlNode | null;
}

const MAX_XML_BYTES = 2 * 1024 * 1024;
const MAX_NODES = 2000;
const FORBIDDEN_TAGS = new Set(["script", "style", "foreignobject", "iframe", "animate", "animatemotion", "animatetransform", "set", "use", "image", "filter", "feimage"]);
const FORBIDDEN_ATTRS = new Set(["href", "xlink:href", "src", "style", "class", "filter", "onload", "onerror", "onclick", "onmouseover", "onmouseout", "onfocus", "onblur"]);

const ALLOWED_TAGS = new Set([
  "svg",
  "g",
  "path",
  "rect",
  "circle",
  "ellipse",
  "line",
  "polyline",
  "polygon",
  "text",
  "defs",
  "lineargradient",
  "radialgradient",
  "stop",
  "clippath",
  "mask",
  "title",
  "desc",
]);

function decodeEntities(value: string): string {
  return value.replace(/&(#x?[0-9a-f]+|amp|lt|gt|quot|apos);/gi, (all, entity: string) => {
    if (entity === "amp") return "&";
    if (entity === "lt") return "<";
    if (entity === "gt") return ">";
    if (entity === "quot") return '"';
    if (entity === "apos") return "'";
    const number = entity.startsWith("#x") ? parseInt(entity.slice(2), 16) : parseInt(entity.slice(1), 10);
    if (Number.isFinite(number)) return String.fromCodePoint(number);
    return all;
  });
}

function parseXml(source: string): XmlNode {
  if (source.length > MAX_XML_BYTES) throw new SvgImportError(`SVG 超过 ${MAX_XML_BYTES / 1024}KB 限制`);
  if (/<!DOCTYPE|<!ENTITY|<!\[CDATA/i.test(source)) throw new SvgImportError("SVG 包含 DOCTYPE/ENTITY/CDATA，已拒绝");
  const root: XmlNode = { tag: "#root", attrs: {}, children: [], text: "", parent: null };
  let current = root;
  let index = 0;
  let nodeCount = 0;
  while (index < source.length) {
    const open = source.indexOf("<", index);
    if (open < 0) {
      current.text += decodeEntities(source.slice(index));
      break;
    }
    current.text += decodeEntities(source.slice(index, open));
    if (source.startsWith("<!--", open)) {
      const end = source.indexOf("-->", open + 4);
      if (end < 0) throw new SvgImportError("SVG 注释未闭合");
      index = end + 3;
      continue;
    }
    if (source.startsWith("<?", open)) {
      const end = source.indexOf("?>", open + 2);
      if (end < 0) throw new SvgImportError("SVG 处理指令未闭合");
      index = end + 2;
      continue;
    }
    // Find the closing '>' respecting quoted attribute values.
    let end = open + 1;
    let quote: string | null = null;
    for (; end < source.length; end += 1) {
      const char = source[end] as string;
      if (quote) {
        if (char === quote) quote = null;
      } else if (char === '"' || char === "'") quote = char;
      else if (char === ">") break;
    }
    if (end >= source.length) throw new SvgImportError("SVG 标签未闭合");
    const raw = source.slice(open + 1, end).trim();
    const closing = raw.startsWith("/");
    if (closing) {
      const name = raw.slice(1).trim().toLowerCase();
      if (!current || current.tag.toLowerCase() !== name) throw new SvgImportError(`SVG 结束标签不匹配: </${name}>`);
      current = current.parent ?? root;
      index = end + 1;
      continue;
    }
    const selfClosing = raw.endsWith("/");
    const body = selfClosing ? raw.slice(0, -1).trim() : raw;
    const space = body.search(/\s/);
    const name = (space < 0 ? body : body.slice(0, space)).toLowerCase();
    const attrs: Record<string, string> = {};
    if (space >= 0) {
      const attrText = body.slice(space + 1);
      const attrRegex = /([A-Za-z_:][A-Za-z0-9_.:-]*)\s*=\s*("[^"]*"|'[^']*')/g;
      let consumed = 0;
      let match: RegExpExecArray | null;
      while ((match = attrRegex.exec(attrText))) {
        if (match.index > consumed && attrText.slice(consumed, match.index).trim() !== "") {
          throw new SvgImportError(`SVG 属性格式无效: ${attrText.slice(consumed, match.index).trim()}`);
        }
        const key = (match[1] as string).toLowerCase();
        const value = decodeEntities((match[2] as string).slice(1, -1));
        if (FORBIDDEN_ATTRS.has(key) || key.startsWith("on")) throw new SvgImportError(`SVG 属性 ${key} 被禁止`);
        if (/javascript:|data:/i.test(value)) throw new SvgImportError("SVG 属性包含 javascript:/data: 链接");
        if (/url\(\s*['"]?https?:/i.test(value)) throw new SvgImportError("SVG 属性引用外部 URL");
        attrs[key] = value;
        consumed = match.index + match[0].length;
      }
      if (consumed === 0 && attrText.trim() !== "") throw new SvgImportError("SVG 属性无法解析");
      if (consumed < attrText.length && attrText.slice(consumed).trim() !== "") throw new SvgImportError("SVG 属性尾部无法解析");
    }
    if (!ALLOWED_TAGS.has(name) && name !== "svg") throw new SvgImportError(`不支持的 SVG 标签 <${name}>`);
    if (FORBIDDEN_TAGS.has(name)) throw new SvgImportError(`SVG 标签 <${name}> 被禁止`);
    nodeCount += 1;
    if (nodeCount > MAX_NODES) throw new SvgImportError(`SVG 节点超过 ${MAX_NODES} 个`);
    const node: XmlNode = { tag: name === "svg" ? "svg" : name, attrs, children: [], text: "", parent: current };
    current.children.push(node);
    if (!selfClosing) current = node;
    index = end + 1;
  }
  const svg = root.children.find((child) => child.tag === "svg");
  if (!svg) throw new SvgImportError("缺少 <svg> 根节点");
  return svg;
}

function numberAttr(attrs: Record<string, string>, key: string): number | undefined {
  const raw = attrs[key];
  if (raw === undefined) return undefined;
  const value = Number(raw);
  if (!Number.isFinite(value)) throw new SvgImportError(`属性 ${key}=${raw} 不是有限数字`);
  return value;
}

function paintValue(value: string, idMap: Map<string, string>): string {
  if (value === "currentColor") return "#111111";
  if (value.includes("url(")) {
    const match = value.match(/url\(\s*#([^)]+)\)/);
    if (!match) throw new SvgImportError(`不支持的 paint ${value}`);
    const mapped = idMap.get(match[1] as string);
    if (!mapped) throw new SvgImportError(`SVG 引用了不存在的本地 id #${match[1]}`);
    return `url(#${mapped})`;
  }
  if (/gradient/i.test(value)) throw new SvgImportError(`不支持的 paint ${value}`);
  return value;
}

function parseTransform(value: string | undefined): SvgTransform {
  const transform: SvgTransform = { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0, anchorX: 0, anchorY: 0 };
  if (!value) return transform;
  const matches = [...value.matchAll(/([a-zA-Z]+)\(([^)]*)\)/g)];
  if (matches.length === 0) throw new SvgImportError(`transform 无效: ${value}`);
  let matrix: [number, number, number, number, number, number] = [1, 0, 0, 1, 0, 0];
  const multiply = (n: [number, number, number, number, number, number]) => {
    matrix = [
      matrix[0] * n[0] + matrix[2] * n[1],
      matrix[1] * n[0] + matrix[3] * n[1],
      matrix[0] * n[2] + matrix[2] * n[3],
      matrix[1] * n[2] + matrix[3] * n[3],
      matrix[0] * n[4] + matrix[2] * n[5] + matrix[4],
      matrix[1] * n[4] + matrix[3] * n[5] + matrix[5],
    ];
  };
  for (const match of matches) {
    const name = (match[1] as string).toLowerCase();
    const numbers = (match[2] as string).trim().split(/[\s,]+/).filter(Boolean).map(Number);
    if (numbers.some((n) => !Number.isFinite(n))) throw new SvgImportError(`transform ${name} 参数无效`);
    if (name === "translate") multiply([1, 0, 0, 1, numbers[0] ?? 0, numbers[1] ?? 0]);
    else if (name === "scale") multiply([numbers[0] ?? 1, 0, 0, numbers[1] ?? numbers[0] ?? 1, 0, 0]);
    else if (name === "rotate") {
      const angle = ((numbers[0] ?? 0) * Math.PI) / 180;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      const cx = numbers[1] ?? 0;
      const cy = numbers[2] ?? 0;
      multiply([1, 0, 0, 1, cx, cy]);
      multiply([cos, sin, -sin, cos, 0, 0]);
      multiply([1, 0, 0, 1, -cx, -cy]);
    } else if (name === "matrix") {
      if (numbers.length !== 6) throw new SvgImportError("matrix 需要 6 个参数");
      multiply(numbers as [number, number, number, number, number, number]);
    } else if (name === "skewx" || name === "skewy") {
      throw new SvgImportError("导入暂不支持 skew（请先在源 SVG 中展开或使用平移/旋转/缩放）");
    } else throw new SvgImportError(`不支持的 transform ${name}`);
  }
  transform.x = matrix[4];
  transform.y = matrix[5];
  const sx = Math.hypot(matrix[0], matrix[1]);
  transform.rotation = (Math.atan2(matrix[1], matrix[0]) * 180) / Math.PI;
  if (sx > 0) {
    transform.scaleX = sx;
    transform.scaleY = (matrix[0] * matrix[3] - matrix[1] * matrix[2]) / sx;
  }
  return transform;
}

function baseStyle(attrs: Record<string, string>, inherited: { fill: string; stroke: string; strokeWidth: number }, idMap: Map<string, string>): SvgStyle {
  const fill = paintValue(attrs.fill ?? inherited.fill, idMap);
  const stroke = paintValue(attrs.stroke ?? inherited.stroke, idMap);
  const style: SvgStyle = {
    opacity: numberAttr(attrs, "opacity") ?? 1,
    fill,
    stroke,
    strokeWidth: numberAttr(attrs, "stroke-width") ?? inherited.strokeWidth,
    strokeDasharray: attrs["stroke-dasharray"],
    strokeLinecap: (attrs["stroke-linecap"] as SvgStyle["strokeLinecap"]) ?? undefined,
    strokeLinejoin: (attrs["stroke-linejoin"] as SvgStyle["strokeLinejoin"]) ?? undefined,
    fillRule: (attrs["fill-rule"] as SvgStyle["fillRule"]) ?? undefined,
    visible: attrs.display !== "none" && attrs.visibility !== "hidden",
  };
  return style;
}

interface ImportContext {
  usedIds: Set<string>;
  idMap: Map<string, string>;
  nodeCounter: number;
  defs: SvgDefs;
  inherited: { fill: string; stroke: string; strokeWidth: number };
}

function uniqueNodeId(ctx: ImportContext, original: string | undefined, tag: string): string {
  const candidate = original?.replace(/[^A-Za-z0-9._-]/g, "-").replace(/^[^A-Za-z0-9]/, "n");
  if (candidate && /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(candidate) && !ctx.usedIds.has(candidate)) {
    ctx.usedIds.add(candidate);
    return candidate;
  }
  let id: string;
  do {
    ctx.nodeCounter += 1;
    id = `svg-${tag.toLowerCase()}-${ctx.nodeCounter}`;
  } while (ctx.usedIds.has(id));
  ctx.usedIds.add(id);
  return id;
}

function shapeFromAttrs(node: XmlNode): { shape: "rect" | "circle" | "path"; x: number; y: number; w: number; h: number; cx: number; cy: number; r: number; d?: string } {
  const attrs = node.attrs;
  if (node.tag === "rect") {
    const x = numberAttr(attrs, "x") ?? 0;
    const y = numberAttr(attrs, "y") ?? 0;
    const w = numberAttr(attrs, "width") ?? 0;
    const h = numberAttr(attrs, "height") ?? 0;
    return { shape: "rect", x, y, w, h, cx: 0, cy: 0, r: 0 };
  }
  if (node.tag === "circle" || node.tag === "ellipse") {
    const cx = numberAttr(attrs, "cx") ?? 0;
    const cy = numberAttr(attrs, "cy") ?? 0;
    const r = node.tag === "circle" ? numberAttr(attrs, "r") ?? 0 : Math.max(numberAttr(attrs, "rx") ?? 0, numberAttr(attrs, "ry") ?? 0);
    return { shape: "circle", x: 0, y: 0, w: 0, h: 0, cx, cy, r };
  }
  if (node.tag === "path") {
    const d = attrs.d ?? "";
    try {
      parsePathData(d);
    } catch (error) {
      throw new SvgImportError(`path d 无效: ${error instanceof Error ? error.message : String(error)}`);
    }
    return { shape: "path", x: 0, y: 0, w: 0, h: 0, cx: 0, cy: 0, r: 0, d };
  }
  throw new SvgImportError(`裁剪/遮罩形状 <${node.tag}> 不支持`);
}

function collectDefs(svg: XmlNode, ctx: ImportContext): void {
  const visit = (node: XmlNode) => {
    if (node.tag === "lineargradient" || node.tag === "radialgradient") {
      const original = node.attrs.id ?? "";
      const id = uniqueNodeId(ctx, original, node.tag === "lineargradient" ? "linear" : "radial");
      if (original) ctx.idMap.set(original, id);
      const stops = node.children.filter((child) => child.tag === "stop").map((child) => ({
        offset: numberAttr(child.attrs, "offset") ?? 0,
        color: child.attrs["stop-color"] ?? "#000000",
      }));
      if (stops.length < 2) throw new SvgImportError(`渐变 ${original || id} 至少需要 2 个 stop`);
      const gradient: SvgGradient = {
        id,
        type: node.tag === "lineargradient" ? "linear" : "radial",
        x1: numberAttr(node.attrs, "x1") ?? 0,
        y1: numberAttr(node.attrs, "y1") ?? 0,
        x2: numberAttr(node.attrs, "x2") ?? 1,
        y2: numberAttr(node.attrs, "y2") ?? 0,
        cx: numberAttr(node.attrs, "cx") ?? 0.5,
        cy: numberAttr(node.attrs, "cy") ?? 0.5,
        r: numberAttr(node.attrs, "r") ?? 0.5,
        stops,
        morphMode: "resample",
      };
      ctx.defs.gradients.push(gradient);
      return;
    }
    if (node.tag === "clippath" || node.tag === "mask") {
      const original = node.attrs.id ?? "";
      const id = uniqueNodeId(ctx, original, node.tag === "clippath" ? "clip" : "mask");
      if (original) ctx.idMap.set(original, id);
      const shapeNode = node.children.find((child) => ["rect", "circle", "ellipse", "path"].includes(child.tag));
      if (!shapeNode) throw new SvgImportError(`${node.tag} ${original || id} 缺少 rect/circle/ellipse/path 形状`);
      const shape = shapeFromAttrs(shapeNode);
      const mask: SvgMask = {
        id,
        usage: node.tag === "clippath" ? "clip" : "mask",
        shape: shape.shape,
        x: shape.x,
        y: shape.y,
        w: shape.w,
        h: shape.h,
        cx: shape.cx,
        cy: shape.cy,
        r: shape.r,
        d: shape.d,
        opacity: 1,
      };
      ctx.defs.masks.push(mask);
      return;
    }
    node.children.forEach(visit);
  };
  for (const child of svg.children) {
    if (child.tag === "defs") child.children.forEach(visit);
    else visit(child);
  }
}

function convertNode(node: XmlNode, ctx: ImportContext, inherited: ImportContext["inherited"] = ctx.inherited): SvgNode | null {
  if (node.tag === "title" || node.tag === "desc" || node.tag === "defs" || node.tag === "lineargradient" || node.tag === "radialgradient" || node.tag === "stop" || node.tag === "clippath" || node.tag === "mask") {
    return null;
  }
  if (node.tag !== "g" && node.tag !== "path" && node.tag !== "rect" && node.tag !== "circle" && node.tag !== "ellipse" && node.tag !== "line" && node.tag !== "polyline" && node.tag !== "polygon" && node.tag !== "text") {
    throw new SvgImportError(`不支持的图形节点 <${node.tag}>`);
  }
  const id = uniqueNodeId(ctx, node.attrs.id, node.tag);
  const style = baseStyle(node.attrs, inherited, ctx.idMap);
  // resolve clip/mask references after id mapping
  const clipRef = node.attrs["clip-path"]?.match(/url\(\s*#([^)]+)\)/)?.[1];
  const maskRef = node.attrs.mask?.match(/url\(\s*#([^)]+)\)/)?.[1];
  if (node.attrs["clip-path"] && !clipRef) throw new SvgImportError("clip-path 只允许本地 url(#id)");
  if (node.attrs.mask && !maskRef) throw new SvgImportError("mask 只允许本地 url(#id)");
  if (clipRef) style.clipPathId = ctx.idMap.get(clipRef) ?? (ctx.usedIds.has(clipRef) ? clipRef : undefined);
  if (maskRef) style.maskId = ctx.idMap.get(maskRef) ?? (ctx.usedIds.has(maskRef) ? maskRef : undefined);

  const geometry: SvgNode["geometry"] = {};
  const attrs = node.attrs;
  if (node.tag === "path") {
    geometry.d = attrs.d ?? "";
    if (!geometry.d) throw new SvgImportError(`path ${id} 缺少 d`);
    try {
      parsePathData(geometry.d);
    } catch (error) {
      throw new SvgImportError(`path ${id} 的 d 无效: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  if (node.tag === "rect") {
    geometry.x = numberAttr(attrs, "x") ?? 0;
    geometry.y = numberAttr(attrs, "y") ?? 0;
    geometry.width = numberAttr(attrs, "width") ?? 0;
    geometry.height = numberAttr(attrs, "height") ?? 0;
    geometry.rx = numberAttr(attrs, "rx");
    geometry.ry = numberAttr(attrs, "ry");
    if ((geometry.width ?? 0) <= 0 || (geometry.height ?? 0) <= 0) throw new SvgImportError(`rect ${id} 尺寸无效`);
  }
  if (node.tag === "circle") {
    geometry.cx = numberAttr(attrs, "cx") ?? 0;
    geometry.cy = numberAttr(attrs, "cy") ?? 0;
    geometry.r = numberAttr(attrs, "r") ?? 0;
    if ((geometry.r ?? 0) <= 0) throw new SvgImportError(`circle ${id} 半径无效`);
  }
  if (node.tag === "ellipse") {
    geometry.cx = numberAttr(attrs, "cx") ?? 0;
    geometry.cy = numberAttr(attrs, "cy") ?? 0;
    geometry.rx = numberAttr(attrs, "rx") ?? 0;
    geometry.ry = numberAttr(attrs, "ry") ?? 0;
    if ((geometry.rx ?? 0) <= 0 || (geometry.ry ?? 0) <= 0) throw new SvgImportError(`ellipse ${id} 半径无效`);
  }
  if (node.tag === "line") {
    geometry.x1 = numberAttr(attrs, "x1") ?? 0;
    geometry.y1 = numberAttr(attrs, "y1") ?? 0;
    geometry.x2 = numberAttr(attrs, "x2") ?? 0;
    geometry.y2 = numberAttr(attrs, "y2") ?? 0;
  }
  if (node.tag === "polyline" || node.tag === "polygon") {
    geometry.points = attrs.points ?? "";
    if (parsePoints(geometry.points).length < 2) throw new SvgImportError(`${node.tag} ${id} 的 points 无效`);
  }
  if (node.tag === "text") {
    geometry.text = node.text.trim();
    geometry.x = numberAttr(attrs, "x") ?? 0;
    geometry.y = numberAttr(attrs, "y") ?? 0;
    geometry.fontSize = numberAttr(attrs, "font-size");
    geometry.fontFamily = attrs["font-family"];
    geometry.fontWeight = numberAttr(attrs, "font-weight");
    geometry.textAnchor = (attrs["text-anchor"] as "start" | "middle" | "end") ?? undefined;
    geometry.letterSpacing = numberAttr(attrs, "letter-spacing");
    if (!geometry.text) throw new SvgImportError(`text ${id} 没有内容`);
  }
  const children = node.children.map((child) => convertNode(child, ctx, { fill: style.fill, stroke: style.stroke, strokeWidth: style.strokeWidth })).filter((child): child is SvgNode => child !== null);
  return {
    id,
    type: node.tag as SvgNode["type"],
    name: node.attrs.id && node.attrs.id !== id ? node.attrs.id : undefined,
    hidden: node.attrs.display === "none" || node.attrs.visibility === "hidden",
    transform: parseTransform(node.attrs.transform),
    style,
    geometry,
    repeat: { count: 1, offsetX: 0, offsetY: 0, delayFrames: 0 },
    children,
  };
}

export interface ImportedSvg {
  viewBox: { x: number; y: number; w: number; h: number };
  nodes: SvgNode[];
  defs: SvgDefs;
  nodeCount: number;
  warnings: string[];
}

/** Parse a local SVG string into the editable SVG element data. */
export function importSvg(source: string): ImportedSvg {
  const svg = parseXml(source);
  const viewBoxAttr = svg.attrs.viewbox?.trim().split(/[\s,]+/).map(Number);
  const warnings: string[] = [];
  let viewBox: { x: number; y: number; w: number; h: number };
  if (viewBoxAttr && viewBoxAttr.length === 4 && viewBoxAttr.every((n) => Number.isFinite(n) && n >= 0)) {
    viewBox = { x: viewBoxAttr[0] as number, y: viewBoxAttr[1] as number, w: viewBoxAttr[2] as number, h: viewBoxAttr[3] as number };
  } else {
    const width = numberAttr(svg.attrs, "width") ?? 1080;
    const height = numberAttr(svg.attrs, "height") ?? 1920;
    viewBox = { x: 0, y: 0, w: width, h: height };
    warnings.push("SVG 缺少 viewBox，使用 width/height 推导");
  }
  if (viewBox.w <= 0 || viewBox.h <= 0) throw new SvgImportError("SVG viewBox 尺寸必须大于 0");
  const ctx: ImportContext = {
    usedIds: new Set(),
    idMap: new Map(),
    nodeCounter: 0,
    defs: { gradients: [], masks: [] },
    inherited: {
      fill: svg.attrs.fill ?? "#111111",
      stroke: svg.attrs.stroke ?? "none",
      strokeWidth: numberAttr(svg.attrs, "stroke-width") ?? 1,
    },
  };
  collectDefs(svg, ctx);
  const nodes: SvgNode[] = [];
  for (const child of svg.children) {
    const node = convertNode(child, ctx, ctx.inherited);
    if (node) nodes.push(node);
  }
  if (nodes.length === 0) throw new SvgImportError("SVG 没有可编辑的图形节点");
  const nodeCount = ctx.nodeCounter;
  return { viewBox, nodes, defs: ctx.defs, nodeCount, warnings };
}

/** Element data (without rect/layer) from an imported SVG. */
export function importedSvgElementData(source: string): Omit<SvgElementData, "type"> {
  const imported = importSvg(source);
  return { viewBox: imported.viewBox, preserveAspectRatio: "xMidYMid meet", nodes: imported.nodes, tracks: [], defs: imported.defs };
}
