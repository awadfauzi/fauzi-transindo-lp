const COOKIE = "__Host-fauzi_chat";

export function getChatToken(request: Request): string | null {
  const entries = (request.headers.get("Cookie") ?? "").split(";").map(s => s.trim())
    .filter(s => s.startsWith(COOKIE + "="));
  if (entries.length !== 1) return null;
  const token = entries[0].slice(COOKIE.length + 1);
  return /^[\w-]{43}$/.test(token) ? token : null;
}

export function chatCookie(token: string, retainUntil?: string): string {
  const seconds = retainUntil ? Math.max(0, Math.floor((Date.parse(retainUntil) - Date.now()) / 1000)) : 0;
  return `${COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${seconds}`;
}
