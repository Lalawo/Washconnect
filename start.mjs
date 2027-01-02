// Entry point for the prebuilt runtime image (see Dockerfile in this folder).
//
// 1. Optional, one-time database initialisation for hosts without a shell:
//    when AUTO_INIT_DATABASE=true, the reviewed migration script checks the
//    database first and creates the schema ONLY if the database is completely
//    empty. A database that is already initialised is left untouched. Any
//    other state (partial schema, unknown tables) stops the start-up so that
//    nothing is overwritten.
//    With AUTO_MIGRATE_DATABASE=true as well, a database that is tracked and
//    only behind by new migrations is upgraded: the pending SQL is checked for
//    destructive statements first, then applied under an advisory lock by the
//    same reviewed script (which refuses any drifted or unknown schema).
// 2. Starts the API server, which also serves both web portals.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const appDir = path.dirname(fileURLToPath(import.meta.url));

// Defaults that the Dockerfile also sets. Some hosts (e.g. Dokploy/Railpack
// auto-detection) ignore the Dockerfile, so set them here too.
process.env.NODE_ENV ||= "production";
process.env.SERVE_FRONTENDS ||= "true";
process.env.PORT ||= "3000";
// Marks a release runtime: the API refuses NODE_ENV=development here (the
// development portal bypass must never run on a hosted server).
process.env.WASHCONNECT_RELEASE_RUNTIME ||= "vibe";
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
  if (state === "PENDING" && process.env.AUTO_MIGRATE_DATABASE === "true") {
    applyPendingMigrations(pending, { databaseHost, databaseName });
    return;
  }
  if (state === "PENDING") {
    fatal(
      `Database is ${pending.length} migration(s) behind (${pending.join(", ")}). Set AUTO_MIGRATE_DATABASE=true to apply them automatically on start, or apply them manually.`,
      { pending },
    );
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

// Statements that can lose data. Pending migrations containing any of these are
// never applied automatically; they need a reviewed manual run with a backup.
const DESTRUCTIVE_SQL = /\b(DROP\s+(TABLE|COLUMN|SCHEMA|TYPE|INDEX\s+(?!IF\s+EXISTS))|TRUNCATE|DELETE\s+FROM|ALTER\s+TABLE\s+\S+\s+RENAME|ALTER\s+COLUMN\s+\S+\s+(SET\s+DATA\s+)?TYPE)\b/i;

function applyPendingMigrations(pending, identity) {
  const journal = JSON.parse(readFileSync(path.join(appDir, "db", "drizzle", "meta", "_journal.json"), "utf8"));
  const known = new Set(journal.entries.map((entry) => entry.tag));
  for (const tag of pending) {
    if (!known.has(tag)) fatal(`Pending migration ${tag} is not in this release; refusing to upgrade.`);
    const sql = readFileSync(path.join(appDir, "db", "drizzle", `${tag}.sql`), "utf8");
    const match = sql.match(DESTRUCTIVE_SQL);
    if (match) {
      fatal(`Pending migration ${tag} contains a destructive statement (${match[0]}). It is not applied automatically: take a backup and apply it manually.`, { pending });
    }
  }
  log("Applying pending migrations", { pending, ...identity });
  const result = runMigrationScript(["migrate", "--target=hosted-upgrade", "--confirm-apply-pending-migrations"]);
  if (result.code !== 0 || result.output?.state !== "TRACKED") {
    fatal("Applying pending migrations failed. The database was left as the migration script reported; do NOT retry blindly.", {
      exitCode: result.code,
      state: result.output?.state ?? null,
      raw: result.raw,
    });
  }
  log("Database upgraded.", { latestApplied: result.output.latestApplied });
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
