import { Img } from "remotion";
import type { ImageElement } from "../schema";
import type { PrimitiveProps } from "../engine/types";
import { buildAssetUrl, useAssetBaseUrl } from "../engine/AssetBaseUrl";

/** Local image asset (v0.2): deterministic via Remotion <Img>, path from assets. */
export function ImageBlock({ element, ctx }: PrimitiveProps<ImageElement>) {
  const { theme, scale, timeline } = ctx;
  const assetBaseUrl = useAssetBaseUrl();
  const asset = timeline.assets.find((item) => item.id === element.assetId);
  if (!asset) return null;

  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        boxSizing: "border-box",
        overflow: "hidden",
        borderRadius: element.radius * scale,
        border: element.border ? `${theme.stroke.thin}px solid ${theme.colors.border}` : "none",
        background: theme.colors.surface,
      }}
    >
      <Img
        src={buildAssetUrl(asset.localPath, assetBaseUrl)}
        alt={element.alt ?? asset.attribution ?? asset.id}
        style={{
          width: "100%",
          height: "100%",
          display: "block",
          objectFit: element.fit,
        }}
      />
    </div>
  );
}
