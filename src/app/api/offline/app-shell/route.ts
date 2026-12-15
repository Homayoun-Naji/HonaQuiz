import fs from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";
import {
  OFFLINE_CORE_ICON_URLS,
  OFFLINE_CORE_SHELL_ROUTES,
} from "@/lib/offline-package-helpers";
import type { OfflineAppShellManifest } from "@/lib/offline-types";

export const dynamic = "force-dynamic";

const RELEVANT_APP_ROUTES = [
  "/layout",
  "/page",
  "/offline/page",
  "/offline/quiz/page",
  "/quiz/[packageId]/page",
  "/quiz/[packageId]/review/page",
  "/subjects/page",
  "/subjects/[subject]/page",
  "/subjects/[subject]/[grade]/page",
  "/konkur/page",
] as const;

function readNextBuildId(nextDir: string): string {
  try {
    const buildIdPath = path.join(nextDir, "BUILD_ID");
    if (fs.existsSync(buildIdPath)) {
      return fs.readFileSync(buildIdPath, "utf-8").trim() || "dev";
    }
  } catch {
    // Fallback below
  }
  return "dev";
}

function collectBuildStaticAssets(nextDir: string): string[] {
  const seen = new Set<string>();
  const assets: string[] = [];

  const addAsset = (relPath: string) => {
    const normalized = relPath.startsWith("/_next/")
      ? relPath
      : `/_next/${relPath.replace(/^\/+/, "")}`;
    if (!seen.has(normalized)) {
      seen.add(normalized);
      assets.push(normalized);
    }
  };

  try {
    const appManifestPath = path.join(nextDir, "app-build-manifest.json");
    if (fs.existsSync(appManifestPath)) {
      const parsed = JSON.parse(fs.readFileSync(appManifestPath, "utf-8")) as {
        pages?: Record<string, string[]>;
      };
      if (parsed?.pages && typeof parsed.pages === "object") {
        for (const routeKey of RELEVANT_APP_ROUTES) {
          const files = parsed.pages[routeKey];
          if (!Array.isArray(files)) continue;
          for (const f of files) {
            if (typeof f === "string" && (f.endsWith(".js") || f.endsWith(".css"))) {
              addAsset(f);
            }
          }
        }
      }
    }
  } catch {
    // Best-effort reading of app-build-manifest.json
  }

  // Include all bundled KaTeX and Vazirmatn fonts + CSS from .next/static/
  try {
    const mediaDir = path.join(nextDir, "static", "media");
    if (fs.existsSync(mediaDir)) {
      for (const file of fs.readdirSync(mediaDir)) {
        // Cache woff2 + woff fonts (and any png/svg static media) needed offline by KaTeX & Vazirmatn
        if (
          file.endsWith(".woff2") ||
          file.endsWith(".woff") ||
          file.endsWith(".ttf")
        ) {
          addAsset(`static/media/${file}`);
        }
      }
    }
  } catch {
    // Ignore missing static/media in dev mode
  }

  try {
    const cssDir = path.join(nextDir, "static", "css");
    if (fs.existsSync(cssDir)) {
      for (const file of fs.readdirSync(cssDir)) {
        if (file.endsWith(".css")) {
          addAsset(`static/css/${file}`);
        }
      }
    }
  } catch {
    // Ignore missing static/css in dev mode
  }

  return assets;
}

export async function GET() {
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
}
