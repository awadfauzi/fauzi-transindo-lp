import { escape, shell } from "./dashboard-page.ts";
import type { Fleet } from "./master-data.ts";
import { COST_UNITS, jakartaToday, rupiah, SERVICES } from "./pricing-data.ts";
import {
  BILLING_LABELS, SELLING_PATH, sellingStatus,
  type getSellingReferences, type SellingHistory, type SellingPrice, type SellingScope,
} from "./selling-data.ts";

type Options = [string, string][];
type State = { draft?: URLSearchParams; saved?: boolean; error?: string };

function select(name: string, label: string, options: Options, current: string): string {
  return `<label class="field">${label}<select name="${name}" required>
    <option value="" disabled${current ? "" : " selected"}>Pilih</option>
    ${options.map(([key, value]) => `<option value="${escape(key)}"${key === current ? " selected" : ""}>${escape(value)}</option>`).join("")}
    </select></label>`;
}

function field(name: string, label: string, current: string, attributes: string): string {
  return `<label class="field">${label}<input name="${name}" value="${escape(current)}" ${attributes}></label>`;
}

function textarea(name: string, label: string, current: string): string {
  return `<label class="field">${label}<textarea name="${name}" maxlength="800" rows="2">${escape(current)}</textarea></label>`;
}

function rate(period: SellingPrice): string {
  return `${escape(period.origin_region)} → ${escape(period.destination_region)}`;
}

function priceDetails(price: SellingPrice): string {
  return `${escape(price.fleet_name)} · ${SERVICES[price.service_category]} · ${BILLING_LABELS[price.billing_mode]}`;
}

function dates(price: SellingPrice): string {
  return `${escape(price.effective_from)}${price.effective_to ? " s.d. " + escape(price.effective_to) : " · Tanpa tanggal akhir"}`;
}

function revisionInputs(price: SellingPrice): string {
  return `<input type="hidden" name="id" value="${escape(price.id)}"><input type="hidden" name="version" value="${price.version}">`;
}

function renderReferences(scope: SellingScope, fleetOptions: Options, reference: Awaited<ReturnType<typeof getSellingReferences>>): string {
  return `<section class="panel"><h2>Referensi biaya privat</h2>
    <form action="${SELLING_PATH}#editor" method="get" class="pricing-filters">
      ${field("origin", "Asal referensi", scope.origin, 'required maxlength="120"')}
      ${field("destination", "Tujuan referensi", scope.destination, 'required maxlength="120"')}
      ${select("fleet", "Armada referensi", fleetOptions, scope.fleet)}
      ${select("service", "Kategori referensi", Object.entries(SERVICES), scope.service)}
      <button>Lihat referensi</button>
    </form>
    ${!reference ? '<p class="meta">Pilih rute, armada, dan kategori untuk melihat referensi.</p>' :
      `<h3>${reference.kind === "cost" ? "Cost Granmax" : "Riwayat harga mitra"}</h3>
       ${reference.rows.length ? `<ul class="master-list">${reference.rows.map((row) => `<li class="master-card">
        <header><strong>${escape(row.label)}</strong><strong>${rupiah.format(row.amount)}</strong></header>
        <p class="meta">${escape(row.date)}${row.unit && Object.hasOwn(COST_UNITS, row.unit) ? " · " + COST_UNITS[row.unit as keyof typeof COST_UNITS] : ""}</p>
        ${row.includes ? `<p class="meta">Cakupan: ${escape(row.includes)}</p>` : ""}
        ${row.terms ? `<p class="meta master-notes">${escape(row.terms)}</p>` : ""}</li>`).join("")}</ul>` :
        '<p class="empty">Belum ada referensi dengan rute dan kategori yang sama.</p>'}`}
  </section>`;
}

