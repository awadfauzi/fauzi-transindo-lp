// Offline only. Creates a fresh machine-generated preview access key, never a chosen password.
import { randomBytes, randomUUID } from "node:crypto";
import { mkdir, realpath, writeFile } from "node:fs/promises";
import { isAbsolute, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { deriveAdminPasswordHash } from "../src/admin/password.ts";
import { previewKeyVerifier } from "../src/admin/session.ts";

if (!process.argv[2]) throw new Error("Tentukan direktori privat di luar repository.");
const parent = await realpath(process.argv[2]);
const repo = await realpath(fileURLToPath(new URL("../../../", import.meta.url)));
const rel = relative(repo, parent);
if (!isAbsolute(rel) && rel !== ".." && !rel.startsWith(".." + sep)) throw new Error("Gunakan direktori di luar repository.");
const out = join(parent, "preview-owner");
await mkdir(out, { mode: 0o700 });
const write = (name, content) => writeFile(join(out, name), content, { mode: 0o600, flag: "wx" });
const id = randomUUID();
const email = "admin@preview.test";
const password = randomBytes(32).toString("base64url");
const salt = randomBytes(32).toString("hex");
const hash = await deriveAdminPasswordHash(password, salt);
const verifier = await previewKeyVerifier(id, hash, password);
await write("credentials.json", JSON.stringify({ email, password }));
await write("preview.env", "PREVIEW_KEY_VERIFIER=" + verifier + "\n");
await write("owner.sql", `INSERT INTO admin_accounts (id,email,role,password_salt,password_hash)
VALUES ('${id}', '${email}', 'owner', '${salt}', '${hash}');\n`);
console.log("Kredensial, verifier Worker dan SQL akun sintetis dibuat terpisah di", out);
