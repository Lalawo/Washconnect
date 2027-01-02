import { createHash } from "node:crypto";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import pg from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate as runMigrations } from "drizzle-orm/node-postgres/migrator";
import { readMigrationFiles } from "drizzle-orm/migrator";
import {
  inspectRailwayDatabase,
  resolveMigrationTarget,
  validateRailwayBootstrapInvocation,
} from "./railway-bootstrap-guards.mjs";

const { Pool } = pg;
const packageDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const migrationsDir = path.join(packageDir, "drizzle");
const journal = JSON.parse(
  await readFile(path.join(migrationsDir, "meta/_journal.json"), "utf8"),
);
const migrations = readMigrationFiles({ migrationsFolder: migrationsDir });
const baselineEntry = journal.entries[0];
const migrationsTable = '"drizzle"."__drizzle_migrations"';

function fail(message) {
  throw new Error(message);
}

function getTarget(action, args) {
  const target = resolveMigrationTarget({
    action,
    args,
    envTarget: process.env.DB_MIGRATION_TARGET,
  });
  if (!process.env.MIGRATION_DATABASE_URL) {
    fail("MIGRATION_DATABASE_URL is required; DATABASE_URL is not used by migration commands.");
  }

  return target;
}

async function getMigrationsFolderThrough(tag) {
  if (!tag) return { folder: migrationsDir, cleanup: async () => {} };

  const targetIndex = journal.entries.findIndex((entry) => entry.tag === tag);
  if (targetIndex < 0) {
    fail(`Unknown migration tag for DB_MIGRATION_UP_TO: ${tag}`);
  }

  const folder = await mkdtemp(path.join(tmpdir(), "washconnect-migrations-"));
  try {
    await cp(migrationsDir, folder, { recursive: true });
    await writeFile(
      path.join(folder, "meta/_journal.json"),
      `${JSON.stringify({
        ...journal,
        entries: journal.entries.slice(0, targetIndex + 1),
      }, null, 2)}\n`,
    );
  } catch (error) {
    await rm(folder, { recursive: true, force: true });
    throw error;
  }
  return {
    folder,
    cleanup: () => rm(folder, { recursive: true, force: true }),
  };
}

function getSnapshot(entry) {
  return readFile(
    path.join(
      migrationsDir,
      "meta",
      `${String(entry.idx).padStart(4, "0")}_snapshot.json`,
    ),
    "utf8",
  ).then(JSON.parse);
}

function normalizeType(column) {
  if (column.type === "serial") return "integer";
  if (column.type === "bigserial") return "bigint";
  return column.type;
}

function matchesType(expected, actual) {
  const wanted = normalizeType(expected);
  const actualType = actual.data_type === "time without time zone"
    ? "time"
    : actual.data_type;

  if (wanted.endsWith("[]")) {
    const elementType = wanted.slice(0, -2);
    const expectedUdt = elementType === "integer" ? "_int4" : `_${elementType}`;
    return actual.data_type === "ARRAY" && actual.udt_name === expectedUdt;
  }

  if (wanted.startsWith("numeric(")) {
    const [, precision, scale] = wanted.match(/^numeric\((\d+),\s*(\d+)\)$/) ?? [];
    return (
      actual.data_type === "numeric" &&
      Number(actual.numeric_precision) === Number(precision) &&
      Number(actual.numeric_scale) === Number(scale)
    );
  }

  return actualType === wanted;
}

