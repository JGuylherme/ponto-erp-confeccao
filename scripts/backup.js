import Database from "better-sqlite3";
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const source = resolve(root, process.env.DATABASE_PATH || "data/ponto.sqlite");
const uploads = resolve(root, process.env.UPLOADS_DIRECTORY || "data/uploads");
const destinationRoot = resolve(root, process.env.BACKUP_DIRECTORY || "backups");
const retentionDays = Math.max(1, Math.min(14, Number(process.env.BACKUP_RETENTION_DAYS || 14)));
if (!existsSync(source)) throw new Error(`Banco não encontrado em ${source}.`);
const stamp = new Date().toISOString().replaceAll(":", "-").replaceAll(".", "-");
const destination = join(destinationRoot, stamp);
mkdirSync(destination, { recursive: true, mode: 0o700 });
const database = new Database(source, { readonly: true, fileMustExist: true });
try {
  await database.backup(join(destination, "ponto.sqlite"));
} finally {
  database.close();
}
if (existsSync(uploads)) cpSync(uploads, join(destination, "uploads"), { recursive: true, dereference: false });
writeFileSync(join(destination, "manifest.json"), JSON.stringify({ createdAt: new Date().toISOString(), database: "ponto.sqlite", uploadsIncluded: existsSync(uploads) }, null, 2), { mode: 0o600 });
const cutoff = Date.now() - retentionDays * 86_400_000;
for (const entry of readdirSync(destinationRoot, { withFileTypes: true })) {
  if (!entry.isDirectory()) continue;
  const path = join(destinationRoot, entry.name);
  if (path !== destination && statSync(path).mtimeMs < cutoff) rmSync(path, { recursive: true, force: true });
}
console.log(`Backup criado em ${destination}`);
