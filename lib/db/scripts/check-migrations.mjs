import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const packageDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const migrationsDir = path.join(packageDir, "drizzle");
const journal = JSON.parse(
  await readFile(path.join(migrationsDir, "meta/_journal.json"), "utf8"),
);
const sqlFiles = (await readdir(migrationsDir)).filter((file) => file.endsWith(".sql"));
const entries = journal.entries;
const errors = [];

if (entries.length === 0) errors.push("Migration journal must contain a baseline.");
if (entries.length !== sqlFiles.length) {
  errors.push("Journal entries and SQL migration files do not match.");
}

for (let index = 0; index < entries.length; index += 1) {
  const entry = entries[index];
  const sqlFile = `${entry.tag}.sql`;
  const notesFile = `${entry.tag}.md`;
  const sqlPath = path.join(migrationsDir, sqlFile);
  const notesPath = path.join(migrationsDir, notesFile);
  let sql;

  try {
    sql = await readFile(sqlPath, "utf8");
  } catch {
    errors.push(`Missing SQL migration: ${sqlFile}`);
    continue;
  }

  const snapshotPath = path.join(
    migrationsDir,
    "meta",
    `${String(entry.idx).padStart(4, "0")}_snapshot.json`,
  );
  try {
    await readFile(snapshotPath, "utf8");
  } catch {
    errors.push(`Missing schema snapshot: meta/${String(entry.idx).padStart(4, "0")}_snapshot.json`);
  }

  try {
    const notes = await readFile(notesPath, "utf8");
    for (const section of [
      "Preconditions",
      "Postconditions",
      "Lock and timeout expectations",
      "Estimated rows",
      "Backup and restore rehearsal",
      "Rollback or forward-fix",
    ]) {
      if (!notes.includes(`## ${section}`)) errors.push(`${notesFile} is missing "## ${section}".`);
    }

    const droppedConstraints = [
      ...sql.matchAll(
        /\bALTER\s+TABLE\s+(?:"[^"]+"|[^\s]+)\s+DROP\s+CONSTRAINT\s+(?:"([^"]+)"|([^\s;]+))/gi,
      ),
    ];
    for (const match of droppedConstraints) {
      const constraintName = match[1] ?? match[2];
      if (!notes.includes(`- \`${constraintName}\``)) {
        errors.push(`${notesFile} must explicitly justify dropped constraint \`${constraintName}\`.`);
      }
    }
    const sqlWithoutDocumentedConstraintDrops = sql.replace(
      /\bALTER\s+TABLE\s+(?:"[^"]+"|[^\s]+)\s+DROP\s+CONSTRAINT\s+(?:"[^"]+"|[^\s;]+)\s*;?/gi,
      (statement) => {
        const nameMatch = statement.match(/\bDROP\s+CONSTRAINT\s+(?:"([^"]+)"|([^\s;]+))/i);
        const constraintName = nameMatch?.[1] ?? nameMatch?.[2];
        return constraintName && notes.includes(`- \`${constraintName}\``) ? "" : statement;
      },
    );

    if (index > 0) {
      const destructivePatterns = [
        /\bDROP\b/i,
        /\bTRUNCATE\b/i,
        /\bDELETE\s+FROM\b/i,
        /\bALTER\s+COLUMN\b[\s\S]{0,160}\b(?:TYPE|SET\s+DATA\s+TYPE)\b/i,
        /\bALTER\s+TABLE\b[\s\S]{0,300}\bADD\s+(?:CONSTRAINT\b[\s\S]{0,100})?PRIMARY\s+KEY\b/i,
      ];
      if (destructivePatterns.some((pattern) => pattern.test(sqlWithoutDocumentedConstraintDrops))) {
        errors.push(
          `${sqlFile} contains a destructive operation. Split it into an approved, compatible migration or forward-fix.`,
        );
      }
    }
  } catch {
    errors.push(`Missing migration operations notes: ${notesFile}`);
  }
}

const drizzleCheck = spawnSync(
  "pnpm",
  ["exec", "drizzle-kit", "check", "--config", "./drizzle.config.ts"],
  {
    cwd: packageDir,
    encoding: "utf8",
    env: process.env,
  },
);
if (drizzleCheck.error) errors.push(drizzleCheck.error.message);
if (drizzleCheck.status !== 0) {
  errors.push(drizzleCheck.stderr?.trim() || "Drizzle migration consistency check failed.");
}

if (errors.length > 0) {
  console.error(errors.map((error) => `- ${error}`).join("\n"));
  process.exitCode = 1;
} else {
  console.log(`Migration journal, ${entries.length} versioned file(s), safety policy, and snapshots are consistent.`);
}
