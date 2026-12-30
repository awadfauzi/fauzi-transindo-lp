-- Tahap 7.4B: metadata penawaran dan rantai revisi privat. Baris lama dipertahankan.
ALTER TABLE vendor_buy_prices ADD COLUMN quoted_on TEXT;
ALTER TABLE vendor_buy_prices ADD COLUMN terms_and_conditions TEXT;
ALTER TABLE vendor_buy_prices ADD COLUMN previous_price_id TEXT REFERENCES vendor_buy_prices(id);

CREATE UNIQUE INDEX idx_vendor_buy_prices_previous ON vendor_buy_prices (previous_price_id);
CREATE INDEX idx_vendor_buy_prices_quote_date ON vendor_buy_prices (quoted_on, recorded_at DESC);

ALTER TABLE granmax_cost_entries ADD COLUMN service_category TEXT
  CHECK (service_category IN ('antar_kota','antar_pulau','pindahan_rumah','pindahan_kantor','distribusi','proyek'));
ALTER TABLE granmax_cost_entries ADD COLUMN terms_and_conditions TEXT;
ALTER TABLE granmax_cost_entries ADD COLUMN previous_cost_id TEXT REFERENCES granmax_cost_entries(id);

CREATE UNIQUE INDEX idx_granmax_cost_previous ON granmax_cost_entries (previous_cost_id);
CREATE INDEX idx_granmax_cost_service_date ON granmax_cost_entries (service_category, effective_from DESC);
