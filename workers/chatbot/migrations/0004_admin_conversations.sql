ALTER TABLE chat_sessions ADD COLUMN consultation_complete INTEGER NOT NULL DEFAULT 0
  CHECK (consultation_complete IN (0, 1));

-- Ringkasan historis Tahap 6 memakai satu baris tetap untuk masing-masing detail.
UPDATE chat_sessions
SET consultation_complete = 1
WHERE origin_city IS NOT NULL AND destination_city IS NOT NULL AND cargo_summary IS NOT NULL
  AND instr(consultation_summary, char(10) || 'Ukuran/Jumlah/Tonase: ') > 0
  AND instr(consultation_summary, char(10) || 'Jadwal: ') > 0
  AND instr(consultation_summary, char(10) || 'Tenaga muat/bongkar: ') > 0;

ALTER TABLE chat_session_admin_notes ADD COLUMN updated_at TEXT;
ALTER TABLE chat_session_admin_notes ADD COLUMN updated_by TEXT;

CREATE TABLE chat_whatsapp_clicks (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES chat_sessions(id) ON DELETE CASCADE,
  clicked_at TEXT NOT NULL
);

CREATE INDEX idx_chat_whatsapp_clicks_date ON chat_whatsapp_clicks (clicked_at);
CREATE INDEX idx_chat_whatsapp_clicks_session ON chat_whatsapp_clicks (session_id, clicked_at DESC);
