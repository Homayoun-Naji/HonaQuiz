import type { Question } from "@/types/quiz";
import type {
  OfflinePackageMeta,
  OfflinePackagePayload,
  StoredOfflinePackage,
} from "./offline-types.ts";

export const OFFLINE_CACHE_NAMES = {
  shell: "honaquiz-shell-v1",
  staticAssets: "honaquiz-static-v1",
  images: "honaquiz-images-v1",
} as const;

export const OFFLINE_CORE_SHELL_ROUTES = [
  "/",
  "/subjects",
  "/konkur",
  "/offline",
  "/offline/quiz",
] as const;

export const OFFLINE_CORE_ICON_URLS = [
  "/manifest.webmanifest",
  "/icon.png",
  "/apple-icon.png",
  "/favicon.ico",
  "/logo.png",
] as const;

const SAFE_IMAGE_URL_PREFIXES = ["/images/questions/", "/api/question-images/"] as const;

export function isCacheableQuestionImageUrl(src: string): boolean {
  if (!src || typeof src !== "string") return false;
  const trimmed = src.trim();
  if (trimmed.includes("..") || trimmed.includes("\\")) return false;
  return SAFE_IMAGE_URL_PREFIXES.some((prefix) => trimmed.startsWith(prefix));
}

/**
 * Extracts deduplicated question & explanation image URLs referenced by a package.
 */
export function collectPackageImageUrls(questions: readonly Question[]): string[] {
  const seen = new Set<string>();
  const urls: string[] = [];

  for (const q of questions) {
    if (!Array.isArray(q.images)) continue;
    for (const img of q.images) {
      if (!img || typeof img.src !== "string") continue;
      const trimmed = img.src.trim();
      if (!isCacheableQuestionImageUrl(trimmed)) continue;
      if (!seen.has(trimmed)) {
        seen.add(trimmed);
        urls.push(trimmed);
      }
    }
  }

  return urls;
}

/**
 * Deterministic 64-bit FNV-1a version digest so package updates (e.g., admin edits
 * or image changes) are detected reliably without needing Node crypto in browser code.
 */
export function computePackageContentVersion(
  packageId: string,
  questions: readonly Question[]
): string {
  const serialized = JSON.stringify({ packageId, questions });
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < serialized.length; i++) {
    const code = serialized.charCodeAt(i);
    h1 ^= code;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= code + i;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const part1 = (h1 >>> 0).toString(16).padStart(8, "0");
  const part2 = (h2 >>> 0).toString(16).padStart(8, "0");
  return `v1-${part1}${part2}`;
}

export function estimatePackagePayloadBytes(
  questions: readonly Question[],
  requiredImageUrls: readonly string[]
): number {
  const jsonBytes = new TextEncoder().encode(JSON.stringify(questions)).byteLength;
  // Approximate average image payload size (~35 KiB) when exact headers aren't fetched yet
  return jsonBytes + requiredImageUrls.length * 35 * 1024;
}

