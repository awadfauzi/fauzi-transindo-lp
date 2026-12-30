// Uji otomatis prosedur backup, pemulihan database, dan rollback menggunakan data sintetis (tanpa menyentuh D1 remote).
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { createLocalD1 } from "../test/local-d1.mjs";

const SQL_LITERAL = (value) => {
  if (value === null || value === undefined) return "NULL";
  if (typeof value === "number") return String(value);
  return `'${String(value).replaceAll("'", "''")}'`;
};

function exportDatabaseSql(sqlite) {
  const tables = sqlite
    .prepare(
      `SELECT name FROM sqlite_master
       WHERE type = 'table' AND name NOT LIKE 'sqlite_%'
       ORDER BY name ASC`,
    )
    .all()
    .map((r) => r.name);

  const lines = ["PRAGMA foreign_keys = OFF;"];
  for (const table of tables) {
    const cols = sqlite
      .prepare(`PRAGMA table_xinfo("${table}")`)
      .all()
      .filter((col) => col.hidden === 0)
      .map((col) => col.name);
    if (!cols.length) continue;

    lines.push(`DELETE FROM "${table}";`);
    const rows = sqlite.prepare(`SELECT ${cols.map((c) => `"${c}"`).join(", ")} FROM "${table}"`).all();
    for (const row of rows) {
      const values = cols.map((c) => SQL_LITERAL(row[c])).join(", ");
      lines.push(`INSERT INTO "${table}" (${cols.map((c) => `"${c}"`).join(", ")}) VALUES (${values});`);
    }
  }
  lines.push("PRAGMA foreign_keys = ON;");
  return lines.join("\n") + "\n";
}

function snapshotChecksum(sqlite) {
  const tables = sqlite
    .prepare(
      `SELECT name FROM sqlite_master
       WHERE type = 'table' AND name NOT LIKE 'sqlite_%'
       ORDER BY name ASC`,
    )
    .all()
    .map((r) => r.name);

  const counts = {};
  const hash = createHash("sha256");
  for (const table of tables) {
    const cols = sqlite
      .prepare(`PRAGMA table_xinfo("${table}")`)
      .all()
      .filter((col) => col.hidden === 0)
      .map((col) => col.name);
    const rows = sqlite
      .prepare(`SELECT ${cols.map((c) => `"${c}"`).join(", ")} FROM "${table}" ORDER BY 1`)
      .all();
    counts[table] = rows.length;
    hash.update(table + ":" + JSON.stringify(rows) + "\n");
  }
  return { counts, sha256: hash.digest("hex") };
}

