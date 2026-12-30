import { escape, shell } from "./dashboard-page.ts";
import {
  CARGO_BODY_LABELS,
  normalizeWhatsApp,
  PARTNER_STATUS_LABELS,
  readCoverage,
  type Fleet,
  type Partner,
} from "./master-data.ts";

type FormState = {
  posted?: URLSearchParams;
  message?: string;
  saved?: boolean;
};

function status(value: boolean): string {
  return value ? '<span class="pill ready">Aktif</span>' : '<span class="pill">Nonaktif</span>';
}

function feedback(state: FormState): string {
  if (state.message) return `<p class="feedback error" role="alert">${escape(state.message)}</p>`;
  return state.saved ? '<p class="feedback" role="status">Perubahan tersimpan.</p>' : "";
}

function inputValue(form: FormState, field: string, value: string | number | null | undefined): string {
  return escape(form.posted?.get(field) ?? String(value ?? ""));
}

function selected(value: string, expected: string): string {
  return value === expected ? " selected" : "";
}

const numberFormat = {
  format(value: number): string {
    const rounded = Math.round(value);
    if (!Number.isFinite(rounded)) return "0";
    const sign = rounded < 0 ? "-" : "";
    return `${sign}${String(Math.abs(rounded)).replace(/\B(?=(\d{3})+(?!\d))/g, ".")}`;
  },
};

function specs(fleet: Fleet): string {
  const dimensions = [fleet.length_cm, fleet.width_cm];
  if (fleet.cargo_body === "box") dimensions.push(fleet.height_cm);
  return dimensions.some((dimension) => dimension !== null)
    ? dimensions.map((dimension) => dimension ?? "—").join(" × ") + " cm"
    : "Belum diisi";
}

export function renderFleets(nonce: string, fleets: Fleet[], editing: Fleet | undefined, state: FormState): string {
  const active = state.posted?.get("active") ?? String(editing?.is_active ?? 0);
  const validation = state.posted?.get("validation") ?? "keep";
  const body = state.posted?.get("cargoBody") ?? editing?.cargo_body ?? "box";
  const numericFields = [
    ["Panjang (cm)", "length", editing?.length_cm, 5000],
    ["Lebar (cm)", "width", editing?.width_cm, 5000],
    ["Tinggi tercatat (cm)", "height", editing?.height_cm, 5000],
    ["Kapasitas (kg)", "capacity", editing?.capacity_kg, 1000000],
  ] as const;
  return shell(nonce, "Master Armada", "fleets", `
    <header class="head"><h1>Master Armada</h1><p class="subtitle">Jenis kendaraan, spesifikasi, dan sumber referensi biaya</p></header>
    ${feedback(state)}
    <div class="master-layout${editing ? " editing" : ""}">
      <section class="panel"><h2>Daftar armada</h2><ul class="master-list">${fleets.map((fleet) => `
        <li class="master-card">
          <header><h3>${escape(fleet.name)}</h3><a href="/admin/armada?edit=${encodeURIComponent(fleet.code)}#editor"
            aria-label="Edit ${escape(fleet.name)}">Edit</a></header>
          <div class="status-line">${status(fleet.is_active === 1)}
            ${fleet.spec_status === "verified" ? '<span class="pill ready">Spesifikasi valid</span>'
              : '<span class="pill pending">Belum divalidasi</span>'}</div>
          <dl><div><dt>Tipe ruang muat</dt><dd>${CARGO_BODY_LABELS[fleet.cargo_body]}</dd></div>
          <div><dt>${fleet.cargo_body === "box" ? "Dimensi P × L × T" : "Dimensi lantai P × L"}</dt><dd>${specs(fleet)}</dd></div>
          ${fleet.cargo_body === "open_bed" && fleet.height_cm !== null
            ? `<div><dt>Tinggi tercatat</dt><dd>${fleet.height_cm} cm</dd></div>` : ""}
          <div><dt>Kapasitas</dt><dd>${fleet.capacity_kg === null ? "Belum diisi" : numberFormat.format(fleet.capacity_kg) + " kg"}</dd></div>
          <div><dt>Referensi biaya</dt><dd>${fleet.cost_source === "internal_granmax" ? "Cost internal Granmax" : "Harga mitra"}</dd></div>
          <div><dt>Kode armada</dt><dd>${escape(fleet.code)}</dd></div></dl></li>`).join("")}</ul></section>
      <section class="panel master-editor" id="editor"><h2>${editing ? "Edit armada" : "Tambah armada"}</h2>
        <form class="master-form" action="/admin/armada" method="post">
          ${editing ? `<input type="hidden" name="code" value="${escape(editing.code)}">` : ""}
          <label class="field">Nama armada<input name="name" maxlength="100" required
            value="${inputValue(state, "name", editing?.name)}" placeholder="Contoh: Fuso Bak"></label>
          <label class="field">Tipe ruang muat<select name="cargoBody" required>
            ${Object.entries(CARGO_BODY_LABELS).map(([value, label]) =>
              `<option value="${value}"${selected(body, value)}>${label}</option>`).join("")}
          </select></label>
          <p class="meta">Tinggi wajib saat memvalidasi box. Untuk bak terbuka, tinggi dapat dikosongkan dan batas tinggi muatan perlu dikonfirmasi per pengiriman.</p>
          <div class="master-fields">${numericFields.map(([label, field, value, max]) => `
            <label class="field">${label}<input name="${field}" type="number" min="1" max="${max}"
              value="${inputValue(state, field, value)}"></label>`).join("")}</div>
          <label class="field">Validasi spesifikasi<select name="validation">
            <option value="keep"${selected(validation, "keep")}>${editing ? "Ikuti status saat ini" : "Belum divalidasi"}</option>
            <option value="verified"${selected(validation, "verified")}>Validasi spesifikasi yang diisi</option>
            ${editing ? `<option value="unverified"${selected(validation, "unverified")}>Batalkan validasi</option>` : ""}
          </select></label>
          ${editing ? '<p class="meta">Perubahan tipe ruang muat, dimensi, atau kapasitas memerlukan validasi ulang.</p>' : ""}
          <label class="field">Status armada<select name="active">
            <option value="0"${selected(active, "0")}>Nonaktif</option>
            <option value="1"${selected(active, "1")}>Aktif</option>
          </select></label>
          <div class="master-actions"><button>Simpan armada</button>${editing ? '<a href="/admin/armada">Batal</a>' : ""}</div>
        </form></section>
    </div>`);
}