export function renderSellingPage(
  nonce: string, fleets: Fleet[], scope: SellingScope,
  list: { rows: SellingPrice[]; hasNext: boolean }, page: number,
  selected: SellingPrice | null, history: SellingHistory,
  reference: Awaited<ReturnType<typeof getSellingReferences>>, state: State,
): string {
  const { draft } = state;
  const value = (key: string, fallback: string | number | null | undefined = "") =>
    draft?.get(key) ?? String(fallback ?? "");
  const fleetOptions: Options = fleets.filter((fleet) => fleet.is_active === 1).map(({ code, name }) => [code, name]);
  const selectedStatus = selected ? sellingStatus(selected) : "";
  const actions = selected ? `<section class="panel"><h2>Persetujuan tarif</h2>
    <p class="meta">${escape(selectedStatus)} · Versi ${selected.version} · ${dates(selected)}</p>
    ${selected.approved_by ? `<p class="meta">Disetujui oleh ${escape(selected.approved_by)} pada ${escape(selected.approved_at)}</p>` : ""}
    ${selectedStatus === "Kedaluwarsa" && !selected.is_active ? '<p class="empty">Revisi tanggal berlaku untuk meminta persetujuan baru.</p>' : `
      <form class="master-form history-actions" action="${SELLING_PATH}" method="post">${revisionInputs(selected)}
        <input type="hidden" name="action" value="${selected.is_active ? "deactivate" : "approve"}">
        ${field("reason", "Alasan perubahan status", "", 'required maxlength="400"')}
        ${selected.is_active ? "" : `<label class="approval-confirm"><input type="checkbox" name="confirm" value="yes" required>
          Saya menyetujui harga, S&K, wilayah, dan masa berlaku untuk ditampilkan kepada konsumen.</label>`}
        <button>${selected.is_active ? "Nonaktifkan tarif" : "Setujui dan aktifkan"}</button>
      </form>`}
  </section>` : "";

  return shell(nonce, "Harga Jual & S&K", "selling-prices", `
    <header class="head"><h1>Harga Jual & S&K</h1><p class="subtitle">Tarif manual per rute, armada, dan jenis layanan</p>
      <div class="master-actions"><a href="${selected ? SELLING_PATH : "#editor"}">Tambah draft</a></div>
    </header>
    ${state.error ? `<p class="feedback error" role="alert">${escape(state.error)}</p>` :
      state.saved ? '<p class="feedback" role="status">Perubahan tersimpan.</p>' : ""}
    <div class="master-layout${selected ? " editing" : ""}">
      <div class="details">
        <section class="panel"><h2>Daftar tarif</h2>
          ${list.rows.length ? `<ul class="master-list">${list.rows.map((price) => `<li class="master-card">
            <header><h3><a href="${SELLING_PATH}?id=${encodeURIComponent(price.id)}#editor">${rate(price)}</a></h3>
              <strong>${rupiah.format(price.price_idr)}</strong></header>
            <p class="meta">${priceDetails(price)}</p><p class="meta">${dates(price)}</p>
            ${price.coverage_area ? `<p class="meta">Cakupan: ${escape(price.coverage_area)}</p>` : ""}
            <div class="status-line history-actions"><span class="pill${sellingStatus(price) === "Aktif" ? " ready" : ""}">${escape(sellingStatus(price))}</span>
              <span class="meta">Versi ${price.version}</span></div>
          </li>`).join("")}</ul>` : '<p class="empty">Belum ada harga jual.</p>'}
          ${page > 1 || list.hasNext ? `<nav class="pages" aria-label="Halaman harga jual">
            ${page > 1 ? `<a href="${SELLING_PATH}?page=${page - 1}">Sebelumnya</a>` : ""}
            <span class="meta">Halaman ${page}</span>
            ${list.hasNext ? `<a href="${SELLING_PATH}?page=${page + 1}">Berikutnya</a>` : ""}</nav>` : ""}
        </section>
        ${renderReferences(scope, fleetOptions, reference)}
        ${selected ? `<section class="panel"><h2>Riwayat versi</h2>
          ${history.length ? `<ol class="master-list">${[...history].reverse().map((row) => `<li class="master-card">
            <header><strong>Versi ${escape(String(row.version))} · ${escape(({
              created: "Draft dibuat", updated: "Direvisi", activated: "Disetujui", deactivated: "Dinonaktifkan", expired: "Kedaluwarsa",
            })[String(row.action)] ?? String(row.action))}</strong>
            <strong>${rupiah.format(Number(row.new_price_idr))}</strong></header>
            <p class="meta">${escape(String(row.changed_at))} · ${escape(String(row.changed_by))}</p>
            <p class="meta">${escape(String(row.new_effective_from))}${row.new_effective_to ? " s.d. " + escape(String(row.new_effective_to)) : ""}</p>
            <p>${escape(String(row.change_reason))}</p>
            <details><summary>S&amp;K versi ini</summary><p class="master-notes">${escape(String(row.new_terms ?? "")) || "Belum diisi"}</p></details>
          </li>`).join("")}</ol>` : '<p class="empty">Belum ada riwayat untuk tarif ini.</p>'}
        </section>` : ""}
      </div>
      <div class="details master-editor" id="editor">
        <section class="panel"><h2>${selected ? "Revisi harga jual" : "Input harga jual"}</h2>
          <form class="master-form" action="${SELLING_PATH}" method="post">
            <input type="hidden" name="action" value="save">
            ${selected ? `${revisionInputs(selected)}<p>${rate(selected)}</p><p class="meta">${priceDetails(selected)}</p>
              ${selected.coverage_area ? `<p class="meta">Cakupan: ${escape(selected.coverage_area)}</p>` : ""}
              <p class="meta">Revisi menyimpan versi lama dan mengembalikan tarif ke draft untuk disetujui ulang.</p>` :
            `<div class="master-fields">
              ${field("origin", "Asal", value("origin", scope.origin), 'required maxlength="120"')}
              ${field("destination", "Tujuan", value("destination", scope.destination), 'required maxlength="120"')}
            </div>
            ${field("coverage", "Cakupan wilayah (opsional)", value("coverage"), 'maxlength="120" placeholder="Contoh: pusat kota"')}
            ${select("fleet", "Armada", fleetOptions, value("fleet", scope.fleet))}
            ${select("service", "Kategori layanan", Object.entries(SERVICES), value("service", scope.service))}
            ${select("billing", "Jenis tarif", Object.entries(BILLING_LABELS), value("billing", "drop"))}`}
            ${field("amount", "Harga jual (Rp)", value("amount", selected?.price_idr), 'type="number" min="1" max="999999999999" required')}
            <div class="master-fields">
              ${field("from", "Berlaku mulai", value("from", selected?.effective_from ?? jakartaToday()), 'type="date" required')}
              ${field("to", "Berlaku hingga", value("to", selected?.effective_to), 'type="date"')}
            </div>
            <p class="meta">Ketiga bagian S&K akan tampil ke konsumen setelah tarif disetujui.</p>
            ${textarea("included", "Termasuk", value("included", selected?.terms_included))}
            ${textarea("excluded", "Tidak termasuk", value("excluded", selected?.terms_excluded))}
            ${textarea("conditions", "Ketentuan layanan", value("conditions", selected?.terms_conditions))}
            ${selected && !selected.terms_included && selected.terms_and_conditions ? `<details><summary>S&K lama</summary>
              <p class="master-notes">${escape(selected.terms_and_conditions)}</p></details>` : ""}
            ${field("reason", "Alasan penyimpanan", value("reason"), 'required maxlength="400"')}
            <button>${selected ? "Simpan revisi" : "Simpan draft"}</button>
          </form></section>
        ${actions}
      </div>
    </div>`);
}
