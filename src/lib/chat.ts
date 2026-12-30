import { SITE, waLink } from "@/lib/site";

export type ChatRole = "user" | "assistant";

export type ChatMessage = {
  id: string;
  role: ChatRole;
  content: string;
  createdAt?: string;
};

export type ChatVisitSource = "landing_widget" | "chat_page" | "direct" | "unknown";

export type StoredChatSession = {
  id: string;
  referenceNumber: string;
  token?: string;
  retainUntil: string;
};

export type PublicActivePrice = {
  priceCode: string;
  serviceCategory: string;
  fleetCode: string;
  fleetName?: string;
  billingMode?: "drop" | "harian";
  coverageArea?: string | null;
  originRegion: string;
  destinationRegion: string;
  priceIdr: number;
  termsAndConditions: string;
  effectiveFrom: string;
  effectiveTo: string | null;
};

export type ConsultationStage = "collecting" | "awaiting_confirmation" | "confirmed";

export type ConsultationSummary = {
  text: string;
  isComplete: boolean;
  isConfirmed?: boolean;
  stage?: ConsultationStage;
  missingFields: string[];
  slots: {
    cargo: string | null;
    dimensions?: string | null;
    weight?: string | null;
    quantity?: string | null;
    specs: string | null;
    origin: string | null;
    destination: string | null;
    schedule: string | null;
    loadingLabor: string | null;
  };
};

export type ChatPublicConfig = {
  enabled: boolean;
  assistantName: string;
  greeting: string;
  whatsappUrl: string;
};

export function safeChatWhatsAppUrl(value: unknown, fallback: string): string {
  if (typeof value !== "string") return fallback;
  try {
    const url = new URL(value);
    return url.origin === "https://wa.me" && url.pathname === `/${SITE.waNumber}` &&
      !url.username && !url.password ? url.toString() : fallback;
  } catch {
    return fallback;
  }
}

export async function fetchChatConfig(signal: AbortSignal): Promise<ChatPublicConfig | null> {
  const base = getChatApiBaseUrl();
  if (!base) return null;
  try {
    const res = await fetch(`${base}/api/chat/config`, { signal });
    if (!res.ok) return null;
    const value: Partial<ChatPublicConfig> | null = await res.json();
    if (typeof value?.enabled !== "boolean" || typeof value.assistantName !== "string" ||
        typeof value.greeting !== "string") return null;
    return { enabled: value.enabled, assistantName: value.assistantName, greeting: value.greeting,
      whatsappUrl: safeChatWhatsAppUrl(value.whatsappUrl, buildWhatsAppHandoffUrl({})) };
  } catch {
    return null;
  }
}

export type ChatApiSuccess = {
  reply: string;
  summary?: ConsultationSummary;
  activePrices?: PublicActivePrice[];
  handoff: { whatsappUrl: string };
  session?: {
    id: string;
    referenceNumber: string;
    token?: string;
    retainUntil: string;
  };
};

export type ChatApiError = {
  error: { code: string; message: string };
  handoff?: { whatsappUrl: string };
};

export const INITIAL_GREETING =
  "Halo, Kak! Saya asisten konsultasi Fauzi Transindo. Untuk menyiapkan kebutuhan armada Anda, berikut 7 informasi yang akan kita bahas bertahap:\n1. Jenis barang\n2. Ukuran atau volume\n3. Berat\n4. Jumlah\n5. Rencana pengiriman\n6. Alamat muat (alamat tertulis / tautan Google Maps)\n7. Alamat tujuan (alamat tertulis / tautan Google Maps)\n\nSilakan mulai dari jenis barangnya, atau kirim beberapa info sekaligus.";

export const INACTIVITY_OFFER_MS = 2 * 60 * 1000;

const cookieSession = import.meta.env.FAUZI_CF === true;
const STORAGE_KEY = cookieSession ? "fauzi_chat_cookie_v1" : "fauzi_chat_session_v1";
function sessionHeaders(session: StoredChatSession): Record<string, string> {
  return cookieSession ? {} : { "X-Chat-Session-Token": session.token ?? "" };
}
const REQUEST_TIMEOUT_MS = 22_000;

