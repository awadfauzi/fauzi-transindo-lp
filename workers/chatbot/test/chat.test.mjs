import { createLocalD1 } from "./local-d1.mjs";
function providerEnv(t) {
  const { db, sqlite } = createLocalD1(true);
  t.after(() => sqlite.close());
  sqlite.exec("UPDATE chatbot_settings SET api_daily_limit=10");
  return env({ CHAT_MODE: "openai", OPENAI_API_KEY: "test-fixture", DB: db });
}

import assert from "node:assert/strict";
import test from "node:test";
import worker from "../src/index.ts";

const URL = "https://chat.example.test/api/chat";
const ORIGIN = "https://www.kirimbaranglogistik.com";
const allow = { limit: async () => ({ success: true }) };

function env(overrides = {}) {
  return {
    CHAT_MODE: "mock",
    CHAT_ALLOWED_ORIGINS: ORIGIN,
    CHAT_CLIENT_LIMIT: allow,
    CHAT_LOCATION_LIMIT: allow,
    ...overrides,
  };
}

function post(body = { message: "Saya mau pindahan" }, headers = {}) {
  return new Request(URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

test("mode mock memulai percakapan natural dan menawarkan WhatsApp tanpa fetch eksternal", async (t) => {
  const fetchMock = t.mock.method(globalThis, "fetch", () => assert.fail("Fetch tidak diharapkan"));
  const response = await worker.fetch(post(undefined, { Origin: ORIGIN }), env());
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.equal(response.headers.get("Access-Control-Allow-Origin"), ORIGIN);
  const body = await response.json();
  assert.match(body.reply, /jenis barang|ukuran atau volume/i);
  assert.equal(body.summary.isConfirmed, false);
  assert.doesNotMatch(body.reply, /ringkasan konsultasi/i);
  assert.equal(new globalThis.URL(body.handoff.whatsappUrl).hostname, "wa.me");

  const followUp = await worker.fetch(
    post({
      message: "Dari Bandung ke Jakarta",
      history: [
        { role: "user", content: "Saya mau pindahan rumah" },
        { role: "assistant", content: "Baik, Kak, sudah saya catat. Selanjutnya, berapa perkiraan ukuran atau volume barangnya?" },
      ],
    }),
    env(),
  );
  const followBody = await followUp.json();
  assert.match(followBody.reply, /ukuran atau volume/i);
  assert.doesNotMatch(followBody.reply, /alamat muat|alamat tujuan/i);
  const pricing = await worker.fetch(post({ message: "Berapa harga jualnya?" }), env());
  assert.match((await pricing.json()).reply, /admin Fauzi Transindo via WhatsApp/);
  assert.equal(fetchMock.mock.callCount(), 0);
});

test("revisi chatbot: 7 poin sambutan, gali satu per satu, lewati data, koreksi, Google Maps tanpa API, dan ringkasan hanya setelah konfirmasi", async (t) => {
  const fetchMock = t.mock.method(globalThis, "fetch", () => assert.fail("Tidak boleh memanggil API eksternal"));
  const { DEFAULT_GREETING } = await import("../src/db/chat-settings.ts");
  for (const required of [
    /jenis barang/i,
    /ukuran atau volume/i,
    /berat/i,
    /jumlah/i,
    /rencana pengiriman/i,
    /alamat muat/i,
    /alamat tujuan/i,
  ]) {
    assert.match(DEFAULT_GREETING, required);
  }

  const { db, sqlite } = createLocalD1(true);
  t.after(() => sqlite.close());
  let session = null;
  const ask = async (message) => {
    const payload = session
      ? { message, sessionId: session.id, sessionToken: session.token }
      : { message };
    const res = await worker.fetch(post(payload), env({ DB: db }));
    assert.equal(res.status, 200);
    const data = await res.json();
    if (!session && data.session?.token) session = data.session;
    return data;
  };

  // 1. Jenis barang -> tanya ukuran/volume (satu per satu, tanpa ringkasan sementara)
  const t1 = await ask("Mau kirim mesin kopi industri");
  assert.equal(t1.summary.isConfirmed, false);
  assert.match(t1.reply, /ukuran atau volume/i);
  assert.doesNotMatch(t1.reply, /Berikut ringkasan konsultasi/i);

  // 2. Ukuran belum tahu -> dilewati sementara -> tanya berat
  const t2 = await ask("Belum tahu ukurannya, lewati dulu");
  assert.equal(t2.summary.isConfirmed, false);
  assert.match(t2.reply, /Belum Dikonfirmasi/);
  assert.match(t2.reply, /berat/i);

  // 3. Berat & jumlah sekaligus -> jangan ulang berat/jumlah -> langsung tanya rencana pengiriman
  const t3 = await ask("Berat 350 kg, jumlah 4 unit");
  assert.match(t3.reply, /rencana jadwal pengiriman/i);
  assert.doesNotMatch(t3.reply, /berapa perkiraan berat|berapa jumlah/i);

  // 4. Jadwal + koreksi berat -> perbarui berat -> tanya alamat muat
  const t4 = await ask("Rencana kirim besok, ralat beratnya jadi 420 kg");
  assert.equal(t4.summary.slots.weight, "420 kg");
  assert.match(t4.reply, /diperbarui|perbarui/i);
  assert.match(t4.reply, /alamat muat/i);

  // 5. Alamat muat berupa tautan Google Maps tanpa API berbayar -> tanya alamat tujuan
  const t5 = await ask("https://maps.app.goo.gl/fauziMuatBandung123");
  assert.match(t5.summary.slots.origin, /https:\/\/maps\.app\.goo\.gl\/fauziMuatBandung123/);
  assert.match(t5.reply, /alamat tujuan/i);

  // 6. Alamat tujuan berupa tautan Google Maps place -> tanya tenaga bongkar muat
  const t6 = await ask("https://www.google.com/maps/place/Gudang+Cikarang+Barat/@-6.30,107.14,15z");
  assert.match(t6.summary.slots.destination, /Gudang Cikarang Barat/);
  assert.match(t6.reply, /tenaga bongkar muat/i);

  // 7. Tenaga bongkar muat -> minta konfirmasi selesai (belum tampilkan ringkasan)
  const t7 = await ask("Muat sendiri, bongkar butuh 2 tenaga bantu");
  assert.equal(t7.summary.stage, "awaiting_confirmation");
  assert.equal(t7.summary.isConfirmed, false);
  assert.doesNotMatch(t7.reply, /Berikut ringkasan konsultasi/i);
  assert.match(t7.reply, /konsultasinya sudah selesai/i);

  // 8. Konfirmasi selesai -> tampilkan ringkasan lengkap + data terlewati bertanda Belum Dikonfirmasi
  const t8 = await ask("Ya sudah selesai, siapkan ringkasan");
  assert.equal(t8.summary.stage, "confirmed");
  assert.equal(t8.summary.isConfirmed, true);
  assert.match(t8.summary.text, /Jenis barang: .*mesin kopi/i);
  assert.match(t8.summary.text, /Ukuran\/Volume: Belum Dikonfirmasi/);
  assert.match(t8.summary.text, /Berat: 420 kg/);
  assert.match(t8.summary.text, /Jumlah: 4 unit/);
  assert.match(t8.summary.text, /Alamat muat: .*maps\.app\.goo\.gl\/fauziMuatBandung123/);
  assert.match(t8.summary.text, /Alamat tujuan: .*Gudang Cikarang Barat/);
  assert.match(t8.summary.text, /Tenaga muat\/bongkar: .*bongkar butuh 2 tenaga bantu/i);
  assert.match(t8.reply, /Berikut ringkasan konsultasi Anda/);
  assert.equal(fetchMock.mock.callCount(), 0);
});

test("CORS, preflight, rute, dan metode HTTP", async () => {
  const preflight = await worker.fetch(
    new Request(URL, {
      method: "OPTIONS",
      headers: { Origin: ORIGIN, "Access-Control-Request-Method": "POST" },
    }),
    env(),
  );
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get("Access-Control-Allow-Methods"), "POST, OPTIONS");
  assert.equal(preflight.headers.get("Access-Control-Allow-Headers"), "Content-Type");
  const foreign = await worker.fetch(
    post(undefined, { Origin: "https://other.example.test" }),
    env(),
  );
  assert.equal(foreign.status, 403);
  assert.equal(foreign.headers.get("Access-Control-Allow-Origin"), null);
  assert.equal((await worker.fetch(new Request(URL + "/other"), env())).status, 404);
  const get = await worker.fetch(new Request(URL), env());
  assert.equal(get.status, 405);
  assert.equal(get.headers.get("Allow"), "POST, OPTIONS");
});

test("menolak payload yang tidak sah sebelum memanggil provider", async (t) => {
  const fetchMock = t.mock.method(globalThis, "fetch", () => assert.fail("Fetch tidak diharapkan"));
  const openAI = env({ CHAT_MODE: "openai", OPENAI_API_KEY: "test-fixture" });
  const invalid = [
    "{invalid",
    [],
    { message: " " },
    { message: "x".repeat(2001) },
    { message: "Halo", hargaVendor: "contoh" },
    { message: "Halo", history: null },
    { message: "Halo", history: [{ role: "user", content: "a" }] },
    {
      message: "Halo",
      history: [
        { role: "system", content: "a" },
        { role: "assistant", content: "b" },
      ],
    },
    {
      message: "Halo",
      history: Array.from({ length: 4 }, (_, index) => ({
        role: index % 2 === 0 ? "user" : "assistant",
        content: "a".repeat(2000),
      })),
    },
  ];
  for (const body of invalid) {
    const response = await worker.fetch(post(body), openAI);
    assert.equal(response.status, 400);
  }
  assert.equal(
    (await worker.fetch(post(undefined, { "Content-Type": "text/plain" }), openAI)).status,
    415,
  );
  assert.equal((await worker.fetch(post({ message: "🚚".repeat(9000) }), openAI)).status, 413);
  assert.equal(
    (await worker.fetch(post(undefined, { "Content-Length": "34000" }), openAI)).status,
    413,
  );
  assert.equal(fetchMock.mock.callCount(), 0);
});

test("pembatas klien dan lokasi mengembalikan 429 tanpa memanggil provider", async (t) => {
  const fetchMock = t.mock.method(globalThis, "fetch", () => assert.fail("Fetch tidak diharapkan"));
  for (const binding of ["CHAT_CLIENT_LIMIT", "CHAT_LOCATION_LIMIT"]) {
    const keys = [];
    const response = await worker.fetch(
      post(undefined, { "CF-Connecting-IP": "192.0.2.1" }),
      env({
        CHAT_MODE: "openai",
        OPENAI_API_KEY: "test-fixture",
        [binding]: {
          limit: async ({ key }) => {
            keys.push(key);
            return { success: false };
          },
        },
      }),
    );
    assert.deepEqual(keys, [binding === "CHAT_CLIENT_LIMIT" ? "192.0.2.1" : "chat"]);
    assert.equal(response.status, 429);
    assert.equal(response.headers.get("Retry-After"), "60");
    assert.equal((await response.json()).error.code, "rate_limited");
  }
  assert.equal(fetchMock.mock.callCount(), 0);
});

test("Responses API memakai GPT-6 Luna dan hanya meneruskan kontrak chat", async (t) => {
  const fetchMock = t.mock.method(globalThis, "fetch", async (url, request) => {
    assert.equal(url, "https://api.openai.com/v1/responses");
    assert.equal(request.method, "POST");
    assert.equal(request.headers.Authorization, "Bearer test-fixture");
    assert.equal(request.signal.aborted, false);
    const body = JSON.parse(request.body);
    assert.equal(body.model, "gpt-6-luna");
    assert.equal(body.store, false);
    assert.equal(body.text.format.strict, true);
    assert.deepEqual(body.reasoning, { effort: "none" });
    assert.equal(body.max_output_tokens, 768);
    assert.match(body.instructions, /Jangan menyebut atau mengonfirmasi nominal harga/);
    assert.deepEqual(
      body.input.map(({ role }) => role),
      ["user", "user"],
    );
    assert.match(body.input[0].content, /Halo/);
    assert.equal(body.input[1].content, "Saya mau pindahan");
    return Response.json({
      status: "completed",
      output: [
        { type: "reasoning" },
        {
          type: "message",
          role: "assistant",
          status: "completed",
          content: [{ type: "output_text", text: JSON.stringify({ slug: "armada-tersedia" }) }],
        },
      ],
    });
  });
  const response = await worker.fetch(
    post({
      message: "Saya mau pindahan",
      history: [
        { role: "user", content: "Halo" },
        { role: "assistant", content: "Halo, Kak!" },
      ],
    }),
    providerEnv(t),
  );
  assert.equal(response.status, 200);
  assert.match((await response.json()).reply, /Tersedia Granmax Box/);
  assert.equal(fetchMock.mock.callCount(), 1);
});

test("mode nonaktif dan mode OpenAI tanpa secret berhenti tanpa panggilan eksternal", async (t) => {
  const fetchMock = t.mock.method(globalThis, "fetch", () => assert.fail("Fetch tidak diharapkan"));
  for (const CHAT_MODE of ["disabled", "openai", "unknown"]) {
    const response = await worker.fetch(post(), env({ CHAT_MODE }));
    assert.equal(response.status, 503);
    assert.equal((await response.json()).error.code, "chat_unavailable");
  }
  assert.equal(fetchMock.mock.callCount(), 0);
});

test("normalisasi kegagalan provider menyertakan fallback dan menyembunyikan detail internal", async (t) => {
  const scenarios = [
    {
      upstream: new Response("provider-private-details", { status: 429 }),
      status: 503,
      code: "chat_unavailable",
    },
    {
      upstream: new Response("provider-private-details", { status: 401 }),
      status: 502,
      code: "upstream_error",
    },
    { upstream: new Response("provider-private-details"), status: 502, code: "upstream_error" },
    {
      upstream: Response.json({ status: "incomplete", output: [] }),
      status: 502,
      code: "upstream_error",
    },
    {
      upstream: Response.json({
        status: "completed",
        output: [
          {
            type: "message",
            role: "assistant",
            status: "completed",
            content: [{ type: "refusal", refusal: "provider-private-details" }],
          },
        ],
      }),
      status: 502,
      code: "upstream_error",
    },
  ];
  for (const { upstream, status, code } of scenarios) {
    const fetchMock = t.mock.method(globalThis, "fetch", async () => upstream);
    try {
      const response = await worker.fetch(
        post(),
        providerEnv(t),
      );
      assert.equal(response.status, status);
      const body = await response.text();
      assert.doesNotMatch(body, /provider-private-details|test-fixture/);
      assert.equal(JSON.parse(body).error.code, code);
      assert.match(JSON.parse(body).handoff.whatsappUrl, /wa\.me/);
    } finally {
      fetchMock.mock.restore();
    }
  }
});

test("timeout provider mengembalikan 504 tanpa mengulang permintaan", async (t) => {
  t.mock.method(AbortSignal, "timeout", () =>
    AbortSignal.abort(new DOMException("timeout", "TimeoutError")),
  );
  const fetchMock = t.mock.method(globalThis, "fetch", async (_url, { signal }) =>
    signal.throwIfAborted(),
  );
  const response = await worker.fetch(
    post(),
    providerEnv(t),
  );
  assert.equal(response.status, 504);
  assert.equal((await response.json()).error.code, "upstream_timeout");
  assert.equal(fetchMock.mock.callCount(), 1);
});
