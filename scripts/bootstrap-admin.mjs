import fs from "node:fs";
import path from "node:path";
import { ensureSchema } from "../src/lib/db.ts";
import { bootstrapSuperAdmin } from "../src/lib/admin-auth-repository.ts";

function loadEnvFileIfPresent(filePath) {
  if (!fs.existsSync(filePath)) return;
  const content = fs.readFileSync(filePath, "utf8");
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eqIndex = line.indexOf("=");
    if (eqIndex <= 0) continue;
    const key = line.slice(0, eqIndex).trim();
    if (!key || key in process.env) continue;
    let value = line.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    process.env[key] = value;
  }
}

async function main() {
  const rootDir = process.cwd();
  loadEnvFileIfPresent(path.join(rootDir, ".env.local"));
  loadEnvFileIfPresent(path.join(rootDir, ".env"));

  const email = process.env.ADMIN_BOOTSTRAP_EMAIL;
  if (!email || !email.trim()) {
    console.error(
      "[HonaQuiz Admin Bootstrap] Missing ADMIN_BOOTSTRAP_EMAIL environment variable."
    );
    process.exit(1);
  }

  const result = await bootstrapSuperAdmin(email, ensureSchema);
  if (!result.ok) {
    console.error(`[HonaQuiz Admin Bootstrap] Refused: ${result.error}`);
    process.exit(1);
  }

  console.log(
    `[HonaQuiz Admin Bootstrap] Initial SUPER_ADMIN created for ${result.admin.email} (id=${result.admin.id}).`
  );
}

main().catch((err) => {
  console.error(
    "[HonaQuiz Admin Bootstrap] Unexpected error:",
    err instanceof Error ? err.message : "unknown error"
  );
  process.exit(1);
});
