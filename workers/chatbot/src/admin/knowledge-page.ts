import {
  DEFAULT_FLOW, FIELD_LABELS, QUESTION_FIELDS, parseChatFlow, type ChatSettings,
} from "../db/chat-settings.ts";
import { escape, shell } from "./dashboard-page.ts";
import {
  CATEGORIES, KNOWLEDGE_PATH, POLICY_PATH, SETTINGS_PATH, type KnowledgeEntry, type KnowledgeRevision,
} from "./knowledge-data.ts";
import type { listFleets } from "./master-data.ts";

type Notice = { error?: string; saved: boolean };
const writtenCategories = ["layanan", "area_layanan", "faq", "syarat_ketentuan", "sop_publik"] as const;

function notice(state: Notice) {
  if (state.error) return `<p class="feedback error" role="alert">${escape(state.error)}</p>`;
  return state.saved ? '<p class="feedback" role="status">Perubahan disimpan.</p>' : "";
}

function statusLabel(status: KnowledgeEntry["status"]) {
  return { draft: "Draft", approved: "Terbit", archived: "Ditarik" }[status];
}

function status(entry: KnowledgeEntry) {
  const publication = entry.status === "draft" && entry.published_version
    ? ` · Versi ${entry.published_version} masih terbit` : "";
  return `<span class="pill ${entry.status === "approved" ? "ready" : "pending"}">${statusLabel(entry.status)}${publication}</span>`;
}

function pages(path: string, key: string, page: number, count: number) {
  const join = path.includes("?") ? "&amp;" : "?";
  if (page <= 1 && count <= 20) return "";
  return `<nav class="pages" aria-label="Halaman hasil">
    ${page > 1 ? `<a href="${path}${join}${key}=${page - 1}">Sebelumnya</a>` : ""}
    <span>Halaman ${page}</span>
    ${count > 20 ? `<a href="${path}${join}${key}=${page + 1}">Berikutnya</a>` : ""}
  </nav>`;
}

function history(revisions: KnowledgeRevision[], page: number, path: string, policy = false) {
  if (!revisions.length) return "";
  return `<section class="panel"><h2>Riwayat perubahan</h2><ul class="master-list">
    ${revisions.slice(0, 20).map((entry) => {
      const flow = path === SETTINGS_PATH ? parseChatFlow(entry.content) : null;
      const material = flow ? `${flow.greeting}\n\n${flow.fields.map((field) => FIELD_LABELS[field]).join(", ")}` : entry.content;
      return `<li class="master-card"><header><strong>Versi ${entry.version} · ${policy ? "Disimpan privat" : statusLabel(entry.status)}</strong>
        <time class="meta" datetime="${escape(entry.changed_at)}">${escape(entry.changed_at.slice(0, 10))}</time></header>
        <p class="meta">${escape(entry.changed_by)}</p>
        <details><summary>Lihat isi perubahan</summary><p><strong>${escape(entry.title)}</strong></p>
        <p class="master-notes">${escape(material)}</p>
        ${entry.fleet_code ? `<a href="/admin/armada?edit=${encodeURIComponent(entry.fleet_code)}">Lihat referensi Master Armada</a>` : ""}</details></li>`;
    }).join("")}
    </ul>${pages(path, "history", page, revisions.length)}</section>`;
}

function hidden(name: string, value: string | number) {
  return `<input type="hidden" name="${name}" value="${escape(String(value))}">`;
}

function publication(path: string, entry: KnowledgeEntry | null) {
  if (!entry) return "";
  return `<div class="details">
    ${entry.status === "draft" ? `<form method="post" action="${path}" class="master-form">
      ${hidden("slug", entry.slug)}${hidden("version", entry.version)}
      <label class="approval-confirm"><input type="checkbox" name="confirm" value="yes" required>
        Saya menyetujui isi versi ini untuk digunakan oleh chatbot publik.</label>
      <button name="action" value="publish">Setujui dan terbitkan</button>
    </form>` : ""}
    ${entry.published_version ? `<form method="post" action="${path}">
      ${hidden("slug", entry.slug)}${hidden("version", entry.version)}
      <button class="button secondary" name="action" value="archive">Tarik publikasi</button>
    </form>` : ""}
  </div>`;
}

