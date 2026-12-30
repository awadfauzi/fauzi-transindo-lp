import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MIGRATION_SQL = fs.readFileSync(
  path.join(__dirname, "../migrations/0001_initial_schema.sql"),
  "utf8",
);
const MIGRATION_0002_SQL = fs.readFileSync(
  path.join(__dirname, "../migrations/0002_public_active_selling_prices.sql"),
  "utf8",
);
const ADMIN_AUTH_SQL = fs.readFileSync(
  path.join(__dirname, "../migrations/0003_admin_auth.sql"),
  "utf8",
);
export const MASTER_DATA_SQL = fs.readFileSync(
  path.join(__dirname, "../migrations/0005_admin_master_data.sql"), "utf8",
);
export const FLEET_BODY_SQL = fs.readFileSync(
  path.join(__dirname, "../migrations/0009_fleet_cargo_body.sql"), "utf8",
);
export const SYNTHETIC_SEED_SQL = fs.readFileSync(
  path.join(__dirname, "../seeds/synthetic.sql"),
  "utf8",
);

// Adaptor D1 ringan di atas node:sqlite untuk menjalankan migrasi & query berparameter sungguhan.
export function createLocalD1(withSeed = false, legacy = false, beforeFleetMigration = false) {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec("PRAGMA foreign_keys = ON;");
  sqlite.exec(MIGRATION_SQL);
  sqlite.exec(MIGRATION_0002_SQL);
  sqlite.exec(ADMIN_AUTH_SQL);
  sqlite.exec(fs.readFileSync(path.join(__dirname, "../migrations/0004_admin_conversations.sql"), "utf8"));
  if (!legacy) {
    sqlite.exec(MASTER_DATA_SQL);
    sqlite.exec(fs.readFileSync(path.join(__dirname, "../migrations/0006_private_pricing_history.sql"), "utf8"));
    sqlite.exec(fs.readFileSync(path.join(__dirname, "../migrations/0007_manual_selling_prices.sql"), "utf8"));
    sqlite.exec(fs.readFileSync(path.join(__dirname, "../migrations/0008_knowledge_and_chat_settings.sql"), "utf8"));
  }
  if (withSeed) sqlite.exec(SYNTHETIC_SEED_SQL);
  if (!legacy && !beforeFleetMigration) sqlite.exec("BEGIN;\n" + FLEET_BODY_SQL + "\nCOMMIT;");

  if (!legacy && !beforeFleetMigration) sqlite.exec(fs.readFileSync(path.join(__dirname, "../migrations/0010_service_policy.sql"), "utf8"));

  function buildStatement(sql, boundValues = []) {
    return {
      bind(...values) {
        return buildStatement(sql, values);
      },
      async first() {
        const stmt = sqlite.prepare(sql);
        const row = stmt.get(...boundValues);
        return row ? { ...row } : null;
      },
      async all() {
        const stmt = sqlite.prepare(sql);
        const results = stmt.all(...boundValues).map((row) => ({ ...row }));
        return { results, success: true, meta: { changes: 0 } };
      },
      async run() {
        const stmt = sqlite.prepare(sql);
        const info = stmt.run(...boundValues);
        return {
          results: [],
          success: true,
          meta: { changes: Number(info.changes ?? 0) },
        };
      },
    };
  }

  const db = {
    prepare(sql) {
      return buildStatement(sql);
    },
    async batch(statements) {
      sqlite.exec("BEGIN IMMEDIATE");
      try {
        const outcomes = [];
        for (const stmt of statements) {
          outcomes.push(await stmt.run());
        }
        sqlite.exec("COMMIT");
        return outcomes;
      } catch (error) {
        sqlite.exec("ROLLBACK");
        throw error;
      }
    },
  };

  return { db, sqlite };
}

