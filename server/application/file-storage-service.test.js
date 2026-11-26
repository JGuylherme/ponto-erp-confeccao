import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { FileStorageService } from "./file-storage-service.js";

test("delivery proof files validate content and remain tenant-scoped", (t) => {
  const previous = process.env.UPLOADS_DIRECTORY;
  const directory = mkdtempSync(join(tmpdir(), "ponto-files-"));
  process.env.UPLOADS_DIRECTORY = directory;
  t.after(() => {
    if (previous === undefined) delete process.env.UPLOADS_DIRECTORY;
    else process.env.UPLOADS_DIRECTORY = previous;
    rmSync(directory, { recursive: true, force: true });
  });
  const database = new Database(":memory:");
  t.after(() => database.close());
  database.exec("CREATE TABLE sales_orders(id TEXT,company_id TEXT); CREATE TABLE stored_files(id TEXT,company_id TEXT,entity_type TEXT,entity_id TEXT,storage_key TEXT,original_name TEXT,mime_type TEXT,byte_size INTEGER,uploaded_by TEXT);");
  database.prepare("INSERT INTO sales_orders VALUES('order-a','company-a')").run();
  const files = new FileStorageService(database);
  const saved = files.save("company-a", "user-a", "sales_order", "order-a", {
    name: "comprovante.pdf", type: "application/pdf", data: "data:application/pdf;base64,JVBERi0xLjQ=",
  });
  assert.equal(files.get("company-a", saved.id).bytes.subarray(0, 5).toString(), "%PDF-");
  assert.equal(files.get("company-b", saved.id), null);
  assert.throws(() => files.save("company-a", "user-a", "sales_order", "order-a", {
    name: "falso.pdf", type: "application/pdf", data: "data:application/pdf;base64,aGVsbG8=",
  }), /não corresponde/i);
  files.remove("company-a", saved.id);
  assert.equal(files.get("company-a", saved.id), null);
});
