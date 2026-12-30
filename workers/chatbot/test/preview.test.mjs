import assert from "node:assert/strict";
import test from "node:test";
import { randomBytes } from "node:crypto";
import preview from "../src/preview.ts";
import worker from "../src/index.ts";
import { createSellingPrice, setSellingPriceActiveStatus } from "../src/db/admin-store.ts";
import { fixture, origin, post, request } from "./preview-fixture.mjs";
import { createLocalD1 } from "./local-d1.mjs";

async function setup(t) {
  const context = await fixture();
  t.after(() => context.sqlite.close());
  return context;
}

test("preview menolak host asing, D1 tanpa penanda, mode berbayar dan akses lintas situs", async t => {
  const { env } = await setup(t);
  const wrong = createLocalD1();
  t.after(() => wrong.sqlite.close());
  const calls = t.mock.method(globalThis, "fetch", () => assert.fail("tidak boleh menghubungi provider"));
  for (const [overrides, status] of [
    [{ PREVIEW_ORIGIN: "https://www.kirimbaranglogistik.com" }, 404],
    [{ PREVIEW_DB: wrong.db }, 503], [{ PREVIEW_DB: undefined }, 503],
    [{ CHAT_MODE: "openai", OPENAI_API_KEY: "fixture" }, 503],
  ]) {
    const r = await preview.fetch(post({ message: "Tes" }), { ...env, ...overrides });
    assert.equal(r.status, status);
    assert.match(r.headers.get("X-Robots-Tag"), /noindex/);
  }
  const denied = await preview.fetch(request("/api/chat", { method: "POST" }), env);
  assert.equal(denied.status, 403);
  assert.equal((await preview.fetch(request("/api/chat/config"), {
    ...env, CHAT_SESSION_LIMIT: { limit: async () => ({ success: false }) },
  })).status, 429);
  assert.equal(calls.mock.callCount(), 0);
});

test("kunci admin preview terikat pada akun, rotasi mencabut sesi dan tidak ada fallback sandi", async t => {
  const { env, login, sqlite } = await setup(t);
  const auth = overrides => preview.fetch(login(), { ...env, ...overrides });
  assert.equal((await auth({ PREVIEW_KEY_VERIFIER: undefined })).status, 503);
  assert.equal((await auth({ PREVIEW_KEY_VERIFIER: "0".repeat(64) })).status, 401);
  assert.equal((await preview.fetch(login(randomBytes(32).toString("base64url")), env)).status, 401);
  const valid = await auth({});
  assert.equal(valid.status, 303);
  const headers = { Cookie: valid.headers.get("Set-Cookie").split(";")[0] };
  const check = () => preview.fetch(request("/api/admin/session", { headers }), env);
  assert.equal((await check()).status, 200);
  sqlite.exec("UPDATE admin_accounts SET password_hash=lower(hex(randomblob(32)))");
  assert.equal((await check()).status, 401);
  assert.equal((await auth({})).status, 401);
});

test("cookie chat HttpOnly, riwayat antar-klien terpisah, CSRF dan penghapusan", async t => {
  const { env } = await setup(t);
  const first = await preview.fetch(post({ message: "Simulasi pengiriman" }), env);
  const { session, reply } = await first.json();
  assert.match(reply, /Gunakan barang dan rute fiktif/);
  assert.equal(session.token, undefined);
  const cookie = first.headers.get("Set-Cookie");
  assert.match(cookie, /^__Host-fauzi_chat=.*; Path=\/; HttpOnly; Secure; SameSite=Strict;/);
  const Cookie = cookie.split(";")[0];
  const path = "/api/chat/sessions/" + session.id;
  const load = () => preview.fetch(request(path, { headers: { Cookie } }), env);
  assert.equal((await load()).status, 200);
  assert.equal((await preview.fetch(request(path), env)).status, 401);
  const other = await preview.fetch(post({ message: "Halo" }), env);
  const otherCookie = other.headers.get("Set-Cookie").split(";")[0];
  assert.equal((await preview.fetch(request(path, { headers: { Cookie: otherCookie } }), env)).status, 403);
  const payload = { message: "Uji", sessionId: session.id };
  assert.equal((await preview.fetch(post({ ...payload, sessionToken: "x".repeat(43) }, Cookie), env)).status, 400);
  assert.equal((await preview.fetch(post(payload, Cookie), env)).status, 200);
  const remove = Origin => preview.fetch(request(path, { method: "DELETE", headers: { Origin, Cookie } }), env);
  assert.equal((await remove("https://other.test")).status, 403);
  assert.equal((await load()).status, 200);
  const deleted = await remove(origin);
  assert.equal(deleted.status, 204);
  assert.match(deleted.headers.get("Set-Cookie"), /Max-Age=0/);
  assert.equal((await load()).status, 403);
});

