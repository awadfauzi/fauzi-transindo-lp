import { apiUsageDay, FLOW_SLUG, getChatSettings, POLICY_SLUG } from "../db/chat-settings.ts";
import { getKnowledgeEntry, isArticleSlug, KNOWLEDGE_PATH, listKnowledge, listKnowledgeHistory,
  POLICY_PATH, saveChatSettings, SETTINGS_PATH, submitKnowledge } from "./knowledge-data.ts";
import { renderKnowledge, renderPricePolicy, renderSettings } from "./knowledge-page.ts";
import { getSellingPriceHistory } from "../db/admin-store.ts";
import { getSelling, getSellingReferences, listSelling, readSellingScope, SELLING_PATH, submitSelling } from "./selling-data.ts";
import { renderSellingPage } from "./selling-page.ts";
import {
  compareVendorPrices, getGranmaxCost, getVendorPrice, listGranmaxHistory, listVendorPrices,
  partnerWhatsAppDraft, readPricingFilters, saveGranmaxCost, saveVendorPrice,
} from "./pricing-data.ts";
import {
  COMPARE_PATH, COST_PATH, VENDOR_PATH, WHATSAPP_PATH, renderComparison, renderGranmaxCosts,
  renderVendorPrices, renderWhatsAppCopy,
} from "./pricing-page.ts";
import { listFleets, listPartners, saveFleet, savePartner } from "./master-data.ts";
import { renderFleets, renderPartners } from "./master-page.ts";
import {
  getConversation,
  getDashboardCounts,
  listConversations,
  saveConversationFollowup,
  saveConversationNote,
} from "./conversations.ts";
import { renderConversation, renderDashboard } from "./dashboard-page.ts";
import { renderAdminPage } from "./pages.ts";
import { ADMIN_PASSWORD_PATTERN } from "./password.ts";
import {
  ADMIN_SESSION_SECONDS,
  adminCookie,
  authenticateOwner,
  getAdminAccount,
  getAdminToken,
  revokeAdminSession,
} from "./session.ts";
import { verifyCloudflareAccessRequest, type CloudflareAccessConfig } from "./cf-access.ts";

type AdminEnv = Pick<Env, "ADMIN_ORIGIN" | "ADMIN_LOGIN_CLIENT_LIMIT" | "ADMIN_LOGIN_SITE_LIMIT"> & {
  DB?: D1Database;
  previewVerifier?: string;
  cfAccess?: CloudflareAccessConfig;
};

const LOGIN_PATH = "/admin/login";
const LOGOUT_PATH = "/admin/logout";
const MAX_LOGIN_BYTES = 2048;
const MAX_CONVERSATION_FORM_BYTES = 24000;
const CONVERSATION_PATH = /^\/admin\/conversations\/([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})$/i;
const LOGIN_ERROR = "Email atau kata sandi tidak valid.";

export function isAdminPath(path: string): boolean {
  return path === "/admin" || path.startsWith("/admin/") ||
    path === "/api/admin" || path.startsWith("/api/admin/");
}

function adminError(headers: Headers, status: number, code: string): Response {
  return Response.json({ error: { code } }, { status, headers });
}

function redirect(headers: Headers, path: string): Response {
  headers.set("Location", path);
  return new Response(null, { status: 303, headers });
}

