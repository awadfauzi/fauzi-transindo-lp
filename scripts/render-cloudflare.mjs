import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, readdir, unlink, writeFile } from "node:fs/promises";
const target = process.argv[2];
assert.ok(target === "preview" || target === "site");
const preview = target === "preview";
const { default: server } = await import(`../dist/${target}/server/server.js`);

// Only the freshly built static client directory is exposed by Workers Assets.
const root = new URL(`../dist/${target}/client/`, import.meta.url);
const hashes = new Set();
for (const [route, file, status] of [["/", "index.html", 200], ["/chat", "chat.html", 200], ["/404", "404.html", 404]]) {
  const response = await server.fetch(new Request("https://preview.invalid" + route, { headers: { accept: "text/html" } }));
  // HTML parsing replaces NUL in TanStack match IDs before CSP checks inline scripts.
  const html = (await response.text()).replaceAll("\0", "\uFFFD").replace(/\r\n?/g, "\n");
  assert.equal(response.status, status);
  if (!preview) {
    assert.match(html, /GTM-T6P85DFJ/);
    assert.doesNotMatch(html, /noindex|preview\.invalid/);
    if (status === 200) {
      assert.ok(html.includes('rel="canonical" href="https://www.kirimbaranglogistik.com' + route + '"'));
      assert.ok(html.includes('property="og:image" content="https://www.kirimbaranglogistik.com/og-image.jpg"'));
      assert.ok(html.includes('name="twitter:image" content="https://www.kirimbaranglogistik.com/og-image.jpg"'));
    }
    if (route === "/") assert.match(html, /application\/ld\+json/);
    await writeFile(new URL(file, root), html);
    continue;
  }
  assert.match(html, /name="robots" content="noindex, nofollow"/);
  assert.doesNotMatch(html, /rel="canonical"|preview\.invalid/);
  for (const [, script] of html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/gi)) {
    if (script) hashes.add("'sha256-" + createHash("sha256").update(script).digest("base64") + "'");
  }
  await writeFile(new URL(file, root), html);
}
if (!preview) {
  for (const file of ["robots.txt", "sitemap.xml"]) {
    assert.deepEqual(await readFile(new URL(file, root)), await readFile(new URL("../public/" + file, import.meta.url)));
  }
  const robotsTxt = await readFile(new URL("robots.txt", root), "utf8");
  assert.match(robotsTxt, /^Disallow:\s*\/admin$/m);
  assert.match(robotsTxt, /^Disallow:\s*\/api\/$/m);
  const siteHeaders = `/*
  Strict-Transport-Security: max-age=31536000; includeSubDomains
  X-Content-Type-Options: nosniff
  X-Frame-Options: DENY
  Referrer-Policy: strict-origin-when-cross-origin
  Permissions-Policy: camera=(), microphone=(), geolocation=()
  Content-Security-Policy: default-src 'self'; script-src 'self' 'unsafe-inline' https://www.googletagmanager.com https://www.google-analytics.com https://googleads.g.doubleclick.net https://www.googleadservices.com https://pagead2.googlesyndication.com https://static.cloudflareinsights.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data: https://www.googletagmanager.com https://www.google-analytics.com https://www.google.com https://www.google.co.id https://googleads.g.doubleclick.net https://ad.doubleclick.net https://www.googleadservices.com https://pagead2.googlesyndication.com https://stats.g.doubleclick.net; connect-src 'self' https://www.googletagmanager.com https://www.google-analytics.com https://region1.google-analytics.com https://analytics.google.com https://stats.g.doubleclick.net https://googleads.g.doubleclick.net https://ad.doubleclick.net https://www.googleadservices.com https://www.google.com https://pagead2.googlesyndication.com https://cloudflareinsights.com; frame-src https://www.googletagmanager.com https://td.doubleclick.net https://bid.g.doubleclick.net; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; object-src 'none'
`;
  assert.ok(siteHeaders.length < 2000, "Production _headers exceeds Cloudflare 2000-byte line/file budget");
  await writeFile(new URL("_headers", root), siteHeaders);
  console.log("Build situs Cloudflare lokal. Canonical, og:image lokal, data terstruktur, GTM, Google Ads CSP, _headers, robots dan sitemap terjaga.");
  process.exit(0);
}
await unlink(new URL("sitemap.xml", root));
await writeFile(new URL("robots.txt", root), "User-agent: *\nDisallow: /\n");
const headers = `/*
  X-Robots-Tag: noindex, nofollow
  Referrer-Policy: no-referrer
  X-Content-Type-Options: nosniff
  X-Frame-Options: DENY
  Content-Security-Policy: default-src 'self'; script-src 'self' ${[...hashes].join(" ")}; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; object-src 'none'; form-action 'self'
`;
assert.ok(headers.length < 2000);
await writeFile(new URL("_headers", root), headers);
for (const file of await readdir(root, { recursive: true })) {
  assert.doesNotMatch(file, /(?:\.map|\.sql|\.sqlite|\.env|\.vars)$/);
  if (/\.(?:js|html)$/.test(file)) {
    assert.doesNotMatch(await readFile(new URL(file, root), "utf8"),
      /GTM-T6P85DFJ|googletagmanager\.com|googleadservices\.com|doubleclick\.net|google-analytics\.com|gtag\(|api\.openai\.com/);
  }
}
console.log("Preview static, noindex, CSP, tanpa tag produksi.");
