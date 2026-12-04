// Entry point for the prebuilt runtime image (see Dockerfile in this folder).
//
// 1. Optional, one-time database initialisation for hosts without a shell:
//    when AUTO_INIT_DATABASE=true, the reviewed migration script checks the
//    database first and creates the schema ONLY if the database is completely
//    empty. A database that is already initialised is left untouched. Any
//    other state (partial schema, unknown tables, pending migrations) stops
//    the start-up so that nothing is overwritten.
// 2. Starts the API server, which also serves both web portals.
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const appDir = path.dirname(fileURLToPath(import.meta.url));

// Defaults that the Dockerfile also sets. Some hosts (e.g. Dokploy/Railpack
// auto-detection) ignore the Dockerfile, so set them here too.
process.env.NODE_ENV ||= "production";
process.env.SERVE_FRONTENDS ||= "true";
process.env.PORT ||= "3000";
const migrationScript = path.join(appDir, "db", "scripts", "migrations.mjs");

function log(message, extra) {
  console.log(JSON.stringify({ level: "info", source: "start", msg: message, ...extra }));
}

function fatal(message, extra) {
  console.error(JSON.stringify({ level: "error", source: "start", msg: message, ...extra }));
  process.exit(1);
}

function runMigrationScript(args, extraEnv) {
  const env = { ...process.env, MIGRATION_DATABASE_URL: process.env.DATABASE_URL, ...extraEnv };
  delete env.DB_MIGRATION_TARGET;
  delete env.DB_MIGRATION_UP_TO;
  const result = spawnSync(process.execPath, [migrationScript, ...args], {
    cwd: appDir,
    env,
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
  });
  if (result.stderr?.trim()) console.error(result.stderr.trim());
  let output = null;
  try {
    const text = result.stdout ?? "";
    const start = text.indexOf("{");
    output = start >= 0 ? JSON.parse(text.slice(start)) : null;
  } catch {
    output = null;
  }
  return { code: result.status, output, raw: result.stdout };
}

function initialiseDatabaseIfEmpty() {
  if (!process.env.DATABASE_URL) fatal("DATABASE_URL is not set.");

  const status = runMigrationScript(["status", "--target=railway-readonly"]);
  if (!status.output?.state) {
    fatal("Could not read the database migration status. Check DATABASE_URL.", { exitCode: status.code, raw: status.raw });
  }
  const { state, pending = [], databaseHost, databaseName, databaseUser } = status.output;
  log("Database migration status", { state, pending: pending.length, databaseHost, databaseName });

  if (state === "TRACKED" && pending.length === 0) {
    log("Database is already initialised; nothing to do.");
    return;
  }
  if (state !== "EMPTY") {
    fatal(
      `Database is in state ${state}. Automatic initialisation only runs on an empty database, so start-up was stopped to protect existing data. Contact the developer to apply migrations manually.`,
      { pending },
    );
  }

  log("Empty database detected; creating schema and reference data (one time).");
  const bootstrap = runMigrationScript(
    ["bootstrap", "--target=railway-bootstrap", "--confirm-railway-production-bootstrap"],
    {
      DB_MIGRATION_EXPECT_HOST: databaseHost,
      DB_MIGRATION_EXPECT_DATABASE: databaseName,
      DB_MIGRATION_EXPECT_USER: databaseUser,
    },
  );
  if (bootstrap.code !== 0) {
    fatal("Database initialisation failed. Do NOT retry; keep the database as it is and contact the developer.", {
      exitCode: bootstrap.code,
      raw: bootstrap.raw,
    });
  }
  log("Database initialised.", { result: bootstrap.output });
}

if (process.env.AUTO_INIT_DATABASE === "true") {
  initialiseDatabaseIfEmpty();
}

log("Starting API server", {
  port: process.env.PORT,
  nodeEnv: process.env.NODE_ENV,
  hasDatabaseUrl: Boolean(process.env.DATABASE_URL),
  hasClerkSecret: Boolean(process.env.CLERK_SECRET_KEY),
  hasClerkPublishable: Boolean(process.env.CLERK_PUBLISHABLE_KEY),
});
if (!process.env.DATABASE_URL) {
  fatal("DATABASE_URL is not set. Add it in the app's Environment variables (connection string of the PostgreSQL database), then redeploy.");
}
process.chdir(appDir);
await import("./artifacts/api-server/dist/index.mjs");
