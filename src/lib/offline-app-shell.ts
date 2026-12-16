import fs from "node:fs";
import path from "node:path";
import { extractNextStaticAssetUrlsFromHtml } from "./offline-package-helpers.ts";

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

const RELEVANT_PRERENDERED_HTML_FILES = [
  "index.html",
  "offline.html",
  path.join("offline", "quiz.html"),
  "subjects.html",
  "konkur.html",
] as const;

export function readNextBuildId(nextDir: string): string {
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

function isCacheableStaticFile(filePath: string): boolean {
  return filePath.endsWith(".js") || filePath.endsWith(".css");
}

function collectCssFilesInDir(
  dirPath: string,
  prefix: string,
  addAsset: (relPath: string) => void
) {
  try {
    if (!fs.existsSync(dirPath)) return;
    for (const file of fs.readdirSync(dirPath)) {
      if (file.endsWith(".css")) {
        addAsset(`${prefix}/${file}`);
      }
    }
  } catch {
    // Ignore missing directories in dev or stripped serverless bundles
  }
}

export function collectBuildStaticAssets(nextDir: string): string[] {
  const seen = new Set<string>();
  const assets: string[] = [];

  const addAsset = (relPath: string) => {
    if (!relPath || typeof relPath !== "string") return;
    const clean = relPath.split("?")[0] ?? relPath;
    const normalized = clean.startsWith("/_next/")
      ? clean
      : `/_next/${clean.replace(/^\/+/, "")}`;
    if (!seen.has(normalized)) {
      seen.add(normalized);
      assets.push(normalized);
    }
  };

  // 1. Legacy/Webpack app-build-manifest.json (if present)
  try {
    const appManifestPath = path.join(nextDir, "app-build-manifest.json");
    if (fs.existsSync(appManifestPath)) {
      const parsed = JSON.parse(fs.readFileSync(appManifestPath, "utf-8")) as {
        pages?: Record<string, unknown>;
      };
      if (parsed?.pages && typeof parsed.pages === "object") {
        for (const routeKey of RELEVANT_APP_ROUTES) {
          const files = parsed.pages[routeKey];
          if (!Array.isArray(files)) continue;
          for (const f of files) {
            if (typeof f === "string" && isCacheableStaticFile(f)) {
              addAsset(f);
            }
          }
        }
      }
    }
  } catch {
    // Best-effort reading of app-build-manifest.json
  }

  // 2. Next.js 16 Turbopack build-manifest.json (polyfillFiles, rootMainFiles, bootstrap params)
  try {
    const buildManifestPath = path.join(nextDir, "build-manifest.json");
    if (fs.existsSync(buildManifestPath)) {
      const parsed = JSON.parse(fs.readFileSync(buildManifestPath, "utf-8")) as {
        polyfillFiles?: unknown;
        rootMainFiles?: unknown;
        pages?: Record<string, unknown>;
        pagesChunkGroupBootstrapParams?: Record<
          string,
          { otherChunks?: unknown } | undefined
        >;
      };

      for (const list of [parsed?.polyfillFiles, parsed?.rootMainFiles]) {
        if (!Array.isArray(list)) continue;
        for (const f of list) {
          if (typeof f === "string" && isCacheableStaticFile(f)) {
            addAsset(f);
          }
        }
      }

      if (
        parsed?.pagesChunkGroupBootstrapParams &&
        typeof parsed.pagesChunkGroupBootstrapParams === "object"
      ) {
        for (const routeKey of RELEVANT_APP_ROUTES) {
          const entry = parsed.pagesChunkGroupBootstrapParams[routeKey];
          if (entry && Array.isArray(entry.otherChunks)) {
            for (const f of entry.otherChunks) {
              if (typeof f === "string" && isCacheableStaticFile(f)) {
                addAsset(f);
              }
            }
          }
        }
      }

      if (parsed?.pages && typeof parsed.pages === "object") {
        for (const routeKey of RELEVANT_APP_ROUTES) {
          const files = parsed.pages[routeKey];
          if (!Array.isArray(files)) continue;
          for (const f of files) {
            if (typeof f === "string" && isCacheableStaticFile(f)) {
              addAsset(f);
            }
          }
        }
      }
    }
  } catch {
    // Best-effort reading of build-manifest.json
  }

  // 3. Prerendered core app shell HTML files (captures route CSS + script chunks accurately)
  try {
    const serverAppDir = path.join(nextDir, "server", "app");
    if (fs.existsSync(serverAppDir)) {
      for (const relHtml of RELEVANT_PRERENDERED_HTML_FILES) {
        const htmlPath = path.join(serverAppDir, relHtml);
        if (!fs.existsSync(htmlPath)) continue;
        const html = fs.readFileSync(htmlPath, "utf-8");
        for (const url of extractNextStaticAssetUrlsFromHtml(html)) {
          addAsset(url);
        }
      }
    }
  } catch {
    // Best-effort HTML inspection
  }

  // 4. Include bundled KaTeX/Vazirmatn fonts and CSS chunks from .next/static/
  try {
    const mediaDir = path.join(nextDir, "static", "media");
    if (fs.existsSync(mediaDir)) {
      for (const file of fs.readdirSync(mediaDir)) {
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

  collectCssFilesInDir(path.join(nextDir, "static", "css"), "static/css", addAsset);
  collectCssFilesInDir(path.join(nextDir, "static", "chunks"), "static/chunks", addAsset);

  return assets;
}
