import { checkChatRequest, notFound } from "./site.ts";
import { hashSessionToken, timingSafeEqualHex } from "./db/sessions.ts";
import worker from "./index.ts";
import { isAdminPath } from "./admin/routes.ts";

type PreviewEnv = Omit<Env, "DB" | "ADMIN_ORIGIN" | "CHAT_ALLOWED_ORIGINS"> & {
  PREVIEW_ORIGIN: string;
  PREVIEW_ACCESS_VERIFIER?: string;
  PREVIEW_KEY_VERIFIER?: string;
  PREVIEW_DB: D1Database;
  ASSETS: Fetcher;
  CHAT_SESSION_LIMIT: RateLimit;
};

const PREVIEW_GATE_COOKIE = "__Host-fauzi_preview";
const PREVIEW_GATE_SECONDS = 8 * 60 * 60;
let cachedGateToken: { verifier: string; expectedCookie: string } | null = null;

async function deriveGateCookie(verifier: string): Promise<string> {
  if (cachedGateToken?.verifier === verifier) return cachedGateToken.expectedCookie;
  const expectedCookie = await hashSessionToken(`fauzi-preview-gate-v1:${verifier}`);
  cachedGateToken = { verifier, expectedCookie };
  return expectedCookie;
}

function getPreviewCookie(request: Request): string | null {
  const cookies = (request.headers.get("Cookie") ?? "").split(";");
  const matches = cookies.map((cookie) => cookie.trim()).filter((cookie) => cookie.startsWith(`${PREVIEW_GATE_COOKIE}=`));
  if (matches.length !== 1) return null;
  const value = matches[0].slice(PREVIEW_GATE_COOKIE.length + 1);
  return /^[a-f0-9]{64}$/.test(value) ? value : null;
}

function previewGateCookie(token: string): string {
  return `${PREVIEW_GATE_COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${PREVIEW_GATE_SECONDS}`;
}

function protect(response: Response, extraCookie?: string) {
  const out = new Response(response.body, response);
  out.headers.set("X-Robots-Tag", "noindex, nofollow");
  out.headers.set("Cache-Control", "no-store");
  out.headers.set("X-Content-Type-Options", "nosniff");
  if (extraCookie) out.headers.append("Set-Cookie", extraCookie);
  return out;
}

export default {
  async fetch(request: Request, env: PreviewEnv): Promise<Response> {
    const url = new URL(request.url);
    const origin = env.PREVIEW_ORIGIN;
    const local = url.protocol === "http:" && url.hostname === "127.0.0.1";
    const preview = /^https:\/\/fauzi-transindo-preview\.[a-z0-9-]+\.workers\.dev$/.test(origin);
    let gateCookie: string | undefined;
    const fail = (status: number) => protect(new Response(null, { status }), gateCookie);
    if (url.origin !== origin || (!local && !preview)) return fail(404);
    if (!local || env.PREVIEW_ACCESS_VERIFIER) {
      const verifier = env.PREVIEW_ACCESS_VERIFIER ?? "";
      if (!/^[a-f0-9]{64}$/.test(verifier)) return fail(503);
      const expectedCookie = await deriveGateCookie(verifier);
      const cookieToken = getPreviewCookie(request);
      const hasValidCookie = cookieToken !== null && timingSafeEqualHex(cookieToken, expectedCookie);
      const credentials = hasValidCookie ? "" : (request.headers.get("Authorization") ?? "");
      const hasValidBasic = !hasValidCookie && credentials.length <= 128 && credentials.startsWith("Basic ") &&
        timingSafeEqualHex(await hashSessionToken(credentials), verifier);
      if (!hasValidCookie && !hasValidBasic) {
        return protect(new Response("Masuk dengan akses pengujian Fauzi Transindo (kredensial gerbang penguji, bukan akun admin).", {
          status: 401,
          headers: { "WWW-Authenticate": 'Basic realm="Gerbang Penguji Preview Fauzi Transindo", charset="UTF-8"' },
        }));
      }
      if (!hasValidCookie && hasValidBasic && url.protocol === "https:") {
        gateCookie = previewGateCookie(expectedCookie);
      }
    }
    try {
      if (!url.pathname.startsWith("/api/") && !isAdminPath(url.pathname)) {
        if (request.method !== "GET" && request.method !== "HEAD") return fail(405);
        const asset = await env.ASSETS.fetch(new Request(request.url, { method: request.method }));
        if (asset.status !== 404) return protect(asset, gateCookie);
        return protect(await notFound(env.ASSETS, origin), gateCookie);
      }
      const denial = await checkChatRequest(request, url, env.CHAT_SESSION_LIMIT);
      if (denial) return fail(denial);
      if (!env.PREVIEW_DB || env.CHAT_MODE !== "mock") return fail(503);
      const marker = await env.PREVIEW_DB.prepare("SELECT 1 FROM preview_marker WHERE environment = 'fauzi-transindo-preview'").first();
      if (!marker) return fail(503);
      if (isAdminPath(url.pathname) && !/^[0-9a-f]{64}$/.test(env.PREVIEW_KEY_VERIFIER ?? "")) return fail(503);
      // Explicit allowlist: no production DB, provider key or other environment secrets.
      return protect(await worker.fetch(request, {
        DB: env.PREVIEW_DB, CHAT_MODE: "mock", cookieSession: true,
        previewVerifier: env.PREVIEW_KEY_VERIFIER ?? "",
        ADMIN_ORIGIN: origin, CHAT_ALLOWED_ORIGINS: origin,
        CHAT_CLIENT_LIMIT: env.CHAT_CLIENT_LIMIT, CHAT_LOCATION_LIMIT: env.CHAT_LOCATION_LIMIT,
        ADMIN_LOGIN_CLIENT_LIMIT: env.ADMIN_LOGIN_CLIENT_LIMIT, ADMIN_LOGIN_SITE_LIMIT: env.ADMIN_LOGIN_SITE_LIMIT,
      }), gateCookie);
    } catch {
      return fail(503);
    }
  },
} satisfies ExportedHandler<PreviewEnv>;