export function isChatFeatureEnabled(): boolean {
  return import.meta.env.FAUZI_PREVIEW || import.meta.env.VITE_CHAT_ENABLED === "true";
}

export function getChatApiBaseUrl(): string {
  if (cookieSession) return typeof window === "undefined" ? "" : window.location.origin;
  const configured = import.meta.env.VITE_CHAT_API_URL;
  if (typeof configured === "string" && configured.trim()) {
    return configured.trim().replace(/\/+$/, "");
  }
  return "";
}

export function formatIdr(amount: number): string {
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(amount);
}

const FLEET_LABELS: Record<string, string> = {
  granmax_box: "Granmax Box",
  cde_engkel_box: "CDE Engkel Box",
  cdd_dobel_box: "CDD Dobel Box",
  cdd_dobel_bak: "CDD Dobel Bak",
};

export function formatFleetLabel(fleetCode: string): string {
  return FLEET_LABELS[fleetCode] ?? fleetCode;
}

export function loadStoredSession(): StoredChatSession | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredChatSession>;
    if (
      typeof parsed.id !== "string" || !/^[a-f0-9-]{36}$/i.test(parsed.id) ||
      typeof parsed.referenceNumber !== "string" ||
      (!cookieSession && typeof parsed.token !== "string") ||
      typeof parsed.retainUntil !== "string"
    ) {
      return null;
    }
    if (parsed.retainUntil <= new Date().toISOString()) {
      window.localStorage.removeItem(STORAGE_KEY);
      return null;
    }
    return {
      id: parsed.id,
      referenceNumber: parsed.referenceNumber,
      token: cookieSession ? undefined : parsed.token,
      retainUntil: parsed.retainUntil,
    };
  } catch {
    return null;
  }
}

export function saveStoredSession(session: StoredChatSession): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
  } catch {
    // Abaikan jika browser memblokir localStorage (mode privat ketat).
  }
}

export function clearStoredSession(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Abaikan jika browser memblokir localStorage.
  }
}

export function getVisitMetadata(visitSource: ChatVisitSource): {
  visitSource: ChatVisitSource;
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
  landingPath?: string;
} {
  if (typeof window === "undefined") return { visitSource };
  const params = new URLSearchParams(window.location.search);
  const cleanParam = (key: string) => {
    const value = params.get(key)?.trim();
    return value ? value.slice(0, 100) : undefined;
  };
  return {
    visitSource,
    utmSource: cleanParam("utm_source"),
    utmMedium: cleanParam("utm_medium"),
    utmCampaign: cleanParam("utm_campaign"),
    landingPath: window.location.pathname.startsWith("/")
      ? window.location.pathname.slice(0, 200)
      : "/",
  };
}

// Bangun URL WhatsApp aman menuju 6282117207037 dengan ringkasan & nomor referensi.
// Token sesi TIDAK PERNAH dimasukkan ke URL maupun pesan WhatsApp.
export function buildWhatsAppHandoffUrl(params: {
  referenceNumber?: string | null;
  summaryText?: string | null;
  sessionToken?: string | null;
}): string {
  const parts = ["Halo Kak Fauzi, saya ingin lanjut konsultasi pengiriman / pindahan."];
  let cleanSummary = params.summaryText?.trim() ?? "";
  if (params.sessionToken) {
    cleanSummary = cleanSummary.replaceAll(params.sessionToken, "");
  }
  if (cleanSummary) {
    parts.push("", "Ringkasan kebutuhan:", cleanSummary);
  }
  if (params.referenceNumber?.trim()) {
    parts.push("", `No. Referensi: ${params.referenceNumber.trim()}`);
  }
  return waLink(parts.join("\n"));
}

