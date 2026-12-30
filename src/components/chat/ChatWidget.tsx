import { MessageSquareText } from "lucide-react";
import { useEffect, useState } from "react";

import { ChatPanel } from "@/components/chat/ChatPanel";
import { isChatFeatureEnabled } from "@/lib/chat";

export function ChatWidget() {
  const [open, setOpen] = useState(false);
  const [shiftForMobileBar, setShiftForMobileBar] = useState(false);
  const enabled = isChatFeatureEnabled();

  useEffect(() => {
    if (!enabled) return;
    const onScroll = () => setShiftForMobileBar(window.scrollY > 600);
    onScroll();
    window.addEventListener("scroll", onScroll);
    return () => window.removeEventListener("scroll", onScroll);
  }, [enabled]);

  // Default sakelar fitur mati agar landing page lama tidak berubah bila belum diaktifkan.
  if (!enabled) return null;

  return (
    <>
      {open && (
        <div
          className="fixed inset-0 z-[60] sm:inset-auto sm:bottom-28 sm:right-7 sm:w-[390px] sm:h-[580px] sm:max-h-[calc(100dvh-8.5rem)]"
          role="dialog"
          aria-label="Asisten Chat Fauzi Transindo"
        >
          <ChatPanel visitSource="landing_widget" mode="widget" onClose={() => setOpen(false)} />
        </div>
      )}

      {!open && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="Buka asisten konsultasi chat"
          className={`fixed right-5 md:right-7 z-50 inline-flex items-center gap-2 rounded-full bg-navy text-white border border-orange/40 px-4 py-3 text-sm font-semibold shadow-elegant hover:bg-navy-deep hover:-translate-y-0.5 transition-all ${
            shiftForMobileBar ? "bottom-36 md:bottom-28" : "bottom-22 md:bottom-28"
          }`}
        >
          <span className="grid size-6 place-items-center rounded-full bg-orange text-white shrink-0">
            <MessageSquareText className="size-3.5" strokeWidth={2.5} />
          </span>
          <span>Tanya Asisten</span>
        </button>
      )}
    </>
  );
}
