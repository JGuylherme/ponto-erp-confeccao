import Database from "better-sqlite3";
import { mkdirSync } from "node:fs";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { initialData } from "../../shared/demo-data.js";
import { assertProductionConfig } from "./production-config.js";

assertProductionConfig();

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const path = process.env.DATABASE_PATH || resolve(root, "data/ponto.sqlite");
mkdirSync(dirname(path), { recursive: true });

export const database = new Database(path);
database.pragma("journal_mode = WAL");
database.pragma("foreign_keys = ON");
database.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE COLLATE NOCASE,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('owner','manager','production','sales')),
    company_id TEXT NOT NULL DEFAULT 'default',
    active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS sessions_user_id ON sessions(user_id);
  CREATE TABLE IF NOT EXISTS records (
    id TEXT PRIMARY KEY,
    company_id TEXT NOT NULL,
    collection TEXT NOT NULL,
    payload TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS records_company_collection ON records(company_id, collection);
`);

database.exec(`
  CREATE TABLE IF NOT EXISTS schema_migrations (
    version TEXT PRIMARY KEY,
    applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
`);

const migrationDirectory = resolve(root, "server/infrastructure/migrations");
const appliedMigrations = new Set(
  database
    .prepare("SELECT version FROM schema_migrations")
    .all()
    .map(({ version }) => version),
);
for (const version of readdirSync(migrationDirectory)
  .filter((file) => file.endsWith(".sql"))
  .sort()) {
  if (appliedMigrations.has(version)) continue;
  const sql = readFileSync(resolve(migrationDirectory, version), "utf8");
  database.transaction(() => {
    database.exec(sql);
    database
      .prepare("INSERT INTO schema_migrations (version) VALUES (?)")
      .run(version);
  })();
}

const countRecords = database.prepare(
  "SELECT COUNT(*) AS count FROM records WHERE company_id = 'default' AND collection = ?",
);
const insertRecord = database.prepare(
  "INSERT INTO records (id,company_id,collection,payload) VALUES (?,?,?,?)",
);
if (process.env.NODE_ENV !== "production") {
  const seedRecords = database.transaction(() => {
    for (const [collection, items] of Object.entries(initialData)) {
      if (collection === "users" || countRecords.get(collection).count > 0)
        continue;
      for (const item of items)
        insertRecord.run(item.id, "default", collection, JSON.stringify(item));
    }
  });
  seedRecords();
}
