import path from "node:path";
import { NextResponse } from "next/server";
import {
  collectBuildStaticAssets,
  readNextBuildId,
} from "@/lib/offline-app-shell";
import {
  OFFLINE_CORE_ICON_URLS,
  OFFLINE_CORE_SHELL_ROUTES,
} from "@/lib/offline-package-helpers";
import type { OfflineAppShellManifest } from "@/lib/offline-types";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const nextDir = path.join(process.cwd(), ".next");
    const buildId = readNextBuildId(nextDir);
    const staticAssets = collectBuildStaticAssets(nextDir);

    const manifest: OfflineAppShellManifest = {
      buildId,
      coreRoutes: [...OFFLINE_CORE_SHELL_ROUTES],
      staticAssets: [...OFFLINE_CORE_ICON_URLS, ...staticAssets],
      generatedAt: new Date().toISOString(),
    };

    return NextResponse.json(manifest, {
      headers: {
        "Cache-Control": "no-store",
      },
    });
  } catch {
    return NextResponse.json(
      { ok: false, error: "خطا در تهیه فهرست منابع آفلاین." },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
