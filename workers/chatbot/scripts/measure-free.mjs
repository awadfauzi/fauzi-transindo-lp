// Local CPU proxy only. Includes SQLite and Node overhead, not Cloudflare edge billing.
import assert from "node:assert/strict";
import worker from "../src/index.ts";
import preview from "../src/preview.ts";
import { fixture, origin, post, request } from "../test/preview-fixture.mjs";

const { db, sqlite, env, login } = await fixture();
let statements = 0;
const prepare = db.prepare;
db.prepare = sql => { statements++; return prepare(sql); };
const run = req => preview.fetch(req, env);
const cookie = r => r.headers.get("Set-Cookie").split(";")[0];

async function measure(name, operation, status, n = 50) {
  const samples = [];
  let maxQueries = 0;
  for (let i = -3; i < n; i++) {
    statements = 0;
    const start = process.cpuUsage();
    const response = await operation();
    assert.equal(response.status, status, name);
    await response.arrayBuffer();
    const { user, system } = process.cpuUsage(start);
    if (i >= 0) samples.push((user + system) / 1000);
    maxQueries = Math.max(maxQueries, statements);
  }
  samples.sort((a,b) => a - b);
  const at = q => samples[Math.ceil(q * n) - 1].toFixed(2);
  console.log(name, { n, p50: at(.5), p95: at(.95), max: at(1), maxQueries, over10ms: samples.filter(x => x > 10).length });
}
await measure("PBKDF2", () => worker.fetch(login(), { ...env, DB: db, ADMIN_ORIGIN: origin }), 303, 15);
await measure("Preview login", () => run(login()), 303);
const admin = cookie(await run(login()));
const message = "Saya kirim 24 dus pakaian sintetis, berat 410 kg, dari Bandung ke Jakarta besok.";
await measure("Chat", () => run(post({ message })), 200);
await measure("Chat config", () => run(request("/api/chat/config")), 200);
await measure("Dashboard", () => run(request("/admin", { headers: { Cookie: admin } })), 200);
const first = await run(post({ message }));
const session = (await first.json()).session;
const token = cookie(first);
await measure("Chat follow-up", () => run(post({ sessionId: session.id, message: "Perlu Granmax Box. Tenaga muat dan bongkar tersedia." }, token)), 200);
await measure("History 108 messages", () => run(request("/api/chat/sessions/" + session.id, { headers: { Cookie: token } })), 200);
await measure("Admin detail 108 messages", () => run(request("/admin/conversations/" + session.id, { headers: { Cookie: admin } })), 200);
sqlite.close();
