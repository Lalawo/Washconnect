import { readFile, unlink } from "node:fs/promises";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import pg from "pg";

const { Pool } = pg;
const target = process.env.DB_MIGRATION_TARGET;
const baseUrl = process.env.MIGRATION_DATABASE_URL;

if (target !== "test" || !baseUrl) {
  console.error("Migration rehearsal requires DB_MIGRATION_TARGET=test and MIGRATION_DATABASE_URL.");
  process.exit(1);
}

const productionGuard = execute(
  "pnpm",
  ["--filter", "@workspace/db", "run", "migration:run"],
  {
    ...process.env,
    DB_MIGRATION_TARGET: "production",
    MIGRATION_DATABASE_URL: baseUrl,
  },
  1,
);
if (!/Production is not supported|Railway production is limited/.test(productionGuard)) {
  throw new Error("The migration runner did not reject the production target.");
}
const directDrizzleGuard = execute(
  "pnpm",
  ["--filter", "@workspace/db", "exec", "drizzle-kit", "push", "--config", "./drizzle.config.ts"],
  {
    ...process.env,
    DB_MIGRATION_TARGET: "production",
    MIGRATION_DATABASE_URL: baseUrl,
  },
  1,
);
if (!directDrizzleGuard.includes("Production is not supported")) {
  throw new Error("Direct Drizzle push did not reject the production target.");
}

const runId = `${process.pid}_${Date.now()}`;
const databases = {
  fresh: `washconnect_fresh_${runId}`,
  upgrade: `washconnect_upgrade_${runId}`,
  restored: `washconnect_restore_${runId}`,
};
const backupFile = path.join(os.tmpdir(), `washconnect_${runId}.dump`);
const adminPool = new Pool({ connectionString: baseUrl });

function databaseUrl(databaseName) {
  const url = new URL(baseUrl);
  url.pathname = `/${databaseName}`;
  return url.toString();
}

function execute(command, args, env, expectedStatus = 0) {
  const result = spawnSync(command, args, {
    cwd: process.cwd(),
    env,
    encoding: "utf8",
    maxBuffer: 10 * 1024 * 1024,
  });
  if (result.error) throw result.error;
  if (result.status !== expectedStatus) {
    throw new Error(
      `${command} ${args.join(" ")} exited with ${result.status}; ${result.stdout?.trim() || ""} ${result.stderr?.trim() || "no additional output"}`,
    );
  }
  if (result.stdout?.trim()) process.stdout.write(result.stdout);
  if (expectedStatus !== 0 && result.stderr?.trim()) process.stdout.write(result.stderr);
  return `${result.stdout ?? ""}${result.stderr ?? ""}`;
}

function pnpmDb(script, dbUrl, args = [], expectedStatus = 0) {
  return execute(
    "pnpm",
    ["--filter", "@workspace/db", "run", script, ...(args.length ? ["--", ...args] : [])],
    {
      ...process.env,
      DB_MIGRATION_TARGET: "test",
      MIGRATION_DATABASE_URL: dbUrl,
      DATABASE_URL: dbUrl,
    },
    expectedStatus,
  );
}

async function createDatabase(name) {
  if (!/^washconnect_[a-z]+_[0-9_]+$/.test(name)) {
    throw new Error("Refusing to create a database with an unexpected name.");
  }
  await adminPool.query(`CREATE DATABASE "${name}"`);
}

async function dropDatabase(name) {
  try {
    await adminPool.query(
      `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()`,
      [name],
    );
    await adminPool.query(`DROP DATABASE IF EXISTS "${name}"`);
  } catch {
    // Preserve the original test failure; the temporary database is isolated.
  }
}

async function assertSchemaState(dbUrl, expectedState) {
  const expectedExitCode = expectedState === "SCHEMA_DRIFT" ? 2 : 0;
  const output = pnpmDb("migration:status", dbUrl, [], expectedExitCode);
  const status = parseFirstJson(output);
  if (status.state !== expectedState) {
    throw new Error(`Expected schema state ${expectedState}, received ${status.state}.`);
  }
  if (expectedState !== "SCHEMA_DRIFT" && status.schema && !status.schema.matches) {
    throw new Error(`Schema check failed: ${status.schema.problems.join("; ")}`);
  }
  if (expectedState === "SCHEMA_DRIFT" && status.schema?.matches) {
    throw new Error("Schema status did not identify the injected drift.");
  }
}