async function inspectSchema(pool, snapshot) {
  const expectedTables = snapshot.tables;
  const actualTablesResult = await pool.query(
    `SELECT table_name
       FROM information_schema.tables
      WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
      ORDER BY table_name`,
  );
  const actualTableNames = new Set(actualTablesResult.rows.map((row) => row.table_name));
  const expectedTableNames = new Set(
    Object.values(expectedTables).map((table) => table.name),
  );
  const problems = [];

  for (const tableName of expectedTableNames) {
    if (!actualTableNames.has(tableName)) problems.push(`missing table public.${tableName}`);
  }
  for (const tableName of actualTableNames) {
    if (!expectedTableNames.has(tableName)) problems.push(`unexpected table public.${tableName}`);
  }

  const columnResult = await pool.query(
    `SELECT table_name, column_name, data_type, udt_name, is_nullable,
            numeric_precision, numeric_scale
       FROM information_schema.columns
      WHERE table_schema = 'public'
      ORDER BY table_name, ordinal_position`,
  );
  const actualColumns = new Map();
  for (const row of columnResult.rows) {
    if (!actualColumns.has(row.table_name)) actualColumns.set(row.table_name, new Map());
    actualColumns.get(row.table_name).set(row.column_name, row);
  }

  for (const [qualifiedName, table] of Object.entries(expectedTables)) {
    const tableName = qualifiedName.split(".").at(-1);
    const actual = actualColumns.get(tableName) ?? new Map();
    const expectedNames = new Set(Object.keys(table.columns));

    for (const [columnName, column] of Object.entries(table.columns)) {
      const found = actual.get(columnName);
      if (!found) {
        problems.push(`missing column public.${tableName}.${columnName}`);
        continue;
      }
      if (!matchesType(column, found)) {
        problems.push(
          `type mismatch public.${tableName}.${columnName}: expected ${column.type}, found ${found.data_type}`,
        );
      }
      const expectedNullable = !column.notNull;
      if ((found.is_nullable === "YES") !== expectedNullable) {
        problems.push(`nullability mismatch public.${tableName}.${columnName}`);
      }
    }
    for (const columnName of actual.keys()) {
      if (!expectedNames.has(columnName)) {
        problems.push(`unexpected column public.${tableName}.${columnName}`);
      }
    }
  }

  const primaryKeyResult = await pool.query(
    `SELECT tc.table_name, kcu.column_name, kcu.ordinal_position
       FROM information_schema.table_constraints tc
       JOIN information_schema.key_column_usage kcu
         ON tc.constraint_catalog = kcu.constraint_catalog
        AND tc.constraint_schema = kcu.constraint_schema
        AND tc.constraint_name = kcu.constraint_name
        AND tc.table_name = kcu.table_name
      WHERE tc.table_schema = 'public' AND tc.constraint_type = 'PRIMARY KEY'
      ORDER BY tc.table_name, kcu.ordinal_position`,
  );
  const actualPrimaryKeys = groupColumns(primaryKeyResult.rows);
  for (const [qualifiedName, table] of Object.entries(expectedTables)) {
    const tableName = qualifiedName.split(".").at(-1);
    const expectedColumns = Object.entries(table.columns)
      .filter(([, column]) => column.primaryKey)
      .map(([name]) => name);
    const actual = actualPrimaryKeys.get(tableName) ?? [];
    if (JSON.stringify(actual) !== JSON.stringify(expectedColumns)) {
      problems.push(`primary key mismatch public.${tableName}`);
    }
  }

  const foreignKeyResult = await pool.query(
    `SELECT source.relname AS table_name,
            target.relname AS referenced_table,
            source_column.attname AS column_name,
            target_column.attname AS referenced_column,
            CASE constraint_row.confdeltype
              WHEN 'r' THEN 'restrict'
              WHEN 'c' THEN 'cascade'
              WHEN 'n' THEN 'set null'
              WHEN 'd' THEN 'set default'
              ELSE 'no action'
            END AS delete_rule,
            CASE constraint_row.confupdtype
              WHEN 'r' THEN 'restrict'
              WHEN 'c' THEN 'cascade'
              WHEN 'n' THEN 'set null'
              WHEN 'd' THEN 'set default'
              ELSE 'no action'
            END AS update_rule
       FROM pg_constraint constraint_row
       JOIN pg_class source ON source.oid = constraint_row.conrelid
       JOIN pg_namespace source_schema ON source_schema.oid = source.relnamespace
       JOIN pg_class target ON target.oid = constraint_row.confrelid
       JOIN LATERAL unnest(constraint_row.conkey) WITH ORDINALITY
            AS source_key(attnum, position) ON true
       JOIN LATERAL unnest(constraint_row.confkey) WITH ORDINALITY
            AS target_key(attnum, position) ON target_key.position = source_key.position
       JOIN pg_attribute source_column
         ON source_column.attrelid = source.oid
        AND source_column.attnum = source_key.attnum
       JOIN pg_attribute target_column
         ON target_column.attrelid = target.oid
        AND target_column.attnum = target_key.attnum
      WHERE constraint_row.contype = 'f'
        AND source_schema.nspname = 'public'
      ORDER BY source.relname, constraint_row.conname, source_key.position`,
  );
  const actualForeignKeys = new Set(
    foreignKeyResult.rows.map((row) =>
      [
        row.table_name,
        row.referenced_table,
        row.column_name,
        row.referenced_column,
        row.delete_rule.toLowerCase(),
        row.update_rule.toLowerCase(),
      ].join("|"),
    ),
  );
  const expectedForeignKeys = new Set();
  for (const [qualifiedName, table] of Object.entries(expectedTables)) {
    for (const foreignKey of Object.values(table.foreignKeys ?? {})) {
      const tableName = qualifiedName.split(".").at(-1);
      for (let i = 0; i < foreignKey.columnsFrom.length; i += 1) {
        const expected = [
          tableName,
          foreignKey.tableTo,
          foreignKey.columnsFrom[i],
          foreignKey.columnsTo[i],
          foreignKey.onDelete,
          foreignKey.onUpdate,
        ].join("|");
        expectedForeignKeys.add(expected);
      }
    }
  }
  for (const foreignKey of expectedForeignKeys) {
    if (!actualForeignKeys.has(foreignKey)) problems.push(`missing foreign key ${foreignKey}`);
  }
  for (const foreignKey of actualForeignKeys) {
    if (!expectedForeignKeys.has(foreignKey)) problems.push(`unexpected foreign key ${foreignKey}`);
  }

  const indexResult = await pool.query(
    `SELECT tablename AS table_name, indexname AS index_name
       FROM pg_indexes
      WHERE schemaname = 'public'`,
  );
  const actualIndexes = new Set(
    indexResult.rows.map((row) => `${row.table_name}|${row.index_name}`),
  );
  for (const [qualifiedName, table] of Object.entries(expectedTables)) {
    const tableName = qualifiedName.split(".").at(-1);
    const expectedIndexNames = [
      ...Object.keys(table.indexes ?? {}),
      ...Object.keys(table.uniqueConstraints ?? {}),
    ];
    for (const indexName of expectedIndexNames) {
      if (!actualIndexes.has(`${tableName}|${indexName}`)) {
        problems.push(`missing index/unique constraint ${tableName}.${indexName}`);
      }
    }
  }

  return {
    matches: problems.length === 0,
    expectedTableCount: expectedTableNames.size,
    actualTableCount: actualTableNames.size,
    problems,
  };
}

