import crypto from "node:crypto";

export type AppErrorCategory =
  | "validation"
  | "authentication"
  | "authorization"
  | "not_found"
  | "conflict"
  | "rate_limit"
  | "network_timeout"
  | "external_service"
  | "database"
  | "offline_sync"
  | "internal";

export type AppErrorCode =
  | "VALIDATION_ERROR"
  | "INVALID_JSON_BODY"
  | "PAYLOAD_TOO_LARGE"
  | "AUTH_REQUIRED"
  | "SESSION_EXPIRED"
  | "INVALID_CREDENTIALS"
  | "OAUTH_CONFIG_ERROR"
  | "OAUTH_FAILED"
  | "FORBIDDEN"
  | "SUPER_ADMIN_REQUIRED"
  | "PROFILE_INCOMPLETE"
  | "ORIGIN_FORBIDDEN"
  | "NOT_FOUND"
  | "CONFLICT"
  | "DUPLICATE_RECORD"
  | "RATE_LIMITED"
  | "DB_UNAVAILABLE"
  | "DB_TIMEOUT"
  | "DB_BUSY"
  | "DB_CONSTRAINT"
  | "DB_SCHEMA_ERROR"
  | "DB_WRITE_FAILED"
  | "EXTERNAL_SERVICE_ERROR"
  | "REQUEST_TIMEOUT"
  | "NETWORK_ERROR"
  | "STORAGE_UNAVAILABLE"
  | "STORAGE_QUOTA_EXCEEDED"
  | "OFFLINE_PACKAGE_CORRUPT"
  | "SYNC_FAILED"
  | "INTERNAL_ERROR";

export type OperationExecutionStatus =
  | "completed"
  | "partially_completed"
  | "rolled_back"
  | "failed";

export interface AppErrorOptions {
  code: AppErrorCode;
  category: AppErrorCategory;
  status: number;
  userMessage: string;
  retryable?: boolean;
  expected?: boolean;
  fieldErrors?: Record<string, string>;
  resourceId?: string;
  operationStatus?: OperationExecutionStatus;
  recommendedAction?: string;
  cause?: unknown;
}

/**
 * Structured domain/infrastructure error carrying safe Persian user-facing copy,
 * stable internal code, HTTP status, retryability, and sanitized operational context.
 */
export class AppError extends Error {
  readonly code: AppErrorCode;
  readonly category: AppErrorCategory;
  readonly status: number;
  readonly userMessage: string;
  readonly retryable: boolean;
  readonly expected: boolean;
  readonly fieldErrors?: Record<string, string>;
  readonly resourceId?: string;
  readonly operationStatus: OperationExecutionStatus;
  readonly recommendedAction?: string;

