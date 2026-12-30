import { execFileSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdtemp, realpath, unlink, writeFile } from "node:fs/promises";
import { isAbsolute, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { deriveAdminPasswordHash } from "../src/admin/password.ts";

const email = process.argv[2]?.toLowerCase();
const outputDir = process.argv[3];
if (!email || email.length > 254 || !/^[a-z0-9._+-]+@[a-z0-9.-]+\.test$/.test(email) || !outputDir) {
  throw new Error("Gunakan npm run admin:provision:local -- nama@example.test /folder/di-luar-repository");
}

const repo = await realpath(fileURLToPath(new URL("../../../", import.meta.url)));
const destination = await realpath(outputDir);
const relativeDestination = relative(repo, destination);
if (!isAbsolute(relativeDestination) && relativeDestination !== ".." && !relativeDestination.startsWith(`..${sep}`)) {
  throw new Error("Folder kredensial harus di luar repository.");
}

const accountId = randomUUID();
const password = randomBytes(32).toString("base64url");
const salt = randomBytes(32).toString("hex");
const hash = await deriveAdminPasswordHash(password, salt);
const folder = await mkdtemp(join(destination, "fauzi-admin-"));
const credentials = join(folder, "credentials.json");
const sql = join(folder, "provision.sql");
await writeFile(credentials, JSON.stringify({ email, password }, null, 2) + "\n", { mode: 0o600, flag: "wx" });
await writeFile(sql, `INSERT INTO admin_accounts (id, email, role, password_salt, password_hash)
VALUES ('${accountId}', '${email}', 'owner', '${salt}', '${hash}');\n`, { mode: 0o600, flag: "wx" });

try {
  const wrangler = fileURLToPath(new URL("../node_modules/wrangler/bin/wrangler.js", import.meta.url));
  execFileSync(process.execPath, [wrangler, "d1", "execute", "DB", "--local", "--file", sql], {
    cwd: fileURLToPath(new URL("../", import.meta.url)),
    env: { ...process.env, CI: "1", WRANGLER_SEND_METRICS: "false" },
    stdio: "pipe",
  });
} catch {
  await unlink(credentials);
  throw new Error("Akun lokal gagal dibuat. Periksa migrasi D1 dan pastikan email belum terdaftar.");
} finally {
  await unlink(sql);
}

console.log(`Akun pengujian lokal dibuat. Kredensial tersimpan di ${credentials}`);
