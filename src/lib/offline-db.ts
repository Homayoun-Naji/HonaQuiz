import type {
  OfflineOutboxItem,
  StoredOfflinePackage,
} from "./offline-types.ts";

const DB_NAME = "honaquiz_offline_db";
const DB_VERSION = 1;
const PACKAGES_STORE = "packages";
const OUTBOX_STORE = "outbox";

export class OfflineStorageError extends Error {
  readonly code: "UNSUPPORTED" | "QUOTA_EXCEEDED" | "PRIVATE_OR_BLOCKED" | "IO_ERROR";

  constructor(
    code: "UNSUPPORTED" | "QUOTA_EXCEEDED" | "PRIVATE_OR_BLOCKED" | "IO_ERROR",
    message: string
  ) {
    super(message);
    this.name = "OfflineStorageError";
    this.code = code;
  }
}

export function isIndexedDbAvailable(): boolean {
  return typeof window !== "undefined" && typeof window.indexedDB !== "undefined";
}

function mapDomError(err: unknown, fallbackMessage: string): OfflineStorageError {
  if (err instanceof OfflineStorageError) return err;
  const domErr = err as { name?: string; message?: string } | null;
  const name = domErr?.name ?? "";
  if (name === "QuotaExceededError" || name === "NS_ERROR_DOM_QUOTA_REACHED") {
    return new OfflineStorageError(
      "QUOTA_EXCEEDED",
      "فضای ذخیره‌سازی مرورگر کافی نیست. لطفاً برخی بسته‌های آفلاین قبلی را حذف کنید."
    );
  }
  if (name === "SecurityError" || name === "InvalidStateError") {
    return new OfflineStorageError(
      "PRIVATE_OR_BLOCKED",
      "امکان ذخیره‌سازی آفلاین در حالت مرور خصوصی (Private/Incognito) یا با تنظیمات فعلی مرورگر وجود ندارد."
    );
  }
  return new OfflineStorageError("IO_ERROR", fallbackMessage);
}

let openDbPromise: Promise<IDBDatabase> | null = null;

function openOfflineDb(): Promise<IDBDatabase> {
  if (!isIndexedDbAvailable()) {
    return Promise.reject(
      new OfflineStorageError(
        "UNSUPPORTED",
        "مرورگر شما از پایگاه داده محلی (IndexedDB) پشتیبانی نمی‌کند."
      )
    );
  }

  if (openDbPromise) return openDbPromise;

  openDbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    try {
      const request = window.indexedDB.open(DB_NAME, DB_VERSION);

      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(PACKAGES_STORE)) {
          db.createObjectStore(PACKAGES_STORE, { keyPath: "packageId" });
        }
        if (!db.objectStoreNames.contains(OUTBOX_STORE)) {
          db.createObjectStore(OUTBOX_STORE, { keyPath: "id" });
        }
      };

      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => {
          db.close();
          openDbPromise = null;
        };
        resolve(db);
      };

      request.onerror = () => {
        openDbPromise = null;
        reject(
          mapDomError(
            request.error,
            "باز کردن حافظه آفلاین مرورگر با خطا مواجه شد."
          )
        );
      };

      request.onblocked = () => {
        openDbPromise = null;
        reject(
          new OfflineStorageError(
            "IO_ERROR",
            "دسترسی به حافظه آفلاین موقتاً مسدود شده است. لطفاً تب‌های دیگر را ببندید و دوباره تلاش کنید."
          )
        );
      };
    } catch (err) {
      openDbPromise = null;
      reject(
        mapDomError(err, "دسترسی به حافظه آفلاین مرورگر امکان‌پذیر نیست.")
      );
    }
  });

  return openDbPromise;
}

async function runStoreRequest<T>(
  storeName: string,
  mode: IDBTransactionMode,
  executor: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T> {
  const db = await openOfflineDb();
  return new Promise<T>((resolve, reject) => {
    try {
      const tx = db.transaction(storeName, mode);
      const store = tx.objectStore(storeName);
      const req = executor(store);
      let resultValue: T;

      req.onsuccess = () => {
        resultValue = req.result;
      };
      req.onerror = () => {
        reject(mapDomError(req.error, "خطا در خواندن یا نوشتن حافظه آفلاین."));
      };
      tx.oncomplete = () => {
        resolve(resultValue);
      };
      tx.onerror = () => {
        reject(mapDomError(tx.error, "تراکنش حافظه آفلاین ناموفق بود."));
      };
      tx.onabort = () => {
        reject(mapDomError(tx.error, "تراکنش حافظه آفلاین لغو شد."));
      };
    } catch (err) {
      reject(mapDomError(err, "خطا در دسترسی به حافظه آفلاین."));
    }
  });
}

export async function idbGetPackage(
  packageId: string
): Promise<StoredOfflinePackage | null> {
  if (!packageId || !isIndexedDbAvailable()) return null;
  try {
    const result = await runStoreRequest<StoredOfflinePackage | undefined>(
      PACKAGES_STORE,
      "readonly",
      (store) => store.get(packageId)
    );
    return result ?? null;
  } catch {
    return null;
  }
}

export async function idbGetAllPackages(): Promise<StoredOfflinePackage[]> {
  if (!isIndexedDbAvailable()) return [];
  try {
    const result = await runStoreRequest<StoredOfflinePackage[]>(
      PACKAGES_STORE,
      "readonly",
      (store) => store.getAll()
    );
    return Array.isArray(result) ? result : [];
  } catch {
    return [];
  }
}

export async function idbPutPackage(pkg: StoredOfflinePackage): Promise<void> {
  await runStoreRequest(PACKAGES_STORE, "readwrite", (store) => store.put(pkg));
}

export async function idbDeletePackage(packageId: string): Promise<void> {
  if (!packageId || !isIndexedDbAvailable()) return;
  await runStoreRequest(PACKAGES_STORE, "readwrite", (store) =>
    store.delete(packageId)
  );
}

export async function idbGetAllOutboxItems(): Promise<OfflineOutboxItem[]> {
  if (!isIndexedDbAvailable()) return [];
  try {
    const result = await runStoreRequest<OfflineOutboxItem[]>(
      OUTBOX_STORE,
      "readonly",
      (store) => store.getAll()
    );
    return Array.isArray(result) ? result : [];
  } catch {
    return [];
  }
}

export async function idbPutOutboxItem(item: OfflineOutboxItem): Promise<void> {
  await runStoreRequest(OUTBOX_STORE, "readwrite", (store) => store.put(item));
}

export async function idbDeleteOutboxItem(id: string): Promise<void> {
  if (!id || !isIndexedDbAvailable()) return;
  await runStoreRequest(OUTBOX_STORE, "readwrite", (store) => store.delete(id));
}
