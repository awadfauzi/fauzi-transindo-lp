import {
  FOLLOWUP_LABELS,
  type DashboardCounts,
  type getConversation,
  type listConversations,
} from "./conversations.ts";

const styles = `
  *,*::before,*::after{box-sizing:border-box}
  :root{color-scheme:light;--navy:#142342;--rail:#111e40;--orange:#ff8b42;--canvas:#f3f5fa;--line:#dbe2ee;--muted:#516079}
  body{margin:0;color:var(--navy);background:var(--canvas);font:1rem/1.5 system-ui,sans-serif}
  a{color:#264889;text-underline-offset:.18em} a:hover{text-decoration-thickness:2px}
  :focus-visible{outline:3px solid #2759ab;outline-offset:3px}
  .layout{display:grid;grid-template-columns:218px minmax(0,1fr);min-height:100svh}
  aside{background:var(--rail);color:white;padding:2rem 1.25rem;display:flex;flex-direction:column;gap:2rem}
  .brand{color:white;font-size:1.15rem;font-weight:800;text-decoration:none;letter-spacing:-.035em}
  .brand::before{content:"";display:block;width:2.1rem;height:.23rem;background:var(--orange);border-radius:1rem;margin-bottom:.6rem}
  aside nav{display:grid;gap:.4rem} aside nav a{padding:.7rem .75rem;color:#e7ecf6;text-decoration:none;border-radius:.65rem}
  aside nav a[aria-current]{background:#ffffff13;color:#fff;box-shadow:inset 3px 0 var(--orange);font-weight:700}
  aside form{margin-top:auto} aside button{background:#ffffff12;color:white;border-color:#ffffff55}
  main{width:100%;max-width:1480px;margin:0 auto;padding:clamp(1.05rem,3.1vw,3rem)}
  h1,h2,p{margin:0} h1{font-size:clamp(1.65rem,4vw,2.55rem);letter-spacing:-.05em;line-height:1.1}
  h2{font-size:1.15rem;letter-spacing:-.025em} .head{display:grid;gap:.45rem;margin-bottom:1.45rem}
  .subtitle,.meta{color:var(--muted);font-size:.86rem}
  .metrics{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:.8rem;margin-bottom:1.25rem}
  .metric,.panel{border:1px solid var(--line);background:white;border-radius:.9rem;box-shadow:0 4px 15px #14234208}
  .metric{padding:1rem;display:grid;align-content:start;gap:.23rem}
  .metric strong{font-size:clamp(1.75rem,3.1vw,2.55rem);letter-spacing:-.06em;font-variant-numeric:tabular-nums;line-height:1.1}
  .metric span{font-weight:700;font-size:.9rem}.metric small{color:var(--muted)} .metric.attention{border-top:3px solid var(--orange)}
  .panel{padding:clamp(.9rem,2.2vw,1.4rem);min-width:0}
  .panel>h2{margin-bottom:.8rem}
  .filters,.followup{display:flex;flex-wrap:wrap;align-items:end;gap:.65rem;margin:.8rem 0 1rem}
  .filters .query{flex:1 1 245px}.field{display:grid;gap:.32rem;font-size:.85rem;font-weight:650;min-width:0}
  input,select,textarea,button,.button{font:inherit;color:inherit;border:1px solid #acbad0;border-radius:.55rem;padding:.5rem .7rem;min-height:2.6rem}
  input,select,textarea{background:#fbfcff;width:100%}textarea{resize:vertical}
  button,.button{background:var(--orange);border-color:transparent;font-weight:750;cursor:pointer;text-decoration:none;white-space:nowrap}
  button:hover,.button:hover{filter:brightness(.96)}.button.secondary{background:#fff;border-color:var(--line)}
  .records{display:grid;gap:0;margin:0;padding:0;list-style:none}
  .record,.table-head{display:grid;grid-template-columns:minmax(145px,1.1fr) minmax(130px,1.25fr) minmax(110px,.85fr) minmax(120px,.85fr) 80px;gap:.65rem;align-items:center;padding:.65rem .4rem}
  .table-head{color:var(--muted);font-size:.74rem;background:#f3f6fb;border-radius:.4rem;font-weight:700}
  .record{border-bottom:1px solid var(--line);font-size:.88rem;overflow-wrap:anywhere}
  .record p{overflow-wrap:anywhere}.record a{font-weight:750}.record .meta{font-size:.77rem}
  .pill{display:inline-block;background:#eaf0f9;border-radius:1rem;padding:.22rem .55rem;font-size:.75rem;font-weight:750}
  .pill.ready{background:#e2f4ed;color:#195b42}.pill.pending{background:#fff0e3;color:#803509}
  .pages{display:flex;align-items:center;gap:.7rem;margin-top:1rem}
  .detail-grid{display:grid;grid-template-columns:minmax(0,1.65fr) minmax(265px,1fr);gap:1rem;align-items:start}
  .details{display:grid;gap:1rem;min-width:0}
  dl{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:.8rem;margin:0}
  dt{color:var(--muted);font-size:.76rem;font-weight:700}dd{margin:.15rem 0 0;overflow-wrap:anywhere;font-size:.9rem}
  .status-line{display:flex;flex-wrap:wrap;gap:.5rem;margin-bottom:.65rem}
  .thread,.notes{display:grid;gap:.75rem;margin:0;padding:0;list-style:none}
  .message,.note{border-radius:.65rem;border:1px solid var(--line);padding:.75rem;overflow-wrap:anywhere}
  .message{width:min(100%,42rem)}.message.consumer{background:#f0f4fb;justify-self:end}
  .message header,.note header{display:flex;justify-content:space-between;align-items:baseline;gap:.35rem;flex-wrap:wrap;margin-bottom:.3rem;font-size:.83rem}
  .message p,.note p{white-space:pre-wrap;font-size:.9rem}
  .note-form{display:grid;justify-items:start;gap:.5rem;margin:.8rem 0}
  .note-form label,.note-form textarea{width:100%}
  summary{cursor:pointer;font-size:.84rem;font-weight:700;margin-top:.45rem}
  .empty{padding:.85rem 0;color:var(--muted)}
  .feedback{background:#e2f4ed;border-radius:.55rem;padding:.65rem;margin-bottom:.75rem}
  .feedback.error{background:#fff0e3}
  .master-layout{display:grid;grid-template-columns:minmax(0,1.55fr) minmax(295px,1fr);gap:1rem;align-items:start}
  .master-list{display:grid;gap:.7rem;list-style:none;padding:0;margin:0}
  .master-card{border:1px solid var(--line);border-radius:.7rem;padding:.85rem;min-width:0;overflow-wrap:anywhere}
  .master-card header{display:flex;justify-content:space-between;align-items:baseline;gap:.45rem;margin-bottom:.4rem}
  .master-card h3{font-size:1rem;margin:0}.master-card dl{gap:.55rem;margin:.55rem 0 0}
  .master-form{display:grid;gap:.65rem}.master-form button{justify-self:start}
  .master-fields{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:.65rem}
  .master-actions{display:flex;align-items:center;gap:.65rem}
  .fleet-options{border:1px solid var(--line);border-radius:.55rem;margin:0;padding:.55rem;display:grid;gap:.3rem;min-width:0}
  .fleet-options legend{font-size:.85rem;font-weight:650;padding:0 .2rem}
  .fleet-options label{display:flex;gap:.45rem;align-items:center;font-size:.85rem;overflow-wrap:anywhere}
  .fleet-options input{width:1rem;min-height:1rem;flex-shrink:0}.master-notes{white-space:pre-wrap}
  .approval-confirm{display:flex;align-items:flex-start;gap:.5rem;font-size:.86rem}.approval-confirm input{width:1rem;min-height:1rem;flex-shrink:0}
  .pricing-filters{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,150px),1fr));gap:.55rem;margin:.8rem 0 1rem;align-items:end}
  .history-actions{margin-top:.7rem}.comparison-groups{display:grid;gap:.8rem;margin:1rem 0}.comparison-terms{margin:.7rem 0}
  @media(max-width:920px){.master-layout{grid-template-columns:1fr}.master-layout.editing .master-editor{grid-row:1}}
  @media(max-width:1050px){.layout{grid-template-columns:164px minmax(0,1fr)}.record,.table-head{grid-template-columns:repeat(4,minmax(0,1fr)) 65px}.metrics{grid-template-columns:repeat(2,minmax(0,1fr))}}
  @media(max-width:760px){
    .layout{display:block}aside{position:static;padding:.75rem 1rem;flex-direction:row;align-items:center;gap:.5rem;flex-wrap:wrap}
    .brand{margin-right:auto}.brand::before{display:none} aside nav{display:flex;flex-wrap:wrap} aside nav a{padding:.36rem .52rem;font-size:.82rem}
    aside form{margin-top:0}aside button{min-height:2rem;font-size:.8rem;padding:.28rem .5rem}
    .detail-grid{grid-template-columns:1fr}.table-head{display:none}
    .record{grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:.45rem .6rem;padding:.75rem .15rem}
    .record .identity,.record .route{grid-column:span 1}
    .record .cell:before{content:attr(data-label);display:block;font-size:.72rem;color:var(--muted);font-weight:650}
  }
`;

