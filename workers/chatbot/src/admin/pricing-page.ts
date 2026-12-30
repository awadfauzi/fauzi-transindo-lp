import { escape, shell } from "./dashboard-page.ts";
import type { Fleet, Partner } from "./master-data.ts";
import {
  COST_CATEGORIES, COST_UNITS, SERVICES, jakartaToday, rupiah,
  type GranmaxCost, type PricingFilters, type VendorPrice, type compareVendorPrices,
} from "./pricing-data.ts";

export const VENDOR_PATH = "/admin/harga-mitra";
export const COST_PATH = "/admin/cost-granmax";
export const COMPARE_PATH = VENDOR_PATH + "/bandingkan";
export const WHATSAPP_PATH = "/admin/mitra/whatsapp";

type State = { filters: PricingFilters; form?: URLSearchParams; saved?: boolean; error?: string };
type Options = readonly (readonly [string, string])[];

function select(name: string, label: string, options: Options, value: string, empty = ""): string {
  return `<label class="field">${label}<select name="${name}"${empty ? "" : " required"}>
    ${empty ? `<option value="">${empty}</option>` : '<option value="" disabled' + (!value ? " selected" : "") + '>Pilih</option>'}
    ${options.map(([key, text]) => `<option value="${escape(key)}"${key === value ? " selected" : ""}>${escape(text)}</option>`).join("")}
  </select></label>`;
}

function field(name: string, label: string, value: string, attributes = ""): string {
  return `<label class="field">${label}<input name="${name}" value="${escape(value)}" ${attributes}></label>`;
}

function textarea(name: string, label: string, value: string, max: number): string {
  return `<label class="field">${label}<textarea name="${name}" rows="2" maxlength="${max}">${escape(value)}</textarea></label>`;
}

function requestUrl(path: string, filters: PricingFilters, page?: number): string {
  const { partner, fleet, service, origin, destination, from, to, asof } = filters;
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries({ partner: path === COMPARE_PATH ? "" : partner, fleet, service, origin, destination, from, to })) {
    if (value) query.set(key, value);
  }
  if (path === COMPARE_PATH) query.set("asof", asof);
  if (page && page > 1) query.set("page", String(page));
  return path + (query.size ? "?" + escape(query.toString()) : "");
}

function pagination(path: string, filters: PricingFilters, next: boolean): string {
  if (!next && filters.page === 1) return "";
  return `<nav class="pages" aria-label="Halaman riwayat">
    ${filters.page > 1 ? `<a href="${requestUrl(path, filters, filters.page - 1)}">Sebelumnya</a>` : ""}
    <span class="meta">Halaman ${filters.page}</span>
    ${next ? `<a href="${requestUrl(path, filters, filters.page + 1)}">Berikutnya</a>` : ""}
  </nav>`;
}

function feedback(state: State): string {
  if (state.error) return `<p class="feedback error" role="alert">${escape(state.error)}</p>`;
  return state.saved ? '<p class="feedback" role="status">Entri baru tersimpan di riwayat.</p>' : "";
}

function historyFilters(path: string, filters: PricingFilters, partners: Partner[], fleets: Fleet[]): string {
  const vendor = path !== COST_PATH;
  const comparing = path === COMPARE_PATH;
  return `<form class="pricing-filters" method="get" action="${path}">
    ${vendor && !comparing ? select("partner", "Mitra", partners.map(({ id, name }) => [id, name]), filters.partner, "Semua mitra") : ""}
    ${field("origin", "Asal", filters.origin, 'type="search" maxlength="120"')}
    ${field("destination", "Tujuan", filters.destination, 'type="search" maxlength="120"')}
    ${vendor ? select("fleet", "Armada", fleets.map(({ code, name }) => [code, name]), filters.fleet, "Semua armada") : ""}
    ${select("service", "Kategori layanan", Object.entries(SERVICES), filters.service, "Semua kategori")}
    ${field("from", vendor ? "Penawaran sejak" : "Cost sejak", filters.from, 'type="date"')}
    ${field("to", vendor ? "Penawaran sampai" : "Cost sampai", filters.to, 'type="date"')}
    ${comparing ? field("asof", "Cek masa berlaku pada", filters.asof, 'type="date" required') : ""}
    <div class="master-actions"><button>${comparing ? "Bandingkan" : "Cari"}</button><a href="${path}">Reset</a></div>
  </form>`;
}

