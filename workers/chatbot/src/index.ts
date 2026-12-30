import { chatCookie, getChatToken } from "./chat-cookie.ts";
import {
  chatWhatsAppUrl, DEFAULT_FLOW, DEFAULT_SETTINGS, getChatSettings, getPublishedChatFlow, reserveApiRequest,
} from "./db/chat-settings.ts";
import { handleAdminRequest, isAdminPath } from "./admin/routes.ts";
import { analyzeConsultation, buildConsultationSummary } from "./conversation.ts";
import { containsTariffAmount, getApprovedPublicKnowledgeBase } from "./db/knowledge.ts";
import { getPublicActiveSellingPrices } from "./db/public-prices.ts";
import {
  appendChatTurn,
  authorizeAndLoadHistory,
  createSessionWithTurn,
  deleteAuthorizedSession,
  getAuthorizedSessionWithMessages,
  MAX_STORED_HISTORY_TURNS,
  recordAuthorizedWhatsAppClick,
} from "./db/sessions.ts";
import { InputError, parseChatInput } from "./input.ts";
import { approvedKnowledgeReply, asksForPricing, mockReply, openAIReply, ReplyError } from "./replies.ts";

const CHAT_PATH = "/api/chat";
const SESSION_PATH_PREFIX = "/api/chat/sessions/";
const SESSION_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SESSION_TOKEN_HEADER = "X-Chat-Session-Token";
const RETRY_AFTER_SECONDS = "60";
const DEFAULT_WA_TEXT = "Halo Kak Fauzi, saya ingin konsultasi pengiriman atau pindahan.";
const WHATSAPP_URL = chatWhatsAppUrl(DEFAULT_SETTINGS.whatsapp_number, DEFAULT_WA_TEXT);
const FALLBACK_MESSAGE = "Chat sedang tidak tersedia. Silakan hubungi tim kami melalui WhatsApp.";

import type { CloudflareAccessConfig } from "./admin/cf-access.ts";
type ChatEnv = Omit<Env, "DB"> & {
  DB?: D1Database;
  cookieSession?: boolean;
  previewVerifier?: string;
  cfAccess?: CloudflareAccessConfig;
  OPENAI_API_KEY?: string;
};

function whatsappUrlForSummary(number: string, referenceNumber?: string, summaryText?: string): string {
  const parts = [DEFAULT_WA_TEXT];
  if (summaryText?.trim()) {
    parts.push("", "Ringkasan kebutuhan:", summaryText.trim());
  }
  if (referenceNumber) {
    parts.push("", `No. Referensi: ${referenceNumber}`);
  }
  return chatWhatsAppUrl(number, parts.join("\n"));
}

function failure(
  headers: Headers,
  status: number,
  code: string,
  message: string,
  offerWhatsApp = false,
  whatsappUrl = WHATSAPP_URL,
): Response {
  return Response.json(
    {
      error: { code, message },
      ...(offerWhatsApp ? { handoff: { whatsappUrl } } : {}),
    },
    { status, headers },
  );
}

function extractSessionId(pathname: string): string | null {
  if (!pathname.startsWith(SESSION_PATH_PREFIX)) return null;
  const candidate = pathname.slice(SESSION_PATH_PREFIX.length);
  if (!SESSION_ID_RE.test(candidate)) return null;
  return candidate;
}

