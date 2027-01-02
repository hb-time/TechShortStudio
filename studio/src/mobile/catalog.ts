export interface MobileCatalogAsset {
  path: string;
  name: string;
  kind: "image" | "audio" | "video" | "font" | "data" | "caption" | "other";
  bytes: number;
  mtimeMs: number;
  mime: string;
  meta: Record<string, unknown>;
}

export interface MobileCatalog {
  examples: Record<string, unknown>;
  assets: MobileCatalogAsset[];
}

let catalog: MobileCatalog = { examples: {}, assets: [] };

export function setMobileCatalog(next: MobileCatalog): void {
  catalog = next;
}

export function getMobileCatalog(): MobileCatalog {
  return catalog;
}
