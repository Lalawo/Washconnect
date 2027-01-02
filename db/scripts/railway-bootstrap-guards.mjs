const RAILWAY_BOOTSTRAP_CONFIRMATION =
  "--confirm-railway-production-bootstrap";

export function resolveMigrationTarget({ action, args, envTarget }) {
  const targetArguments = args.filter((arg) => arg.startsWith("--target="));
  if (targetArguments.length > 1) {
    throw new Error("Pass exactly one migration target.");
  }
  const requestedTarget = targetArguments[0]?.slice("--target=".length);

  if (requestedTarget === "railway-readonly" && action === "status") {
    return requestedTarget;
  }

  if (requestedTarget === "railway-bootstrap" && action === "bootstrap") {
    return requestedTarget;
  }

  // Hosted upgrade: apply pending, already-reviewed migrations to a database
  // that is tracked and matches the last applied snapshot. The migrate action
  // itself refuses untracked, drifted or unknown-migration states.
  if (requestedTarget === "hosted-upgrade" && action === "migrate") {
    if (!args.includes("--confirm-apply-pending-migrations")) {
      throw new Error("The hosted-upgrade target requires --confirm-apply-pending-migrations.");
    }
    return requestedTarget;
  }

  if (requestedTarget) {
    throw new Error(
      `Target ${requestedTarget} is not allowed for action ${action ?? "(missing)"}.`,
    );
  }

  if (envTarget === "development" || envTarget === "test") {
    if (action === "bootstrap") {
      throw new Error(
        "The bootstrap action requires --target=railway-bootstrap and cannot use a development/test target.",
      );
    }
    return envTarget;
  }

  throw new Error(
    "Set DB_MIGRATION_TARGET=development or DB_MIGRATION_TARGET=test for normal migration commands. Railway production is limited to explicit status/bootstrap commands.",
  );
}

export function validateRailwayBootstrapInvocation({
  action,
  args,
  databaseUrl,
  expectedHost,
  expectedDatabase,
  expectedUser,
  migrationLimit,
  envTarget,
}) {
  if (action !== "bootstrap") {
    throw new Error("Railway bootstrap target is only valid for the bootstrap action.");
  }
  if (!args.includes("--target=railway-bootstrap")) {
    throw new Error("Pass --target=railway-bootstrap explicitly.");
  }
  if (!args.includes(RAILWAY_BOOTSTRAP_CONFIRMATION)) {
    throw new Error(
      `Railway bootstrap writes the full schema. Rerun with ${RAILWAY_BOOTSTRAP_CONFIRMATION} only after verifying the target and backup.`,
    );
  }
  if (envTarget) {
    throw new Error(
      "Unset DB_MIGRATION_TARGET; Railway bootstrap must not inherit a development/test target.",
    );
  }
  if (!databaseUrl) {
    throw new Error(
      "MIGRATION_DATABASE_URL is required; DATABASE_URL is not used by migration commands.",
    );
  }
  if (!expectedHost || !expectedDatabase || !expectedUser) {
    throw new Error(
      "Set DB_MIGRATION_EXPECT_HOST, DB_MIGRATION_EXPECT_DATABASE, and DB_MIGRATION_EXPECT_USER from the intended Railway PostgreSQL service.",
    );
  }
  let actualHost;
  try {
    actualHost = new URL(databaseUrl).hostname;
  } catch {
    throw new Error("MIGRATION_DATABASE_URL must be a PostgreSQL URL.");
  }
  if (actualHost.toLowerCase() !== expectedHost.toLowerCase()) {
    throw new Error(
      `Railway bootstrap refused: connection host ${actualHost} does not match expected host ${expectedHost}.`,
    );
  }
  if (migrationLimit) {
    throw new Error(
      "DB_MIGRATION_UP_TO is not allowed for a first Railway bootstrap; it always applies the complete migration history.",
    );
  }

  return { expectedHost, expectedDatabase, expectedUser };
}