function validity(start: string, end: string | null): string {
  return escape(start) + (end ? " s.d. " + escape(end) : " · tanpa tanggal akhir");
}

function value(state: State, name: string, fallback: string | number | null | undefined = ""): string {
  return state.form?.get(name) ?? String(fallback ?? "");
}

function vendorEditor(state: State, partners: Partner[], fleets: Fleet[], prior: VendorPrice | null): string {
  return `<section class="panel master-editor" id="editor"><h2>${prior ? "Revisi harga mitra" : "Tambah harga mitra"}</h2>
    <form action="${VENDOR_PATH}" method="post" class="master-form">
      ${prior ? `<input type="hidden" name="previous" value="${escape(prior.id)}">
        <p class="meta">${escape(prior.partner_name)} · ${escape(prior.fleet_name)} · ${SERVICES[prior.service_category]}</p>
        <p>${escape(prior.origin_area)} → ${escape(prior.destination_area)}</p>` :
      `${select("partner", "Mitra", partners.map(({ id, name }) => [id, name]), value(state, "partner"))}
        <div class="master-fields">${field("origin", "Asal", value(state, "origin"), 'required maxlength="120"')}
          ${field("destination", "Tujuan", value(state, "destination"), 'required maxlength="120"')}</div>
        ${select("fleet", "Armada", fleets.filter((fleet) => fleet.cost_source === "partner").map(({ code, name }) => [code, name]), value(state, "fleet"))}
        ${select("service", "Kategori layanan", Object.entries(SERVICES), value(state, "service"))}`}
      ${field("amount", "Harga (Rp)", value(state, "amount", prior?.buy_price_idr), 'type="number" min="1" max="999999999999" required')}
      ${field("quoted", "Tanggal penawaran", value(state, "quoted", jakartaToday()), 'type="date" required')}
      <div class="master-fields">
        ${field("effective_from", "Berlaku mulai", value(state, "effective_from", prior?.effective_from), 'type="date"')}
        ${field("effective_to", "Berlaku hingga", value(state, "effective_to", prior?.effective_to), 'type="date"')}
      </div>
      ${field("includes", "Cakupan harga", value(state, "includes", prior?.price_includes), 'maxlength="400" placeholder="Contoh: satu perjalanan, sopir, BBM"')}
      ${textarea("terms", "Syarat dan ketentuan", value(state, "terms", prior?.terms_and_conditions), 1000)}
      ${textarea("note", "Catatan internal", value(state, "note", prior?.source_note), 1500)}
      <div class="master-actions"><button>Simpan harga</button>${prior ? `<a href="${VENDOR_PATH}">Batal</a>` : ""}</div>
    </form></section>`;
}

export function renderVendorPrices(nonce: string, state: State, partners: Partner[], fleets: Fleet[],
  history: { rows: VendorPrice[]; hasNext: boolean }, prior: VendorPrice | null): string {
  return shell(nonce, "Harga Mitra", "vendor-prices", `
    <header class="head"><h1>Harga Mitra</h1><div class="master-actions">
      <a href="${requestUrl(COMPARE_PATH, state.filters)}">Bandingkan vendor</a><a href="#editor">Input harga</a></div></header>
    ${feedback(state)}
    <div class="master-layout${prior ? " editing" : ""}">
      <section class="panel"><h2>Riwayat penawaran</h2>${historyFilters(VENDOR_PATH, state.filters, partners, fleets)}
      ${history.rows.length ? `<ul class="master-list">${history.rows.map((row) => `<li class="master-card">
        <header><h3>${escape(row.partner_name)}</h3><strong>${rupiah.format(row.buy_price_idr)}</strong></header>
        <p>${escape(row.origin_area)} → ${escape(row.destination_area)}</p>
        <p class="meta">${escape(row.fleet_name)} · ${SERVICES[row.service_category]} · Penawaran ${escape(row.quoted_on)}</p>
        <p class="meta">Berlaku ${validity(row.effective_from, row.effective_to)}</p>
        <dl><div><dt>Cakupan harga</dt><dd>${escape(row.price_includes) || "—"}</dd></div>
          <div><dt>S&K</dt><dd class="master-notes">${escape(row.terms_and_conditions) || "—"}</dd></div>
          ${row.source_note ? `<div><dt>Catatan internal</dt><dd class="master-notes">${escape(row.source_note)}</dd></div>` : ""}</dl>
        <div class="master-actions history-actions">${row.has_revision ? '<span class="pill">Versi sebelumnya</span>' :
          `<a href="${VENDOR_PATH}?revise=${encodeURIComponent(row.id)}#editor">Revisi harga</a>`}
          ${row.previous_price_id ? '<span class="meta">Catatan revisi</span>' : ""}</div>
      </li>`).join("")}</ul>` : '<p class="empty">Tidak ada penawaran yang cocok.</p>'}
      ${pagination(VENDOR_PATH, state.filters, history.hasNext)}</section>
      ${vendorEditor(state, partners, fleets, prior)}
    </div>`);
}

