import { createContext, useContext } from "react";
import { staticFile } from "remotion";

/**
 * Optional asset base URL (for example an immutable render snapshot served by
 * the Android render harness). When unset, assets resolve through Remotion's
 * `staticFile` exactly as before.
 */
export const AssetBaseUrlContext = createContext<string | null>(null);

export function useAssetBaseUrl(): string | null {
  return useContext(AssetBaseUrlContext);
}

export function buildAssetUrl(localPath: string, assetBaseUrl: string | null): string {
  if (!assetBaseUrl) return staticFile(localPath);
  const normalized = localPath.replace(/\\/g, "/").replace(/^\/+/, "");
  const base = assetBaseUrl.replace(/\/+$/, "");
  return `${base}/${normalized.split("/").map(encodeURIComponent).join("/")}`;
}
