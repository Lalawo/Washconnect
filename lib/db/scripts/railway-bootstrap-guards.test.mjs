import assert from "node:assert/strict";
import test from "node:test";
import {
  inspectRailwayDatabase,
  resolveMigrationTarget,
  validateRailwayBootstrapInvocation,
} from "./railway-bootstrap-guards.mjs";

test("normal migration commands still require an explicit development or test target", () => {
  assert.equal(
    resolveMigrationTarget({
      action: "migrate",
      args: [],
      envTarget: "development",
    }),
    "development",
  );
  assert.equal(
    resolveMigrationTarget({
      action: "migrate",
      args: [],
      envTarget: "test",
    }),
    "test",
  );
  assert.throws(
    () =>
      resolveMigrationTarget({
        action: "migrate",
        args: [],
        envTarget: undefined,
      }),
    /development.*test/,
  );
});

test("Railway read-only mode only allows status", () => {
  assert.equal(
    resolveMigrationTarget({
      action: "status",
      args: ["--target=railway-readonly"],
      envTarget: undefined,
    }),
    "railway-readonly",
  );
  assert.throws(
    () =>
      resolveMigrationTarget({
        action: "migrate",
        args: ["--target=railway-readonly"],
        envTarget: undefined,
      }),
    /not allowed/,
  );
  assert.throws(
    () =>
      resolveMigrationTarget({
        action: "status",
        args: ["--target=railway-readonly", "--target=development"],
        envTarget: undefined,
      }),
    /exactly one/,
  );
});

test("Railway bootstrap requires its explicit target and confirmation", () => {
  const valid = {
    action: "bootstrap",
    args: [
      "--target=railway-bootstrap",
      "--confirm-railway-production-bootstrap",
    ],
    databaseUrl: "postgresql://example.invalid/db",
    expectedHost: "example.invalid",
    expectedDatabase: "railway",
    expectedUser: "app_user",
    migrationLimit: undefined,
    envTarget: undefined,
  };
  assert.deepEqual(validateRailwayBootstrapInvocation(valid), {
    expectedHost: "example.invalid",
    expectedDatabase: "railway",
    expectedUser: "app_user",
  });
  assert.throws(
    () =>
      validateRailwayBootstrapInvocation({
        ...valid,
        args: ["--target=railway-bootstrap"],
      }),
    /confirm-railway-production-bootstrap/,
  );
});

test("Railway bootstrap rejects inherited targets, partial migration limits, and missing identity", () => {
  const valid = {
    action: "bootstrap",
    args: [
      "--target=railway-bootstrap",
      "--confirm-railway-production-bootstrap",
    ],
    databaseUrl: "postgresql://example.invalid/db",
    expectedHost: "example.invalid",
    expectedDatabase: "railway",
    expectedUser: "app_user",
  };
  assert.throws(
    () =>
      validateRailwayBootstrapInvocation({
        ...valid,
        envTarget: "development",
      }),
    /Unset DB_MIGRATION_TARGET/,
  );
  assert.throws(
    () =>
      validateRailwayBootstrapInvocation({
        ...valid,
        migrationLimit: "0027_naive_silk_fever",
      }),
    /complete migration history/,
  );
  assert.throws(
    () =>
      validateRailwayBootstrapInvocation({
        ...valid,
        expectedUser: undefined,
      }),
    /DB_MIGRATION_EXPECT_DATABASE/,
  );
  assert.throws(
    () =>
      validateRailwayBootstrapInvocation({
        ...valid,
        expectedHost: "other.example.invalid",
      }),
    /connection host.*does not match expected host/,
  );
});

function emptyRailwayPool({
  databaseName = "railway",
  databaseUser = "app_user",
  rowsByMarker = {},
} = {}) {
  return {
    async query(sql) {
      if (sql.includes("current_database()")) {
        return {
          rows: [{ database_name: databaseName, database_user: databaseUser }],
        };
      }
      for (const [marker, rows] of Object.entries(rowsByMarker)) {
        if (sql.includes(marker)) return { rows };
      }
      return { rows: [] };
    },
  };
}

test("Railway database check accepts an empty database with matching identity", async () => {
  const identity = await inspectRailwayDatabase(emptyRailwayPool(), {
    expectedHost: "railway.internal",
    expectedDatabase: "railway",
    expectedUser: "app_user",
  });
  assert.deepEqual(identity, {
    databaseHost: "railway.internal",
    databaseName: "railway",
    databaseUser: "app_user",
  });
});

test("Railway database check refuses a mismatched database identity", async () => {
  await assert.rejects(
    () =>
      inspectRailwayDatabase(emptyRailwayPool({ databaseName: "other" }), {
        expectedHost: "railway.internal",
        expectedDatabase: "railway",
        expectedUser: "app_user",
      }),
    /expected railway/,
  );
});

test("Railway database check refuses existing objects", async () => {
  await assert.rejects(
    () =>
      inspectRailwayDatabase(
        emptyRailwayPool({
          rowsByMarker: {
            "railway-bootstrap:relations": [
              { schema_name: "public", object_name: "customers" },
            ],
          },
        }),
        {
          expectedHost: "railway.internal",
          expectedDatabase: "railway",
          expectedUser: "app_user",
        },
      ),
    /database is not empty.*public.customers/,
  );
});

test("Railway database check also refuses user schemas, routines, and custom types", async () => {
  for (const [marker, row] of [
    ["railway-bootstrap:schemas", { object_name: "drizzle" }],
    ["railway-bootstrap:routines", { schema_name: "public", object_name: "helper" }],
    ["railway-bootstrap:types", { schema_name: "public", object_name: "wash_state" }],
  ]) {
    await assert.rejects(
      () =>
        inspectRailwayDatabase(
          emptyRailwayPool({ rowsByMarker: { [marker]: [row] } }),
          {
            expectedHost: "railway.internal",
            expectedDatabase: "railway",
            expectedUser: "app_user",
          },
        ),
      /database is not empty/,
    );
  }
});

test("hosted upgrade target is only for migrate and needs explicit confirmation", () => {
  assert.equal(
    resolveMigrationTarget({
      action: "migrate",
      args: ["--target=hosted-upgrade", "--confirm-apply-pending-migrations"],
      envTarget: undefined,
    }),
    "hosted-upgrade",
  );
  assert.throws(
    () => resolveMigrationTarget({ action: "migrate", args: ["--target=hosted-upgrade"], envTarget: undefined }),
    /confirm-apply-pending-migrations/,
  );
  for (const action of ["bootstrap", "push", "baseline", "status"]) {
    assert.throws(
      () => resolveMigrationTarget({ action, args: ["--target=hosted-upgrade", "--confirm-apply-pending-migrations"], envTarget: undefined }),
      /not allowed/,
    );
  }
});