const workDir = mkdtempSync(join(tmpdir(), "fauzi-d1-backup-test-"));
try {
  // 1. Siapkan database sumber dengan migrasi 0001–0010 + data sintetis
  const source = createLocalD1(true);
  const before = snapshotChecksum(source.sqlite);

  // 2. Ekspor backup SQL + checksum SHA-256
  const dumpPath = join(workDir, "backup-synthetic.sql");
  const dumpSql = exportDatabaseSql(source.sqlite);
  const dumpHash = createHash("sha256").update(dumpSql, "utf8").digest("hex");
  writeFileSync(dumpPath, dumpSql, { mode: 0o600 });
  writeFileSync(dumpPath + ".sha256", `${dumpHash}  backup-synthetic.sql\n`, { mode: 0o600 });

  // 3. Simulasikan kerusakan / perubahan keliru pada database sumber
  source.sqlite.exec("DELETE FROM chat_sessions; UPDATE chatbot_settings SET enabled = 0, assistant_name = 'RUSAK' WHERE id = 1;");
  const corrupted = snapshotChecksum(source.sqlite);
  assert.notEqual(corrupted.sha256, before.sha256, "Simulasi kerusakan harus mengubah snapshot");
  assert.equal(corrupted.counts.chat_sessions, 0);

  // 4. Uji pemulihan (restore) ke database bersih baru + verifikasi checksum & FK
  const restored = createLocalD1(false);
  const verifiedSql = readFileSync(dumpPath, "utf8");
  assert.equal(createHash("sha256").update(verifiedSql, "utf8").digest("hex"), dumpHash, "Checksum backup harus cocok");
  restored.sqlite.exec(verifiedSql);
  const fkViolations = restored.sqlite.prepare("PRAGMA foreign_key_check").all();
  assert.equal(fkViolations.length, 0, "Foreign key check sesudah restore harus 0 pelanggaran");
  const afterRestore = snapshotChecksum(restored.sqlite);
  assert.deepEqual(afterRestore.counts, before.counts, "Jumlah baris seluruh tabel sesudah restore harus identik");
  assert.equal(afterRestore.sha256, before.sha256, "Checksum seluruh data sesudah restore harus identik");

  // 5. Uji rollback in-place pada database yang sempat rusak
  source.sqlite.exec(verifiedSql);
  const fkAfterRollback = source.sqlite.prepare("PRAGMA foreign_key_check").all();
  assert.equal(fkAfterRollback.length, 0, "Foreign key check sesudah rollback harus 0 pelanggaran");
  const afterRollback = snapshotChecksum(source.sqlite);
  assert.equal(afterRollback.sha256, before.sha256, "Checksum sesudah rollback harus identik dengan snapshot awal");

  // 6. Validasi seeds/production-kb.sql pada database bersih
  const prod = createLocalD1(false);
  const prodKbSql = readFileSync(new URL("../seeds/production-kb.sql", import.meta.url), "utf8");
  prod.sqlite.exec(prodKbSql);
  const kbPublic = prod.sqlite.prepare("SELECT slug, category, title, content FROM public_approved_knowledge_base").all();
  const fleets = prod.sqlite.prepare("SELECT code, cargo_body, length_cm, width_cm, height_cm, capacity_kg, spec_status, is_active FROM fleet_types ORDER BY code").all();
  const activePrices = prod.sqlite.prepare("SELECT count(*) AS n FROM public_active_selling_prices").get().n;
  const settings = prod.sqlite.prepare("SELECT enabled, api_daily_limit, proposed_retention_days FROM chatbot_settings WHERE id = 1").get();

  assert.equal(kbPublic.length, 20, `Harus tepat 20 materi KB publik, didapat ${kbPublic.length}`);
  assert.equal(fleets.filter((f) => f.spec_status === "verified" && f.is_active === 1).length, 4);
  const cddBak = fleets.find((f) => f.code === "cdd_dobel_bak");
  assert.equal(cddBak.cargo_body, "open_bed");
  assert.equal(cddBak.height_cm, null, "CDD Bak terbuka tidak boleh mengarang batas tinggi");
  assert.equal(activePrices, 0, "Tarif jual aktif harus 0 saat inisialisasi");
  assert.equal(settings.api_daily_limit, 0, "Kuota OpenAI API harus 0 (nonaktif)");
  assert.equal(settings.proposed_retention_days, 90);
  const fkProd = prod.sqlite.prepare("PRAGMA foreign_key_check").all();
  assert.equal(fkProd.length, 0);

  source.sqlite.close();
  restored.sqlite.close();
  prod.sqlite.close();

  console.log(JSON.stringify({
    backupRestoreRollback: "PASS",
    backupBytes: Buffer.byteLength(dumpSql, "utf8"),
    backupSha256: dumpHash,
    tablesVerified: Object.keys(before.counts).length,
    fkViolations: 0,
    productionKbVerified: {
      publicApprovedEntries: kbPublic.length,
      verifiedFleets: 4,
      cddBakHeightCm: cddBak.height_cm,
      activeSellingPrices: activePrices,
      apiDailyLimit: settings.api_daily_limit,
      proposedRetentionDays: settings.proposed_retention_days,
    },
  }, null, 2));
} finally {
  rmSync(workDir, { recursive: true, force: true });
}