async function readAdminForm(request: Request, maxBytes: number): Promise<URLSearchParams | null> {
  const mediaType = request.headers.get("Content-Type")?.split(";", 1)[0]?.trim().toLowerCase();
  if (mediaType !== "application/x-www-form-urlencoded" ||
      Number(request.headers.get("Content-Length")) > maxBytes) return null;

  const reader = request.body?.getReader();
  if (!reader) return null;
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let bytes = 0;
  let body = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > maxBytes) return null;
      body += decoder.decode(value, { stream: true });
    }
    return new URLSearchParams(body + decoder.decode());
  } catch {
    return null;
  } finally {
    void reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

async function readLoginForm(request: Request): Promise<{ email: string; password: string } | null> {
  const form = await readAdminForm(request, MAX_LOGIN_BYTES);
  const email = form?.get("email")?.trim().toLowerCase();
  const password = form?.get("password");
  if (form?.size !== 2 || !email || email.length > 254 || !password ||
      !ADMIN_PASSWORD_PATTERN.test(password)) return null;
  return { email, password };
}

export async function handleAdminRequest(request: Request, url: URL, env: AdminEnv): Promise<Response> {
  const nonce = crypto.randomUUID();
  const headers = new Headers({
    "Cache-Control": "no-store",
    "Content-Security-Policy": `default-src 'none'; style-src 'nonce-${nonce}';${url.pathname === WHATSAPP_PATH ? ` script-src 'nonce-${nonce}';` : ""} form-action 'self'; base-uri 'none'; frame-ancestors 'none'`,
    "Cross-Origin-Resource-Policy": "same-origin",
    "Referrer-Policy": "same-origin",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "X-Robots-Tag": "noindex, nofollow",
  });

  const loopback = url.protocol === "http:" && url.hostname === "127.0.0.1";
  if (url.origin !== env.ADMIN_ORIGIN || (url.protocol !== "https:" && !loopback)) {
    return adminError(headers, 404, "not_found");
  }
  if (!env.DB) return adminError(headers, 503, "admin_unavailable");

  const { pathname } = url;
  const method = request.method;
  if (method !== "GET" && request.headers.get("Origin") !== env.ADMIN_ORIGIN) {
    return adminError(headers, 403, "origin_not_allowed");
  }

  const html = (body: string, status = 200) => {
    headers.set("Content-Type", "text/html; charset=utf-8");
    return new Response(body, { status, headers });
  };
  const loginPage = (status = 200, message?: string) => html(renderAdminPage(nonce, message), status);

  try {
    let token: string | null = null;
    let owner: { id: string; email: string; role: "owner" } | null = null;

    if (env.cfAccess) {
      const identity = await verifyCloudflareAccessRequest(request, env.cfAccess);
      if (!identity) {
        return pathname === "/api/admin" || pathname.startsWith("/api/admin/")
          ? adminError(headers, 401, "cloudflare_access_required")
          : adminError(headers, 403, "cloudflare_access_required");
      }
      owner = { id: `cf-access:${identity.sub}`, email: identity.email, role: "owner" };
      if (pathname === LOGIN_PATH) return redirect(headers, "/admin");
      if (pathname === LOGOUT_PATH && method === "POST") {
        headers.set("Set-Cookie", adminCookie("", 0));
        return redirect(headers, `${env.cfAccess.teamDomain}/cdn-cgi/access/logout`);
      }
    } else {
      token = getAdminToken(request);
      owner = token ? await getAdminAccount(env.DB, token) : null;

      if (pathname === LOGIN_PATH) {
        if (method !== "GET" && method !== "POST") {
          headers.set("Allow", "GET, POST");
          return adminError(headers, 405, "method_not_allowed");
        }
        if (owner) return redirect(headers, "/admin");
        if (method === "GET") return loginPage();

        const client = request.headers.get("CF-Connecting-IP") ?? "unknown-client";
        const { success: clientAllowed } = await env.ADMIN_LOGIN_CLIENT_LIMIT.limit({ key: client });
        const siteAllowed = clientAllowed && (await env.ADMIN_LOGIN_SITE_LIMIT.limit({ key: "admin" })).success;
        if (!siteAllowed) {
          headers.set("Retry-After", "60");
          return loginPage(429, "Terlalu banyak percobaan. Coba lagi dalam satu menit.");
        }

        const form = await readLoginForm(request);
        const newToken = form && await authenticateOwner(env.DB, form.email, form.password, env.previewVerifier);
        if (!newToken) return loginPage(401, LOGIN_ERROR);
        headers.set("Set-Cookie", adminCookie(newToken, ADMIN_SESSION_SECONDS));
        return redirect(headers, "/admin");
      }

      if (!token || !owner) {
        return pathname === "/api/admin" || pathname.startsWith("/api/admin/")
          ? adminError(headers, 401, "admin_login_required")
          : redirect(headers, LOGIN_PATH);
      }
    }

    if ((pathname === "/admin" || pathname === "/admin/") && method === "GET") {
      const [counts, conversations] = await Promise.all([
        getDashboardCounts(env.DB),
        listConversations(env.DB, url.searchParams),
      ]);
      return html(renderDashboard(nonce, counts, conversations));
    }
    if (pathname === KNOWLEDGE_PATH || pathname === SETTINGS_PATH || pathname === POLICY_PATH) {
      if (method !== "GET" && method !== "POST") {
        headers.set("Allow", "GET, POST");
        return adminError(headers, 405, "method_not_allowed");
      }
      const boundedPage = (key: string) => {
        const value = Number(url.searchParams.get(key));
        return Number.isSafeInteger(value) && value > 0 ? Math.min(value, 10000) : 1;
      };
      const historyPage = boundedPage("history");
      const selectedSlug = pathname === SETTINGS_PATH ? FLOW_SLUG :
        pathname === POLICY_PATH ? POLICY_SLUG : url.searchParams.get("id");
      let error: string | undefined;
      if (method === "POST") {
        const form = await readAdminForm(request, MAX_CONVERSATION_FORM_BYTES);
        if (!form) return adminError(headers, 400, "invalid_form");
        if (pathname === SETTINGS_PATH && form.get("action") === "settings") {
          error = (await saveChatSettings(env.DB, form, owner.email)) ?? undefined;
          if (!error) return redirect(headers, pathname + "?saved=1");
        } else {
          const result = await submitKnowledge(env.DB, form, owner.email, pathname);
          if (result.ok) return redirect(headers, pathname + "?saved=1" +
            (pathname === KNOWLEDGE_PATH ? "&id=" + encodeURIComponent(result.slug) : ""));
          error = result.error;
        }
      }
      const state = { error, saved: url.searchParams.get("saved") === "1" };
      const status = error ? 400 : 200;
      if (pathname === KNOWLEDGE_PATH && selectedSlug && !isArticleSlug(selectedSlug)) {
        return adminError(headers, 404, "not_found");
      }
      const selected = selectedSlug ? await getKnowledgeEntry(env.DB, selectedSlug) : null;
      if (pathname === KNOWLEDGE_PATH && selectedSlug && selected?.visibility !== "public") {
        return adminError(headers, 404, "not_found");
      }
      const revisions = selected && selectedSlug ? await listKnowledgeHistory(env.DB, selectedSlug, historyPage) : [];
      if (pathname === POLICY_PATH) return html(renderPricePolicy(nonce, selected, revisions, historyPage, state), status);
      if (pathname === SETTINGS_PATH) {
        const [settings, usage] = await Promise.all([
          getChatSettings(env.DB),
          env.DB.prepare("SELECT request_count FROM chatbot_api_usage WHERE day = ?")
            .bind(apiUsageDay()).first<{ request_count: number }>(),
        ]);
        return html(renderSettings(nonce, settings, selected, revisions, historyPage, usage?.request_count ?? 0, state), status);
      }
      const page = boundedPage("page");
      const [entries, fleets] = await Promise.all([listKnowledge(env.DB, page), listFleets(env.DB)]);
      return html(renderKnowledge(nonce, entries, selected, fleets, revisions, page, historyPage,
        url.searchParams.get("type") === "armada", state), status);
    }
    if (pathname === SELLING_PATH) {
      if (method !== "GET" && method !== "POST") {
        headers.set("Allow", "GET, POST");
        return adminError(headers, 405, "method_not_allowed");
      }

      const form = method === "POST" ? await readAdminForm(request, MAX_CONVERSATION_FORM_BYTES * 2) : null;
      let error: string | undefined;
      if (method === "POST") {
        if (!form) return adminError(headers, 400, "invalid_form");
        const result = await submitSelling(env.DB, form, owner.email);
        if (result.ok) return redirect(headers, SELLING_PATH + "?id=" + encodeURIComponent(result.id ?? "") + "&saved=1");
        error = result.message;
      }

      const id = form?.get("id") || url.searchParams.get("id");
      const selected = id ? await getSelling(env.DB, id) : null;
      if (method === "GET" && id && !selected) return adminError(headers, 404, "not_found");
      const requestedPage = Number(url.searchParams.get("page"));
      const page = Number.isInteger(requestedPage) && requestedPage > 0 ? Math.min(requestedPage, 10000) : 1;
      const scope = selected
        ? { origin: selected.origin_region, destination: selected.destination_region,
            service: selected.service_category, fleet: selected.fleet_code }
        : readSellingScope(form ?? url.searchParams);
      const [fleets, list, history, reference] = await Promise.all([
        listFleets(env.DB), listSelling(env.DB, page), selected ? getSellingPriceHistory(env.DB, selected.id) : [],
        getSellingReferences(env.DB, scope),
      ]);
      return html(renderSellingPage(nonce, fleets, scope, list, page, selected, history, reference, {
        draft: form?.get("action") === "save" ? form : undefined, saved: url.searchParams.get("saved") === "1", error,
      }), error ? 400 : 200);
    }
    if (pathname === WHATSAPP_PATH && method === "GET") {
      const id = url.searchParams.get("id");
      if (!id || !/^[A-Za-z0-9_-]{1,80}$/.test(id)) return adminError(headers, 404, "not_found");
      const draft = await partnerWhatsAppDraft(env.DB, id);
      if (!draft) return adminError(headers, 404, "not_found");
      if (!draft.phone) return redirect(headers, "/admin/mitra?edit=" + encodeURIComponent(id) + "#editor");

      const target = "https://wa.me/" + draft.phone + "?text=" + encodeURIComponent(draft.message);
      headers.set("Referrer-Policy", "no-referrer");
      if (target.length <= 1800) return redirect(headers, target);
      return html(renderWhatsAppCopy(nonce, draft.name, draft.phone, draft.message));
    }
    if (pathname === COMPARE_PATH && method === "GET") {
      const filters = readPricingFilters(url.searchParams);
      const [fleets, result] = await Promise.all([listFleets(env.DB), compareVendorPrices(env.DB, filters)]);
      return html(renderComparison(nonce, filters, fleets, result));
    }
    if (pathname === VENDOR_PATH || pathname === COST_PATH) {
      if (method !== "GET" && method !== "POST") {
        headers.set("Allow", "GET, POST");
        return adminError(headers, 405, "method_not_allowed");
      }
      const vendor = pathname === VENDOR_PATH;
      const form = method === "POST" ? await readAdminForm(request, MAX_CONVERSATION_FORM_BYTES) : null;
      let error: string | undefined;
      if (method === "POST") {
        if (!form) return adminError(headers, 400, "invalid_form");
        const result = vendor ? await saveVendorPrice(env.DB, form, owner.email) : await saveGranmaxCost(env.DB, form, owner.email);
        if (result.ok) return redirect(headers, pathname + "?saved=1");
        error = result.message;
      }
      const filters = readPricingFilters(url.searchParams);
      const priorId = form?.get("previous") || url.searchParams.get("revise");
      const state = { filters, form: form ?? undefined, error, saved: url.searchParams.get("saved") === "1" };
      if (vendor) {
        const [partners, fleets, history, prior] = await Promise.all([
          listPartners(env.DB), listFleets(env.DB), listVendorPrices(env.DB, filters),
          priorId ? getVendorPrice(env.DB, priorId) : null,
        ]);
        if (method === "GET" && priorId && !prior) return adminError(headers, 404, "not_found");
        return html(renderVendorPrices(nonce, state, partners, fleets, history, prior), error ? 400 : 200);
      }
      const [history, prior] = await Promise.all([
        listGranmaxHistory(env.DB, filters), priorId ? getGranmaxCost(env.DB, priorId) : null,
      ]);
      if (method === "GET" && priorId && !prior) return adminError(headers, 404, "not_found");
      return html(renderGranmaxCosts(nonce, state, history, prior), error ? 400 : 200);
    }
    if (pathname === "/admin/armada" || pathname === "/admin/mitra") {
      if (method !== "GET" && method !== "POST") {
        headers.set("Allow", "GET, POST");
        return adminError(headers, 405, "method_not_allowed");
      }

      const fleetPage = pathname === "/admin/armada";
      const posted = method === "POST" ? await readAdminForm(request, MAX_CONVERSATION_FORM_BYTES) : null;
      let message: string | undefined;
      if (method === "POST") {
        const result = !posted ? { ok: false, message: "Formulir tidak valid." }
          : fleetPage ? await saveFleet(env.DB, posted) : await savePartner(env.DB, posted, owner.email);
        if (result.ok) return redirect(headers, pathname + "?saved=1");
        message = result.message;
      }

      const state = { posted: posted ?? undefined, message, saved: url.searchParams.get("saved") === "1" };
      const currentId = posted?.get(fleetPage ? "code" : "id") || url.searchParams.get("edit");
      const fleets = await listFleets(env.DB);
      const status = message ? 400 : 200;
      if (fleetPage) {
        const editing = fleets.find(({ code }) => code === currentId);
        if (method === "GET" && currentId && !editing) return adminError(headers, 404, "not_found");
        return html(renderFleets(nonce, fleets, editing, state), status);
      }
      const partners = await listPartners(env.DB);
      const editing = partners.find(({ id }) => id === currentId);
      if (method === "GET" && currentId && !editing) return adminError(headers, 404, "not_found");
      return html(renderPartners(nonce, partners, fleets, editing, state), status);
    }
    const conversationId = CONVERSATION_PATH.exec(pathname)?.[1];
    if (conversationId) {
      if (method !== "GET" && method !== "POST") {
        headers.set("Allow", "GET, POST");
        return adminError(headers, 405, "method_not_allowed");
      }

      if (method === "POST") {
        const form = await readAdminForm(request, MAX_CONVERSATION_FORM_BYTES);
        const action = form?.get("action");
        const status = form?.get("status");
        const note = form?.get("note")?.trim();
        const noteId = form?.get("noteId") ?? null;
        let saved = false;
        if (action === "followup" && form?.size === 2 && status) {
          saved = await saveConversationFollowup(env.DB, conversationId, status);
        }
        if (action === "note" && form?.size === (noteId === null ? 2 : 3) && note) {
          saved = await saveConversationNote(env.DB, conversationId, owner.email, note, noteId);
        }
        if (saved) return redirect(headers, pathname + "?saved=1");
      }

      const detail = await getConversation(env.DB, conversationId);
      if (!detail) return adminError(headers, 404, "not_found");
      const notice = method === "POST" ? "invalid" : url.searchParams.get("saved") === "1" ? "saved" : undefined;
      return html(renderConversation(nonce, detail, notice), method === "POST" ? 400 : 200);
    }
    if (pathname === "/api/admin/session" && method === "GET") {
      return Response.json({ admin: { email: owner.email, role: owner.role } }, { headers });
    }
    if (pathname === LOGOUT_PATH && method === "POST") {
      if (token) await revokeAdminSession(env.DB, token);
      headers.set("Set-Cookie", adminCookie("", 0));
      return redirect(headers, LOGIN_PATH);
    }
    return adminError(headers, 404, "not_found");
  } catch {
    return adminError(headers, 503, "admin_unavailable");
  }
}