export function validateOfflinePackagePayload(
  raw: unknown,
  expectedPackageId?: string
): { ok: true; payload: OfflinePackagePayload } | { ok: false; error: string } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, error: "ساختار بسته آفلاین معتبر نیست." };
  }

  const candidate = raw as Partial<OfflinePackagePayload>;
  if (
    typeof candidate.packageId !== "string" ||
    candidate.packageId.trim().length === 0 ||
    (expectedPackageId && candidate.packageId !== expectedPackageId)
  ) {
    return { ok: false, error: "شناسه بسته دریافت‌شده همخوانی ندارد." };
  }

  if (typeof candidate.version !== "string" || candidate.version.trim().length === 0) {
    return { ok: false, error: "نسخه بسته آفلاین نامعتبر است." };
  }

  if (!Array.isArray(candidate.questions) || candidate.questions.length === 0) {
    return { ok: false, error: "بسته دریافت‌شده فاقد سؤال است." };
  }

  for (const q of candidate.questions) {
    if (
      !q ||
      typeof q !== "object" ||
      typeof q.id !== "string" ||
      typeof q.text !== "string" ||
      !Array.isArray(q.options) ||
      q.options.length !== 4 ||
      typeof q.correctIndex !== "number"
    ) {
      return { ok: false, error: "یکی از سؤالات بسته آفلاین ناقص یا خراب است." };
    }
  }

  const requiredImageUrls = collectPackageImageUrls(candidate.questions);
  const computedVersion = computePackageContentVersion(
    candidate.packageId,
    candidate.questions
  );
  if (candidate.version !== computedVersion) {
    return { ok: false, error: "بررسی یکپارچگی محتوای بسته آفلاین ناموفق بود." };
  }

  return {
    ok: true,
    payload: {
      packageId: candidate.packageId,
      version: candidate.version,
      updatedAt:
        typeof candidate.updatedAt === "string"
          ? candidate.updatedAt
          : new Date().toISOString(),
      packageTitle:
        typeof candidate.packageTitle === "string" && candidate.packageTitle.trim()
          ? candidate.packageTitle
          : candidate.packageId,
      categoryTitle:
        typeof candidate.categoryTitle === "string" ? candidate.categoryTitle : "",
      backHref:
        typeof candidate.backHref === "string" &&
        candidate.backHref.startsWith("/") &&
        !candidate.backHref.startsWith("//")
          ? candidate.backHref
          : "/subjects",
      kind: candidate.kind === "konkur" ? "konkur" : "practice",
      questionCount: candidate.questions.length,
      estimatedBytes:
        typeof candidate.estimatedBytes === "number" &&
        Number.isFinite(candidate.estimatedBytes)
          ? candidate.estimatedBytes
          : estimatePackagePayloadBytes(candidate.questions, requiredImageUrls),
      requiredImageUrls,
      questions: candidate.questions,
    },
  };
}

export function isOfflinePackageReady(
  pkg: StoredOfflinePackage | null | undefined
): pkg is StoredOfflinePackage {
  return Boolean(
    pkg &&
      pkg.status === "ready" &&
      pkg.shellAssetsCached &&
      pkg.assetsVerified &&
      Array.isArray(pkg.questions) &&
      pkg.questions.length > 0
  );
}

/**
 * Parses `/quiz/<packageId>` and `/quiz/<packageId>/review` pathnames cleanly.
 */
export function parseQuizRoutePathname(pathname: string): {
  packageId: string;
  isReview: boolean;
} | null {
  if (!pathname || typeof pathname !== "string") return null;
  const cleanPath = pathname.split("?")[0]?.split("#")[0] ?? "";
  const match = cleanPath.match(/^\/quiz\/([a-zA-Z0-9_-]{2,128})(\/review)?\/?$/);
  if (!match) return null;
  return {
    packageId: match[1],
    isReview: Boolean(match[2]),
  };
}

/**
 * Extracts `/_next/static/...` CSS & JS asset URLs from an HTML document string.
 */
export function extractNextStaticAssetUrlsFromHtml(html: string): string[] {
  if (!html) return [];
  const seen = new Set<string>();
  const urls: string[] = [];
  const regex = /(?:src|href)=["'](\/_next\/static\/[^"'?#\s]+(?:\?[^"'\s]*)?)["']/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(html)) !== null) {
    const rawUrl = match[1];
    const cleanUrl = rawUrl.split("?")[0] ?? rawUrl;
    if (!seen.has(cleanUrl)) {
      seen.add(cleanUrl);
      urls.push(cleanUrl);
    }
  }
  return urls;
}

/**
 * Extracts `url(...)` font/asset paths from a stylesheet, resolving relative paths
 * (such as `../media/KaTeX_*.woff2`) against the CSS asset URL.
 */
