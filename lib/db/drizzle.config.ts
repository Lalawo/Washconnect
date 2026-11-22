import { defineConfig } from "drizzle-kit";
import path from "path";

const drizzleCommand = process.argv[2];
if (drizzleCommand === "push" || drizzleCommand === "migrate") {
  if (
    (process.env.DB_MIGRATION_TARGET !== "development" &&
      process.env.DB_MIGRATION_TARGET !== "test") ||
    !process.env.MIGRATION_DATABASE_URL
  ) {
    throw new Error(
      "Direct Drizzle push/migrate requires DB_MIGRATION_TARGET=development or test and MIGRATION_DATABASE_URL. Production is not supported.",
    );
  }
}

export default defineConfig({
  schema: path.join(__dirname, "./src/schema/index.ts"),
  dialect: "postgresql",
  out: "./drizzle",
  dbCredentials: {
    // Generation and consistency checks do not connect to PostgreSQL.
    url:
      process.env.MIGRATION_DATABASE_URL ??
      process.env.DATABASE_URL ??
      "postgresql://localhost:5432/washconnect_schema_generation",
  },
});
