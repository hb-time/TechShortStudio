export type ProgramatterErrorCode =
  | "STUDIO_NOT_CONNECTED"
  | "SESSION_EXPIRED"
  | "CAPABILITY_UNAVAILABLE"
  | "INVALID_ARGUMENT"
  | "RESOURCE_INVALID"
  | "RESOURCE_NOT_FOUND"
  | "RESOURCE_ALIAS_UNRESOLVED"
  | "RESOURCE_TYPE_MISMATCH"
  | "RESOURCE_PROJECT_MISMATCH"
  | "RESOURCE_PATH_FORBIDDEN"
  | "RESOURCE_STALE"
  | "RESOURCE_AMBIGUOUS"
  | "RESOURCE_PERMISSION_DENIED"
  | "REVISION_CONFLICT"
  | "DISK_VERSION_CONFLICT"
  | "APPROVAL_REQUIRED"
  | "APPROVAL_DENIED"
  | "APPROVAL_EXPIRED"
  | "PLAN_EXPIRED"
  | "TRANSACTION_FAILED"
  | "IDEMPOTENCY_CONFLICT"
  | "VALIDATION_FAILED"
  | "COMMAND_NOT_SUPPORTED"
  | "JOB_NOT_FOUND"
  | "JOB_TIMEOUT"
  | "RENDER_FAILED"
  | "VERIFICATION_FAILED"
  | "UNKNOWN_ERROR";

export interface ProgramatterErrorBody {
  code: ProgramatterErrorCode | string;
  message: string;
  retryable?: boolean;
  details?: Record<string, unknown>;
  suggestedActions?: string[];
}

export class ProgramatterError extends Error {
  readonly code: ProgramatterErrorCode | string;
  readonly retryable: boolean;
  readonly details: Record<string, unknown>;
  readonly suggestedActions: string[];

  constructor(
    code: ProgramatterErrorCode | string,
    message: string,
    options: {
      retryable?: boolean;
      details?: Record<string, unknown>;
      suggestedActions?: string[];
    } = {},
  ) {
    super(message);
    this.name = "ProgramatterError";
    this.code = code;
    this.retryable = options.retryable ?? false;
    this.details = options.details ?? {};
    this.suggestedActions = options.suggestedActions ?? [];
  }

  toBody(): ProgramatterErrorBody {
    return {
      code: this.code,
      message: this.message,
      retryable: this.retryable,
      details: { ...this.details, retryable: this.retryable, suggestedActions: this.suggestedActions },
      suggestedActions: this.suggestedActions,
    };
  }
}

export function asProgramatterError(error: unknown): ProgramatterError {
  if (error instanceof ProgramatterError) return error;
  if (error instanceof Error) {
    return new ProgramatterError("UNKNOWN_ERROR", error.message, {
      details: { name: error.name },
      retryable: false,
    });
  }
  return new ProgramatterError("UNKNOWN_ERROR", String(error));
}

export function failureResult(
  error: unknown,
  requestId: string | undefined,
  extraDetails: Record<string, unknown> = {},
): {
  ok: false;
  requestId?: string;
  error: ProgramatterErrorBody;
} {
  const err = asProgramatterError(error);
  const body = err.toBody();
  body.details = { ...extraDetails, ...body.details };
  void requestId;
  return {
    ok: false,
    ...(requestId ? { requestId } : {}),
    error: body,
  };
}

export function successResult<T extends Record<string, unknown>>(
  requestId: string | undefined,
  data: T,
): { ok: true; requestId?: string } & T {
  return {
    ok: true,
    ...(requestId ? { requestId } : {}),
    ...data,
  };
}
