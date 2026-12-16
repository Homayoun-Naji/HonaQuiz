import {
  describeClientFetchException,
  fetchWithTimeout,
  parseApiErrorResponse,
} from "./client-api.ts";
import {
  OfflineStorageError,
  idbDeleteOutboxItem,
  idbGetAllOutboxItems,
  idbPutOutboxItem,
  isIndexedDbAvailable,
} from "./offline-db.ts";
import { computeOutboxBackoffMs } from "./offline-package-helpers.ts";
import { getResultsOwner } from "./storage.ts";
import type {
  OfflineOutboxItem,
  OfflineReportOutboxPayload,
} from "./offline-types.ts";

export const OFFLINE_OUTBOX_UPDATED_EVENT = "honaquiz-offline-outbox-updated";
export const MAX_OUTBOX_RETRIES = 6;
const FALLBACK_OUTBOX_KEY = "honaquiz_report_outbox_fallback_v1";

function dispatchOutboxUpdated(): void {
  if (typeof window === "undefined" || typeof window.dispatchEvent !== "function") {
    return;
  }
  try {
    window.dispatchEvent(new CustomEvent(OFFLINE_OUTBOX_UPDATED_EVENT));
  } catch {
    // Ignore environments without CustomEvent
  }
}

export function createClientRequestId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `req-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function readFallbackOutbox(): OfflineOutboxItem[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(FALLBACK_OUTBOX_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as OfflineOutboxItem[]) : [];
  } catch {
    return [];
  }
}

function writeFallbackOutbox(items: OfflineOutboxItem[]): boolean {
  if (typeof window === "undefined") return false;
  try {
    if (items.length === 0) {
      window.localStorage.removeItem(FALLBACK_OUTBOX_KEY);
    } else {
      window.localStorage.setItem(FALLBACK_OUTBOX_KEY, JSON.stringify(items));
    }
    return true;
  } catch {
    return false;
  }
}

export function isOutboxItemVisibleToOwner(
  item: Pick<OfflineOutboxItem, "ownerId">,
  currentOwner: string
): boolean {
  const itemOwner =
    typeof item.ownerId === "string" && item.ownerId.trim().length > 0
      ? item.ownerId.trim()
      : "guest";
  if (currentOwner === "guest") {
    return itemOwner === "guest";
  }
  return itemOwner === currentOwner || itemOwner === "guest";
}

export async function listOfflineOutboxItems(
  ownerId?: string
): Promise<OfflineOutboxItem[]> {
  const effectiveOwner = ownerId ?? getResultsOwner();
  const fromIdb = isIndexedDbAvailable() ? await idbGetAllOutboxItems() : [];
  const fromFallback = readFallbackOutbox();
  const merged = new Map<string, OfflineOutboxItem>();
  for (const item of [...fromFallback, ...fromIdb]) {
    if (
      item &&
      typeof item.id === "string" &&
      isOutboxItemVisibleToOwner(item, effectiveOwner)
    ) {
      merged.set(item.id, item);
    }
  }
  return Array.from(merged.values()).sort((a, b) =>
    a.createdAt.localeCompare(b.createdAt)
  );
}

export async function clearOfflineOutboxForUser(userId?: string): Promise<void> {
  if (typeof window === "undefined") return;
  const fromIdb = isIndexedDbAvailable() ? await idbGetAllOutboxItems() : [];
  const fromFallback = readFallbackOutbox();
  const idsToDelete = new Set<string>();

  for (const item of [...fromFallback, ...fromIdb]) {
    if (!item || typeof item.id !== "string") continue;
    const itemOwner =
      typeof item.ownerId === "string" && item.ownerId.trim().length > 0
        ? item.ownerId.trim()
        : "guest";
    if (userId) {
      if (itemOwner === userId) {
        idsToDelete.add(item.id);
      }
    } else if (itemOwner !== "guest") {
      idsToDelete.add(item.id);
    }
  }

  for (const id of idsToDelete) {
    await removeOutboxItem(id);
  }
  if (idsToDelete.size > 0) {
    dispatchOutboxUpdated();
  }
}

export async function enqueueOfflineReport(
  payload: OfflineReportOutboxPayload,
  ownerId?: string
): Promise<OfflineOutboxItem> {
  const resolvedOwner =
    typeof ownerId === "string" && ownerId.trim().length > 0
      ? ownerId.trim()
      : getResultsOwner();
  const item: OfflineOutboxItem = {
    id: payload.clientReportId,
    kind: "report",
    ownerId: resolvedOwner,
    payload,
    createdAt: new Date().toISOString(),
    retryCount: 0,
    nextRetryAt: Date.now(),
    lastError: null,
  };

  let savedToIdb = false;
  if (isIndexedDbAvailable()) {
    try {
      await idbPutOutboxItem(item);
      savedToIdb = true;
    } catch {
      savedToIdb = false;
    }
  }

  if (!savedToIdb) {
    const existing = readFallbackOutbox().filter((x) => x.id !== item.id);
    existing.push(item);
    const savedToFallback = writeFallbackOutbox(existing);
    if (!savedToFallback) {
      throw new OfflineStorageError(
        "PRIVATE_OR_BLOCKED",
        "فضای ذخیره‌سازی مرورگر پر شده یا در حالت مرور خصوصی مسدود است و امکان ذخیره آفلاین گزارش وجود ندارد."
      );
    }
  }

  dispatchOutboxUpdated();
  return item;
}

export async function removeOfflineOutboxItem(id: string): Promise<void> {
  if (!id) return;
  await removeOutboxItem(id);
  dispatchOutboxUpdated();
}

export async function retryOfflineOutboxItem(id: string): Promise<OutboxFlushResult> {
  const items = await listOfflineOutboxItems();
  const target = items.find((i) => i.id === id);
  if (target) {
    await persistUpdatedOutboxItem({
      ...target,
      retryCount: 0,
      nextRetryAt: Date.now(),
      permanentlyFailed: false,
      failureStatus: undefined,
      lastError: null,
    });
    dispatchOutboxUpdated();
  }
  return flushOfflineOutbox({ force: true, forceItemId: id });
}

async function persistUpdatedOutboxItem(item: OfflineOutboxItem): Promise<void> {
  if (isIndexedDbAvailable()) {
    try {
      await idbPutOutboxItem(item);
      return;
    } catch {
      // Fallback below
    }
  }
  const existing = readFallbackOutbox().filter((x) => x.id !== item.id);
  existing.push(item);
  writeFallbackOutbox(existing);
}

async function removeOutboxItem(id: string): Promise<void> {
  if (isIndexedDbAvailable()) {
    await idbDeleteOutboxItem(id).catch(() => undefined);
  }
  const remainingFallback = readFallbackOutbox().filter((x) => x.id !== id);
  writeFallbackOutbox(remainingFallback);
}

let inFlightOutboxFlush: Promise<OutboxFlushResult> | null = null;

export interface OutboxFlushResult {
  sentCount: number;
  remainingCount: number;
  permanentlyFailedCount: number;
  nextRetryAt: number | null;
}

export async function flushOfflineOutbox(
  options?: { force?: boolean; forceItemId?: string }
): Promise<OutboxFlushResult> {
  if (typeof window === "undefined") {
    return {
      sentCount: 0,
      remainingCount: 0,
      permanentlyFailedCount: 0,
      nextRetryAt: null,
    };
  }

  if (inFlightOutboxFlush) {
    return inFlightOutboxFlush;
  }

  inFlightOutboxFlush = (async () => {
    const items = await listOfflineOutboxItems();
    if (items.length === 0) {
      return {
        sentCount: 0,
        remainingCount: 0,
        permanentlyFailedCount: 0,
        nextRetryAt: null,
      };
    }

    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      return {
        sentCount: 0,
        remainingCount: items.length,
        permanentlyFailedCount: items.filter((i) => i.permanentlyFailed).length,
        nextRetryAt: null,
      };
    }

    const nowMs = Date.now();
    let sentCount = 0;

    for (const item of items) {
      if (item.permanentlyFailed && options?.forceItemId !== item.id) {
        continue;
      }
      if (!options?.force && item.nextRetryAt > nowMs) {
        continue;
      }

      try {
        const res = await fetchWithTimeout("/api/reports", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(item.payload),
          timeoutMs: 15_000,
        });

        if (res.ok || res.status === 409) {
          // 2xx / 409 means accepted or already recorded
          await removeOutboxItem(item.id);
          sentCount++;
          continue;
        }

        const parsedErr = await parseApiErrorResponse(
          res,
          `ارسال گزارش با خطای سرور (کد ${res.status}) مواجه شد.`
        );

        // Non-retryable 4xx (except 429 rate-limit): mark permanently failed so user sees it and it doesn't loop forever
        if (res.status >= 400 && res.status < 500 && res.status !== 429) {
          await persistUpdatedOutboxItem({
            ...item,
            retryCount: item.retryCount + 1,
            nextRetryAt: Number.MAX_SAFE_INTEGER,
            permanentlyFailed: true,
            failureStatus: res.status,
            lastError: parsedErr.message,
          });
          continue;
        }

        const nextRetryCount = item.retryCount + 1;
        if (nextRetryCount >= MAX_OUTBOX_RETRIES) {
          await persistUpdatedOutboxItem({
            ...item,
            retryCount: nextRetryCount,
            nextRetryAt: Number.MAX_SAFE_INTEGER,
            permanentlyFailed: true,
            failureStatus: res.status,
            lastError:
              "پس از چند بار تلاش خودکار، ارسال این گزارش ناموفق بود. می‌توانید دوباره تلاش کنید یا آن را حذف نمایید.",
          });
          continue;
        }

        await persistUpdatedOutboxItem({
          ...item,
          retryCount: nextRetryCount,
          nextRetryAt: Date.now() + computeOutboxBackoffMs(nextRetryCount),
          permanentlyFailed: false,
          failureStatus: res.status,
          lastError: parsedErr.message,
        });
      } catch (err) {
        const described = describeClientFetchException(
          err,
          "عدم دسترسی به اینترنت یا سرور هنگام ارسال گزارش."
        );
        const nextRetryCount = item.retryCount + 1;
        if (nextRetryCount >= MAX_OUTBOX_RETRIES) {
          await persistUpdatedOutboxItem({
            ...item,
            retryCount: nextRetryCount,
            nextRetryAt: Number.MAX_SAFE_INTEGER,
            permanentlyFailed: true,
            lastError:
              "ارسال گزارش پس از چند بار تلاش ناموفق بود. پس از اطمینان از اتصال اینترنت دوباره تلاش کنید.",
          });
          continue;
        }
        await persistUpdatedOutboxItem({
          ...item,
          retryCount: nextRetryCount,
          nextRetryAt: Date.now() + computeOutboxBackoffMs(nextRetryCount),
          permanentlyFailed: false,
          lastError: described.message,
        });
      }
    }

    const remaining = await listOfflineOutboxItems();
    const retryableItems = remaining.filter((r) => !r.permanentlyFailed);
    const earliestRetry =
      retryableItems.length > 0
        ? Math.min(...retryableItems.map((r) => r.nextRetryAt))
        : null;

    dispatchOutboxUpdated();
    return {
      sentCount,
      remainingCount: remaining.length,
      permanentlyFailedCount: remaining.filter((r) => r.permanentlyFailed).length,
      nextRetryAt: earliestRetry,
    };
  })().finally(() => {
    inFlightOutboxFlush = null;
  });

  return inFlightOutboxFlush;
}