export function renderKnowledge(
  nonce: string, entries: KnowledgeEntry[], selected: KnowledgeEntry | null, fleets: Awaited<ReturnType<typeof listFleets>>,
  revisions: KnowledgeRevision[], page: number, historyPage: number, asFleet: boolean, state: Notice,
) {
  const fleetEntry = selected ? selected.category === "armada" : asFleet;
  const entryPath = selected ? `${KNOWLEDGE_PATH}?id=${encodeURIComponent(selected.slug)}` : KNOWLEDGE_PATH;
  const body = `<header class="head"><h1>Knowledge Base</h1><p class="subtitle">Kelola informasi publik dan tinjau versi sebelum chatbot menggunakannya.</p></header>
    ${notice(state)}
    <div class="master-layout${selected ? " editing" : ""}">
      <section class="panel"><h2>Daftar artikel</h2>
      ${entries.length ? `<ul class="master-list">${entries.slice(0, 20).map((entry) => {
        const fleetLabel = fleets.find((item) => item.code === entry.fleet_code)?.name;
        return `<li class="master-card"><header><h3><a href="${KNOWLEDGE_PATH}?id=${encodeURIComponent(entry.slug)}">${escape(fleetLabel ?? entry.title)}</a></h3></header>
        <p class="meta">${CATEGORIES[entry.category]} · Versi ${entry.version}</p>${status(entry)}
        ${fleetLabel && !fleets.some((item) => item.code === entry.fleet_code && item.is_active && item.spec_status === "verified")
          ? '<p class="meta">Spesifikasi disembunyikan sampai armada aktif dan tervalidasi.</p>' : ""}</li>`;
      }).join("")}</ul>` : '<p class="empty">Belum ada artikel publik yang tersimpan.</p>'}
      ${pages(KNOWLEDGE_PATH, "page", page, entries.length)}</section>
      <div class="details master-editor"><section class="panel">
      <h2>${selected ? "Edit artikel" : fleetEntry ? "Tautkan spesifikasi armada" : "Buat draft artikel"}</h2>
      <p class="master-actions history-actions"><a href="${KNOWLEDGE_PATH}">Artikel baru</a><a href="${KNOWLEDGE_PATH}?type=armada">Tautkan armada</a></p>
      <form class="master-form history-actions" method="post" action="${entryPath}${!selected && fleetEntry ? "?type=armada" : ""}">
      ${hidden("version", selected?.version ?? 0)}${hidden("originalSlug", selected?.slug ?? "")}
      <label class="field">ID artikel <input name="slug" required maxlength="80" pattern="[a-z0-9]+(?:-[a-z0-9]+)*" value="${escape(selected?.slug)}"${selected ? " readonly" : ""}></label>
      ${fleetEntry ? `${hidden("category", "armada")}
      <label class="field">Armada <select name="fleetCode" required><option value="">Pilih dari Master Armada</option>
        ${fleets.map((fleet) => `<option value="${escape(fleet.code)}"${selected?.fleet_code === fleet.code ? " selected" : ""}>${escape(fleet.name)}${fleet.is_active && fleet.spec_status === "verified" ? "" : " · belum siap terbit"}</option>`).join("")}
      </select></label>
      <p class="meta">Nama, dimensi, dan kapasitas dibaca dari <a href="/admin/armada">Master Armada</a>.</p>` :
      `<label class="field">Kategori <select name="category">${writtenCategories.map((category) => `<option value="${category}"${selected?.category === category ? " selected" : ""}>${CATEGORIES[category]}</option>`).join("")}</select></label>
      <label class="field">Judul atau pertanyaan FAQ <input name="title" required maxlength="150" value="${escape(selected?.title)}"></label>
      <label class="field">Materi <textarea name="content" required rows="7" maxlength="2400">${escape(selected?.content)}</textarea></label>`}
      <button name="action" value="save">Simpan draft</button></form>
      ${selected ? `<div class="history-actions">${publication(entryPath, selected)}</div>` : ""}
      </section>${history(revisions, historyPage, entryPath)}</div>
    </div>`;
  return shell(nonce, "Knowledge Base", "knowledge", body);
}