async function handleSessionEndpoint(
  request: Request,
  env: ChatEnv,
  headers: Headers,
  sessionId: string,
  whatsappClick: boolean,
): Promise<Response> {
  const allow = whatsappClick ? "POST, OPTIONS" : "GET, DELETE, OPTIONS";
  if (request.method === "OPTIONS") {
    headers.set("Access-Control-Allow-Methods", allow);
    headers.set("Access-Control-Allow-Headers", whatsappClick
      ? SESSION_TOKEN_HEADER + ", X-Chat-Event-Id"
      : SESSION_TOKEN_HEADER);
    headers.set("Access-Control-Max-Age", "600");
    return new Response(null, { status: 204, headers });
  }

  if (whatsappClick ? request.method !== "POST" : !["GET", "DELETE"].includes(request.method)) {
    headers.set("Allow", allow);
    return failure(headers, 405, "method_not_allowed", "Metode HTTP tidak didukung.");
  }

  if (!env.DB) {
    return failure(headers, 503, "storage_unavailable", FALLBACK_MESSAGE, true);
  }

  const sessionToken = env.cookieSession ? getChatToken(request) : request.headers.get(SESSION_TOKEN_HEADER)?.trim();
  if (!sessionToken) {
    return failure(headers, 401, "session_token_required", "Token sesi diperlukan.");
  }

  if (whatsappClick) {
    const eventId = request.headers.get("X-Chat-Event-Id")?.trim();
    if (!eventId || !SESSION_ID_RE.test(eventId)) {
      return failure(headers, 400, "invalid_event_id", "Identitas klik tidak valid.");
    }
    try {
      const recorded = await recordAuthorizedWhatsAppClick(env.DB, sessionId, sessionToken, eventId);
      if (!recorded) return failure(headers, 403, "session_unauthorized", "Akses sesi ditolak.");
      return new Response(null, { status: 204, headers });
    } catch {
      return failure(headers, 503, "storage_unavailable", FALLBACK_MESSAGE);
    }
  }

  if (request.method === "GET") {
    const result = await getAuthorizedSessionWithMessages(env.DB, sessionId, sessionToken);
    if (!result) {
      return failure(headers, 403, "session_unauthorized", "Akses riwayat sesi ditolak.");
    }
    // Gunakan seluruh riwayat sesi (hingga jendela maksimum) untuk memulihkan slot dan status konfirmasi.
    const recentMessages = result.messages.slice(-(MAX_STORED_HISTORY_TURNS + 2));
    const { text, isComplete, isConfirmed, stage } = buildConsultationSummary(
      analyzeConsultation(recentMessages),
    );
    return Response.json({ ...result, summary: { text, isComplete, isConfirmed, stage } }, { headers });
  }

  const deleted = await deleteAuthorizedSession(env.DB, sessionId, sessionToken);
  if (!deleted) {
    return failure(headers, 403, "session_unauthorized", "Akses penghapusan sesi ditolak.");
  }
  if (env.cookieSession) headers.set("Set-Cookie", chatCookie(""));
  return new Response(null, { status: 204, headers });
}

