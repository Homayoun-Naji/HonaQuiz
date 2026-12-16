"use client";

import { PackageOfflineBadge } from "@/components/PackageOfflineBadge";

export function KonkurOfflineAction({ packageId }: { packageId: string }) {
  return (
    <div className="pt-1">
      <PackageOfflineBadge packageId={packageId} compact />
    </div>
  );
}
