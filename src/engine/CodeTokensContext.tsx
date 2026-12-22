import { createContext, useContext } from "react";
import type { PreparedCodeTokens } from "../prepare/codeTokens";

/** Prepared Code Hike tokens, injected by the CLI before rendering. */
export const CodeTokensContext = createContext<PreparedCodeTokens | undefined>(
  undefined,
);

export function usePreparedCode(sceneId: string, elementId: string) {
  const tokens = useContext(CodeTokensContext);
  return tokens?.[`${sceneId}/${elementId}`];
}
