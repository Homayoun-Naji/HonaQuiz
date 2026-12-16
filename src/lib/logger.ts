import {
  sanitizeLogString,
  sanitizeResourceId,
  type AppErrorCategory,
  type AppErrorCode,
  type OperationExecutionStatus,
} from "./app-errors.ts";

export type LogLevel = "warn" | "error";

export type LogSubsystem =
  | "auth"
  | "db"
  | "admin-api"
  | "student-api"
  | "question-bank"
  | "images"
  | "reports"
  | "rate-limit"
  | "search"
  | "offline";

export interface StructuredLogEntry {
  timestamp: string;
  level: LogLevel;
  subsystem: LogSubsystem;
  operation: string;
  requestId?: string;
  errorCode: AppErrorCode | string;
  category: AppErrorCategory;
  retryable: boolean;
  operationStatus: OperationExecutionStatus;
  message: string;
  resourceId?: string;
  durationMs?: number;
  context?: Record<string, string | number | boolean | null>;
}

const SENSITIVE_KEY_PATTERN =
  /password|secret|token|hash|cookie|authorization|credential|auth_?url|database_?url/i;

function sanitizeContext(
  raw?: Record<string, unknown>
): Record<string, string | number | boolean | null> | undefined {
  if (!raw) return undefined;
  const clean: Record<string, string | number | boolean | null> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (SENSITIVE_KEY_PATTERN.test(k)) {
      clean[k] = "[REDACTED]";
      continue;
    }
    if (v === null || typeof v === "number" || typeof v === "boolean") {
      clean[k] = v;
    } else if (v !== undefined) {
      clean[k] = sanitizeLogString(v, 200);
    }
  }
  return Object.keys(clean).length > 0 ? clean : undefined;
}

export function emitStructuredLog(params: {
  level: LogLevel;
  subsystem: LogSubsystem;
  operation: string;
  requestId?: string;
  errorCode: AppErrorCode | string;
  category: AppErrorCategory;
  retryable: boolean;
  operationStatus?: OperationExecutionStatus;
  error?: unknown;
  message?: string;
  resourceId?: string;
  durationMs?: number;
  context?: Record<string, unknown>;
}): void {
  const safeResourceId = sanitizeResourceId(params.resourceId);
  const rawMessage =
    params.message ??
    (params.error instanceof Error
      ? params.error.message
      : typeof params.error === "string"
        ? params.error
        : "Operational failure");

  const entry: StructuredLogEntry = {
    timestamp: new Date().toISOString(),
    level: params.level,
    subsystem: params.subsystem,
    operation: params.operation,
    ...(params.requestId ? { requestId: params.requestId } : {}),
    errorCode: params.errorCode,
    category: params.category,
    retryable: params.retryable,
    operationStatus: params.operationStatus ?? "failed",
    message: sanitizeLogString(rawMessage),
    ...(safeResourceId ? { resourceId: safeResourceId } : {}),
    ...(typeof params.durationMs === "number" && Number.isFinite(params.durationMs)
      ? { durationMs: Math.round(params.durationMs) }
      : {}),
  };

  const cleanContext = sanitizeContext(params.context);
  if (cleanContext) {
    entry.context = cleanContext;
  }

  const line = `[HonaQuiz ${entry.subsystem}] ${JSON.stringify(entry)}`;
  if (params.level === "warn") {
    console.warn(line);
  } else {
    console.error(line);
  }
}

export function logWarn(
  subsystem: LogSubsystem,
  operation: string,
  details: Omit<Parameters<typeof emitStructuredLog>[0], "level" | "subsystem" | "operation">
): void {
  emitStructuredLog({ level: "warn", subsystem, operation, ...details });
}

export function logError(
  subsystem: LogSubsystem,
  operation: string,
  details: Omit<Parameters<typeof emitStructuredLog>[0], "level" | "subsystem" | "operation">
): void {
  emitStructuredLog({ level: "error", subsystem, operation, ...details });
}
