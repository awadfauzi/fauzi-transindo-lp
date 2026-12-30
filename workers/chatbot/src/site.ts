import worker from "./index.ts";
import { parseCloudflareAccessConfig, type CloudflareAccessConfig } from "./admin/cf-access.ts";
import { isAdminPath } from "./admin/routes.ts";

type SiteEnv = Env & {
  ASSETS: Fetcher;
  CHAT_SESSION_LIMIT: RateLimit;
  CF_ACCESS_TEAM_DOMAIN?: string;
  CF_ACCESS_AUD?: string;
  CF_ACCESS_ALLOWED_EMAILS?: string;
  cfAccess?: CloudflareAccessConfig;
};

// Static HTML and assets are served by Workers Assets before this entry point.
export async function checkChatRequest(request: Request, url: URL, limit: RateLimit): Promise<number | null> {
  if (!url.pathname.startsWith("/api/chat")) return null;
  const site = request.headers.get("Sec-Fetch-Site");
  if (site && site !== "same-origin") return 403;
  if (request.method !== "GET" && request.headers.get("Origin") !== url.origin) return 403;
  if (url.pathname !== "/api/chat" || request.method !== "POST") {
    const client = request.headers.get("CF-Connecting-IP") ?? "unknown";
    if (!(await limit.limit({ key: client })).success) return 429;
  }
  return null;
}

export async function notFound(assets: Fetcher, origin: string) {
  const page = await assets.fetch(new URL("/404.html", origin));
  return new Response(page.body, { status: 404, headers: page.headers });
}

// Production site entrypoint. Uses Cloudflare Access Free when configured; OpenAI stays gated until 8D approval.
export default {
  async fetch(request: Request, env: SiteEnv): Promise<Response> {
    const url = new URL(request.url);
    const fail = (status: number) => new Response(null, { status, headers: { "Cache-Control": "no-store" } });
    if (url.protocol !== "https:" || url.origin !== env.CHAT_ALLOWED_ORIGINS) return fail(404);
    try {
      if (!url.pathname.startsWith("/api/") && !isAdminPath(url.pathname)) return await notFound(env.ASSETS, url.origin);
      const denial = await checkChatRequest(request, url, env.CHAT_SESSION_LIMIT);
      if (denial) return fail(denial);
      if (!env.DB || env.CHAT_MODE === "openai") return fail(503);
      const cfAccess = env.cfAccess ?? parseCloudflareAccessConfig(env) ?? undefined;
      if (isAdminPath(url.pathname) && !cfAccess) {
        const isApi = url.pathname === "/api/admin" || url.pathname.startsWith("/api/admin/");
        return Response.json(
          { error: { code: "cloudflare_access_not_configured" } },
          {
            status: isApi ? 401 : 403,
            headers: {
              "Cache-Control": "no-store",
              "X-Robots-Tag": "noindex, nofollow",
              "X-Content-Type-Options": "nosniff",
            },
          },
        );
      }
      return await worker.fetch(request, {
        DB: env.DB, CHAT_MODE: env.CHAT_MODE, cookieSession: true,
        cfAccess,
        ADMIN_ORIGIN: env.ADMIN_ORIGIN, CHAT_ALLOWED_ORIGINS: env.CHAT_ALLOWED_ORIGINS,
        CHAT_CLIENT_LIMIT: env.CHAT_CLIENT_LIMIT, CHAT_LOCATION_LIMIT: env.CHAT_LOCATION_LIMIT,
        ADMIN_LOGIN_CLIENT_LIMIT: env.ADMIN_LOGIN_CLIENT_LIMIT, ADMIN_LOGIN_SITE_LIMIT: env.ADMIN_LOGIN_SITE_LIMIT,
      });
    } catch {
      return fail(503);
    }
  },
} satisfies ExportedHandler<SiteEnv>;
