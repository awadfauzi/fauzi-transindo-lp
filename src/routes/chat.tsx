import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft, MessageCircle } from "lucide-react";

import { ChatPanel } from "@/components/chat/ChatPanel";
import { SITE, waLink } from "@/lib/site";

export const Route = createFileRoute("/chat")({
  head: () => ({
    meta: [
      { title: "Konsultasi Pengiriman & Sewa Armada | Fauzi Transindo" },
      {
        name: "description",
        content:
          "Ceritakan kebutuhan sewa mobil box atau truk dengan sopir (FTL) Anda melalui asisten konsultasi Fauzi Transindo.",
      },
      { property: "og:title", content: "Konsultasi Chat | Fauzi Transindo" },
      {
        property: "og:description",
        content: "Konsultasi cepat rute, muatan, jadwal, dan armada FTL Fauzi Transindo.",
      },
      ...(import.meta.env.FAUZI_PREVIEW ? [] : [{ property: "og:url", content: "https://www.kirimbaranglogistik.com/chat" }]),
      { property: "og:type", content: "website" },
    ],
    links: import.meta.env.FAUZI_PREVIEW ? [] : [{ rel: "canonical", href: "https://www.kirimbaranglogistik.com/chat" }],
  }),
  component: ChatPage,
});

function ChatPage() {
  return (
    <main className="h-[100dvh] flex flex-col bg-gradient-to-b from-navy-soft via-background to-navy-soft/50">
      <div className="shrink-0 bg-white/90 backdrop-blur border-b border-navy/10 px-4 py-2.5 md:px-6">
        <div className="max-w-3xl mx-auto flex items-center justify-between gap-3">
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-navy hover:text-orange transition-colors"
          >
            <ArrowLeft className="size-4" />
            <span>Beranda</span>
          </Link>
          <a
            href={waLink()}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--whatsapp)] hover:underline"
          >
            <MessageCircle className="size-3.5" />
            <span>{SITE.waNumberDisplay}</span>
          </a>
        </div>
      </div>

      <div className="flex-1 min-h-0 md:py-5 md:px-4">
        <ChatPanel visitSource="chat_page" mode="page" />
      </div>
    </main>
  );
}
