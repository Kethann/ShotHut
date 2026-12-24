// Guards studio accounts and their photos against code updates.
//
// A migration may add tables, columns, indexes and functions freely. Anything that can change or remove existing
// data — DELETE, UPDATE, TRUNCATE, DROP TABLE/COLUMN/SCHEMA, or changing a column's type — is refused unless the
// file says why on a line of its own:   -- data-safety: <what it changes and why that is safe>
// Function bodies ($$ … $$) are code that runs later, not now, so they are not checked.
// Migrations already released (up to BASELINE) were reviewed when they shipped and are left as they are.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const BASELINE = "20261216001000_ai_sort_choice.sql";
const RISKY = [
  [/\bdelete\s+from\b/i, "DELETE"],
  [/\bupdate\s+(?:only\s+)?[\w."]+\s+set\b/i, "UPDATE"],
  [/\btruncate\b/i, "TRUNCATE"],
  [/\bdrop\s+table\b/i, "DROP TABLE"],
  [/\bdrop\s+schema\b/i, "DROP SCHEMA"],
  [/\bdrop\s+column\b/i, "DROP COLUMN"],
  [/\balter\s+column\s+[\w"]+\s+(?:set\s+data\s+)?type\b/i, "column type change"],
  [/\bdrop\s+type\b/i, "DROP TYPE"],
];

/** Problems in one migration's SQL, as human-readable strings (empty when safe). */
export function migrationProblems(sql) {
  if (/^\s*--\s*data-safety:\s*\S.{8,}/im.test(sql)) return [];
  const code = sql
    .replace(/\$(\w*)\$[\s\S]*?\$\1\$/g, "''") // function bodies
    .replace(/--.*$/gm, "") // comments
    .replace(/\/\*[\s\S]*?\*\//g, "");
  return RISKY.filter(([re]) => re.test(code)).map(([, what]) => `${what} without a "-- data-safety:" note`);
}

/** Checks every migration after BASELINE. Returns { file, problems }[] for the ones that fail. */
export function checkMigrations(dir) {
  return readdirSync(dir)
    .filter((f) => f.endsWith(".sql") && f > BASELINE)
    .sort()
    .map((file) => ({ file, problems: migrationProblems(readFileSync(path.join(dir, file), "utf8")) }))
    .filter((r) => r.problems.length);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const bad = checkMigrations(path.resolve("data/database/migrations"));
  for (const { file, problems } of bad) console.error(`✗ ${file}: ${problems.join(", ")}`);
  if (bad.length) {
    console.error("\nThese migrations could change or delete studios' data. Rewrite them to only add, or add a line");
    console.error("  -- data-safety: <what changes and why it is safe>\nafter checking it on a copy of the live database.");
    process.exit(1);
  }
  console.log("✓ Migration safety: new migrations only add, or explain the data they change");
}