export async function sendChatMessage(params: {
  message: string;
  history: Array<{ role: ChatRole; content: string }>;
  session?: StoredChatSession | null;
  visitSource: ChatVisitSource;
}): Promise<{ ok: true; data: ChatApiSuccess } | { ok: false; error: string; whatsappUrl: string }> {
  const baseUrl = getChatApiBaseUrl();
  const fallbackWa = buildWhatsAppHandoffUrl({
    referenceNumber: params.session?.referenceNumber,
    sessionToken: params.session?.token,
  });

  if (!baseUrl) {
    return {
      ok: false,
      error: "Layanan chat belum dikonfigurasi. Silakan lanjutkan melalui WhatsApp.",
      whatsappUrl: fallbackWa,
    };
  }

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const payload = params.session
      ? {
          message: params.message,
          sessionId: params.session.id,
          sessionToken: cookieSession ? undefined : params.session.token,
        }
      : {
          message: params.message,
          history: params.history.slice(-8),
          ...getVisitMetadata(params.visitSource),
        };

    const response = await fetch(`${baseUrl}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    const json = (await response.json().catch(() => null)) as
      | ChatApiSuccess
      | ChatApiError
      | null;

    if (!response.ok) {
      const apiErr = json as ChatApiError | null;
      return {
        ok: false,
        error:
          apiErr?.error?.message ??
          "Maaf, layanan chat sedang tidak tersedia. Silakan lanjutkan via WhatsApp.",
        whatsappUrl: safeChatWhatsAppUrl(apiErr?.handoff?.whatsappUrl, fallbackWa),
      };
    }

    if (!json || typeof (json as ChatApiSuccess).reply !== "string") {
      return {
        ok: false,
        error: "Respons chat tidak lengkap. Silakan lanjutkan melalui WhatsApp.",
        whatsappUrl: fallbackWa,
      };
    }

    return { ok: true, data: json as ChatApiSuccess };
  } catch {
    return {
      ok: false,
      error: "Tidak dapat terhubung ke layanan chat saat ini. Silakan lanjutkan via WhatsApp.",
      whatsappUrl: fallbackWa,
    };
  } finally {
    window.clearTimeout(timer);
  }
}

type RestoredChatSession = {
  session: {
    referenceNumber: string;
    consultationSummary: string | null;
    retainUntil: string;
  };
  summary?: Pick<ConsultationSummary, "text" | "isComplete" | "isConfirmed" | "stage">;
  messages: ChatMessage[];
};

export async function fetchChatSession(session: StoredChatSession): Promise<RestoredChatSession | null> {
  const baseUrl = getChatApiBaseUrl();
  if (!baseUrl) return null;

  try {
    const response = await fetch(`${baseUrl}/api/chat/sessions/${session.id}`, {
      method: "GET",
      headers: sessionHeaders(session),
    });
    if (!response.ok) {
      if (response.status === 401 || response.status === 403) {
        clearStoredSession();
      }
      return null;
    }
    const json = (await response.json()) as RestoredChatSession;
    return {
      session: json.session,
      summary: json.summary,
      messages: json.messages.map((msg) => ({
        id: msg.id,
        role: msg.role,
        content: msg.content,
        createdAt: msg.createdAt,
      })),
    };
  } catch {
    return null;
  }
}

export function trackChatWhatsAppClick(session: StoredChatSession | null): void {
  const baseUrl = getChatApiBaseUrl();
  if (!baseUrl || !session || !globalThis.crypto?.randomUUID) return;

  void fetch(`${baseUrl}/api/chat/sessions/${session.id}/whatsapp-clicks`, {
    method: "POST",
    headers: {
      ...sessionHeaders(session),
      "X-Chat-Event-Id": crypto.randomUUID(),
    },
    keepalive: true,
  }).catch(() => undefined);
}

export async function deleteChatSession(session: StoredChatSession): Promise<boolean> {
  const baseUrl = getChatApiBaseUrl();
  if (!baseUrl) return false;

  try {
    const response = await fetch(`${baseUrl}/api/chat/sessions/${session.id}`, {
      method: "DELETE",
      headers: sessionHeaders(session),
    });
    if (response.status !== 204) return false;
    clearStoredSession();
    return true;
  } catch {
    return false;
  }
}
