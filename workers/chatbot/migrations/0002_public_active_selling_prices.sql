-- Tahap 6: View publik eksplisit untuk tarif jual yang sudah diaktifkan manual oleh admin.
-- Hanya menampilkan kolom aman untuk pelanggan; tanpa metadata admin, cost, mitra, atau harga beli vendor.

CREATE VIEW IF NOT EXISTS public_active_selling_prices AS
SELECT
  price_code,
  service_category,
  fleet_code,
  origin_region,
  destination_region,
  price_idr,
  terms_and_conditions,
  effective_from,
  effective_to
FROM selling_prices
WHERE is_active = 1
  AND approved_by IS NOT NULL
  AND approved_at IS NOT NULL
ORDER BY service_category ASC, fleet_code ASC, origin_region ASC, destination_region ASC;
