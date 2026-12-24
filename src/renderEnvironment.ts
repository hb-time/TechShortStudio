/**
 * Shared render-environment helpers used by the Studio queue, CLI scripts and
 * preflight. A pinned browser path is optional; Remotion's auto-download remains
 * the fallback for CLI renders.
 */
export function resolveBrowserExecutable(env: NodeJS.ProcessEnv = process.env): string | null {
  const raw = env.STUDIO_BROWSER_EXECUTABLE ?? env.REMOTION_BROWSER_EXECUTABLE ?? "";
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
}
