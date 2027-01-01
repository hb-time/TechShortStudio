import { useEffect, useState } from "react";
import { continueRender, delayRender, staticFile } from "remotion";

/**
 * Loads the locally generated CJK subset (public/assets/fonts, gitignored).
 * Uses delayRender so a frame is never captured with fallback metrics.
 * When the subset is absent the theme falls back to system fonts.
 */
export function FontLoader({ enabled }: { enabled: boolean }) {
  const [handle] = useState(() =>
    enabled ? delayRender("加载 TechShort Sans 子集字体") : null,
  );

  useEffect(() => {
    if (handle === null) return;
    Promise.all([
      document.fonts.load('400 40px "TechShort Sans"').catch(() => undefined),
      document.fonts.load('700 40px "Fredoka"').catch(() => undefined),
    ]).finally(() => continueRender(handle));
  }, [handle]);

  if (!enabled) return null;
  return (
    <style>{`@font-face {
  font-family: "TechShort Sans";
  src: url("${staticFile("assets/fonts/techshort-sans.woff2")}") format("woff2");
  font-weight: 100 900;
  font-display: block;
}
@font-face {
  font-family: "Fredoka";
  src: url("${staticFile("assets/fonts/fredoka-variable.ttf")}") format("truetype");
  font-weight: 100 900;
  font-display: block;
}`}</style>
  );
}