export default {
  async fetch(request: Request, env: ChatEnv): Promise<Response> {
    const url = new URL(request.url);
    if (isAdminPath(url.pathname)) return handleAdminRequest(request, url, env);

    const headers = new Headers({
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      Vary: "Origin",
    });

    const origin = request.headers.get("Origin");
    if (origin) {
      const allowedOrigins = env.CHAT_ALLOWED_ORIGINS.split(",").map((value) => value.trim());
      if (!allowedOrigins.includes(origin)) {
        return failure(headers, 403, "origin_not_allowed", "Asal permintaan tidak diizinkan.");
      }
      headers.set("Access-Control-Allow-Origin", origin);
      headers.set("Access-Control-Expose-Headers", "Retry-After");
    }

    const { pathname } = url;
    if (pathname === CHAT_PATH + "/config") {
      if (request.method !== "GET") {
        headers.set("Allow", "GET");
        return failure(headers, 405, "method_not_allowed", "Metode HTTP tidak didukung.");
      }
      try {
        const settings = env.DB ? await getChatSettings(env.DB) : DEFAULT_SETTINGS;
        const flow = env.DB && settings.enabled ? await getPublishedChatFlow(env.DB) : null;
        return Response.json({
          enabled: Boolean(settings.enabled) && (env.CHAT_MODE === "mock" ||
            (env.CHAT_MODE === "openai" && Boolean(env.DB && env.OPENAI_API_KEY?.trim()) &&
              (settings.api_daily_limit ?? 0) > 0)),
          assistantName: settings.assistant_name,
          greeting: flow && !containsTariffAmount(flow.greeting) ? flow.greeting : DEFAULT_FLOW.greeting,
          whatsappUrl: chatWhatsAppUrl(settings.whatsapp_number, DEFAULT_WA_TEXT),
        }, { headers });
      } catch {
        return failure(headers, 503, "chat_unavailable", FALLBACK_MESSAGE, true);
      }
    }
    const whatsappClick = pathname.endsWith("/whatsapp-clicks");
    const sessionIdFromPath = extractSessionId(
      whatsappClick ? pathname.slice(0, -"/whatsapp-clicks".length) : pathname,
    );
    if (sessionIdFromPath) {
      try {
        return await handleSessionEndpoint(request, env, headers, sessionIdFromPath, whatsappClick);
      } catch {
        return failure(headers, 503, "storage_unavailable", FALLBACK_MESSAGE, true);
      }
    }

    if (pathname !== CHAT_PATH) {
      return failure(headers, 404, "not_found", "Endpoint tidak ditemukan.");
    }

    if (request.method === "OPTIONS") {
      headers.set("Access-Control-Allow-Methods", "POST, OPTIONS");
      headers.set("Access-Control-Allow-Headers", "Content-Type");
      headers.set("Access-Control-Max-Age", "600");
      return new Response(null, { status: 204, headers });
    }

    if (request.method !== "POST") {
      headers.set("Allow", "POST, OPTIONS");
      return failure(
        headers,
        405,
        "method_not_allowed",
        "Gunakan metode POST untuk mengirim pesan.",
      );
    }

    const mode = env.CHAT_MODE;
    if (mode !== "mock" && mode !== "openai") {
      return failure(headers, 503, "chat_unavailable", FALLBACK_MESSAGE, true);
    }

    let fallbackUrl = WHATSAPP_URL;
    try {
      const settings = env.DB ? await getChatSettings(env.DB) : DEFAULT_SETTINGS;
      fallbackUrl = chatWhatsAppUrl(settings.whatsapp_number, DEFAULT_WA_TEXT);
      if (!settings.enabled) {
        return failure(headers, 503, "chat_disabled", FALLBACK_MESSAGE, true, fallbackUrl);
      }
      const clientKey = request.headers.get("CF-Connecting-IP") ?? "unknown-client";
      const clientLimit = await env.CHAT_CLIENT_LIMIT.limit({ key: clientKey });
      if (!clientLimit.success) {
        headers.set("Retry-After", RETRY_AFTER_SECONDS);
        return failure(
          headers,
          429,
          "rate_limited",
          "Terlalu banyak permintaan. Coba lagi sebentar.",
          true,
          fallbackUrl,
        );
      }

      const input = await parseChatInput(request, env.cookieSession ? getChatToken(request) : undefined);
      const locationLimit = await env.CHAT_LOCATION_LIMIT.limit({ key: "chat" });
      if (!locationLimit.success) {
        headers.set("Retry-After", RETRY_AFTER_SECONDS);
        return failure(
          headers,
          429,
          "rate_limited",
          "Terlalu banyak permintaan. Coba lagi sebentar.",
          true,
          fallbackUrl,
        );
      }

      let activeInput = input;
      let existingSession: Awaited<ReturnType<typeof authorizeAndLoadHistory>> extends infer R
        ? R extends { session: infer S } ? S | undefined : undefined
        : undefined;
      if (env.DB && input.sessionId && input.sessionToken) {
        const authorized = await authorizeAndLoadHistory(
          env.DB,
          input.sessionId,
          input.sessionToken,
        );
        if (!authorized) {
          return failure(headers, 403, "session_unauthorized", "Akses sesi ditolak.");
        }
        existingSession = authorized.session;
        // Gunakan riwayat otoritatif dari D1 agar klien tidak dapat memalsukan riwayat asisten.
        activeInput = { ...input, history: authorized.history };
      }

      const analysis = analyzeConsultation(activeInput.history, activeInput.message);
      const summary = buildConsultationSummary(analysis);
      const [activePrices, flow, knowledge] = await Promise.all([
        env.DB ? getPublicActiveSellingPrices(env.DB, activeInput) : [],
        env.DB ? getPublishedChatFlow(env.DB) : null,
        env.DB ? getApprovedPublicKnowledgeBase(env.DB, undefined, activeInput.message) : [],
      ]);
      const pricing = asksForPricing(activeInput) || activePrices.length > 0;
      const knowledgeReply = pricing || summary.isConfirmed ? null : approvedKnowledgeReply(activeInput.message, knowledge);
      let reply: string;
      if (mode === "openai" && (!env.DB || !env.OPENAI_API_KEY?.trim())) {
        throw new ReplyError("unavailable");
      }
      if (knowledgeReply) {
        reply = knowledgeReply;
      } else if (mode === "mock" || pricing || summary.isConfirmed || summary.isComplete ||
          (flow && flow.fields.every((field) => summary.slots[field]))) {
        reply = mockReply(activeInput, summary, activePrices, flow, analysis);
      } else {
        if (!env.DB || !await reserveApiRequest(env.DB)) {
          return failure(headers, 429, "api_daily_limit", "Batas penggunaan chat tercapai. Silakan lanjutkan via WhatsApp.", true, fallbackUrl);
        }
        const modelReply = await openAIReply(activeInput, env.OPENAI_API_KEY, knowledge, flow ?? DEFAULT_FLOW, settings.assistant_name);
        reply = modelReply ?? mockReply(activeInput, summary, activePrices, flow, analysis);
      }

      if (env.DB) {
        if (input.sessionId && input.sessionToken) {
          const updatedSession = await appendChatTurn(env.DB, {
            sessionId: input.sessionId,
            sessionToken: input.sessionToken,
            userMessage: input.message,
            assistantReply: reply,
            summary,
            verifiedSession: existingSession,
          });
          const referenceNumber = updatedSession?.referenceNumber ?? existingSession?.referenceNumber;
          return Response.json(
            {
              reply,
              summary,
              activePrices,
              handoff: { whatsappUrl: whatsappUrlForSummary(settings.whatsapp_number, referenceNumber, summary.text.replaceAll(input.sessionToken, "")) },
              session: updatedSession
                ? {
                    id: updatedSession.id,
                    referenceNumber: updatedSession.referenceNumber,
                    retainUntil: updatedSession.retainUntil,
                  }
                : undefined,
            },
            { headers },
          );
        }

        const created = await createSessionWithTurn(env.DB, {
          metadata: input.metadata,
          chatMode: mode,
          userMessage: input.message,
          assistantReply: reply,
          summary,
        });
        if (env.cookieSession) headers.set("Set-Cookie", chatCookie(created.token, created.retainUntil));
        return Response.json(
          {
            reply,
            summary,
            activePrices,
            handoff: { whatsappUrl: whatsappUrlForSummary(settings.whatsapp_number, created.referenceNumber, summary.text) },
            session: {
              id: created.id,
              referenceNumber: created.referenceNumber,
              token: env.cookieSession ? undefined : created.token,
              retainUntil: created.retainUntil,
            },
          },
          { headers },
        );
      }

      return Response.json(
        {
          reply,
          summary,
          activePrices: [],
          handoff: { whatsappUrl: whatsappUrlForSummary(settings.whatsapp_number, undefined, summary.text) },
        },
        { headers },
      );
    } catch (error) {
      if (error instanceof InputError) {
        return failure(headers, error.status, error.code, error.message);
      }
      if (error instanceof ReplyError) {
        if (error.kind === "timeout") {
          return failure(headers, 504, "upstream_timeout", FALLBACK_MESSAGE, true, fallbackUrl);
        }
        if (error.kind === "upstream") {
          return failure(headers, 502, "upstream_error", FALLBACK_MESSAGE, true, fallbackUrl);
        }
      }
      return failure(headers, 503, "chat_unavailable", FALLBACK_MESSAGE, true, fallbackUrl);
    }
  },
} satisfies ExportedHandler<ChatEnv>;