  constructor(options: AppErrorOptions) {
    super(options.userMessage, options.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = "AppError";
    this.code = options.code;
    this.category = options.category;
    this.status = options.status;
    this.userMessage = options.userMessage;
    this.retryable = options.retryable ?? false;
    this.expected = options.expected ?? options.status < 500;
    this.fieldErrors = options.fieldErrors;
    this.resourceId = options.resourceId;
    this.operationStatus = options.operationStatus ?? "failed";
    this.recommendedAction = options.recommendedAction;
  }
}

export interface AdminDiagnosticPayload {
  requestId: string;
  timestamp: string;
  operation: string;
  category: AppErrorCategory;
  code: AppErrorCode;
  retryable: boolean;
  operationStatus: OperationExecutionStatus;
  recommendedAction: string;
  resourceId?: string;
}

export interface PublicErrorResponsePayload {
  ok: false;
  error: string;
  code: AppErrorCode;
  category: AppErrorCategory;
  retryable: boolean;
  requestId: string;
  timestamp: string;
  fieldErrors?: Record<string, string>;
}

export interface AdminErrorResponsePayload extends PublicErrorResponsePayload {
  errors?: string[];
  diagnostic: AdminDiagnosticPayload;
}

export function createRequestId(): string {
  try {
    return `hq-${crypto.randomUUID().slice(0, 12)}`;
  } catch {
    return `hq-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  }
}

const SECRET_PATTERNS: readonly RegExp[] = [
  /Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi,
  /libsql:\/\/[^\s"']+/gi,
  /(?:auth_?token|session_?token|access_?token|refresh_?token|id_?token|visitor_?token|password|password_?hash|secret|turso_?auth_?token|auth_?secret|nextauth_?secret)\s*[:=]\s*["']?[^\s"',;]+/gi,
  /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g,
  /scrypt\$[^\s"']+/g,
];

/**
 * Strips credentials, JWTs, scrypt hashes, connection strings, and tokens from
 * strings before logging so server logs remain safe to inspect.
 */
export function sanitizeLogString(raw: unknown, maxLength = 400): string {
  const str = typeof raw === "string" ? raw : raw instanceof Error ? raw.message : String(raw ?? "");
  let cleaned = str;
  for (const pattern of SECRET_PATTERNS) {
    cleaned = cleaned.replace(pattern, "[REDACTED]");
  }
  cleaned = cleaned.replace(/[\r\n\t]+/g, " ").trim();
  if (cleaned.length > maxLength) {
    return `${cleaned.slice(0, maxLength)}...`;
  }
  return cleaned;
}

export function sanitizeResourceId(raw: unknown): string | undefined {
  if (typeof raw !== "string" && typeof raw !== "number") return undefined;
  const trimmed = String(raw).trim();
  if (!trimmed || trimmed.length > 128) return undefined;
  if (/password|token|secret|hash/i.test(trimmed)) return undefined;
  return trimmed;
}

function readErrorCodeString(err: unknown): string {
  if (!err || typeof err !== "object") return "";
  const rec = err as { code?: unknown; cause?: unknown };
  if (typeof rec.code === "string" && rec.code.trim()) {
    return rec.code.trim().toUpperCase();
  }
  if (rec.cause && typeof rec.cause === "object") {
    const causeCode = (rec.cause as { code?: unknown }).code;
    if (typeof causeCode === "string" && causeCode.trim()) {
      return causeCode.trim().toUpperCase();
    }
  }
  return "";
}

function readErrorMessageChain(err: unknown): string {
  const parts: string[] = [];
  let current: unknown = err;
  let depth = 0;
  while (current && depth < 4) {
    if (current instanceof Error) {
      if (current.message) parts.push(current.message);
      current = (current as { cause?: unknown }).cause;
    } else if (typeof current === "string") {
      parts.push(current);
      break;
    } else {
      break;
    }
    depth += 1;
  }
  return parts.join(" | ");
}

/**
 * Classifies database/libSQL/Turso errors into safe, actionable AppError instances
 * without exposing SQL syntax, file paths, or auth credentials.
 */
export function classifyDatabaseError(
  err: unknown,
  context?: {
    operation?: string;
    resourceId?: string;
    operationStatus?: OperationExecutionStatus;
    fallbackMessage?: string;
  }
): AppError {
  if (err instanceof AppError) return err;

  const code = readErrorCodeString(err);
  const msg = readErrorMessageChain(err);
  const lower = msg.toLowerCase();
  const isAbortOrTimeout =
    (err instanceof DOMException && (err.name === "AbortError" || err.name === "TimeoutError")) ||
    code === "ETIMEDOUT" ||
    code === "UND_ERR_CONNECT_TIMEOUT" ||
    code === "UND_ERR_HEADERS_TIMEOUT" ||
    code === "ABORT_ERR" ||
    /timeout|timed out|deadline exceeded/i.test(lower);

  if (
    code === "SQLITE_CONSTRAINT" ||
    code.startsWith("SQLITE_CONSTRAINT_") ||
    /unique constraint failed|constraint failed/i.test(lower)
  ) {
    return new AppError({
      code: "DB_CONSTRAINT",
      category: "conflict",
      status: 409,
      userMessage: "این اطلاعات با رکورد موجود تداخل دارد یا قبلاً ثبت شده است.",
      retryable: false,
      expected: true,
      resourceId: context?.resourceId,
      operationStatus: context?.operationStatus ?? "rolled_back",
      recommendedAction: "اطلاعات ورودی را بررسی کرده و در صورت نیاز صفحه را تازه‌سازی کنید.",
      cause: err,
    });
  }

  if (
    code === "SQLITE_BUSY" ||
    code === "SQLITE_LOCKED" ||
    /database is locked|sqlite_busy|busy/i.test(lower)
  ) {
    return new AppError({
      code: "DB_BUSY",
      category: "database",
      status: 503,
      userMessage: "پایگاه داده موقتاً شلوغ است. لطفاً چند لحظه دیگر دوباره تلاش کنید.",
      retryable: true,
      expected: false,
      resourceId: context?.resourceId,
      operationStatus: context?.operationStatus ?? "failed",
      recommendedAction: "چند ثانیه صبر کرده و عملیات را دوباره امتحان کنید.",
      cause: err,
    });
  }

  if (isAbortOrTimeout) {
    return new AppError({
      code: "DB_TIMEOUT",
      category: "network_timeout",
      status: 504,
      userMessage: "پاسخ‌گویی پایگاه داده بیش از حد طول کشید. لطفاً دوباره تلاش کنید.",
      retryable: true,
      expected: false,
      resourceId: context?.resourceId,
      operationStatus: context?.operationStatus ?? "failed",
      recommendedAction: "اتصال شبکه و وضعیت سرویس پایگاه داده را بررسی کرده و مجدداً تلاش کنید.",
      cause: err,
    });
  }

  if (
    code === "ECONNREFUSED" ||
    code === "ECONNRESET" ||
    code === "ENOTFOUND" ||
    code === "EAI_AGAIN" ||
    code === "EHOSTUNREACH" ||
    code === "FETCH_ERROR" ||
    code.startsWith("HRANA_") ||
    /econnrefused|econnreset|enotfound|fetch failed|network|socket hang up|connection closed/i.test(lower)
  ) {
    return new AppError({
      code: "DB_UNAVAILABLE",
      category: "database",
      status: 503,
      userMessage: "ارتباط با پایگاه داده موقتاً برقرار نشد. لطفاً لحظاتی دیگر دوباره تلاش کنید.",
      retryable: true,
      expected: false,
      resourceId: context?.resourceId,
      operationStatus: context?.operationStatus ?? "failed",
      recommendedAction: "وضعیت اتصال به Turso/SQLite را بررسی کرده و عملیات را مجدداً اجرا کنید.",
      cause: err,
    });
  }

  if (/turso_auth_token|turso_database_url|unauthorized|forbidden|jwt|auth[_ ]token|401|403/i.test(lower)) {
    return new AppError({
      code: "DB_UNAVAILABLE",
      category: "database",
      status: 503,
      userMessage: "سرویس پایگاه داده موقتاً در دسترس نیست. لطفاً با مدیر سیستم تماس بگیرید.",
      retryable: false,
      expected: false,
      resourceId: context?.resourceId,
      operationStatus: context?.operationStatus ?? "failed",
      recommendedAction: "پیکربندی و اعتبارنامه اتصال به پایگاه داده روی سرور را بررسی کنید.",
      cause: err,
    });
  }

  if (/no such column|no such table|has no column|syntax error/i.test(lower)) {
    return new AppError({
      code: "DB_SCHEMA_ERROR",
      category: "database",
      status: 500,
      userMessage:
        context?.fallbackMessage ??
        "ساختار پایگاه داده با نسخه فعلی برنامه هماهنگ نیست. لطفاً با مدیر سیستم تماس بگیرید.",
      retryable: false,
      expected: false,
      resourceId: context?.resourceId,
      operationStatus: context?.operationStatus ?? "failed",
      recommendedAction: "مهاجرت‌های پایگاه داده (schema init) را روی محیط سرور بررسی کنید.",
      cause: err,
    });
  }

  return new AppError({
    code: "DB_WRITE_FAILED",
    category: "database",
    status: 500,
    userMessage:
      context?.fallbackMessage ?? "خطا در پردازش اطلاعات در پایگاه داده. لطفاً دوباره تلاش کنید.",
    retryable: true,
    expected: false,
    resourceId: context?.resourceId,
    operationStatus: context?.operationStatus ?? "failed",
    recommendedAction: "لاگ سرور را با شناسه پیگیری بررسی کرده و در صورت تداوم خطا دوباره تلاش کنید.",
    cause: err,
  });
}

export function classifyUnexpectedError(
  err: unknown,
  context?: {
    fallbackMessage?: string;
    resourceId?: string;
    operationStatus?: OperationExecutionStatus;
  }
): AppError {
  if (err instanceof AppError) return err;

  const code = readErrorCodeString(err);
  const msg = readErrorMessageChain(err).toLowerCase();

  if (
    code.startsWith("SQLITE_") ||
    code.startsWith("HRANA_") ||
    code === "ECONNREFUSED" ||
    code === "ECONNRESET" ||
    code === "ENOTFOUND" ||
    code === "ETIMEDOUT" ||
    /sqlite|libsql|turso|database is locked|no such table|no such column|constraint/i.test(msg)
  ) {
    return classifyDatabaseError(err, context);
  }

  if (
    (err instanceof DOMException && (err.name === "AbortError" || err.name === "TimeoutError")) ||
    /timeout|timed out/i.test(msg)
  ) {
    return new AppError({
      code: "REQUEST_TIMEOUT",
      category: "network_timeout",
      status: 504,
      userMessage: "مهلت زمانی انجام درخواست به پایان رسید. لطفاً دوباره تلاش کنید.",
      retryable: true,
      expected: false,
      resourceId: context?.resourceId,
      operationStatus: context?.operationStatus ?? "failed",
      recommendedAction: "پایداری شبکه را بررسی کرده و عملیات را مجدداً اجرا کنید.",
      cause: err,
    });
  }

  return new AppError({
    code: "INTERNAL_ERROR",
    category: "internal",
    status: 500,
    userMessage:
      context?.fallbackMessage ?? "خطای غیرمنتظره‌ای در سرور رخ داد. لطفاً دوباره تلاش کنید.",
    retryable: true,
    expected: false,
    resourceId: context?.resourceId,
    operationStatus: context?.operationStatus ?? "failed",
    recommendedAction: "شناسه پیگیری را در لاگ سرور بررسی کنید.",
    cause: err,
  });
}

export function inferErrorCodeFromStatus(status: number): {
  code: AppErrorCode;
  category: AppErrorCategory;
  retryable: boolean;
} {
  switch (status) {
    case 400:
      return { code: "VALIDATION_ERROR", category: "validation", retryable: false };
    case 401:
      return { code: "AUTH_REQUIRED", category: "authentication", retryable: false };
    case 403:
      return { code: "FORBIDDEN", category: "authorization", retryable: false };
    case 404:
      return { code: "NOT_FOUND", category: "not_found", retryable: false };
    case 409:
      return { code: "CONFLICT", category: "conflict", retryable: false };
    case 413:
      return { code: "PAYLOAD_TOO_LARGE", category: "validation", retryable: false };
    case 429:
      return { code: "RATE_LIMITED", category: "rate_limit", retryable: true };
    case 502:
    case 503:
      return { code: "EXTERNAL_SERVICE_ERROR", category: "external_service", retryable: true };
    case 504:
      return { code: "REQUEST_TIMEOUT", category: "network_timeout", retryable: true };
    default:
      return { code: "INTERNAL_ERROR", category: "internal", retryable: status >= 500 };
  }
}

export function defaultRecommendedActionForStatus(status: number): string {
  switch (status) {
    case 400:
      return "مقادیر ورودی را بررسی کرده و پس از اصلاح دوباره ارسال کنید.";
    case 401:
      return "نشست ورود معتبر نیست یا منقضی شده است؛ لطفاً دوباره وارد شوید.";
    case 403:
      return "سطح دسترسی فعلی برای انجام این عملیات کافی نیست.";
    case 404:
      return "رکورد یا منبع مورد نظر وجود ندارد؛ فهرست را تازه‌سازی کنید.";
    case 409:
      return "تداخل داده رخ داده است؛ وضعیت فعلی را تازه‌سازی و بررسی کنید.";
    case 413:
      return "حجم فایل ارسالی بیش از سقف مجاز است؛ فایل کوچک‌تری انتخاب کنید.";
    case 429:
      return "تعداد درخواست‌ها زیاد است؛ چند دقیقه صبر کرده و دوباره تلاش کنید.";
    case 503:
    case 504:
      return "سرویس موقتاً در دسترس نیست؛ چند لحظه بعد دوباره تلاش کنید.";
    default:
      return "با استفاده از شناسه پیگیری، خطا را در لاگ سرور بررسی کنید.";
  }
}

export function buildPublicErrorPayload(params: {
  error: string;
  status: number;
  code?: AppErrorCode;
  category?: AppErrorCategory;
  retryable?: boolean;
  requestId?: string;
  fieldErrors?: Record<string, string>;
}): PublicErrorResponsePayload {
  const inferred = inferErrorCodeFromStatus(params.status);
  return {
    ok: false,
    error: params.error,
    code: params.code ?? inferred.code,
    category: params.category ?? inferred.category,
    retryable: params.retryable ?? inferred.retryable,
    requestId: params.requestId ?? createRequestId(),
    timestamp: new Date().toISOString(),
    ...(params.fieldErrors ? { fieldErrors: params.fieldErrors } : {}),
  };
}

export function buildAdminErrorPayload(params: {
  error: string;
  status: number;
  operation: string;
  code?: AppErrorCode;
  category?: AppErrorCategory;
  retryable?: boolean;
  requestId?: string;
  operationStatus?: OperationExecutionStatus;
  recommendedAction?: string;
  resourceId?: string;
  errors?: string[];
  fieldErrors?: Record<string, string>;
}): AdminErrorResponsePayload {
  const inferred = inferErrorCodeFromStatus(params.status);
  const requestId = params.requestId ?? createRequestId();
  const timestamp = new Date().toISOString();
  const code = params.code ?? inferred.code;
  const category = params.category ?? inferred.category;
  const retryable = params.retryable ?? inferred.retryable;
  const safeResourceId = sanitizeResourceId(params.resourceId);

  return {
    ok: false,
    error: params.error,
    code,
    category,
    retryable,
    requestId,
    timestamp,
    ...(params.errors ? { errors: params.errors } : {}),
    ...(params.fieldErrors ? { fieldErrors: params.fieldErrors } : {}),
    diagnostic: {
      requestId,
      timestamp,
      operation: params.operation,
      category,
      code,
      retryable,
      operationStatus: params.operationStatus ?? "failed",
      recommendedAction:
        params.recommendedAction ?? defaultRecommendedActionForStatus(params.status),
      ...(safeResourceId ? { resourceId: safeResourceId } : {}),
    },
  };
}
