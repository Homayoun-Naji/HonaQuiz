export interface AdminDiagnosticInfo {
  requestId: string;
  timestamp: string;
  operation: string;
  category: string;
  code: string;
  retryable: boolean;
  operationStatus: "completed" | "partially_completed" | "rolled_back" | "failed";
  recommendedAction: string;
  resourceId?: string;
}

export interface ParsedApiError {
  status: number;
  message: string;
  code?: string;
  category?: string;
  retryable: boolean;
  requestId?: string;
  fieldErrors?: Record<string, string>;
  errors?: string[];
  diagnostic?: AdminDiagnosticInfo;
  isAuthError: boolean;
}

export interface FetchWithTimeoutInit extends RequestInit {
  timeoutMs?: number;
}

export class ClientRequestTimeoutError extends Error {
  constructor(message = "مهلت زمانی ارتباط با سرور به پایان رسید. لطفاً دوباره تلاش کنید.") {
    super(message);
    this.name = "ClientRequestTimeoutError";
  }
}

export class ClientOfflineError extends Error {
  constructor(message = "اتصال اینترنت برقرار نیست. لطفاً پس از اتصال دوباره تلاش کنید.") {
    super(message);
    this.name = "ClientOfflineError";
  }
}

/**
 * Executes `fetch` with a bounded timeout while honoring an optional caller AbortSignal.
 * Distinguishes caller cancellation (`AbortError`) from timeout (`ClientRequestTimeoutError`)
 * and offline state (`ClientOfflineError`).
 */
export async function fetchWithTimeout(
  input: RequestInfo | URL,
  init?: FetchWithTimeoutInit
): Promise<Response> {
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    throw new ClientOfflineError();
  }

  const timeoutMs = init?.timeoutMs ?? 15_000;
  const externalSignal = init?.signal;

  if (externalSignal?.aborted) {
    throw new DOMException("Aborted", "AbortError");
  }

  const controller = new AbortController();
  let timedOut = false;

  const onExternalAbort = () => {
    controller.abort();
  };
  externalSignal?.addEventListener("abort", onExternalAbort, { once: true });

  const timer =
    typeof globalThis.setTimeout === "function" && timeoutMs > 0
      ? globalThis.setTimeout(() => {
          timedOut = true;
          controller.abort();
        }, timeoutMs)
      : null;

  try {
    const restInit: RequestInit = { ...init };
    delete (restInit as FetchWithTimeoutInit).timeoutMs;
    return await fetch(input, {
      ...restInit,
      signal: controller.signal,
    });
  } catch (err) {
    if (timedOut) {
      throw new ClientRequestTimeoutError();
    }
    if (err instanceof DOMException && err.name === "AbortError") {
      throw err;
    }
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      throw new ClientOfflineError();
    }
    throw err;
  } finally {
    if (timer !== null) {
      globalThis.clearTimeout(timer);
    }
    externalSignal?.removeEventListener("abort", onExternalAbort);
  }
}

export function mapHttpStatusToPersianMessage(
  status: number,
  fallbackMessage: string
): string {
  switch (status) {
    case 400:
      return fallbackMessage;
    case 401:
      return "نشست ورود شما منقضی شده یا معتبر نیست. لطفاً دوباره وارد شوید.";
    case 403:
      return "شما مجوز لازم برای انجام این عملیات را ندارید.";
    case 404:
      return "اطلاعات یا منبع مورد نظر یافت نشد.";
    case 409:
      return "این عملیات با وضعیت فعلی اطلاعات تداخل دارد.";
    case 413:
      return "حجم فایل یا داده‌های ارسالی بیش از حد مجاز است.";
    case 429:
      return "تعداد درخواست‌ها بیش از حد مجاز است. لطفاً دقایقی دیگر دوباره تلاش کنید.";
    case 502:
    case 503:
      return "سرویس موقتاً در دسترس نیست. لطفاً لحظاتی دیگر دوباره تلاش کنید.";
    case 504:
      return "پاسخ‌گویی سرور بیش از حد معمول طول کشید. لطفاً دوباره تلاش کنید.";
    default:
      return fallbackMessage;
  }
}

/**
 * Safely parses an API error response (even if a gateway returned HTML or empty body).
 */