test("kuota kosong atau D1 tidak tersedia memblokir inference dan teks model tidak ditayangkan", async t => {
  const { env, db, sqlite } = await setup(t);
  const options = { ...env, CHAT_ALLOWED_ORIGINS: origin, CHAT_MODE: "openai", OPENAI_API_KEY: "fixture", DB: db };
  let output;
  const provider = t.mock.method(globalThis, "fetch", async () => Response.json({
    status: "completed", output: [{ type: "message", role: "assistant", status: "completed",
      content: [{ type: "output_text", text: output }] }],
  }));
  sqlite.exec("UPDATE chatbot_settings SET api_daily_limit=NULL");
  const chat = () => post({ message: "Boleh bantu saya?" });
  assert.equal((await worker.fetch(chat(), { ...options, DB: undefined })).status, 503);
  assert.equal((await worker.fetch(chat(), options)).status, 429);
  assert.equal((await (await worker.fetch(request("/api/chat/config"), options)).json()).enabled, false);
  assert.equal(provider.mock.callCount(), 0);
  sqlite.exec("UPDATE chatbot_settings SET api_daily_limit=3");
  for (output of ["DISETUJUI SINTETIS", '{"slug":"price-policy"}', '{"slug":"simulasi-pengiriman","extra":"DISETUJUI"}']) {
    const result = await worker.fetch(chat(), options);
    assert.equal(result.status, 200);
    assert.doesNotMatch((await result.json()).reply, /DISETUJUI|price-policy|Ini adalah simulasi/);
  }
  assert.equal(provider.mock.callCount(), 3);
});

test("D1 memblokir CDD harian dan mempertahankan pilihan armada yang sah", async t => {
  const { db, sqlite } = await setup(t);
  for (const fleetCode of ["cdd_dobel_bak", "cdd_dobel_box", "granmax_box", "cde_engkel_box"]) {
    const { id } = await createSellingPrice(db, {
      priceCode: "TEST-" + fleetCode, originRegion: "Kota Bandung", destinationRegion: "Kota Bandung",
      fleetCode, serviceCategory: "distribusi", billingMode: "harian", priceIdr: 123,
      terms: { included: "Sopir uji", excluded: "Jasa uji", conditions: "Simulasi uji" },
      effectiveFrom: "2026-01-01", createdBy: "tester", changeReason: "Tes kebijakan",
    });
    const activate = () => setSellingPriceActiveStatus(db, { sellingPriceId: id, isActive: true,
      actor: "tester", changeReason: "Uji aktivasi", expectedVersion: 1 });
    if (fleetCode.startsWith("cdd")) await assert.rejects(activate, /selling_scope_forbidden/);
    else assert.equal((await activate()).isActive, 1);
  }
  // Simulasikan baris lama yang sudah aktif sebelum migrasi.
  sqlite.exec("DROP TRIGGER selling_scope_guard; UPDATE selling_prices SET is_active=1, approved_by='demo', approved_at=datetime('now') WHERE is_active=0");
  assert.equal(sqlite.prepare("SELECT count(*) AS n FROM public_active_selling_prices").get().n, 2);
  assert.equal(sqlite.prepare("SELECT count(*) AS n FROM public_active_selling_prices WHERE fleet_code LIKE 'cdd%'").get().n, 0);
});