const MONTHS_ID = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;
const numbers = {
  format(value: number): string {
    return Math.trunc(value).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  },
};
const entities: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

export function escape(value: string | null | undefined): string {
  return (value ?? "").replace(/[&<>"']/g, (character) => entities[character]);
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : `${n}`;
}

function time(value: string): string {
  const ms = Date.parse(value);
  if (!Number.isFinite(ms)) return "—";
  const wib = new Date(ms + WIB_OFFSET_MS);
  return `${wib.getUTCDate()} ${MONTHS_ID[wib.getUTCMonth()]} ${wib.getUTCFullYear()}, ${pad2(wib.getUTCHours())}.${pad2(wib.getUTCMinutes())}`;
}

export function shell(
  nonce: string,
  title: string,
  section: "dashboard" | "conversations" | "fleets" | "partners" | "vendor-prices" | "granmax-costs" | "selling-prices" | "knowledge" | "settings" | "price-policy",
  body: string,
): string {
  return `<!doctype html><html lang="id"><head><meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${escape(title)} · Fauzi Transindo</title><style nonce="${nonce}">${styles}</style>
    </head><body><div class="layout"><aside>
    <a class="brand" href="/admin">Fauzi Transindo</a>
    <nav aria-label="Navigasi admin">
      <a href="/admin"${section === "dashboard" ? ' aria-current="page"' : ""}>Dashboard</a>
      <a href="/admin#percakapan"${section === "conversations" ? ' aria-current="location"' : ""}>Percakapan</a>
      <a href="/admin/armada"${section === "fleets" ? ' aria-current="page"' : ""}>Armada</a>
      <a href="/admin/mitra"${section === "partners" ? ' aria-current="page"' : ""}>Mitra</a>
      <a href="/admin/harga-mitra"${section === "vendor-prices" ? ' aria-current="page"' : ""}>Harga Mitra</a>
      <a href="/admin/cost-granmax"${section === "granmax-costs" ? ' aria-current="page"' : ""}>Cost Granmax</a>
      <a href="/admin/harga-jual"${section === "selling-prices" ? ' aria-current="page"' : ""}>Harga Jual</a>
      <a href="/admin/knowledge"${section === "knowledge" ? ' aria-current="page"' : ""}>Knowledge Base</a>
      <a href="/admin/price-policy"${section === "price-policy" ? ' aria-current="page"' : ""}>Price Policy</a>
      <a href="/admin/pengaturan"${section === "settings" ? ' aria-current="page"' : ""}>Pengaturan</a>
    </nav><form action="/admin/logout" method="post"><button>Keluar</button></form>
    </aside><main>${body}</main></div></body></html>`;
}

function completeness(complete: number): string {
  return complete ? '<span class="pill ready">Lengkap</span>' : '<span class="pill pending">Belum lengkap</span>';
}

function pageUrl(page: number, query: string, date: string): string {
  const params = new URLSearchParams({ page: String(page) });
  if (query) params.set("q", query);
  if (date) params.set("date", date);
  return "/admin?" + escape(params.toString()) + "#percakapan";
}

export function renderDashboard(
  nonce: string,
  counts: DashboardCounts,
  conversations: Awaited<ReturnType<typeof listConversations>>,
): string {
  const { query, date, page, rows, hasNext } = conversations;
  const metrics = [
    ["Konsultasi hari ini", counts.new_today, "Sesi baru · WIB"],
    ["Konsultasi lengkap", counts.complete_today, "Dari sesi hari ini"],
    ["Perlu tindak lanjut", counts.pending, "Sesi baru atau perlu tindak lanjut"],
    ["Klik WhatsApp", counts.clicks_today, "Klik dari chatbot hari ini · WIB"],
  ] as const;
  return shell(nonce, "Dashboard konsultasi", "dashboard", `
    <header class="head"><h1>Dashboard konsultasi</h1><p class="subtitle">Aktivitas chatbot dan tindak lanjut konsumen</p></header>
    <section class="metrics" aria-label="Ringkasan aktivitas">${metrics.map(([label, count, description], index) =>
      `<div class="metric${index === 2 ? " attention" : ""}"><span>${label}</span>
      <strong>${numbers.format(count)}</strong><small>${description}</small></div>`).join("")}</section>
    <section class="panel" id="percakapan"><h2>Riwayat percakapan</h2>
      <form class="filters" action="/admin#percakapan" method="get">
        <label class="field query">Nomor referensi, rute, atau barang
          <input name="q" type="search" value="${escape(query)}" maxlength="100" placeholder="Contoh: Bandung Jakarta"></label>
        <label class="field">Tanggal konsultasi <input name="date" type="date" value="${escape(date)}"></label>
        <button>Cari</button>${query || date ? '<a class="button secondary" href="/admin#percakapan">Reset</a>' : ""}
      </form>
      ${rows.length ? `<div class="table-head" aria-hidden="true"><span>Referensi</span><span>Rute / barang</span>
        <span>Kelengkapan</span><span>Tindak lanjut</span><span>Klik WA</span></div>
        <ul class="records">${rows.map((row) => `<li class="record">
          <div class="identity"><a href="/admin/conversations/${encodeURIComponent(row.id)}">${escape(row.reference_number)}</a>
            <p class="meta">${time(row.created_at)} WIB</p></div>
          <div class="route"><p>${escape(row.origin_city) || "—"} → ${escape(row.destination_city) || "—"}</p>
            <p class="meta">${escape(row.cargo_summary) || "Barang belum disebutkan"}</p></div>
          <div class="cell" data-label="Kelengkapan">${completeness(row.consultation_complete)}</div>
          <div class="cell" data-label="Tindak lanjut"><span class="pill">${FOLLOWUP_LABELS[row.followup_status]}</span></div>
          <div class="cell" data-label="Klik WA">${numbers.format(row.whatsapp_clicks)}</div></li>`).join("")}</ul>`
        : '<p class="empty">Tidak ada percakapan yang cocok.</p>'}
      ${page > 1 || hasNext ? `<nav class="pages" aria-label="Halaman percakapan">
        ${page > 1 ? `<a href="${pageUrl(page - 1, query, date)}">Sebelumnya</a>` : ""}
        <span class="meta">Halaman ${page}</span>
        ${hasNext ? `<a href="${pageUrl(page + 1, query, date)}">Berikutnya</a>` : ""}</nav>` : ""}
    </section>`);
}

export function renderConversation(
  nonce: string,
  detail: NonNullable<Awaited<ReturnType<typeof getConversation>>>,
  notice?: "saved" | "invalid",
): string {
  const { session, messages, notes, slots, tonnage, mentionedFleet } = detail;
  const path = "/admin/conversations/" + encodeURIComponent(session.id);
  const recommended = session.recommended_fleet?.replaceAll("_", " ");
  const fields = [
    ["Lokasi asal", session.origin_city ?? slots.origin],
    ["Lokasi tujuan", session.destination_city ?? slots.destination],
    ["Jadwal pengiriman", slots.schedule],
    ["Barang", session.cargo_summary ?? slots.cargo],
    ["Ukuran / jumlah", [slots.dimensions, slots.quantity].filter(Boolean).join(" · ") || slots.specs],
    ["Tonase / berat", slots.weight || tonnage],
    ["Armada", recommended ?? mentionedFleet],
    ["Kebutuhan muat / bongkar", slots.loadingLabor],
  ];
  return shell(nonce, session.reference_number, "conversations", `
    <header class="head"><a href="/admin#percakapan">← Riwayat percakapan</a>
      <h1>${escape(session.reference_number)}</h1><p class="subtitle">${time(session.created_at)} WIB</p></header>
    ${notice ? `<p role="status" class="feedback${notice === "invalid" ? " error" : ""}">${notice === "saved"
      ? "Perubahan tersimpan." : "Perubahan gagal disimpan. Periksa isian dan coba lagi."}</p>` : ""}
    <div class="detail-grid">
      <div class="details">
        <section class="panel"><h2>Detail konsultasi</h2>
          <div class="status-line">${completeness(session.consultation_complete)}
          <span class="pill">${numbers.format(session.whatsapp_clicks)} klik WhatsApp</span></div>
          ${session.last_whatsapp_click ? `<p class="meta">Klik terakhir ${time(session.last_whatsapp_click)} WIB</p>` : ""}
          <dl>${fields.map(([label, value]) => `<div><dt>${label}</dt><dd>${escape(value) || "Belum disebutkan"}</dd></div>`).join("")}</dl>
        </section>
        <section class="panel"><h2>Percakapan <small class="meta">· ${numbers.format(messages.length)} pesan</small></h2>
          ${messages.length ? `<ol class="thread">${messages.map((message) => `<li class="message${message.role === "user" ? " consumer" : ""}">
            <header><strong>${message.role === "user" ? "Konsumen" : "Asisten"}</strong><time class="meta" datetime="${escape(message.createdAt)}">${time(message.createdAt)} WIB</time></header>
            <p>${escape(message.content)}</p></li>`).join("")}</ol>` : '<p class="empty">Belum ada pesan tersimpan.</p>'}
        </section>
      </div>
      <div class="details">
        <section class="panel"><h2>Tindak lanjut admin</h2>
          <form class="followup" action="${path}" method="post">
            <input type="hidden" name="action" value="followup">
            <label class="field">Status tindak lanjut <select name="status">${Object.entries(FOLLOWUP_LABELS)
            .map(([status, label]) => `<option value="${status}"${session.followup_status === status ? " selected" : ""}>${label}</option>`).join("")}</select></label>
            <button>Simpan status</button>
          </form>
        </section>
        <section class="panel"><h2>Catatan internal</h2>
          <form class="note-form" action="${path}" method="post">
            <input type="hidden" name="action" value="note">
            <label class="field">Catatan baru <textarea name="note" rows="3" maxlength="2000" required></textarea></label>
            <button>Tambah catatan</button>
          </form>
          ${notes.length ? `<ul class="notes">${notes.map((note) => `<li class="note">
            <header><strong>${escape(note.created_by)}</strong><span class="meta">${time(note.created_at)} WIB</span></header>
            <p>${escape(note.note)}</p>
            ${note.updated_at ? `<small class="meta">Diubah ${time(note.updated_at)} WIB · ${escape(note.updated_by)}</small>` : ""}
            <details><summary>Edit catatan</summary>
              <form class="note-form" action="${path}" method="post">
                <input type="hidden" name="action" value="note"><input type="hidden" name="noteId" value="${escape(note.id)}">
                <label class="field">Isi catatan <textarea name="note" rows="3" maxlength="2000" required>${escape(note.note)}</textarea></label>
                <button>Simpan catatan</button>
              </form>
            </details></li>`).join("")}</ul>` : '<p class="empty">Belum ada catatan internal.</p>'}
        </section>
      </div>
    </div>`);
}
