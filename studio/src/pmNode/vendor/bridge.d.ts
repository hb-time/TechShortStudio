export interface PmWebBridgeOptions {
  url: string; token?: string; siteId?: string; pollWaitMs?: number; headers?: Record<string, string>;
  allowedActions?: string[]; onError?: (err: unknown) => void; onState?: (state: string, detail?: unknown) => void; onJob?: (job: unknown) => void;
}
export class PmWebBridge {
  constructor(options: PmWebBridgeOptions);
  connect(options?: { actions?: Record<string, (args: any, ctx?: any) => any>; approvalHandler?: (action: string, args: any, ctx?: any) => boolean | Promise<boolean> }): Promise<any>;
  registerAction(name: string, handler: (args: any, ctx?: any) => any): this;
  registerApprovalHandler(handler: (action: string, args: any, ctx?: any) => boolean | Promise<boolean>): this;
  info(): { connected: boolean; session_id: string | null; node_id?: string; pack?: unknown; actions: string[]; approval: boolean };
  disconnect(options?: { unregister?: boolean }): Promise<void>;
  destroy(): Promise<void>;
}
