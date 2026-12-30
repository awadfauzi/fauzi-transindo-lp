-- Tahap 7.4C: persetujuan terpisah dari penyimpanan dan revisi tarif.
ALTER TABLE selling_prices ADD COLUMN billing_mode TEXT NOT NULL DEFAULT 'drop'
  CHECK (billing_mode IN ('drop', 'harian'));
ALTER TABLE selling_prices ADD COLUMN coverage_area TEXT;
ALTER TABLE selling_prices ADD COLUMN terms_included TEXT;
ALTER TABLE selling_prices ADD COLUMN terms_excluded TEXT;
ALTER TABLE selling_prices ADD COLUMN terms_conditions TEXT;

CREATE INDEX idx_selling_price_approval_scope ON selling_prices (
  lower(trim(origin_region)), lower(trim(destination_region)), fleet_code, service_category, billing_mode,
  is_active, effective_from, effective_to
);

-- Cakupan opsional tidak mengecualikan konflik. Satu rute/kategori/periode hanya punya satu tarif.
CREATE TRIGGER selling_price_guard_insert
BEFORE INSERT ON selling_prices
WHEN NEW.is_active = 1
BEGIN
  SELECT RAISE(ABORT, 'selling_price_must_start_as_draft');
END;

CREATE TRIGGER selling_price_guard_update
BEFORE UPDATE ON selling_prices
WHEN NEW.is_active = 1
BEGIN
  SELECT RAISE(ABORT, 'selling_price_invalid_terms') WHERE
    COALESCE(length(trim(NEW.terms_included)), 0) < 5
    OR COALESCE(length(trim(NEW.terms_excluded)), 0) < 5
    OR COALESCE(length(trim(NEW.terms_conditions)), 0) < 5
    OR NEW.price_idr <= 0
    OR COALESCE(date(NEW.effective_from, '+0 days'), '') <> NEW.effective_from
    OR (NEW.effective_to IS NOT NULL AND COALESCE(date(NEW.effective_to, '+0 days'), '') <> NEW.effective_to)
    OR NOT EXISTS (SELECT 1 FROM fleet_types WHERE code = NEW.fleet_code AND is_active = 1);

  SELECT RAISE(ABORT, 'selling_price_overlap') WHERE EXISTS (
    SELECT 1 FROM selling_prices AS old
    WHERE old.id <> NEW.id AND old.is_active = 1
      AND lower(trim(old.origin_region)) = lower(trim(NEW.origin_region))
      AND lower(trim(old.destination_region)) = lower(trim(NEW.destination_region))
      AND old.fleet_code = NEW.fleet_code AND old.service_category = NEW.service_category
      AND old.billing_mode = NEW.billing_mode
      AND (old.effective_to IS NULL OR old.effective_to >= NEW.effective_from)
      AND (NEW.effective_to IS NULL OR NEW.effective_to >= old.effective_from)
  );
END;

DROP VIEW public_active_selling_prices;
CREATE VIEW public_active_selling_prices AS
SELECT price.price_code, price.service_category, price.fleet_code, fleet.name AS fleet_name,
       price.origin_region, price.destination_region, price.billing_mode, price.coverage_area,
       price.price_idr, price.terms_and_conditions, price.effective_from, price.effective_to
FROM selling_prices AS price JOIN fleet_types AS fleet ON fleet.code = price.fleet_code
WHERE price.is_active = 1 AND price.approved_by IS NOT NULL AND price.approved_at IS NOT NULL
  AND fleet.is_active = 1
  AND COALESCE(length(trim(price.terms_included)), 0) >= 5
  AND COALESCE(length(trim(price.terms_excluded)), 0) >= 5
  AND COALESCE(length(trim(price.terms_conditions)), 0) >= 5;

CREATE TRIGGER selling_price_active_content_immutable
BEFORE UPDATE ON selling_prices
WHEN OLD.is_active = 1 AND NEW.is_active = 1 AND (
  OLD.price_idr IS NOT NEW.price_idr OR OLD.terms_and_conditions IS NOT NEW.terms_and_conditions
  OR OLD.terms_included IS NOT NEW.terms_included OR OLD.terms_excluded IS NOT NEW.terms_excluded
  OR OLD.terms_conditions IS NOT NEW.terms_conditions OR OLD.effective_from IS NOT NEW.effective_from
  OR OLD.effective_to IS NOT NEW.effective_to OR OLD.origin_region IS NOT NEW.origin_region
  OR OLD.destination_region IS NOT NEW.destination_region OR OLD.fleet_code IS NOT NEW.fleet_code
  OR OLD.coverage_area IS NOT NEW.coverage_area OR OLD.billing_mode IS NOT NEW.billing_mode
  OR OLD.service_category IS NOT NEW.service_category
)
BEGIN
  SELECT RAISE(ABORT, 'selling_price_requires_new_approval');
END;