export function renderComparison(nonce: string, filters: PricingFilters, fleets: Fleet[],
  result: Awaited<ReturnType<typeof compareVendorPrices>>): string {
  return shell(nonce, "Perbandingan Vendor", "vendor-prices", `
    <header class="head"><a href="${requestUrl(VENDOR_PATH, filters)}">← Riwayat harga mitra</a><h1>Perbandingan Vendor</h1>
    <p class="subtitle">Rute, armada, kategori, cakupan harga, dan S&K harus sama. Penawaran harus berlaku pada tanggal yang dipilih.</p></header>
    <section class="panel"><h2>Pilih kondisi layanan</h2>${historyFilters(COMPARE_PATH, filters, [], fleets)}</section>
    ${result.groups.length ? `<div class="comparison-groups">${result.groups.map((group) => {
      const first = group[0];
      return `<section class="panel"><h2>${escape(first.origin_area)} → ${escape(first.destination_area)}</h2>
        <p class="meta">${escape(first.fleet_name)} · ${SERVICES[first.service_category]}</p>
        <dl class="comparison-terms"><div><dt>Cakupan harga</dt><dd>${escape(first.price_includes)}</dd></div>
          <div><dt>S&K</dt><dd class="master-notes">${escape(first.terms_and_conditions)}</dd></div></dl>
        <ul class="master-list">${group.map((row) => `<li class="master-card"><header>
          <h3>${escape(row.partner_name)}</h3><strong>${rupiah.format(row.buy_price_idr)}</strong></header>
          <p class="meta">Penawaran ${escape(row.quoted_on)} · Berlaku ${validity(row.effective_from, row.effective_to)}</p></li>`).join("")}</ul></section>`;
    }).join("")}</div>` : '<p class="empty">Belum ada minimal dua vendor dengan penawaran yang sebanding untuk filter ini.</p>'}
    ${result.truncated ? '<p class="meta">Menampilkan 12 kelompok. Persempit filter untuk kelompok lainnya.</p>' : ""}`);
}