export async function parseApiErrorResponse(
  res: Response,
  fallbackMessage: string
): Promise<ParsedApiError> {
  const raw = (await res.json().catch(() => null)) as {
    error?: unknown;
    code?: unknown;
    category?: unknown;
    retryable?: unknown;
    requestId?: unknown;
    fieldErrors?: unknown;
    errors?: unknown;
    diagnostic?: unknown;
  } | null;

  const serverError =
    raw && typeof raw.error === "string" && raw.error.trim().length > 0
      ? raw.error.trim()
      : null;

  const message =
    serverError ?? mapHttpStatusToPersianMessage(res.status, fallbackMessage);

  const rawDiag =
    raw?.diagnostic && typeof raw.diagnostic === "object"
      ? (raw.diagnostic as Partial<AdminDiagnosticInfo>)
      : null;

  const diagnostic: AdminDiagnosticInfo | undefined =
    rawDiag &&
    typeof rawDiag.requestId === "string" &&
    typeof rawDiag.timestamp === "string" &&
    typeof rawDiag.operation === "string" &&
    typeof rawDiag.recommendedAction === "string"
      ? {
          requestId: rawDiag.requestId,
          timestamp: rawDiag.timestamp,
          operation: rawDiag.operation,
          category: typeof rawDiag.category === "string" ? rawDiag.category : "internal",
          code: typeof rawDiag.code === "string" ? rawDiag.code : "INTERNAL_ERROR",
          retryable: typeof rawDiag.retryable === "boolean" ? rawDiag.retryable : res.status >= 500,
          operationStatus:
            rawDiag.operationStatus === "completed" ||
            rawDiag.operationStatus === "partially_completed" ||
            rawDiag.operationStatus === "rolled_back"
              ? rawDiag.operationStatus
              : "failed",
          recommendedAction: rawDiag.recommendedAction,
          ...(typeof rawDiag.resourceId === "string" ? { resourceId: rawDiag.resourceId } : {}),
        }
      : undefined;

  const fieldErrors =
    raw?.fieldErrors && typeof raw.fieldErrors === "object" && !Array.isArray(raw.fieldErrors)
      ? Object.fromEntries(
          Object.entries(raw.fieldErrors as Record<string, unknown>).filter(
            ([, v]) => typeof v === "string" && v.trim().length > 0
          ) as Array<[string, string]>
        )
      : undefined;

  const errors = Array.isArray(raw?.errors)
    ? raw.errors.filter((e): e is string => typeof e === "string" && e.trim().length > 0)
    : undefined;

  return {
    status: res.status,
    message,
    code: typeof raw?.code === "string" ? raw.code : undefined,
    category: typeof raw?.category === "string" ? raw.category : undefined,
    retryable:
      typeof raw?.retryable === "boolean"
        ? raw.retryable
        : res.status === 429 || res.status >= 500,
    requestId: typeof raw?.requestId === "string" ? raw.requestId : diagnostic?.requestId,
    fieldErrors: fieldErrors && Object.keys(fieldErrors).length > 0 ? fieldErrors : undefined,
    errors: errors && errors.length > 0 ? errors : undefined,
    diagnostic,
    isAuthError: res.status === 401 || res.status === 403,
  };
}

export function describeClientFetchException(
  err: unknown,
  fallbackMessage = "خطا در برقراری ارتباط با سرور. لطفاً دوباره تلاش کنید."
): { message: string; retryable: boolean; isOffline: boolean; isTimeout: boolean } {
  if (err instanceof ClientOfflineError) {
    return {
      message: err.message,
      retryable: true,
      isOffline: true,
      isTimeout: false,
    };
  }
  if (err instanceof ClientRequestTimeoutError) {
    return {
      message: err.message,
      retryable: true,
      isOffline: false,
      isTimeout: true,
    };
  }
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return {
      message: "اتصال اینترنت قطع شده است. لطفاً پس از اتصال دوباره تلاش کنید.",
      retryable: true,
      isOffline: true,
      isTimeout: false,
    };
  }
  return {
    message: fallbackMessage,
    retryable: true,
    isOffline: false,
    isTimeout: false,
  };
}