export function renderPartners(
  nonce: string,
  partners: Partner[],
  fleets: Fleet[],
  editing: Partner | undefined,
  state: FormState,
): string {
  const picked = state.posted?.getAll("fleet") ?? editing?.fleetCodes ?? [];
  const partnerStatus = state.posted?.get("status") ?? editing?.status ?? "active";
  const fleetNames = new Map(fleets.map(({ code, name }) => [code, name]));
  return shell(nonce, "Master Mitra", "partners", `
    <header class="head"><h1>Master Mitra</h1><p class="subtitle">Kontak, cakupan layanan, dan armada mitra</p></header>
    ${feedback(state)}
    <div class="master-layout${editing ? " editing" : ""}">
      <section class="panel"><h2>Daftar mitra</h2>
        ${partners.length ? `<ul class="master-list">${partners.map((partner) => {
          const wa = normalizeWhatsApp(partner.phone_number ?? "");
          const editor = "/admin/mitra?edit=" + encodeURIComponent(partner.id) + "#editor";
          const draft = "/admin/mitra/whatsapp?id=" + encodeURIComponent(partner.id);
          return `<li class="master-card"><header><h3>${wa
            ? `<a href="${draft}" target="_blank" rel="noopener noreferrer"
              aria-label="${escape(partner.name)} · buka WhatsApp">${escape(partner.name)}</a>`
            : `<a href="${editor}">${escape(partner.name)}</a>`}</h3>
            <a href="${editor}" aria-label="Edit ${escape(partner.name)}">Edit</a></header>
            <div class="status-line"><span class="pill${partner.status === "active" ? " ready" : ""}">
              ${PARTNER_STATUS_LABELS[partner.status]}</span></div>
            <dl><div><dt>WhatsApp</dt><dd>${wa
              ? `<a href="${draft}" target="_blank" rel="noopener noreferrer">+${wa}</a>`
              : `Belum tersedia · <a href="${editor}">Lengkapi nomor</a>`}</dd></div>
              <div><dt>Wilayah layanan</dt><dd>${escape(readCoverage(partner.coverage_areas)) || "Belum diisi"}</dd></div>
              <div><dt>Armada disediakan</dt><dd>${escape(partner.fleetCodes.map((code) => fleetNames.get(code) ?? code).join(", ")) || "Belum dipilih"}</dd></div>
              <div><dt>Catatan internal</dt><dd class="master-notes">${escape(partner.internal_notes) || "—"}</dd></div></dl></li>`;
        }).join("")}</ul>` : '<p class="empty">Belum ada mitra.</p>'}
      </section>
      <section class="panel master-editor" id="editor"><h2>${editing ? "Edit mitra" : "Tambah mitra"}</h2>
        <form class="master-form" action="/admin/mitra" method="post">
          ${editing ? `<input type="hidden" name="id" value="${escape(editing.id)}">` : ""}
          <label class="field">Nama mitra<input name="name" maxlength="120" required
            value="${inputValue(state, "name", editing?.name)}"></label>
          <label class="field">Nomor WhatsApp <span class="meta">Opsional</span><input name="phone" type="tel" maxlength="40"
            value="${inputValue(state, "phone", editing?.phone_number)}" placeholder="+62 atau 08"></label>
          <label class="field">Wilayah layanan<input name="coverage" maxlength="400"
            value="${inputValue(state, "coverage", readCoverage(editing?.coverage_areas ?? null))}" placeholder="Contoh: Bandung, Jabodetabek"></label>
          <fieldset class="fleet-options"><legend>Armada yang disediakan</legend>
            ${fleets.map((fleet) => `<label><input type="checkbox" name="fleet" value="${escape(fleet.code)}"${picked.includes(fleet.code) ? " checked" : ""}>
              ${escape(fleet.name)}${fleet.is_active ? "" : " (nonaktif)"}</label>`).join("")}
          </fieldset>
          <label class="field">Status mitra<select name="status">
            ${Object.entries(PARTNER_STATUS_LABELS).map(([key, label]) =>
              `<option value="${key}"${selected(partnerStatus, key)}>${label}</option>`).join("")}</select></label>
          <label class="field">Catatan internal<textarea name="note" rows="3" maxlength="2000">${inputValue(state, "note", editing?.internal_notes)}</textarea></label>
          <div class="master-actions"><button>Simpan mitra</button>${editing ? '<a href="/admin/mitra">Batal</a>' : ""}</div>
        </form></section>
    </div>`);
}
