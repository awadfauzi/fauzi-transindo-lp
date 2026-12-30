-- Revisi draft tidak menggantikan publikasi terakhir sampai disetujui admin.
ALTER TABLE knowledge_base_entries ADD COLUMN fleet_code TEXT REFERENCES fleet_types(code);

CREATE TABLE knowledge_base_revisions (
  sequence INTEGER PRIMARY KEY AUTOINCREMENT,
  entry_id TEXT NOT NULL REFERENCES knowledge_base_entries(id),
  category TEXT NOT NULL,
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  visibility TEXT NOT NULL,
  status TEXT NOT NULL,
  sort_order INTEGER NOT NULL,
  version INTEGER NOT NULL,
  fleet_code TEXT REFERENCES fleet_types(code),
  changed_by TEXT NOT NULL,
  changed_at TEXT NOT NULL
);

INSERT INTO knowledge_base_revisions (
  entry_id, category, title, content, visibility, status, sort_order, version, fleet_code, changed_by, changed_at
)
SELECT id, category, title, content, visibility, status, sort_order, version, fleet_code, updated_by, updated_at
FROM knowledge_base_entries;

CREATE INDEX idx_knowledge_revisions ON knowledge_base_revisions (entry_id, sequence DESC);

CREATE TRIGGER knowledge_after_insert AFTER INSERT ON knowledge_base_entries
BEGIN
  INSERT INTO knowledge_base_revisions (
    entry_id, category, title, content, visibility, status, sort_order, version, fleet_code, changed_by, changed_at
  ) VALUES (
    NEW.id, NEW.category, NEW.title, NEW.content, NEW.visibility, NEW.status, NEW.sort_order,
    NEW.version, NEW.fleet_code, NEW.updated_by, NEW.updated_at
  );
END;

CREATE TRIGGER knowledge_after_update AFTER UPDATE ON knowledge_base_entries
BEGIN
  INSERT INTO knowledge_base_revisions (
    entry_id, category, title, content, visibility, status, sort_order, version, fleet_code, changed_by, changed_at
  ) VALUES (
    NEW.id, NEW.category, NEW.title, NEW.content, NEW.visibility, NEW.status, NEW.sort_order,
    NEW.version, NEW.fleet_code, NEW.updated_by, NEW.updated_at
  );
END;

DROP VIEW public_approved_knowledge_base;
CREATE VIEW public_approved_knowledge_base AS
SELECT entry.slug, revision.category,
  CASE WHEN revision.category = 'armada' THEN fleet.name ELSE revision.title END AS title,
  CASE WHEN revision.category = 'armada' THEN
    printf('Dimensi: %d × %d × %d cm (P × L × T). Kapasitas: %d kg.',
      fleet.length_cm, fleet.width_cm, fleet.height_cm, fleet.capacity_kg)
    ELSE revision.content END AS content,
  revision.sort_order
FROM knowledge_base_entries AS entry
JOIN knowledge_base_revisions AS revision ON revision.sequence = (
  SELECT sequence FROM knowledge_base_revisions
  WHERE entry_id = entry.id AND status IN ('approved', 'archived')
  ORDER BY sequence DESC LIMIT 1
)
LEFT JOIN fleet_types AS fleet ON fleet.code = revision.fleet_code
WHERE revision.status = 'approved' AND revision.visibility = 'public'
  AND revision.category IN ('layanan', 'area_layanan', 'faq', 'sop_publik', 'syarat_ketentuan', 'armada')
  AND (revision.category != 'armada' OR (fleet.is_active = 1 AND fleet.spec_status = 'verified'));

-- Pengaturan layanan dipisahkan dari pedoman privat dan dari secret server.
CREATE TABLE chatbot_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
  assistant_name TEXT NOT NULL DEFAULT 'Konsultasi Fauzi Transindo',
  whatsapp_number TEXT NOT NULL DEFAULT '6282117207037' CHECK (whatsapp_number = '6282117207037'),
  api_daily_limit INTEGER CHECK (api_daily_limit BETWEEN 0 AND 100000),
  proposed_retention_days INTEGER CHECK (proposed_retention_days BETWEEN 1 AND 3650),
  version INTEGER NOT NULL DEFAULT 1,
  updated_by TEXT,
  updated_at TEXT
);

INSERT INTO chatbot_settings (id) VALUES (1);

CREATE TABLE chatbot_api_usage (
  day TEXT PRIMARY KEY,
  request_count INTEGER NOT NULL CHECK (request_count > 0)
);
