/**
 * Bridge between the offline mobile Studio SPA and the Android host.
 *
 * On device `window.TechShortNative` is injected by MobileStudioActivity:
 * synchronous file persistence under the app's private `mobile-fs` directory
 * plus asynchronous native render controls. In browser/unit-test environments
 * a memory-backed fallback keeps the same async API surface.
 */
export interface TechShortNativeBridge {
  platformInfo(): string;
  writeFileBase64(path: string, base64: string): boolean;
  appendFileBase64(path: string, base64: string): boolean;
  deleteFile(path: string): boolean;
  fileExists(path: string): boolean;
  fileSize(path: string): number;
  listFiles(dir: string): string;
  startRender(requestJson: string): void;
  cancelRender(jobId: string): void;
  probeMedia(path: string): string;
  decodeAudioToPcm(path: string, pcmPath: string, sampleRate: number, channels: number): string;
  saveDownload?(name: string, base64: string, mime: string): string;
}

export interface TechShortPlatformInfo {
  manufacturer?: string;
  model?: string;
  device?: string;
  release?: string;
  sdkInt?: number;
  abis?: string[];
  widthPx?: number;
  heightPx?: number;
  density?: number;
  appVersion?: string;
  pmNodeVersion?: string;
  nodePort?: number;
  webPort?: number;
  freeStorageBytes?: number;
  totalStorageBytes?: number;
  renderEngine?: string;
}

declare global {
  interface Window {
    TechShortNative?: TechShortNativeBridge;
    __techshortNativeRenderEvent?: (payload: string) => void;
    __techshortNativeReady?: () => void;
  }
}

const fallbackFiles = new Map<string, Uint8Array>();

function bridge(): TechShortNativeBridge | null {
  if (typeof window === "undefined") return null;
  return window.TechShortNative ?? null;
}

export function hasNativeBridge(): boolean {
  return bridge() !== null;
}

export function nativeBridge(): TechShortNativeBridge | null {
  return bridge();
}

export function resetNativeFallbackForTests(): void {
  fallbackFiles.clear();
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunk) {
    const slice = bytes.subarray(offset, offset + chunk);
    binary += String.fromCharCode(...slice);
  }
  return typeof btoa === "function" ? btoa(binary) : "";
}

export function base64ToBytes(base64: string): Uint8Array {
  if (typeof atob === "function") {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
    return bytes;
  }
  return new Uint8Array();
}

export function writeBytes(path: string, bytes: Uint8Array): boolean {
  const native = bridge();
  if (native) {
    try {
      return native.writeFileBase64(path, bytesToBase64(bytes));
    } catch {
      return false;
    }
  }
  fallbackFiles.set(path, new Uint8Array(bytes));
  return true;
}

export function appendBytes(path: string, bytes: Uint8Array): boolean {
  const native = bridge();
  if (native) {
    try {
      return native.appendFileBase64(path, bytesToBase64(bytes));
    } catch {
      return false;
    }
  }
  const previous = fallbackFiles.get(path);
  if (!previous) {
    fallbackFiles.set(path, new Uint8Array(bytes));
  } else {
    const merged = new Uint8Array(previous.length + bytes.length);
    merged.set(previous, 0);
    merged.set(bytes, previous.length);
    fallbackFiles.set(path, merged);
  }
  return true;
}

export function deleteFile(path: string): boolean {
  const native = bridge();
  if (native) {
    try {
      return native.deleteFile(path);
    } catch {
      return false;
    }
  }
  return fallbackFiles.delete(path);
}

export function nativeFileExists(path: string): boolean {
  const native = bridge();
  if (native) {
    try {
      return native.fileExists(path);
    } catch {
      return false;
    }
  }
  return fallbackFiles.has(path);
}

export function nativeFileSize(path: string): number {
  const native = bridge();
  if (native) {
    try {
      return Number(native.fileSize(path)) || 0;
    } catch {
      return 0;
    }
  }
  return fallbackFiles.get(path)?.length ?? 0;
}

export function listNativeFiles(dir: string): string[] {
  const native = bridge();
  if (native) {
    try {
      const parsed = JSON.parse(native.listFiles(dir)) as unknown;
      return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string") : [];
    } catch {
      return [];
    }
  }
  const prefix = dir.endsWith("/") ? dir : `${dir}/`;
  return [...fallbackFiles.keys()].filter((path) => path.startsWith(prefix));
}

export function readFallbackBytes(path: string): Uint8Array | null {
  return fallbackFiles.get(path) ?? null;
}

export interface NativeMediaProbe {
  error?: string;
  bytes?: number;
  durationSec?: number;
  hasVideo?: boolean;
  hasAudio?: boolean;
  video?: { codec?: string; width?: number; height?: number; fps?: number; nbFrames?: number; durationSec?: number; pixFmt?: string } | null;
  audio?: { codec?: string; sampleRate?: number; channels?: number } | null;
}

export function probeNativeMedia(path: string): NativeMediaProbe | null {
  const native = bridge();
  if (!native || typeof native.probeMedia !== "function") return null;
  try {
    return JSON.parse(native.probeMedia(path)) as NativeMediaProbe;
  } catch {
    return { error: "probe bridge failed" };
  }
}

export function decodeNativeAudioToPcm(
  path: string,
  pcmPath: string,
  sampleRate = 48000,
  channels = 2,
): { error?: string; sampleRate?: number; channels?: number; frames?: number; bytes?: number; pcmPath?: string } | null {
  const native = bridge();
  if (!native || typeof native.decodeAudioToPcm !== "function") return null;
  try {
    return JSON.parse(native.decodeAudioToPcm(path, pcmPath, sampleRate, channels)) as {
      error?: string;
      sampleRate?: number;
      channels?: number;
      frames?: number;
      bytes?: number;
      pcmPath?: string;
    };
  } catch {
    return { error: "decode bridge failed" };
  }
}

export function readNamedFileBase64(path: string): string | null {
  const native = bridge() as unknown as { readFileBase64?: (path: string) => string } | null;
  if (!native || typeof native.readFileBase64 !== "function") return null;
  try {
    return native.readFileBase64(path) ?? null;
  } catch {
    return null;
  }
}

export function readNativeBytes(path: string): Uint8Array | null {
  const native = bridge();
  if (!native) return fallbackFiles.get(path) ?? null;
  const encoded = readNamedFileBase64(path);
  if (encoded === null || encoded === "") return null;
  return base64ToBytes(encoded);
}

export function platformInfo(): TechShortPlatformInfo | null {
  const native = bridge();
  if (!native) return null;
  try {
    return JSON.parse(native.platformInfo()) as TechShortPlatformInfo;
  } catch {
    return null;
  }
}