export function extractCssReferencedAssetUrls(
  cssText: string,
  cssPathname: string
): string[] {
  if (!cssText || !cssPathname) return [];
  const seen = new Set<string>();
  const urls: string[] = [];
  const regex = /url\(\s*['"]?([^'")]+)['"]?\s*\)/g;
  let match: RegExpExecArray | null;
  const baseUrl = `https://honaquiz.local${cssPathname.startsWith("/") ? cssPathname : `/${cssPathname}`}`;

  while ((match = regex.exec(cssText)) !== null) {
    const rawRef = match[1].trim();
    if (!rawRef || rawRef.startsWith("data:") || rawRef.startsWith("blob:")) {
      continue;
    }
    try {
      const resolved = new URL(rawRef, baseUrl);
      if (resolved.origin !== "https://honaquiz.local") continue;
      if (
        resolved.pathname.startsWith("/_next/static/") &&
        !seen.has(resolved.pathname)
      ) {
        seen.add(resolved.pathname);
        urls.push(resolved.pathname);
      }
    } catch {
      // Ignore malformed CSS url() values
    }
  }

  return urls;
}

/**
 * Computes which cached image URLs can be removed when deleting or updating a package,
 * preserving any image still referenced by another ready offline package.
 */
export function collectOrphanedImageUrls(params: {
  candidateUrls: readonly string[];
  remainingPackages: readonly Pick<StoredOfflinePackage, "packageId" | "status" | "requiredImageUrls">[];
  excludingPackageId: string;
}): string[] {
  const stillNeeded = new Set<string>();
  for (const pkg of params.remainingPackages) {
    if (pkg.packageId === params.excludingPackageId) continue;
    if (pkg.status !== "ready") continue;
    for (const url of pkg.requiredImageUrls) {
      stillNeeded.add(url);
    }
  }
  return params.candidateUrls.filter((url) => !stillNeeded.has(url));
}

export function computeOutboxBackoffMs(retryCount: number): number {
  const clamped = Math.max(0, Math.min(6, retryCount));
  const schedule = [5_000, 15_000, 45_000, 120_000, 300_000, 600_000, 600_000];
  return schedule[clamped] ?? 600_000;
}

export function shouldExcludeUrlFromServiceWorkerCache(pathname: string): boolean {
  if (!pathname) return true;
  if (
    pathname.startsWith("/api/auth") ||
    pathname.startsWith("/api/student") ||
    pathname.startsWith("/api/admin") ||
    pathname.startsWith("/api/reports") ||
    pathname.startsWith("/api/visit") ||
    pathname.startsWith("/api/questions") ||
    pathname.startsWith("/api/offline/packages") ||
    pathname.startsWith("/admin") ||
    pathname.startsWith("/profile")
  ) {
    return true;
  }
  return false;
}

export function formatBytesFa(bytes: number | null | undefined): string {
  if (typeof bytes !== "number" || !Number.isFinite(bytes) || bytes < 0) {
    return "نامشخص";
  }
  const toFa = (n: string) =>
    n.replace(/\d/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[Number(d)] ?? d);
  if (bytes < 1024) {
    return `${toFa(String(Math.round(bytes)))} بایت`;
  }
  if (bytes < 1024 * 1024) {
    return `${toFa((bytes / 1024).toFixed(1).replace(/\.0$/, ""))} کیلوبایت`;
  }
  return `${toFa((bytes / (1024 * 1024)).toFixed(1).replace(/\.0$/, ""))} مگابایت`;
}

export function pickPackageMeta(pkg: StoredOfflinePackage): OfflinePackageMeta {
  return {
    packageId: pkg.packageId,
    version: pkg.version,
    updatedAt: pkg.updatedAt,
    packageTitle: pkg.packageTitle,
    categoryTitle: pkg.categoryTitle,
    backHref: pkg.backHref,
    kind: pkg.kind,
    questionCount: pkg.questionCount,
    estimatedBytes: pkg.estimatedBytes,
    requiredImageUrls: pkg.requiredImageUrls,
  };
}
