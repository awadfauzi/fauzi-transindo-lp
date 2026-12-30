import type { SessionMetadata, VisitSource } from "./db/sessions.ts";

const MAX_BODY_BYTES = 32 * 1024;
const MAX_MESSAGE_LENGTH = 2000;
const MAX_HISTORY_ITEMS = 8;
const MAX_CONTEXT_LENGTH = 8000;
const MAX_UTM_LENGTH = 100;
const MAX_LANDING_PATH_LENGTH = 200;
const SESSION_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SESSION_TOKEN_RE = /^[A-Za-z0-9_-]{32,128}$/;
const ALLOWED_VISIT_SOURCES = new Set<VisitSource>([
  "landing_widget",
  "chat_page",
  "direct",
  "unknown",
]);
const ALLOWED_KEYS = new Set([
  "message",
  "history",
  "sessionId",
  "sessionToken",
  "visitSource",
  "utmSource",
  "utmMedium",
  "utmCampaign",
  "landingPath",
]);

export type ChatTurn = { role: "user" | "assistant"; content: string };
export type ChatInput = {
  message: string;
  history: ChatTurn[];
  sessionId?: string;
  sessionToken?: string;
  metadata?: SessionMetadata;
};

export class InputError extends Error {
  readonly status: 400 | 413 | 415;
  readonly code: "invalid_input" | "body_too_large" | "unsupported_media_type";

  constructor(status: InputError["status"], code: InputError["code"], message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function invalidInput(): InputError {
  return new InputError(400, "invalid_input", "Pesan atau riwayat percakapan tidak valid.");
}

function bodyTooLarge(): InputError {
  return new InputError(413, "body_too_large", "Ukuran permintaan melebihi batas.");
}

async function readBody(request: Request): Promise<unknown> {
  if (Number(request.headers.get("Content-Length")) > MAX_BODY_BYTES) {
    throw bodyTooLarge();
  }

  const reader = request.body?.getReader();
  if (!reader) throw invalidInput();

  const decoder = new TextDecoder("utf-8", { fatal: true });
  let byteLength = 0;
  let body = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      byteLength += value.byteLength;
      if (byteLength > MAX_BODY_BYTES) throw bodyTooLarge();
      body += decoder.decode(value, { stream: true });
    }
    return JSON.parse(body + decoder.decode());
  } catch (error) {
    void reader.cancel().catch(() => undefined);
    throw error instanceof InputError ? error : invalidInput();
  } finally {
    reader.releaseLock();
  }
}

function readText(value: unknown): string {
  if (typeof value !== "string" || value.length > MAX_MESSAGE_LENGTH) throw invalidInput();
  const text = value.trim();
  if (!text) throw invalidInput();
  return text;
}

function readOptionalShortText(value: unknown, maxLength: number): string | null | undefined {
  if (value === undefined || value === null) return value;
  if (typeof value !== "string") throw invalidInput();
  const trimmed = value.trim();
  if (trimmed.length > maxLength) throw invalidInput();
  return trimmed || null;
}

export async function parseChatInput(request: Request, cookieToken?: string | null): Promise<ChatInput> {
  const mediaType = request.headers.get("Content-Type")?.split(";", 1)[0]?.trim().toLowerCase();
  if (mediaType !== "application/json") {
    throw new InputError(415, "unsupported_media_type", "Kirim permintaan sebagai JSON.");
  }

  const input = await readBody(request);
  if (!isObject(input) || Object.keys(input).some((key) => !ALLOWED_KEYS.has(key))) {
    throw invalidInput();
  }

  const message = readText(input.message);
  const turns = input.history === undefined ? [] : input.history;
  if (!Array.isArray(turns) || turns.length > MAX_HISTORY_ITEMS || turns.length % 2 !== 0) {
    throw invalidInput();
  }

  const history = turns.map((turn: unknown, index): ChatTurn => {
    const role = index % 2 === 0 ? "user" : "assistant";
    if (
      !isObject(turn) ||
      turn.role !== role ||
      Object.keys(turn).some((key) => key !== "role" && key !== "content")
    ) {
      throw invalidInput();
    }
    return { role, content: readText(turn.content) };
  });

  const contextLength = history.reduce(
    (length, turn) => length + turn.content.length,
    message.length,
  );
  if (contextLength > MAX_CONTEXT_LENGTH) throw invalidInput();

  if (cookieToken !== undefined) {
    if (input.sessionToken !== undefined) throw invalidInput();
    if (input.sessionId !== undefined) input.sessionToken = cookieToken;
  }
  const hasSessionId = input.sessionId !== undefined;
  const hasSessionToken = input.sessionToken !== undefined;
  if (hasSessionId !== hasSessionToken) throw invalidInput();

  let sessionId: string | undefined;
  let sessionToken: string | undefined;
  if (hasSessionId && hasSessionToken) {
    if (
      typeof input.sessionId !== "string" ||
      !SESSION_ID_RE.test(input.sessionId) ||
      typeof input.sessionToken !== "string" ||
      !SESSION_TOKEN_RE.test(input.sessionToken)
    ) {
      throw invalidInput();
    }
    sessionId = input.sessionId;
    sessionToken = input.sessionToken;
  }

  let visitSource: VisitSource | undefined;
  if (input.visitSource !== undefined) {
    if (
      typeof input.visitSource !== "string" ||
      !ALLOWED_VISIT_SOURCES.has(input.visitSource as VisitSource)
    ) {
      throw invalidInput();
    }
    visitSource = input.visitSource as VisitSource;
  }

  const utmSource = readOptionalShortText(input.utmSource, MAX_UTM_LENGTH);
  const utmMedium = readOptionalShortText(input.utmMedium, MAX_UTM_LENGTH);
  const utmCampaign = readOptionalShortText(input.utmCampaign, MAX_UTM_LENGTH);
  const landingPath = readOptionalShortText(input.landingPath, MAX_LANDING_PATH_LENGTH);
  if (landingPath && !landingPath.startsWith("/")) throw invalidInput();

  const metadata: SessionMetadata | undefined =
    visitSource !== undefined ||
    utmSource !== undefined ||
    utmMedium !== undefined ||
    utmCampaign !== undefined ||
    landingPath !== undefined
      ? { visitSource, utmSource, utmMedium, utmCampaign, landingPath }
      : undefined;

  return { message, history, sessionId, sessionToken, metadata };
}
