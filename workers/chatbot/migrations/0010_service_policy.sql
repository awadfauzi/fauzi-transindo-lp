-- S&K harian yang telah disetujui. Pertahankan riwayat tarif lama, saring saat dibaca.
CREATE VIEW eligible_selling_scopes AS
SELECT id FROM selling_prices
WHERE billing_mode = 'drop' OR (
  billing_mode = 'harian'
  AND fleet_code NOT IN ('cdd_dobel_box', 'cdd_dobel_bak')
  AND (
    fleet_code IN ('granmax_box', 'cde_engkel_box')
    OR instr(lower(origin_region || ' ' || destination_region || ' ' || coalesce(coverage_area, '')), 'bandung') = 0
  )
);

CREATE TRIGGER selling_scope_guard
AFTER UPDATE ON selling_prices
WHEN NEW.is_active = 1 AND NOT EXISTS (SELECT 1 FROM eligible_selling_scopes WHERE id = NEW.id)
BEGIN
  SELECT RAISE(ABORT, 'selling_scope_forbidden');
END;

DROP VIEW public_active_selling_prices;
CREATE VIEW public_active_selling_prices AS
SELECT price.price_code, price.service_category, price.fleet_code, fleet.name AS fleet_name,
       price.origin_region, price.destination_region, price.billing_mode, price.coverage_area,
       price.price_idr, price.terms_and_conditions, price.effective_from, price.effective_to
FROM selling_prices AS price JOIN fleet_types AS fleet ON fleet.code = price.fleet_code
JOIN eligible_selling_scopes AS scope ON scope.id = price.id
WHERE price.is_active = 1 AND price.approved_by IS NOT NULL AND price.approved_at IS NOT NULL
  AND fleet.is_active = 1
  AND COALESCE(length(trim(price.terms_included)), 0) >= 5
  AND COALESCE(length(trim(price.terms_excluded)), 0) >= 5
  AND COALESCE(length(trim(price.terms_conditions)), 0) >= 5;
