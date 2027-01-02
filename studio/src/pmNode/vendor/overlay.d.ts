export class PmWebOverlay {
  constructor(options?: { document?: Document; window?: Window });
  visible: boolean;
  trackingMode: boolean;
  focus: any;
  annotations: any[];
  applyRemote(args?: any): any;
  applyTakeover(args?: any): any;
  applyTracking(args?: any): any;
  applyFocus(args?: any): any;
  setStatus(title: string, subtitle?: string): this;
  setTrackingMode(enabled: boolean): this;
  setTrackingConfig(config?: Record<string, unknown>): this;
  trackFocus(focus: any): any;
  clearFocus(): void;
  focusFromSelector(selector: string, label?: string, detail?: string): any;
  clearAll(): void;
  clearScreen(): void;
  setVisible(visible: boolean): this;
  state(): any;
  destroy(): void;
}
export const DEFAULT_OVERLAY_ACTION_NAMES: Record<string, string>;
export function registerOverlayActions(target: any, overlayOrOptions?: PmWebOverlay | { document?: Document; window?: Window }): PmWebOverlay;
