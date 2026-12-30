import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { deriveAdminPasswordHash } from "../src/admin/password.ts";
import { hashSessionToken } from "../src/db/sessions.ts";
import { previewKeyVerifier } from "../src/admin/session.ts";
import { createLocalD1 } from "./local-d1.mjs";

export const origin = "https://fauzi-transindo-preview.sandbox.workers.dev";
const authorization = "Basic " + Buffer.from("tester:" + randomBytes(32).toString("base64url")).toString("base64");
export const request = (path, init = {}) => {
  const headers = new Headers(init.headers);
  headers.set("Authorization", authorization);
  return new Request(origin + path, { ...init, headers });
};
export const post = (data, cookie = "") => request("/api/chat", {
  method: "POST", headers: { Origin: origin, Cookie: cookie, "Content-Type": "application/json" },
  body: JSON.stringify(data),
});
export async function fixture() {
  const { db, sqlite } = createLocalD1();
  sqlite.exec(readFileSync(new URL("../seeds/preview.sql", import.meta.url), "utf8"));
  const password = randomBytes(32).toString("base64url");
  const salt = randomBytes(32).toString("hex");
  const hash = await deriveAdminPasswordHash(password, salt);
  const email = "owner@example.test";
  sqlite.prepare("INSERT INTO admin_accounts (id,email,role,password_salt,password_hash) VALUES ('demo',?,'owner',?,?)")
    .run(email, salt, hash);
  const allow = { limit: async () => ({ success: true }) };
  const env = {
    PREVIEW_DB: db, PREVIEW_ORIGIN: origin, CHAT_MODE: "mock",
    PREVIEW_ACCESS_VERIFIER: await hashSessionToken(authorization),
    PREVIEW_KEY_VERIFIER: await previewKeyVerifier("demo", hash, password),
    CHAT_SESSION_LIMIT: allow, CHAT_CLIENT_LIMIT: allow, CHAT_LOCATION_LIMIT: allow,
    ADMIN_LOGIN_CLIENT_LIMIT: allow, ADMIN_LOGIN_SITE_LIMIT: allow,
  };
  const login = (value = password) => request("/admin/login", {
    method: "POST", headers: { Origin: origin }, body: new URLSearchParams({ email, password: value }),
  });
  return { db, sqlite, env, login };
}
