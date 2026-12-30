import { generateSessionToken, hashSessionToken, timingSafeEqualHex } from "../db/sessions.ts";
import { ADMIN_PASSWORD_PATTERN, deriveAdminPasswordHash } from "./password.ts";

export const ADMIN_SESSION_SECONDS = 8 * 60 * 60;
const COOKIE_NAME = "__Host-fauzi_admin";
const DUMMY_HASH_OR_SALT = "0".repeat(64);

type AdminAccount = { id: string; email: string; role: "owner" };
type OwnerCredentials = { id: string; password_salt: string; password_hash: string };

export function adminCookie(token: string, maxAge: number): string {
  return `${COOKIE_NAME}=${token}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAge}`;
}

export function getAdminToken(request: Request): string | null {
  const cookies = (request.headers.get("Cookie") ?? "").split(";");
  const tokens = cookies.map((cookie) => cookie.trim()).filter((cookie) => cookie.startsWith(`${COOKIE_NAME}=`));
  if (tokens.length !== 1) return null;
  const token = tokens[0].slice(COOKIE_NAME.length + 1);
  return ADMIN_PASSWORD_PATTERN.test(token) ? token : null;
}

// Only for the random 32-byte opaque credential issued by prepare-preview.mjs.
// Its verifier is a Worker secret bound to a specific D1 account and password revision.
export function previewKeyVerifier(id: string, hash: string, key: string) {
  return hashSessionToken(JSON.stringify(["preview-v1", id, hash, key]));
}

export async function authenticateOwner(
  db: D1Database,
  email: string,
  password: string,
  previewVerifier?: string,
): Promise<string | null> {
  const account = await db.prepare(
    `SELECT id, password_salt, password_hash FROM admin_accounts
     WHERE email = ?1 AND role = 'owner' AND is_enabled = 1`,
  ).bind(email).first<OwnerCredentials>();
  const stored = account?.password_hash ?? DUMMY_HASH_OR_SALT;
  const candidate = previewVerifier === undefined
    ? await deriveAdminPasswordHash(password, account?.password_salt ?? DUMMY_HASH_OR_SALT)
    : await previewKeyVerifier(account?.id ?? "", stored, password);
  if (!timingSafeEqualHex(candidate, previewVerifier ?? stored) || !account) return null;

  const token = generateSessionToken();
  const tokenHash = await hashSessionToken(token);
  const now = Math.floor(Date.now() / 1000);
  const [, session] = await db.batch([
    db.prepare("DELETE FROM admin_sessions WHERE expires_at <= ?1").bind(now),
    db.prepare(
      `INSERT INTO admin_sessions (token_hash, account_id, expires_at)
       SELECT ?1, id, ?2 FROM admin_accounts
       WHERE id = ?3 AND role = 'owner' AND is_enabled = 1 AND password_hash = ?4`,
    ).bind(tokenHash, now + ADMIN_SESSION_SECONDS, account.id, account.password_hash),
  ]);
  return session.meta.changes === 1 ? token : null;
}

export async function getAdminAccount(db: D1Database, token: string): Promise<AdminAccount | null> {
  const tokenHash = await hashSessionToken(token);
  return db.prepare(
    `SELECT account.id, account.email, account.role
     FROM admin_sessions AS session JOIN admin_accounts AS account ON account.id = session.account_id
     WHERE session.token_hash = ?1 AND session.expires_at > ?2
       AND account.role = 'owner' AND account.is_enabled = 1`,
  ).bind(tokenHash, Math.floor(Date.now() / 1000)).first<AdminAccount>();
}

export async function revokeAdminSession(db: D1Database, token: string): Promise<void> {
  const tokenHash = await hashSessionToken(token);
  await db.prepare("DELETE FROM admin_sessions WHERE token_hash = ?1").bind(tokenHash).run();
}