test("template situs Cloudflare memerlukan HTTPS dan origin resmi tanpa mewarisi rahasia preview", async t => {
  const { default: site } = await import("../src/site.ts");
  const { db, env } = await setup(t);
  const options = { ...env, DB: db, CHAT_ALLOWED_ORIGINS: origin, ADMIN_ORIGIN: origin };
  assert.equal((await site.fetch(post({ message: "Halo" }), { ...options, CHAT_ALLOWED_ORIGINS: "" })).status, 404);
  assert.equal((await site.fetch(post({ message: "Halo" }), { ...options, CHAT_MODE: "openai" })).status, 503);
  const res = await site.fetch(post({ message: "Halo" }), options);
  assert.equal(res.status, 200);
  assert.match(res.headers.get("Set-Cookie"), /HttpOnly/);
  assert.equal((await res.json()).session.token, undefined);
  assert.equal((await site.fetch(request("/api/admin/session"), options)).status, 401);
  assert.equal((await site.fetch(request("/admin"), options)).status, 403);
  assert.equal((await site.fetch(request("/admin/login"), options)).status, 403);
  assert.equal((await site.fetch(new Request("https://fauzi-transindo-site.example.workers.dev/admin"), options)).status, 404);
  assert.equal((await site.fetch(new Request("https://fauzi-transindo-site.example.workers.dev/api/admin/session"), options)).status, 404);
});


test("gerbang pengujian melindungi halaman, aset dan API sebelum mengakses binding", async t => {
  const { env } = await setup(t);
  const assetsCalls = [];
  env.ASSETS = { async fetch(req) {
    assetsCalls.push(req);
    return new Response("aset uji");
  } };
  for (const path of ["/", "/chat", "/assets/test.js", "/admin/login", "/api/chat/config"]) {
    const response = await preview.fetch(new Request(origin + path), env);
    assert.equal(response.status, 401);
    assert.match(response.headers.get("WWW-Authenticate"), /^Basic/);
    assert.equal(response.headers.get("Cache-Control"), "no-store");
    assert.match(response.headers.get("X-Robots-Tag"), /noindex/);
  }
  assert.equal(assetsCalls.length, 0);
  assert.equal((await preview.fetch(request("/"), { ...env, PREVIEW_ACCESS_VERIFIER: undefined })).status, 503);
  const okRes = await preview.fetch(request("/"), env);
  assert.equal(okRes.status, 200);
  assert.equal(assetsCalls[0].headers.get("Authorization"), null);
  const gateCookieHeader = okRes.headers.get("Set-Cookie") ?? "";
  assert.match(gateCookieHeader, /^__Host-fauzi_preview=[a-f0-9]{64}; Path=\/; HttpOnly; Secure; SameSite=Strict;/);
  const gateCookie = gateCookieHeader.split(";")[0];

  // Cookie gerbang berlaku lintas path (/admin tanpa header Basic Auth) dan tetap mewajibkan login admin terpisah.
  const adminRedirect = await preview.fetch(new Request(origin + "/admin", { headers: { Cookie: gateCookie } }), env);
  assert.equal(adminRedirect.status, 303);
  assert.equal(adminRedirect.headers.get("Location"), "/admin/login");

  // Header Authorization salah tidak memicu ulang popup bila cookie gerbang sah.
  const withStaleAuth = await preview.fetch(new Request(origin + "/admin/login", {
    headers: { Cookie: gateCookie, Authorization: "Basic " + Buffer.from("admin@preview.test:wrong").toString("base64") },
  }), env);
  assert.equal(withStaleAuth.status, 200);

  // Cookie palsu atau rotasi PREVIEW_ACCESS_VERIFIER langsung ditolak 401.
  const forged = await preview.fetch(new Request(origin + "/admin", {
    headers: { Cookie: "__Host-fauzi_preview=" + "a".repeat(64) },
  }), env);
  assert.equal(forged.status, 401);
  const rotated = await preview.fetch(new Request(origin + "/admin", {
    headers: { Cookie: gateCookie },
  }), { ...env, PREVIEW_ACCESS_VERIFIER: "b".repeat(64) });
  assert.equal(rotated.status, 401);
});

