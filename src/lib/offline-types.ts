import type { Question } from "@/types/quiz";
import type { ReportCategory } from "@/lib/reports";

export type OfflinePackageKind = "practice" | "konkur";

export type OfflinePackageStatus = "downloading" | "ready" | "failed";

export interface OfflinePackagePayload {
  packageId: string;
  version: string;
  updatedAt: string;
  packageTitle: string;
  categoryTitle: string;
  backHref: string;
  kind: OfflinePackageKind;
  questionCount: number;
  estimatedBytes: number;
  requiredImageUrls: string[];
  questions: Question[];
}

export interface OfflinePackageMeta {
  packageId: string;
  version: string;
  updatedAt: string;
  packageTitle: string;
  categoryTitle: string;
  backHref: string;
  kind: OfflinePackageKind;
  questionCount: number;
  estimatedBytes: number;
  requiredImageUrls: string[];
}

export interface StoredOfflinePackage extends OfflinePackageMeta {
  status: OfflinePackageStatus;
  questions: Question[];
  shellAssetsCached: boolean;
  assetsVerified: boolean;
  downloadedAt: string;
  verifiedAt: string | null;
  byteSize: number;
  errorMessage?: string;
}

export interface DownloadProgressInfo {
  packageId: string;
  phase: "shell" | "package" | "images" | "verifying";
  completedAssets: number;
  totalAssets: number;
  percent: number;
}

export interface OfflineAppShellManifest {
  buildId: string;
  coreRoutes: string[];
  staticAssets: string[];
  generatedAt: string;
}

export interface OfflineBrowserCapabilities {
  serviceWorkerSupported: boolean;
  indexedDbSupported: boolean;
  cacheStorageSupported: boolean;
  storageEstimateSupported: boolean;
  isLikelyPrivateOrRestricted: boolean;
}

export interface OfflineStorageEstimate {
  supported: boolean;
  usageBytes: number | null;
  quotaBytes: number | null;
  downloadedPackagesBytes: number;
}

export interface OfflineReportOutboxPayload {
  clientReportId: string;
  questionId: string;
  packageId: string;
  category: ReportCategory;
  description?: string;
  reporterName?: string;
  visitorToken?: string;
}

export interface OfflineOutboxItem {
  id: string;
  kind: "report";
  ownerId?: string;
  payload: OfflineReportOutboxPayload;
  createdAt: string;
  retryCount: number;
  nextRetryAt: number;
  lastError: string | null;
  permanentlyFailed?: boolean;
  failureStatus?: number;
}

export interface OfflineIntegrityReport {
  packageId: string;
  ok: boolean;
  missingAssets: string[];
  reason?: string;
}
