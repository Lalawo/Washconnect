#!/usr/bin/env bash
set -euo pipefail

pnpm install --frozen-lockfile

if [[ "${DB_MIGRATION_TARGET:-development}" != "development" ]]; then
  echo "Post-merge setup only supports the development database target." >&2
  exit 1
fi
if [[ "${NODE_ENV:-}" == "production" || -n "${REPLIT_DEPLOYMENT:-}" || "${REPLIT_ENVIRONMENT:-}" == "production" ]]; then
  echo "Post-merge setup refuses to run in a production environment." >&2
  exit 1
fi
export DB_MIGRATION_TARGET=development

# In this workspace, DATABASE_URL is the Replit development database used by
# the app. Explicitly target it so a stale external MIGRATION_DATABASE_URL
# secret cannot send post-merge migrations to a different database.
if [[ -z "${DATABASE_URL:-}" ]]; then
  echo "Skipping database setup: configure a development DATABASE_URL." >&2
  exit 1
fi
export MIGRATION_DATABASE_URL="$DATABASE_URL"

status_output="$(pnpm --filter @workspace/db run migration:status)"
printf '%s\n' "$status_output"
schema_state="$(
  printf '%s\n' "$status_output" | node -e '
    const fs = require("node:fs");
    const output = fs.readFileSync(0, "utf8");
    const start = output.indexOf("{");
    if (start < 0) process.exit(2);
    const state = JSON.parse(output.slice(start)).state;
    if (!state) process.exit(2);
    process.stdout.write(state);
  '
)"

case "$schema_state" in
  BASELINE_READY)
    pnpm --filter @workspace/db run migration:baseline -- --confirm-current-schema
    ;;
  EMPTY|TRACKED|PENDING)
    ;;
  *)
    echo "Refusing automatic migration for database state: $schema_state" >&2
    exit 1
    ;;
esac

pnpm --filter @workspace/db run migration:run
