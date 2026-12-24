// Applies database migrations to the live (cloud) database, safely and only once each.
//
//   node scripts/migrate.mjs                       status: what has run, what is waiting (changes nothing)
//   node scripts/migrate.mjs --apply               runs the waiting migrations, oldest first
//   node scripts/migrate.mjs --baseline <file> --apply
//        for a database set up by hand before this tool: records every migration up to and including <file>
//        as already run, without running them again.
//
// Protects studios' accounts and storage across code updates:
//   • each migration runs once, inside its own transaction: it either fully applies or changes nothing;
//   • a migration that already ran can't be edited afterwards (its checksum is recorded and compared);
//   • new migrations that could change or delete data are refused (see migration-safety.mjs);
//   • two deploys can't migrate at the same time (advisory lock);
//   • a migration waits at most 10 s for a lock, so it can't stall the running site.
// Uses MIGRATION_DATABASE_URL (Supabase direct connection, port 5432) or else DATABASE_URL.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import postgres from "postgres";
import { checkMigrations } from "./migration-safety.mjs";

const args = process.argv.slice(2);
const apply = args.includes("--apply");
const baseline = args.includes("--baseline") ? args[args.indexOf("--baseline") + 1] : null;
const url = process.env.MIGRATION_DATABASE_URL || process.env.DATABASE_URL;
if (!url) { console.error("Set MIGRATION_DATABASE_URL (or DATABASE_URL)."); process.exit(1); }

const dir = path.resolve(process.env.MIGRATIONS_DIR || "data/database/migrations");
const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
const body = (f) => readFileSync(path.join(dir, f), "utf8");
const sum = (f) => createHash("sha256").update(body(f).replace(/\r\n/g, "\n")).digest("hex");
if (baseline && !files.includes(baseline)) { console.error(`No migration named ${baseline}.`); process.exit(1); }

const sql = postgres(url, { max: 1, prepare: false, onnotice: () => {} });
try {
  await sql`create table if not exists public._schema_migrations (
    name text primary key, checksum text not null, applied_at timestamptz not null default now(), baselined boolean not null default false)`;
  await sql`revoke all on public._schema_migrations from anon, authenticated`.catch(() => {});
  const [{ locked }] = await sql`select pg_try_advisory_lock(727274) as locked`;
  if (!locked) throw new Error("Another deploy is migrating right now. Try again in a minute.");

  const done = new Map((await sql`select name, checksum from public._schema_migrations`).map((r) => [r.name, r.checksum]));
  const edited = [...done].filter(([n, c]) => files.includes(n) && c !== sum(n)).map(([n]) => n);
  if (edited.length) throw new Error(`Already-applied migrations were edited: ${edited.join(", ")}. Put changes in a new migration instead.`);

  if (baseline) {
    const mark = files.filter((f) => f <= baseline && !done.has(f));
    console.log(`${apply ? "Recording" : "Would record"} ${mark.length} migration(s) as already applied (not run): up to ${baseline}`);
    if (apply) for (const f of mark) { await sql`insert into public._schema_migrations (name, checksum, baselined) values (${f}, ${sum(f)}, true)`; done.set(f, sum(f)); }
  } else if (done.size === 0 && files.length > 1) {
    const [{ exists }] = await sql`select to_regclass('public.tenants') is not null as exists`;
    if (exists) throw new Error("This database already has tables but no migration history. Run once with --baseline <last migration you applied by hand> --apply.");
  }

  const pending = files.filter((f) => !done.has(f));
  const unsafe = checkMigrations(dir).filter((r) => pending.includes(r.file));
  if (unsafe.length) throw new Error(`Refusing unreviewed data changes: ${unsafe.map((r) => `${r.file} (${r.problems.join(", ")})`).join("; ")}`);

  console.log(`${done.size} applied, ${pending.length} waiting${pending.length ? ":\n  " + pending.join("\n  ") : "."}`);
  if (!apply) { if (pending.length) console.log("\nNothing changed. Run with --apply to apply them."); }
  else for (const f of pending) {
    process.stdout.write(`→ ${f} … `);
    await sql.begin(async (tx) => {
      await tx.unsafe("set local lock_timeout = '10s'; set local statement_timeout = '15min'");
      await tx.unsafe(body(f));
      await tx`insert into public._schema_migrations (name, checksum) values (${f}, ${sum(f)})`;
    });
    console.log("done");
  }
} catch (e) {
  console.error(`✗ ${e instanceof Error ? e.message : e}`);
  process.exitCode = 1;
} finally {
  await sql.end({ timeout: 5 });
}