async function assertCanonicalMasters(dbUrl, runId) {
  const pool = new Pool({ connectionString: dbUrl });
  try {
    const [partnerTypes, vehicleTypes, washModels] = await Promise.all([
      pool.query("SELECT type_code FROM partner_types ORDER BY type_code"),
      pool.query("SELECT type_code FROM vehicle_types ORDER BY type_code"),
      pool.query("SELECT model_code FROM platform_wash_models ORDER BY model_code"),
    ]);
    assert.deepEqual(
      partnerTypes.rows.map((row) => row.type_code),
      ["COMPANY_OWNED", "FRANCHISE", "MANAGED_OPERATOR"],
      "Partner type catalog differs from the platform's fixed values.",
    );
    assert.deepEqual(
      vehicleTypes.rows.map((row) => row.type_code),
      ["CAR", "MOTORCYCLE", "OTHER"],
      "Vehicle type catalog differs from the platform's fixed values.",
    );
    assert.deepEqual(
      washModels.rows.map((row) => row.model_code),
      ["2W-AW", "2W-HAW", "2W-SW", "4W-AW", "4W-CW", "4W-DW", "4W-HW", "4W-RW", "4W-SW", "4W-TW", "AUTOMATIC_WASH", "SELF_WASH"],
      "Wash model catalog differs from the platform's fixed values.",
    );

    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const [organization] = (await client.query(
        "INSERT INTO organizations (organization_code, organization_name) VALUES ($1, $2) RETURNING id",
        [`MIG-${runId}`, "Master catalog migration fixture"],
      )).rows;
      let partnerRejected = false;
      try {
        await client.query(
          "INSERT INTO partners (organization_id, partner_code, partner_name, partner_type_code) VALUES ($1, $2, $3, $4)",
          [organization.id, `MIG-${runId}`, "Migration fixture partner", "NOT_AUTHORIZED"],
        );
      } catch (error) {
        partnerRejected = error?.code === "23503";
        if (!partnerRejected) throw error;
      }
      assert.equal(partnerRejected, true, "Partner type foreign key accepted an unauthorized code.");
      await client.query("ROLLBACK");
    } finally {
      client.release();
    }

    const vehicleClient = await pool.connect();
    try {
      await vehicleClient.query("BEGIN");
      const [customer] = (await vehicleClient.query(
        "INSERT INTO users (name, phone, password_hash) VALUES ($1, $2, $3) RETURNING id",
        ["Migration fixture customer", `mig-${runId}`, "not-a-real-password"],
      )).rows;
      let vehicleRejected = false;
      try {
        await vehicleClient.query(
          "INSERT INTO vehicles (customer_id, plate_number, vehicle_type, canonical_vehicle_type_code) VALUES ($1, $2, $3, $4)",
          [customer.id, `MIG-${runId}`, "car", "TRUCK"],
        );
      } catch (error) {
        vehicleRejected = error?.code === "23503";
        if (!vehicleRejected) throw error;
      }
      assert.equal(vehicleRejected, true, "Vehicle type foreign key accepted an unauthorized code.");
      await vehicleClient.query("ROLLBACK");
    } finally {
      vehicleClient.release();
    }

    const washClient = await pool.connect();
    try {
      await washClient.query("BEGIN");
      let washModelRejected = false;
      try {
        await washClient.query(
          "INSERT INTO wash_models (model_code, model_name, platform_model_code) VALUES ($1, $2, $3)",
          [`MIG-${runId}`, "Migration fixture wash model", "MANUAL_WASH"],
        );
      } catch (error) {
        washModelRejected = error?.code === "23503";
        if (!washModelRejected) throw error;
      }
      assert.equal(washModelRejected, true, "Wash model foreign key accepted an unauthorized code.");
      await washClient.query("ROLLBACK");
    } finally {
      washClient.release();
    }
  } finally {
    await pool.end();
  }
}

function parseFirstJson(output) {
  const start = output.indexOf("{");
  if (start === -1) throw new Error("Migration status command returned no JSON state.");
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let index = start; index < output.length; index += 1) {
    const character = output[index];
    if (inString) {
      if (escaped) escaped = false;
      else if (character === "\\") escaped = true;
      else if (character === '"') inString = false;
      continue;
    }
    if (character === '"') inString = true;
    else if (character === "{") depth += 1;
    else if (character === "}") {
      depth -= 1;
      if (depth === 0) return JSON.parse(output.slice(start, index + 1));
    }
  }
  throw new Error("Migration status command returned incomplete JSON.");
}