test("preview menyuguhkan sambutan 7 poin, menyimpan Google Maps ke D1, dan memulihkan status konfirmasi sesi", async t => {
  const { env } = await setup(t);
  const cfg = await (await preview.fetch(request("/api/chat/config"), env)).json();
  for (const item of [/Jenis barang/, /Ukuran atau volume/, /Berat/, /Jumlah/, /Rencana pengiriman/, /Alamat muat/, /Alamat tujuan/]) {
    assert.match(cfg.greeting, item);
  }
  const s1 = await preview.fetch(post({ message: "Kirim furnitur kantor dari https://maps.app.goo.gl/asal123 ke https://maps.app.goo.gl/tujuan456" }), env);
  assert.equal(s1.status, 200);
  const cookie = s1.headers.get("Set-Cookie").split(";")[0];
  const d1 = await s1.json();
  assert.equal(d1.summary.isConfirmed, false);

  const restoredBefore = await (await preview.fetch(request("/api/chat/sessions/" + d1.session.id, { headers: { Cookie: cookie } }), env)).json();
  assert.equal(restoredBefore.summary.isConfirmed, false);

  const s2 = await preview.fetch(post({ sessionId: d1.session.id, message: "Sudah selesai, siapkan ringkasan" }, cookie), env);
  const d2 = await s2.json();
  assert.equal(d2.summary.isConfirmed, true);
  assert.match(d2.summary.text, /Ukuran\/Volume: Belum Dikonfirmasi/);
  assert.match(d2.summary.text, /maps\.app\.goo\.gl\/asal123/);
  assert.match(d2.summary.text, /maps\.app\.goo\.gl\/tujuan456/);

  const restoredAfter = await (await preview.fetch(request("/api/chat/sessions/" + d1.session.id, { headers: { Cookie: cookie } }), env)).json();
  assert.equal(restoredAfter.summary.isConfirmed, true);
  assert.equal(restoredAfter.summary.stage, "confirmed");
  assert.match(restoredAfter.summary.text, /Belum Dikonfirmasi/);
});