export async function inspectRailwayDatabase(
  pool,
  { expectedHost, expectedDatabase, expectedUser },
) {
  const identityResult = await pool.query(
    "SELECT current_database() AS database_name, current_user AS database_user",
  );
  const identity = identityResult.rows[0];
  if (!identity) throw new Error("Could not read the PostgreSQL database identity.");

  if (identity.database_name !== expectedDatabase) {
    throw new Error(
      `Railway bootstrap refused: connected to database ${identity.database_name}, expected ${expectedDatabase}.`,
    );
  }
  if (identity.database_user !== expectedUser) {
    throw new Error(
      `Railway bootstrap refused: connected as ${identity.database_user}, expected ${expectedUser}.`,
    );
  }
  if (!expectedHost) {
    throw new Error("Expected Railway PostgreSQL host was not supplied.");
  }

  const [schemas, relations, routines, customTypes] = await Promise.all([
    pool.query(`/* railway-bootstrap:schemas */
      SELECT nspname AS object_name
        FROM pg_namespace
       WHERE nspname NOT IN ('pg_catalog', 'information_schema', 'public')
         AND nspname <> 'pg_toast'
         AND nspname !~ '^pg_temp_[0-9]+$'
         AND nspname !~ '^pg_toast_temp_[0-9]+$'
       ORDER BY nspname`),
    pool.query(`/* railway-bootstrap:relations */
      SELECT namespace_row.nspname AS schema_name,
             relation_row.relname AS object_name
        FROM pg_class relation_row
        JOIN pg_namespace namespace_row
          ON namespace_row.oid = relation_row.relnamespace
       WHERE namespace_row.nspname NOT IN ('pg_catalog', 'information_schema')
         AND namespace_row.nspname <> 'pg_toast'
         AND namespace_row.nspname !~ '^pg_temp_[0-9]+$'
         AND namespace_row.nspname !~ '^pg_toast_temp_[0-9]+$'
         AND relation_row.relkind IN ('r', 'p', 'v', 'm', 'S', 'f', 'i', 'I')
       ORDER BY namespace_row.nspname, relation_row.relname`),
    pool.query(`/* railway-bootstrap:routines */
      SELECT namespace_row.nspname AS schema_name,
             routine_row.proname AS object_name
        FROM pg_proc routine_row
        JOIN pg_namespace namespace_row
          ON namespace_row.oid = routine_row.pronamespace
       WHERE namespace_row.nspname NOT IN ('pg_catalog', 'information_schema')
         AND namespace_row.nspname <> 'pg_toast'
         AND namespace_row.nspname !~ '^pg_temp_[0-9]+$'
         AND namespace_row.nspname !~ '^pg_toast_temp_[0-9]+$'
       ORDER BY namespace_row.nspname, routine_row.proname`),
    pool.query(`/* railway-bootstrap:types */
      SELECT namespace_row.nspname AS schema_name,
             type_row.typname AS object_name
        FROM pg_type type_row
        JOIN pg_namespace namespace_row
          ON namespace_row.oid = type_row.typnamespace
       WHERE namespace_row.nspname NOT IN ('pg_catalog', 'information_schema')
         AND namespace_row.nspname <> 'pg_toast'
         AND namespace_row.nspname !~ '^pg_temp_[0-9]+$'
         AND namespace_row.nspname !~ '^pg_toast_temp_[0-9]+$'
         AND type_row.typtype IN ('c', 'd', 'e', 'r')
         AND NOT EXISTS (
           SELECT 1
             FROM pg_class relation_row
            WHERE relation_row.reltype = type_row.oid
         )
       ORDER BY namespace_row.nspname, type_row.typname`),
  ]);

  const existingObjects = [
    ...schemas.rows.map((row) => `schema ${row.object_name}`),
    ...relations.rows.map((row) => `${row.schema_name}.${row.object_name}`),
    ...routines.rows.map((row) => `${row.schema_name}.${row.object_name}()`),
    ...customTypes.rows.map((row) => `${row.schema_name}.${row.object_name} (type)`),
  ];
  if (existingObjects.length > 0) {
    throw new Error(
      `Railway bootstrap refused: database is not empty. Found ${existingObjects.slice(0, 10).join(", ")}${existingObjects.length > 10 ? ", …" : ""}. Use railway:status and reconcile manually.`,
    );
  }

  return {
    databaseHost: expectedHost,
    databaseName: identity.database_name,
    databaseUser: identity.database_user,
  };
}
