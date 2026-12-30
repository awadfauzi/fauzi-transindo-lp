import { Link } from "@tanstack/react-router";
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  ExternalLink,
  Loader2,
  MessageCircle,
  RotateCcw,
  Send,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";

import logoUrl from "@/assets/logo.png";
import {
  buildWhatsAppHandoffUrl,
  clearStoredSession,
  deleteChatSession,
  fetchChatConfig,
  fetchChatSession,
  formatFleetLabel,
  formatIdr,
  INACTIVITY_OFFER_MS,
  INITIAL_GREETING,
  isChatFeatureEnabled,
  loadStoredSession,
  saveStoredSession,
  sendChatMessage,
  trackChatWhatsAppClick,
  type ChatMessage,
  type ChatPublicConfig,
  type ChatVisitSource,
  type ConsultationStage,
  type PublicActivePrice,
  type StoredChatSession,
} from "@/lib/chat";
import { SITE } from "@/lib/site";

type ChatPanelProps = {
  visitSource: ChatVisitSource;
  mode: "page" | "widget";
  onClose?: () => void;
};

function makeGreetingMessage(content = INITIAL_GREETING): ChatMessage {
  return {
    id: "greeting-initial",
    role: "assistant",
    content,
  };
}

export function ChatPanel({ visitSource, mode, onClose }: ChatPanelProps) {
  const featureEnabled = isChatFeatureEnabled();
  const [config, setConfig] = useState<ChatPublicConfig | null>(null);
  const [checkingConfig, setCheckingConfig] = useState(featureEnabled);
  const chatEnabled = featureEnabled && config?.enabled !== false;
  const greeting = config?.greeting ?? INITIAL_GREETING;
  const [messages, setMessages] = useState<ChatMessage[]>(() => [makeGreetingMessage()]);
  const [session, setSession] = useState<StoredChatSession | null>(null);
  const [summaryText, setSummaryText] = useState<string>("");
  const [activePrices, setActivePrices] = useState<PublicActivePrice[]>([]);
  const [waUrl, setWaUrl] = useState<string>(() => buildWhatsAppHandoffUrl({}));
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [hydrating, setHydrating] = useState(false);
  const [errorState, setErrorState] = useState<{ message: string; whatsappUrl: string } | null>(
    null,
  );
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [hasUserSent, setHasUserSent] = useState(false);
  const [consultationStage, setConsultationStage] = useState<ConsultationStage>("collecting");
  const [isConfirmed, setIsConfirmed] = useState(false);
  const [showIdleOffer, setShowIdleOffer] = useState(false);
  const [activityTick, setActivityTick] = useState(0);

  const endRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (!featureEnabled) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      controller.abort();
      setCheckingConfig(false);
    }, 4000);
    void fetchChatConfig(controller.signal).then((value) => {
      if (controller.signal.aborted) return;
      window.clearTimeout(timer);
      setConfig(value);
      setCheckingConfig(false);
    });
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [featureEnabled]);

  // Pulihkan sesi tersimpan dari D1.
  useEffect(() => {
    if (!featureEnabled) return;
    const saved = loadStoredSession();
    if (!saved) return;

    let cancelled = false;
    setHydrating(true);
    setSession(saved);

    void fetchChatSession(saved).then((restored) => {
      if (cancelled) return;
      setHydrating(false);
      if (!restored || !restored.messages.length) {
        if (!loadStoredSession()) setSession(null);
        else setStatusNotice("Riwayat belum dapat dimuat. Muat ulang untuk mencoba lagi.");
        return;
      }
      setMessages([makeGreetingMessage(), ...restored.messages]);
      setHasUserSent(true);
      const confirmed = restored.summary?.isConfirmed === true;
      const stage: ConsultationStage =
        restored.summary?.stage ?? (confirmed ? "confirmed" : "collecting");
      const restoredSummary = confirmed
        ? restored.summary?.text || restored.session.consultationSummary || ""
        : "";
      setConsultationStage(stage);
      setIsConfirmed(confirmed);
      setSummaryText(restoredSummary);
      setShowIdleOffer(false);
      setActivityTick((n) => n + 1);
      setWaUrl(
        buildWhatsAppHandoffUrl({
          referenceNumber: restored.session.referenceNumber,
          summaryText: confirmed ? restoredSummary : undefined,
          sessionToken: saved.token,
        }),
      );
    });

    return () => {
      cancelled = true;
    };
  }, [featureEnabled]);

  // Timer jeda tidak aktif 2 menit: tawarkan lanjut ke WhatsApp tanpa otomatis menampilkan ringkasan.
  useEffect(() => {
    if (!chatEnabled || !hasUserSent || isConfirmed || loading || hydrating || errorState) {
      setShowIdleOffer(false);
      return;
    }
    const timer = window.setTimeout(() => {
      setShowIdleOffer(true);
    }, INACTIVITY_OFFER_MS);
    return () => {
      window.clearTimeout(timer);
    };
  }, [chatEnabled, hasUserSent, isConfirmed, loading, hydrating, errorState, activityTick]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, loading, errorState, showIdleOffer, isConfirmed]);

  function resetLocalConversation(notice?: string) {
    setSession(null);
    setMessages([makeGreetingMessage()]);
    setSummaryText("");
    setActivePrices([]);
    setWaUrl(buildWhatsAppHandoffUrl({}));
    setErrorState(null);
    setHasUserSent(false);
    setConsultationStage("collecting");
    setIsConfirmed(false);
    setShowIdleOffer(false);
    setActivityTick((n) => n + 1);
    setStatusNotice(notice ?? null);
  }

  function handleStartNewChat() {
    clearStoredSession();
    resetLocalConversation("Percakapan baru dimulai.");
    textareaRef.current?.focus();
  }

  async function handleDeleteHistory() {
    if (!session) {
      resetLocalConversation("Riwayat lokal sudah dibersihkan.");
      return;
    }
    setLoading(true);
    const deleted = await deleteChatSession(session);
    setLoading(false);
    if (deleted) {
      resetLocalConversation("Riwayat konsultasi berhasil dihapus.");
    } else {
      setStatusNotice("Gagal menghapus di server saat ini. Silakan coba lagi sebentar.");
    }
  }

  async function submitMessage(overrideText?: string) {
    const trimmed = (overrideText ?? input).trim();
    if (!trimmed || loading || checkingConfig || !chatEnabled) return;

    if (overrideText === undefined) setInput("");
    setErrorState(null);
    setStatusNotice(null);
    setShowIdleOffer(false);
    setHasUserSent(true);
    setActivityTick((n) => n + 1);

    const userMsg: ChatMessage = {
      id: `local-user-${Date.now()}`,
      role: "user",
      content: trimmed,
    };

    const historyForStateless = messages
      .filter((msg) => msg.id !== "greeting-initial")
      .map((msg) => ({ role: msg.role, content: msg.content }));

    setMessages((prev) => [...prev, userMsg]);
    setLoading(true);

    const result = await sendChatMessage({
      message: trimmed,
      history: historyForStateless,
      session,
      visitSource,
    });

    setLoading(false);

    if (!result.ok) {
      setErrorState({ message: result.error, whatsappUrl: result.whatsappUrl });
      return;
    }

    const { data } = result;
    const assistantMsg: ChatMessage = {
      id: `local-assistant-${Date.now()}`,
      role: "assistant",
      content: data.reply,
    };
    setMessages((prev) => [...prev, assistantMsg]);

    let nextSession = session;
    if (data.session && (import.meta.env.FAUZI_CF || data.session.token)) {
      nextSession = {
        id: data.session.id,
        referenceNumber: data.session.referenceNumber,
        token: import.meta.env.FAUZI_CF ? undefined : data.session.token,
        retainUntil: data.session.retainUntil,
      };
      saveStoredSession(nextSession);
      setSession(nextSession);
    }

    const confirmed = data.summary?.isConfirmed === true;
    const stage: ConsultationStage =
      data.summary?.stage ?? (confirmed ? "confirmed" : "collecting");
    const nextSummary = confirmed ? data.summary?.text ?? summaryText : "";

    setConsultationStage(stage);
    setIsConfirmed(confirmed);
    setSummaryText(nextSummary);
    setActivePrices(data.activePrices ?? []);
    setActivityTick((n) => n + 1);

    const safeWaUrl = buildWhatsAppHandoffUrl({
      referenceNumber: nextSession?.referenceNumber ?? data.session?.referenceNumber,
      summaryText: confirmed ? nextSummary : undefined,
      sessionToken: nextSession?.token,
    });
    setWaUrl(safeWaUrl);
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    void submitMessage();
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      void submitMessage();
    }
  }

  const idleWaUrl = buildWhatsAppHandoffUrl({
    referenceNumber: session?.referenceNumber,
    sessionToken: session?.token,
  });

  const isWidget = mode === "widget";

  return (
    <div
      className={`flex flex-col bg-white overflow-hidden ${
        isWidget
          ? "h-full w-full sm:rounded-3xl sm:border sm:border-navy/12 sm:shadow-elegant"
          : "h-full w-full max-w-3xl mx-auto md:rounded-3xl md:border md:border-navy/12 md:shadow-elegant"
      }`}
    >
      {/* Header navy & oranye sesuai identitas Fauzi Transindo */}
      <header className="shrink-0 bg-navy text-white px-4 py-3.5 md:px-5 flex items-center justify-between gap-3 border-b border-white/10">
        <div className="flex items-center gap-3 min-w-0">
          <div className="size-10 shrink-0 rounded-2xl bg-white p-1.5 grid place-items-center shadow-sm">
            <img
              src={logoUrl}
              alt="Fauzi Transindo"
              className="h-full w-auto object-contain"
            />
          </div>
          <div className="min-w-0">
            <div className="font-display font-bold text-sm md:text-[15px] leading-tight truncate flex items-center gap-2">
              <span>{config?.assistantName ?? "Konsultasi Fauzi Transindo"}</span>
              <span className="inline-block size-2 rounded-full bg-orange shrink-0" aria-hidden />
            </div>
            <div className="text-[11px] text-white/75 truncate">
              {session?.referenceNumber
                ? `Ref: ${session.referenceNumber}`
                : "Sewa satu armada FTL dengan sopir"}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {isWidget && (
            <Link
              to="/chat"
              title="Buka halaman penuh"
              aria-label="Buka halaman chat penuh"
              className="grid size-9 place-items-center rounded-xl text-white/80 hover:text-white hover:bg-white/10 transition-colors"
            >
              <ExternalLink className="size-4" />
            </Link>
          )}
          {featureEnabled && (
            <>
              <button
                type="button"
                onClick={handleStartNewChat}
                title="Percakapan baru"
                aria-label="Mulai percakapan baru"
                className="grid size-9 place-items-center rounded-xl text-white/80 hover:text-white hover:bg-white/10 transition-colors"
              >
                <RotateCcw className="size-4" />
              </button>
              {session && (
                <button
                  type="button"
                  onClick={() => void handleDeleteHistory()}
                  title="Hapus riwayat"
                  aria-label="Hapus riwayat konsultasi"
                  className="grid size-9 place-items-center rounded-xl text-white/80 hover:text-orange hover:bg-white/10 transition-colors"
                >
                  <Trash2 className="size-4" />
                </button>
              )}
            </>
          )}
          {isWidget && onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup jendela chat"
              className="grid size-9 place-items-center rounded-xl text-white/80 hover:text-white hover:bg-white/10 transition-colors"
            >
              <X className="size-5" />
            </button>
          )}
        </div>
      </header>

      {/* Pemberitahuan penyimpanan riwayat */}
      <div className="shrink-0 bg-orange-soft border-b border-orange/20 px-4 py-2 flex items-start gap-2 text-[11.5px] leading-snug text-navy/85">
        <ShieldCheck className="size-3.5 text-orange shrink-0 mt-0.5" />
        <span>
          {import.meta.env.FAUZI_PREVIEW
            ? "Preview uji. Gunakan data fiktif saja. Percakapan tersimpan di D1 dan ringkasan ditampilkan setelah Anda mengonfirmasi selesai."
            : "Riwayat konsultasi disimpan sementara agar tim kami dapat menindaklanjuti kebutuhan Anda. Anda dapat menghapus riwayat kapan saja."}
        </span>
      </div>

      {/* Isi percakapan */}
      <div
        className="flex-1 overflow-y-auto px-4 py-4 md:px-5 space-y-3.5 bg-gradient-to-b from-navy-soft/60 to-white"
        role="log"
        aria-live="polite"
      >
        {!chatEnabled ? (
          <div className="rounded-2xl border border-navy/10 bg-white p-5 shadow-card text-center space-y-3 my-4">
            <div className="mx-auto grid size-12 place-items-center rounded-2xl bg-navy-soft text-navy">
              <MessageCircle className="size-6" />
            </div>
            <h2 className="font-display font-bold text-navy text-base">
              Asisten Chat Sedang Dinonaktifkan
            </h2>
            <p className="text-sm text-muted-foreground leading-relaxed">
              Untuk konsultasi armada dan penawaran pengiriman, tim kami siap melayani langsung
              melalui WhatsApp ({SITE.waNumberDisplay}).
            </p>
            <a
              href={config?.whatsappUrl ?? buildWhatsAppHandoffUrl({})}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-2 rounded-full bg-[var(--whatsapp)] text-white px-5 py-3 text-sm font-semibold shadow-card hover:opacity-95 transition-opacity"
            >
              <MessageCircle className="size-4" />
              Lanjutkan via WhatsApp
            </a>
          </div>
        ) : (
          <>
            {statusNotice && (
              <div className="rounded-xl bg-navy-soft border border-navy/10 px-3 py-2 text-xs text-navy/80 text-center">
                {statusNotice}
              </div>
            )}

            {hydrating && (
              <div className="flex items-center justify-center gap-2 text-xs text-muted-foreground py-2">
                <Loader2 className="size-3.5 animate-spin text-orange" />
                Memuat riwayat konsultasi Anda...
              </div>
            )}

            {messages.map((msg) => {
              const isUser = msg.role === "user";
              return (
                <div
                  key={msg.id}
                  className={`flex ${isUser ? "justify-end" : "justify-start"}`}
                >
                  <div
                    className={`max-w-[85%] rounded-2xl px-4 py-3 text-[14px] leading-relaxed whitespace-pre-wrap break-words shadow-sm ${
                      isUser
                        ? "bg-navy text-white rounded-br-md"
                        : "bg-white text-foreground border border-navy/10 rounded-bl-md"
                    }`}
                  >
                    {msg.id === "greeting-initial" ? greeting : msg.content}
                  </div>
                </div>
              );
            })}

            {loading && (
              <div className="flex justify-start">
                <div className="inline-flex items-center gap-2 rounded-2xl rounded-bl-md bg-white border border-navy/10 px-4 py-3 text-sm text-muted-foreground shadow-sm">
                  <Loader2 className="size-4 animate-spin text-orange" />
                  Mengetik balasan...
                </div>
              </div>
            )}

            {/* Tarif aktif yang sudah disetujui admin (jika ada) */}
            {activePrices.length > 0 && (
              <div className="rounded-2xl border border-orange/30 bg-orange-soft/70 p-4 space-y-2.5 shadow-card">
                <div className="text-[11px] font-bold tracking-[0.14em] text-orange uppercase">
                  Tarif Aktif Resmi Admin
                </div>
                {activePrices.map((price) => (
                  <div
                    key={price.priceCode}
                    className="rounded-xl bg-white border border-orange/20 p-3 text-xs space-y-1"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 font-display font-bold text-navy">
                      <span>
                        {price.fleetName ?? formatFleetLabel(price.fleetCode)} • {price.originRegion} →{" "}
                        {price.destinationRegion}
                      </span>
                      <span className="text-orange">{formatIdr(price.priceIdr)}{price.billingMode === "harian" ? " / hari" : price.billingMode === "drop" ? " / drop" : ""}</span>
                    </div>
                    {price.coverageArea && <p className="text-muted-foreground">Cakupan: {price.coverageArea}</p>}
                    <p className="text-muted-foreground leading-relaxed whitespace-pre-line">
                      <strong className="text-navy">S&amp;K:</strong> {price.termsAndConditions}
                    </p>
                    <div className="text-[10.5px] text-muted-foreground">
                      Berlaku {price.effectiveFrom}
                      {price.effectiveTo ? ` s.d. ${price.effectiveTo}` : ""}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Tombol konfirmasi selesai (hanya aksi; tanpa ringkasan sementara) */}
            {hasUserSent && !isConfirmed && !loading && !errorState && (
              <div className="flex justify-start">
                <button
                  type="button"
                  data-testid="confirm-finish-button"
                  onClick={() => void submitMessage("Sudah selesai, siapkan ringkasan.")}
                  className={
                    consultationStage === "awaiting_confirmation"
                      ? "inline-flex items-center gap-2 rounded-xl bg-orange text-white px-4 py-2.5 text-xs font-semibold shadow-orange hover:brightness-95 transition-all"
                      : "inline-flex items-center gap-1.5 rounded-xl border border-navy/15 bg-white text-navy px-3.5 py-2 text-xs font-semibold hover:bg-navy-soft/60 transition-colors"
                  }
                >
                  <CheckCircle2 className="size-4" />
                  {consultationStage === "awaiting_confirmation"
                    ? "Konfirmasi Selesai & Tampilkan Ringkasan"
                    : "Selesai Konsultasi & Siapkan Ringkasan"}
                </button>
              </div>
            )}

            {/* Tawaran lanjut ke WhatsApp setelah 2 menit tidak aktif (TANPA ringkasan otomatis) */}
            {hasUserSent && !isConfirmed && showIdleOffer && !errorState && (
              <div
                data-testid="inactivity-whatsapp-offer"
                className="rounded-2xl border border-navy/12 bg-white p-4 shadow-card space-y-2.5"
              >
                <div className="flex items-start gap-2 text-xs text-navy leading-relaxed">
                  <Clock className="size-4 text-orange shrink-0 mt-0.5" />
                  <span>
                    Sepertinya percakapan sedang jeda. Jika lebih nyaman, Anda bisa langsung
                    melanjutkan konsultasi bersama tim kami melalui WhatsApp atau tetap melanjutkan
                    chat di sini kapan saja.
                  </span>
                </div>
                <a
                  href={idleWaUrl}
                  onClick={() => trackChatWhatsAppClick(session)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[var(--whatsapp)] text-white px-4 py-2.5 text-sm font-semibold shadow-card hover:opacity-95 transition-opacity"
                >
                  <MessageCircle className="size-4" strokeWidth={2.4} />
                  Lanjutkan Konsultasi via WhatsApp
                </a>
              </div>
            )}

            {/* Ringkasan & tombol Lanjutkan via WhatsApp HANYA setelah konsumen mengonfirmasi selesai */}
            {hasUserSent && !errorState && isConfirmed && summaryText && (
              <div
                data-testid="final-summary-card"
                className="rounded-2xl border border-navy/12 bg-white p-4 shadow-card space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="text-[11px] font-bold tracking-[0.14em] text-navy uppercase">
                    Ringkasan Konsultasi Siap
                  </span>
                  {session?.referenceNumber && (
                    <span className="rounded-full bg-navy-soft px-2.5 py-0.5 text-[11px] font-semibold text-navy">
                      {session.referenceNumber}
                    </span>
                  )}
                </div>
                <p className="text-xs text-muted-foreground whitespace-pre-wrap leading-relaxed break-words">
                  {summaryText}
                </p>
                {activePrices.length === 0 && (
                  <p className="text-[11.5px] text-navy/75">
                    Tarif final ditetapkan manual oleh admin melalui WhatsApp sesuai detail muatan
                    dan rute.
                  </p>
                )}
                <a
                  href={waUrl}
                  onClick={() => trackChatWhatsAppClick(session)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[var(--whatsapp)] text-white px-4 py-2.5 text-sm font-semibold shadow-card hover:opacity-95 transition-opacity"
                >
                  <MessageCircle className="size-4" strokeWidth={2.4} />
                  Lanjutkan via WhatsApp
                </a>
              </div>
            )}

            {/* Fallback ramah saat backend gagal / timeout / offline */}
            {errorState && (
              <div className="rounded-2xl border border-orange/35 bg-orange-soft p-4 space-y-2.5 shadow-card">
                <div className="flex items-start gap-2.5 text-sm text-navy">
                  <AlertCircle className="size-4 text-orange shrink-0 mt-0.5" />
                  <span>{errorState.message}</span>
                </div>
                <a
                  href={errorState.whatsappUrl}
                  onClick={() => trackChatWhatsAppClick(session)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[var(--whatsapp)] text-white px-4 py-2.5 text-sm font-semibold shadow-card hover:opacity-95 transition-opacity"
                >
                  <MessageCircle className="size-4" strokeWidth={2.4} />
                  Lanjutkan via WhatsApp
                </a>
              </div>
            )}

            <div ref={endRef} />
          </>
        )}
      </div>

      {/* Composer input pesan */}
      {chatEnabled && (
        <form
          onSubmit={handleSubmit}
          className="shrink-0 border-t border-border bg-white p-3 md:p-4 pb-[calc(0.75rem+env(safe-area-inset-bottom))]"
        >
          <div className="flex items-end gap-2">
            <textarea
              ref={textareaRef}
              value={input}
              onChange={(event) => {
                setInput(event.target.value);
                if (showIdleOffer) setShowIdleOffer(false);
                if (hasUserSent && !isConfirmed) setActivityTick((n) => n + 1);
              }}
              onKeyDown={handleKeyDown}
              rows={1}
              maxLength={2000}
              disabled={loading || checkingConfig}
              placeholder="Ceritakan barang, alamat tertulis, atau tempel tautan Google Maps..."
              aria-label="Tulis pesan konsultasi"
              className="flex-1 resize-none rounded-2xl border border-navy/15 bg-navy-soft/40 px-4 py-3 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-orange focus:bg-white max-h-32 min-h-[46px] transition-colors disabled:opacity-60"
            />
            <button
              type="submit"
              disabled={loading || checkingConfig || !input.trim()}
              aria-label="Kirim pesan"
              className="grid size-[46px] shrink-0 place-items-center rounded-2xl bg-orange text-white shadow-orange hover:brightness-95 transition-all disabled:opacity-45 disabled:shadow-none"
            >
              {loading ? <Loader2 className="size-5 animate-spin" /> : <Send className="size-5" />}
            </button>
          </div>
          <div className="mt-2 flex items-center justify-between gap-2 text-[11px] text-muted-foreground px-1">
            <span>Enter untuk kirim • Shift+Enter baris baru • Boleh tempel link Google Maps</span>
          </div>
        </form>
      )}
    </div>
  );
}
