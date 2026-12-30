// Verifikasi JWT RS256 Cloudflare Access Free menggunakan WebCrypto bawaan (<1 ms CPU).
// Tidak menyimpan rahasia di kode dan tidak memerlukan paket eksternal.

export type CloudflareAccessConfig = {
  teamDomain: string;
  aud: string;
  allowedEmails: string[];
  jwksOverride?: JsonWebKey[];
};

export type VerifiedAccessIdentity = {
  email: string;
  sub: string;
};

type CachedJwks = {
  issuer: string;
  fetchedAt: number;
  keys: Map<string, CryptoKey>;
};

const JWKS_TTL_MS = 5 * 60 * 1000;
const CLOCK_SKEW_SECONDS = 30;
let jwksCache: CachedJwks | null = null;

export function parseCloudflareAccessConfig(env: {
  CF_ACCESS_TEAM_DOMAIN?: string;
  CF_ACCESS_AUD?: string;
  CF_ACCESS_ALLOWED_EMAILS?: string;
}): CloudflareAccessConfig | null {
  const rawDomain = env.CF_ACCESS_TEAM_DOMAIN?.trim().replace(/\/+$/, "") ?? "";
  const aud = env.CF_ACCESS_AUD?.trim() ?? "";
  const allowedEmails = (env.CF_ACCESS_ALLOWED_EMAILS ?? "")
    .split(",")
    .map((item) => item.trim().toLowerCase())
    .filter((item) => item.length > 3 && item.includes("@"));
  if (!rawDomain || !aud || !allowedEmails.length) return null;
  if (!/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/i.test(rawDomain)) return null;
  return { teamDomain: rawDomain.toLowerCase(), aud, allowedEmails };
}

function base64UrlToBytes(input: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]+$/.test(input)) return null;
  const padded = input.replaceAll("-", "+").replaceAll("_", "/") + "=".repeat((4 - (input.length % 4)) % 4);
  try {
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return bytes;
  } catch {
    return null;
  }
}

function decodeJsonSegment<T>(segment: string): T | null {
  const bytes = base64UrlToBytes(segment);
  if (!bytes) return null;
  try {
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)) as T;
  } catch {
    return null;
  }
}

function extractAccessToken(request: Request): string | null {
  const headerToken = request.headers.get("Cf-Access-Jwt-Assertion")?.trim();
  if (headerToken && headerToken.length <= 8192) return headerToken;

  const cookies = (request.headers.get("Cookie") ?? "").split(";");
  const matches = cookies.map((item) => item.trim()).filter((item) => item.startsWith("CF_Authorization="));
  if (matches.length !== 1) return null;
  const token = matches[0].slice("CF_Authorization=".length).trim();
  return token && token.length <= 8192 ? token : null;
}

type JwkWithKid = JsonWebKey & { kid?: string };

async function importRs256Keys(rawKeys: JwkWithKid[]): Promise<Map<string, CryptoKey>> {
  const imported = new Map<string, CryptoKey>();
  for (const jwk of rawKeys) {
    const kid = typeof jwk.kid === "string" ? jwk.kid : "";
    if (!kid || jwk.kty !== "RSA") continue;
    try {
      const key = await crypto.subtle.importKey(
        "jwk",
        jwk,
        { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
        false,
        ["verify"],
      );
      imported.set(kid, key);
    } catch {
      // Lewati kunci yang tidak kompatibel.
    }
  }
  return imported;
}

async function getSigningKey(
  teamDomain: string,
  kid: string,
  jwksOverride?: JsonWebKey[],
): Promise<CryptoKey | null> {
  if (jwksOverride) {
    const keys = await importRs256Keys(jwksOverride);
    return keys.get(kid) ?? null;
  }

  const now = Date.now();
  if (jwksCache && jwksCache.issuer === teamDomain && now - jwksCache.fetchedAt < JWKS_TTL_MS) {
    const hit = jwksCache.keys.get(kid);
    if (hit) return hit;
  }

  const response = await fetch(`${teamDomain}/cdn-cgi/access/certs`, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) return null;
  const body = (await response.json()) as { keys?: JsonWebKey[] } | null;
  if (!body || !Array.isArray(body.keys)) return null;

  const keys = await importRs256Keys(body.keys);
  jwksCache = { issuer: teamDomain, fetchedAt: now, keys };
  return keys.get(kid) ?? null;
}

export async function verifyCloudflareAccessRequest(
  request: Request,
  config: CloudflareAccessConfig,
  nowSeconds: number = Math.floor(Date.now() / 1000),
): Promise<VerifiedAccessIdentity | null> {
  const token = extractAccessToken(request);
  if (!token) return null;

  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [headerSeg, payloadSeg, sigSeg] = parts;

  const header = decodeJsonSegment<{ alg?: string; kid?: string }>(headerSeg);
  const payload = decodeJsonSegment<{
    iss?: string;
    aud?: string | string[];
    exp?: number;
    nbf?: number;
    iat?: number;
    email?: string;
    sub?: string;
  }>(payloadSeg);
  const signature = base64UrlToBytes(sigSeg);

  if (!header || !payload || !signature) return null;
  if (header.alg !== "RS256" || typeof header.kid !== "string" || !header.kid) return null;

  const issuer = typeof payload.iss === "string" ? payload.iss.replace(/\/+$/, "").toLowerCase() : "";
  if (issuer !== config.teamDomain) return null;

  const audiences = Array.isArray(payload.aud)
    ? payload.aud
    : typeof payload.aud === "string"
      ? [payload.aud]
      : [];
  if (!audiences.includes(config.aud)) return null;

  if (typeof payload.exp !== "number" || payload.exp <= nowSeconds - CLOCK_SKEW_SECONDS) return null;
  if (typeof payload.nbf === "number" && payload.nbf > nowSeconds + CLOCK_SKEW_SECONDS) return null;

  const email = typeof payload.email === "string" ? payload.email.trim().toLowerCase() : "";
  if (!email || !config.allowedEmails.includes(email)) return null;

  const key = await getSigningKey(config.teamDomain, header.kid, config.jwksOverride);
  if (!key) return null;

  const signingInput = new TextEncoder().encode(`${headerSeg}.${payloadSeg}`);
  const valid = await crypto.subtle.verify(
    "RSASSA-PKCS1-v1_5",
    key,
    signature as unknown as BufferSource,
    signingInput,
  );
  if (!valid) return null;

  return {
    email,
    sub: typeof payload.sub === "string" ? payload.sub : email,
  };
}