test("produksi mendukung autentikasi Cloudflare Access Free (JWT RS256) tanpa PBKDF2 dan menolak token tidak sah", async t => {
  const { default: site } = await import("../src/site.ts");
  const { db, env } = await setup(t);
  const { publicKey, privateKey } = await crypto.subtle.generateKey(
    { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
    true,
    ["sign", "verify"],
  );
  const pubJwk = { ...(await crypto.subtle.exportKey("jwk", publicKey)), kid: "cf-test-kid-1" };
  const b64u = (buf) => Buffer.from(buf).toString("base64url");
  const signJwt = async (payload, kid = "cf-test-kid-1") => {
    const h = b64u(JSON.stringify({ alg: "RS256", typ: "JWT", kid }));
    const p = b64u(JSON.stringify(payload));
    const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", privateKey, new TextEncoder().encode(`${h}.${p}`));
    return `${h}.${p}.${b64u(new Uint8Array(sig))}`;
  };

  const teamDomain = "https://fauzi-transindo.cloudflareaccess.com";
  const aud = "aud-fauzi-prod-admin-001";
  const now = Math.floor(Date.now() / 1000);
  const siteEnv = {
    ...env,
    DB: db,
    CHAT_ALLOWED_ORIGINS: origin,
    ADMIN_ORIGIN: origin,
    cfAccess: { teamDomain, aud, allowedEmails: ["owner@fauzitransindo.test"], jwksOverride: [pubJwk] },
  };

  // Tanpa JWT -> ditolak (401 API, 403 HTML)
  assert.equal((await site.fetch(new Request(origin + "/api/admin/session"), siteEnv)).status, 401);
  assert.equal((await site.fetch(new Request(origin + "/admin"), siteEnv)).status, 403);

  // Email bukan pemilik, aud salah, atau kedaluwarsa -> ditolak
  const wrongEmail = await signJwt({ iss: teamDomain, aud: [aud], email: "intruder@example.com", sub: "u2", exp: now + 300 });
  const wrongAud = await signJwt({ iss: teamDomain, aud: ["other-aud"], email: "owner@fauzitransindo.test", sub: "u1", exp: now + 300 });
  const expired = await signJwt({ iss: teamDomain, aud: [aud], email: "owner@fauzitransindo.test", sub: "u1", exp: now - 300 });
  for (const bad of [wrongEmail, wrongAud, expired, "not-a-jwt"]) {
    assert.equal(
      (await site.fetch(new Request(origin + "/api/admin/session", { headers: { "Cf-Access-Jwt-Assertion": bad } }), siteEnv)).status,
      401,
    );
  }

  // JWT Cloudflare Access sah -> dashboard & API terbuka (<2 ms CPU tanpa PBKDF2)
  const validJwt = await signJwt({ iss: teamDomain, aud: [aud], email: "owner@fauzitransindo.test", sub: "owner-1", exp: now + 300 });
  const okApi = await site.fetch(new Request(origin + "/api/admin/session", { headers: { "Cf-Access-Jwt-Assertion": validJwt } }), siteEnv);
  assert.equal(okApi.status, 200);
  assert.deepEqual(await okApi.json(), { admin: { email: "owner@fauzitransindo.test", role: "owner" } });

  const okDash = await site.fetch(new Request(origin + "/admin", { headers: { Cookie: `CF_Authorization=${validJwt}` } }), siteEnv);
  assert.equal(okDash.status, 200);
  assert.match(await okDash.text(), /Dashboard konsultasi/);

  // Logout mengarahkan ke endpoint logout Cloudflare Access
  const logout = await site.fetch(new Request(origin + "/admin/logout", {
    method: "POST",
    headers: { Origin: origin, "Cf-Access-Jwt-Assertion": validJwt },
  }), siteEnv);
  assert.equal(logout.status, 303);
  assert.equal(logout.headers.get("Location"), `${teamDomain}/cdn-cgi/access/logout`);
});

test("paket production-kb.sql memuat 20 materi KB publik resmi, 4 armada tervalidasi, 0 tarif aktif dan bebas data internal", async t => {
  const { readFileSync } = await import("node:fs");
  const { sqlite } = createLocalD1(false);
  t.after(() => sqlite.close());
  sqlite.exec(readFileSync(new URL("../seeds/production-kb.sql", import.meta.url), "utf8"));
  const kb = sqlite.prepare("SELECT slug, category, title, content FROM public_approved_knowledge_base").all();
  assert.equal(kb.length, 20);
  assert.equal(sqlite.prepare("SELECT count(*) AS n FROM public_active_selling_prices").get().n, 0);
  assert.equal(sqlite.prepare("SELECT api_daily_limit FROM chatbot_settings WHERE id = 1").get().api_daily_limit, 0);
  const cddBak = sqlite.prepare("SELECT cargo_body, height_cm, spec_status, is_active FROM fleet_types WHERE code = 'cdd_dobel_bak'").get();
  assert.deepEqual({ ...cddBak }, { cargo_body: "open_bed", height_cm: null, spec_status: "verified", is_active: 1 });
  const armadaEntry = kb.find((item) => item.slug === "armada-cdd-dobel-bak");
  assert.match(armadaEntry.content, /Dimensi lantai: 400 × 180 cm/);
  assert.doesNotMatch(JSON.stringify(kb), /harga beli|vendor|cost granmax|margin|price policy/i);
});