export function renderSettings(
  nonce: string, settings: ChatSettings, flow: KnowledgeEntry | null, revisions: KnowledgeRevision[],
  historyPage: number, used: number, state: Notice,
) {
  const current = (flow && parseChatFlow(flow.content)) || DEFAULT_FLOW;
  return shell(nonce, "Pengaturan Chatbot", "settings", `
    <header class="head"><h1>Pengaturan Chatbot</h1><p class="subtitle">Atur layanan, kuota API, dan alur konsultasi publik.</p></header>
    ${notice(state)}
    <div class="master-layout">
      <div class="details"><section class="panel"><h2>Layanan dan penggunaan API</h2>
      <form class="master-form" method="post" action="${SETTINGS_PATH}">
        ${hidden("settingsVersion", settings.version)}
        <label class="field">Status chatbot <select name="enabled">
          <option value="1"${settings.enabled ? " selected" : ""}>Aktif</option>
          <option value="0"${settings.enabled ? "" : " selected"}>Nonaktif · lanjutkan melalui WhatsApp</option>
        </select></label>
        <label class="field">Nama asisten <input name="assistantName" required maxlength="80" value="${escape(settings.assistant_name)}"></label>
        <label class="field">WhatsApp resmi <input name="whatsappNumber" type="tel" required value="082117207037"></label>
        <label class="field">Batas panggilan API per hari <input name="apiDailyLimit" type="number" min="0" max="100000" value="${settings.api_daily_limit ?? ""}"></label>
        <p class="meta">Hari kalender WIB · ${used} panggilan dicadangkan hari ini. Nilai 0 atau kosong memblokir panggilan provider. Mode mock tidak memakai kuota.</p>
        <label class="field">Usulan retensi percakapan (hari) <input name="retentionDays" type="number" min="1" max="3650" value="${settings.proposed_retention_days ?? ""}"></label>
        <p class="meta">Usulan belum berlaku. Penghapusan otomatis belum diaktifkan.</p>
        <button name="action" value="settings">Simpan pengaturan</button>
      </form></section></div>
      <div class="details"><section class="panel"><h2>Alur konsultasi</h2>
      ${flow ? status(flow) : '<p class="meta">Sapaan dan alur bawaan sedang digunakan.</p>'}
      <form class="master-form history-actions" method="post" action="${SETTINGS_PATH}">
        ${hidden("version", flow?.version ?? 0)}
        <label class="field">Bahasa pembuka <textarea name="greeting" rows="4" maxlength="600" required>${escape(current.greeting)}</textarea></label>
        <fieldset class="fleet-options"><legend>Informasi yang ditanyakan chatbot</legend>
        ${QUESTION_FIELDS.map((field) => `<label><input type="checkbox" name="fields" value="${field}"${current.fields.includes(field) ? " checked" : ""}> ${FIELD_LABELS[field]}</label>`).join("")}
        </fieldset>
        <p class="meta">Kelengkapan laporan admin tetap mengikuti kriteria dashboard.</p>
        <button name="action" value="save">Simpan draft alur</button>
      </form><div class="history-actions">${publication(SETTINGS_PATH, flow)}</div></section>
      ${history(revisions, historyPage, SETTINGS_PATH)}</div>
    </div>`);
}

export function renderPricePolicy(
  nonce: string, policy: KnowledgeEntry | null, revisions: KnowledgeRevision[], historyPage: number, state: Notice,
) {
  return shell(nonce, "Price Policy", "price-policy", `
    <header class="head"><h1>Price Policy</h1><p class="subtitle">Pedoman privat admin untuk menetapkan harga jual secara manual.</p></header>
    ${notice(state)}<div class="details"><section class="panel"><h2>Pedoman internal</h2>
    <form class="master-form" method="post" action="${POLICY_PATH}">
      ${hidden("version", policy?.version ?? 0)}
      <label class="field">Isi pedoman <textarea name="content" rows="10" required maxlength="2400">${escape(policy?.content)}</textarea></label>
      <button name="action" value="save">Simpan pedoman privat</button>
    </form></section>${history(revisions, historyPage, POLICY_PATH, true)}</div>`);
}