function groupColumns(rows) {
  const result = new Map();
  for (const row of rows) {
    if (!result.has(row.table_name)) result.set(row.table_name, []);
    result.get(row.table_name).push(row.column_name);
  }
  return result;
}

async function getApplied(pool) {
  const exists = await pool.query(`SELECT to_regclass(${`'${migrationsTable.replaceAll('"', "")}'`}) AS relation`);
  if (!exists.rows[0].relation) return [];
  const result = await pool.query(
    `SELECT hash, created_at FROM ${migrationsTable} ORDER BY created_at, id`,
  );
  return result.rows;
}

async function getStatus(pool) {
  const applied = await getApplied(pool);
  const knownByHash = new Map(migrations.map((migration) => [migration.hash, migration]));
  const unknownApplied = applied.filter((item) => {
    const known = knownByHash.get(item.hash);
    return !known || Number(item.created_at) !== known.folderMillis;
  });
  const appliedHashes = new Set(applied.map((item) => item.hash));
  const appliedKnown = migrations.filter((migration) => appliedHashes.has(migration.hash));
  const pending = migrations.filter((migration) => !appliedHashes.has(migration.hash));
  const publicTables = await pool.query(
    `SELECT count(*)::int AS count FROM information_schema.tables
      WHERE table_schema = 'public' AND table_type = 'BASE TABLE'`,
  );

  let snapshot;
  let schema;
  let state;
  if (appliedKnown.length > 0) {
    const lastMigration = appliedKnown.at(-1);
    const entry = journal.entries.find((item) => item.when === lastMigration.folderMillis);
    snapshot = await getSnapshot(entry);
    schema = await inspectSchema(pool, snapshot);
    state = unknownApplied.length > 0 ? "UNKNOWN_MIGRATION" : "TRACKED";
  } else if (Number(publicTables.rows[0].count) === 0) {
    state = "EMPTY";
  } else {
    snapshot = await getSnapshot(baselineEntry);
    schema = await inspectSchema(pool, snapshot);
    state = schema.matches ? "BASELINE_READY" : "UNTRACKED_SCHEMA";
  }

  if (schema && !schema.matches) state = "SCHEMA_DRIFT";
  if (state === "TRACKED" && pending.length > 0) state = "PENDING";

  return {
    state,
    applied: appliedKnown.map((migration) =>
      journal.entries.find((entry) => entry.when === migration.folderMillis)?.tag,
    ),
    latestApplied:
      journal.entries.find((entry) => entry.when === appliedKnown.at(-1)?.folderMillis)?.tag ??
      null,
    pending: pending.map((migration) =>
      journal.entries.find((entry) => entry.when === migration.folderMillis)?.tag,
    ),
    unknownAppliedCount: unknownApplied.length,
    schema: schema
      ? {
          matches: schema.matches,
          expectedTables: schema.expectedTableCount,
          actualTables: schema.actualTableCount,
          problems: schema.problems,
        }
      : null,
  };
}

async function main() {
  const action = process.argv[2];
  const args = process.argv.slice(3);
  const target = getTarget(action, args);
  const railwayBootstrap = target === "railway-bootstrap"
    ? validateRailwayBootstrapInvocation({
        action,
        args,
        databaseUrl: process.env.MIGRATION_DATABASE_URL,
        expectedHost: process.env.DB_MIGRATION_EXPECT_HOST,
        expectedDatabase: process.env.DB_MIGRATION_EXPECT_DATABASE,
        expectedUser: process.env.DB_MIGRATION_EXPECT_USER,
        migrationLimit: process.env.DB_MIGRATION_UP_TO,
        envTarget: process.env.DB_MIGRATION_TARGET,
      })
    : null;
  const pool = new Pool({ connectionString: process.env.MIGRATION_DATABASE_URL });

  try {
    if (action === "status") {
      const status = await getStatus(pool);
      const identity = target === "railway-readonly"
        ? await pool.query(
            "SELECT current_database() AS database_name, current_user AS database_user",
          )
        : null;
      let railwayReadiness = null;
      if (identity) {
        const databaseName = identity.rows[0].database_name;
        const databaseUser = identity.rows[0].database_user;
        const databaseHost = new URL(process.env.MIGRATION_DATABASE_URL).hostname;
        try {
          await inspectRailwayDatabase(pool, {
            expectedHost: databaseHost,
            expectedDatabase: databaseName,
            expectedUser: databaseUser,
          });
          railwayReadiness = {
            databaseHost,
            railwayBootstrapReady: status.state === "EMPTY",
          };
        } catch (error) {
          railwayReadiness = {
            databaseHost,
            railwayBootstrapReady: false,
            railwayBootstrapRefusal: error.message,
          };
        }
      }
      console.log(JSON.stringify({
        target,
        ...(identity
          ? {
              databaseName: identity.rows[0].database_name,
              databaseUser: identity.rows[0].database_user,
            }
          : {}),
        ...(railwayReadiness ?? {}),
        ...status,
      }, null, 2));
      if (["UNKNOWN_MIGRATION", "SCHEMA_DRIFT", "UNTRACKED_SCHEMA"].includes(status.state)) {
        process.exitCode = 2;
      }
      return;
    }

    if (action === "bootstrap") {
      const lockClient = await pool.connect();
      try {
        await lockClient.query("SELECT pg_advisory_lock($1, $2)", [19861122, 43]);
        const identity = await inspectRailwayDatabase(pool, {
          expectedHost: railwayBootstrap.expectedHost,
          expectedDatabase: railwayBootstrap.expectedDatabase,
          expectedUser: railwayBootstrap.expectedUser,
        });
        const before = await getStatus(pool);
        if (before.state !== "EMPTY") {
          fail(
            `Railway bootstrap refused: expected an empty database; found ${before.state}. Use railway:status and reconcile manually.`,
          );
        }

        const migrationFolder = await getMigrationsFolderThrough();
        try {
          await runMigrations(drizzle(pool), {
            migrationsFolder: migrationFolder.folder,
            migrationsSchema: "drizzle",
            migrationsTable: "__drizzle_migrations",
          });
        } finally {
          await migrationFolder.cleanup();
        }

        const after = await getStatus(pool);
        if (after.state !== "TRACKED" || after.pending.length > 0) {
          fail(
            `Railway bootstrap did not reach a clean state through the latest migration: ${after.state}. Stop and inspect with railway:status before retrying.`,
          );
        }
        console.log(JSON.stringify({
          target,
          action: "bootstrap",
          databaseHost: identity.databaseHost,
          databaseName: identity.databaseName,
          databaseUser: identity.databaseUser,
          latestApplied: after.latestApplied,
          appliedCount: after.applied.length,
          state: after.state,
          schema: after.schema,
        }, null, 2));
      } finally {
        await lockClient.query("SELECT pg_advisory_unlock($1, $2)", [19861122, 43]);
        lockClient.release();
      }
      return;
    }

    if (action === "baseline") {
      if (!process.argv.includes("--confirm-current-schema")) {
        fail(
          "Baseline adoption changes migration metadata only. Verify the full current schema and rerun with --confirm-current-schema.",
        );
      }
      const baseline = migrations[0];
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await client.query("SELECT pg_advisory_xact_lock($1, $2)", [19861122, 43]);
        const status = await getStatus(pool);
        if (status.state !== "BASELINE_READY") {
          fail(`Baseline refused: expected an untracked schema matching the baseline; found ${status.state}.`);
        }
        const applied = await getApplied(pool);
        if (applied.length > 0) fail("Baseline refused: migration history already exists.");
        await client.query('CREATE SCHEMA IF NOT EXISTS "drizzle"');
        await client.query(
          `CREATE TABLE IF NOT EXISTS ${migrationsTable} (
            id serial PRIMARY KEY,
            hash text NOT NULL,
            created_at bigint
          )`,
        );
        const existing = await client.query(
          `SELECT count(*)::int AS count FROM ${migrationsTable}`,
        );
        if (existing.rows[0].count !== 0) fail("Baseline refused: migration metadata is not empty.");
        await client.query(
          `INSERT INTO ${migrationsTable} (hash, created_at) VALUES ($1, $2)`,
          [baseline.hash, baseline.folderMillis],
        );
        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
      const after = await getStatus(pool);
      console.log(JSON.stringify({ target, action: "baseline", ...after }, null, 2));
      return;
    }

    if (action === "migrate") {
      const lockClient = await pool.connect();
      try {
        await lockClient.query("SELECT pg_advisory_lock($1, $2)", [19861122, 43]);
        const before = await getStatus(pool);
        if (before.state === "UNTRACKED_SCHEMA") {
          fail("Migration refused: existing schema is not tracked. Verify it and adopt the baseline first.");
        }
        if (before.state === "SCHEMA_DRIFT" || before.state === "UNKNOWN_MIGRATION") {
          fail(`Migration refused: database state is ${before.state}; repair or reconcile first.`);
        }
        if (before.state === "BASELINE_READY") {
          fail("Migration refused: existing schema requires explicit baseline adoption before future migrations.");
        }
        const migrationFolder = await getMigrationsFolderThrough(process.env.DB_MIGRATION_UP_TO);
        try {
          await runMigrations(drizzle(pool), {
            migrationsFolder: migrationFolder.folder,
            migrationsSchema: "drizzle",
            migrationsTable: "__drizzle_migrations",
          });
        } finally {
          await migrationFolder.cleanup();
        }
        const after = await getStatus(pool);
        const migrationLimitIndex = process.env.DB_MIGRATION_UP_TO
          ? journal.entries.findIndex((entry) => entry.tag === process.env.DB_MIGRATION_UP_TO)
          : journal.entries.length - 1;
        const pendingWithinLimit = after.pending.filter((tag) => {
          const pendingIndex = journal.entries.findIndex((entry) => entry.tag === tag);
          return pendingIndex >= 0 && pendingIndex <= migrationLimitIndex;
        });
        console.log(JSON.stringify({
          target,
          action: "migrate",
          ...(process.env.DB_MIGRATION_UP_TO ? { migrationThrough: process.env.DB_MIGRATION_UP_TO } : {}),
          ...after,
        }, null, 2));
        if (
          !["TRACKED", "PENDING"].includes(after.state) ||
          pendingWithinLimit.length > 0 ||
          (after.state === "PENDING" && !process.env.DB_MIGRATION_UP_TO)
        ) {
          fail(`Migration did not reach a clean state through the requested limit: ${after.state}.`);
        }
      } finally {
        await lockClient.query("SELECT pg_advisory_unlock($1, $2)", [19861122, 43]);
        lockClient.release();
      }
      return;
    }

    if (action === "push") {
      if (target !== "development" && target !== "test") {
        fail("Drizzle push is allowed only for explicit development/test targets.");
      }
      const result = spawnSync(
        "pnpm",
        ["exec", "drizzle-kit", "push", "--config", "./drizzle.config.ts"],
        {
          cwd: packageDir,
          stdio: "inherit",
          env: {
            ...process.env,
            DATABASE_URL: process.env.MIGRATION_DATABASE_URL,
          },
        },
      );
      if (result.error) throw result.error;
      if (result.status !== 0) process.exitCode = result.status ?? 1;
      return;
    }

    fail("Use one of: status, migrate, baseline, push, bootstrap.");
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