try {
  for (const name of Object.values(databases)) await createDatabase(name);

  const freshUrl = databaseUrl(databases.fresh);
  pnpmDb("migration:run", freshUrl);
  await assertSchemaState(freshUrl, "TRACKED");
  await assertCanonicalMasters(freshUrl, runId);
  pnpmDb("migration:run", freshUrl);
  await assertSchemaState(freshUrl, "TRACKED");

  const upgradeUrl = databaseUrl(databases.upgrade);
  const upgradePool = new Pool({ connectionString: upgradeUrl });
  let branchId;
  const vehicleFixtures = [
    `MIG-${runId}-CAR`,
    `MIG-${runId}-SCOOTER`,
    `MIG-${runId}-OTHER`,
  ];
  try {
    const baselineSql = await readFile(
      path.join(process.cwd(), "drizzle", "0000_current_schema_baseline.sql"),
      "utf8",
    );
    await upgradePool.query(baselineSql);
    const inserted = await upgradePool.query(
      "INSERT INTO branches (name, address) VALUES ($1, $2) RETURNING id",
      ["migration-rehearsal", "fixture address"],
    );
    branchId = inserted.rows[0].id;
    const [customer] = (await upgradePool.query(
      "INSERT INTO users (name, phone, password_hash) VALUES ($1, $2, $3) RETURNING id",
      ["Migration vehicle fixture", `mig-baseline-${runId}`, "not-a-real-password"],
    )).rows;
    await upgradePool.query(
      "INSERT INTO vehicles (customer_id, plate_number, vehicle_type) VALUES ($1, $2, $3), ($1, $4, $5), ($1, $6, $7)",
      [customer.id, vehicleFixtures[0], "car", vehicleFixtures[1], "scooter", vehicleFixtures[2], "hoverboard"],
    );
  } finally {
    await upgradePool.end();
  }
  pnpmDb("migration:baseline", upgradeUrl, ["--confirm-current-schema"]);
  await assertSchemaState(upgradeUrl, "PENDING");
  pnpmDb("migration:run", upgradeUrl);
  await assertSchemaState(upgradeUrl, "TRACKED");
  const mappingPool = new Pool({ connectionString: upgradeUrl });
  try {
    const mappedVehicles = await mappingPool.query(
      "SELECT vehicle_type, canonical_vehicle_type_code FROM vehicles WHERE plate_number = ANY($1::text[]) ORDER BY vehicle_type",
      [vehicleFixtures],
    );
    assert.deepEqual(
      mappedVehicles.rows,
      [
        { vehicle_type: "car", canonical_vehicle_type_code: "CAR" },
        { vehicle_type: "hoverboard", canonical_vehicle_type_code: null },
        { vehicle_type: "scooter", canonical_vehicle_type_code: "MOTORCYCLE" },
      ],
      "Vehicle backfill changed a legacy value or classified an unknown type.",
    );
  } finally {
    await mappingPool.end();
  }

  const driftPool = new Pool({ connectionString: upgradeUrl });
  try {
    await driftPool.query("CREATE TABLE migration_drift_canary (id integer PRIMARY KEY)");
  } finally {
    await driftPool.end();
  }
  await assertSchemaState(upgradeUrl, "SCHEMA_DRIFT");
  const cleanupPool = new Pool({ connectionString: upgradeUrl });
  try {
    await cleanupPool.query("DROP TABLE migration_drift_canary");
  } finally {
    await cleanupPool.end();
  }
  await assertSchemaState(upgradeUrl, "TRACKED");

  execute("pg_dump", [
    "--format=custom",
    "--no-owner",
    "--no-privileges",
    "--file",
    backupFile,
    upgradeUrl,
  ], process.env);
  execute("pg_restore", [
    "--no-owner",
    "--no-privileges",
    "--dbname",
    databaseUrl(databases.restored),
    backupFile,
  ], process.env);
  const restoredUrl = databaseUrl(databases.restored);
  await assertSchemaState(restoredUrl, "TRACKED");

  const restoredPool = new Pool({ connectionString: restoredUrl });
  try {
    const result = await restoredPool.query(
      "SELECT id, name FROM branches WHERE id = $1",
      [branchId],
    );
    if (result.rows.length !== 1 || result.rows[0].name !== "migration-rehearsal") {
      throw new Error("Backup restore did not retain the current-schema fixture row.");
    }
  } finally {
    await restoredPool.end();
  }

  console.log("Migration rehearsal passed: fresh install, baseline adoption, drift detection, backup, and restore.");
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await unlink(backupFile).catch(() => {});
  for (const name of Object.values(databases)) await dropDatabase(name);
  await adminPool.end();
}
