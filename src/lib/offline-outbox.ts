import {
  idbDeleteOutboxItem,
  idbGetAllOutboxItems,
  idbPutOutboxItem,
  isIndexedDbAvailable,
} from "./offline-db";
import { computeOutboxBackoffMs } from "./offline-package-helpers";
import type {
  OfflineOutboxItem,
  OfflineReportOutboxPayload,
} from "./offline-types";

export const OFFLINE_OUTBOX_UPDATED_EVENT = "honaquiz-offline-outbox-updated";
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

function writeFallbackOutbox(items: OfflineOutboxItem[]): void {
  if (typeof window === "undefined") return;
  try {
    if (items.length === 0) {
      window.localStorage.removeItem(FALLBACK_OUTBOX_KEY);
    } else {
      window.localStorage.setItem(FALLBACK_OUTBOX_KEY, JSON.stringify(items));
    }
  } catch {
    // Ignore storage quota/private mode error
  }
}

export async function listOfflineOutboxItems(): Promise<OfflineOutboxItem[]> {
  const fromIdb = isIndexedDbAvailable() ? await idbGetAllOutboxItems() : [];
  const fromFallback = readFallbackOutbox();
  const merged = new Map<string, OfflineOutboxItem>();
  for (const item of [...fromFallback, ...fromIdb]) {
    if (item && typeof item.id === "string") {
      merged.set(item.id, item);
    }
  }
  return Array.from(merged.values()).sort((a, b) =>
    a.createdAt.localeCompare(b.createdAt)
  );
}

export async function enqueueOfflineReport(
  payload: OfflineReportOutboxPayload
): Promise<OfflineOutboxItem> {
  const item: OfflineOutboxItem = {
    id: payload.clientReportId,
    kind: "report",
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
    writeFallbackOutbox(existing);
  }

  dispatchOutboxUpdated();
  return item;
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
  nextRetryAt: number | null;
}

export async function flushOfflineOutbox(
  options?: { force?: boolean }
): Promise<OutboxFlushResult> {
  if (typeof window === "undefined") {
    return { sentCount: 0, remainingCount: 0, nextRetryAt: null };
  }

  if (inFlightOutboxFlush) {
    return inFlightOutboxFlush;
  }

  inFlightOutboxFlush = (async () => {
    const items = await listOfflineOutboxItems();
    if (items.length === 0) {
      return { sentCount: 0, remainingCount: 0, nextRetryAt: null };
    }

    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      return {
        sentCount: 0,
        remainingCount: items.length,
        nextRetryAt: null,
      };
    }

    const nowMs = Date.now();
    let sentCount = 0;

    for (const item of items) {
      if (!options?.force && item.nextRetryAt > nowMs) {
        continue;
      }

      try {
        const res = await fetch("/api/reports", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(item.payload),
        });

        if (res.ok || res.status === 409 || res.status === 400 || res.status === 404) {
          // 2xx / 409 means accepted or already recorded; 400/404 is permanent validation mismatch
          await removeOutboxItem(item.id);
          if (res.ok || res.status === 409) {
            sentCount++;
          }
          continue;
        }

        const nextRetryCount = item.retryCount + 1;
        await persistUpdatedOutboxItem({
          ...item,
          retryCount: nextRetryCount,
          nextRetryAt: Date.now() + computeOutboxBackoffMs(nextRetryCount),
          lastError: `خطای سرور (کد ${res.status})`,
        });
      } catch {
        const nextRetryCount = item.retryCount + 1;
        await persistUpdatedOutboxItem({
          ...item,
          retryCount: nextRetryCount,
          nextRetryAt: Date.now() + computeOutboxBackoffMs(nextRetryCount),
          lastError: "عدم دسترسی به اینترنت یا سرور",
        });
      }
    }

    const remaining = await listOfflineOutboxItems();
    const earliestRetry =
      remaining.length > 0
        ? Math.min(...remaining.map((r) => r.nextRetryAt))
        : null;

    dispatchOutboxUpdated();
    return {
      sentCount,
      remainingCount: remaining.length,
      nextRetryAt: earliestRetry,
    };
  })().finally(() => {
    inFlightOutboxFlush = null;
  });

  return inFlightOutboxFlush;
}