export function renderGranmaxCosts(nonce: string, state: State,
  history: { rows: GranmaxCost[]; hasNext: boolean }, prior: GranmaxCost | null): string {
  return shell(nonce, "Cost Granmax", "granmax-costs", `
    <header class="head"><h1>Cost Granmax</h1><p class="subtitle">Riwayat biaya operasional khusus Granmax Box</p><a href="#editor">Input cost</a></header>
    ${feedback(state)}
    <div class="master-layout${prior ? " editing" : ""}">
      <section class="panel"><h2>Riwayat cost</h2>${historyFilters(COST_PATH, state.filters, [], [])}
      ${history.rows.length ? `<ul class="master-list">${history.rows.map((row) => `<li class="master-card">
        <header><h3>${escape(row.item_name)}</h3><strong>${rupiah.format(row.amount_idr)}</strong></header>
        <p>${escape(row.origin_region) || "—"} → ${escape(row.destination_region) || "—"}</p>
        <p class="meta">${row.service_category ? SERVICES[row.service_category] : "Kategori layanan belum diisi"} ·
          ${COST_CATEGORIES[row.cost_category]} · ${COST_UNITS[row.cost_unit]} · ${escape(row.effective_from)}</p>
        <dl><div><dt>Ketentuan</dt><dd class="master-notes">${escape(row.terms_and_conditions) || "—"}</dd></div>
          <div><dt>Catatan</dt><dd class="master-notes">${escape(row.notes) || "—"}</dd></div></dl>
        <div class="master-actions history-actions">${row.has_revision ? '<span class="pill">Versi sebelumnya</span>' :
          `<a href="${COST_PATH}?revise=${encodeURIComponent(row.id)}#editor">Revisi cost</a>`}
          ${row.previous_cost_id ? '<span class="meta">Catatan revisi</span>' : ""}</div>
      </li>`).join("")}</ul>` : '<p class="empty">Belum ada catatan cost yang cocok.</p>'}
      ${pagination(COST_PATH, state.filters, history.hasNext)}</section>
      <section class="panel master-editor" id="editor"><h2>${prior ? "Revisi cost Granmax" : "Tambah cost Granmax"}</h2>
        <form action="${COST_PATH}" method="post" class="master-form">
          ${prior ? `<input type="hidden" name="previous" value="${escape(prior.id)}">
            <p>${escape(prior.item_name)} · ${COST_CATEGORIES[prior.cost_category]} · ${COST_UNITS[prior.cost_unit]}</p>` :
            `${field("item", "Komponen biaya", value(state, "item"), 'required maxlength="120"')}
              <div class="master-fields">${select("category", "Kategori biaya", Object.entries(COST_CATEGORIES), value(state, "category"))}
                ${select("unit", "Satuan biaya", Object.entries(COST_UNITS), value(state, "unit", "per_trip"))}</div>`}
          ${prior?.service_category ? `<p class="meta">${SERVICES[prior.service_category]}</p>` :
            select("service", "Kategori layanan", Object.entries(SERVICES), value(state, "service"))}
          <div class="master-fields">
            ${prior?.origin_region ? `<p class="meta">Asal · ${escape(prior.origin_region)}</p>` :
              field("origin", "Asal", value(state, "origin"), 'required maxlength="120"')}
            ${prior?.destination_region ? `<p class="meta">Tujuan · ${escape(prior.destination_region)}</p>` :
              field("destination", "Tujuan", value(state, "destination"), 'required maxlength="120"')}
          </div>
          ${field("amount", "Nominal cost (Rp)", value(state, "amount", prior?.amount_idr), 'type="number" min="1" max="999999999999" required')}
          ${field("date", "Tanggal cost", value(state, "date", jakartaToday()), 'type="date" required')}
          ${textarea("terms", "Ketentuan", value(state, "terms", prior?.terms_and_conditions), 1000)}
          ${textarea("note", "Catatan", value(state, "note", prior?.notes), 1500)}
          <div class="master-actions"><button>Simpan cost</button>${prior ? `<a href="${COST_PATH}">Batal</a>` : ""}</div>
        </form></section>
    </div>`);
}

export function renderWhatsAppCopy(nonce: string, partnerName: string, phone: string, message: string): string {
  return shell(nonce, "Pesan WhatsApp Mitra", "partners", `
    <header class="head"><a href="/admin/mitra">← Master Mitra</a><h1>Pesan WhatsApp Mitra</h1></header>
    <section class="panel"><h2>${escape(partnerName)}</h2>
      <p class="subtitle">Daftar ini terlalu panjang untuk dimuat dalam tautan. Salin pesan lengkap lalu tempel di WhatsApp.</p>
      <label class="field history-actions">Pesan lengkap<textarea id="draft" readonly rows="14">${escape(message)}</textarea></label>
      <div class="master-actions history-actions"><button type="button" id="copy">Salin pesan lengkap</button>
        <a class="button secondary" href="https://wa.me/${phone}" target="_blank" rel="noopener noreferrer">Buka WhatsApp</a></div>
      <p role="status" id="copy-status" class="meta"></p>
    </section>
    <script nonce="${nonce}">
      const draft = document.getElementById("draft");
      const status = document.getElementById("copy-status");
      document.getElementById("copy").addEventListener("click", async () => {
        try {
          await navigator.clipboard.writeText(draft.value);
          status.textContent = "Pesan lengkap disalin.";
        } catch {
          draft.focus();
          draft.select();
          status.textContent = "Teks dipilih. Gunakan perintah Salin pada perangkat Anda.";
        }
      });
    </script>`);
}
