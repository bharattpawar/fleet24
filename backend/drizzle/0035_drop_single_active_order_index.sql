-- Owner decision: a customer may have several active orders at once (food and grocery,
-- from any shop). Drops the unique index added in 0018 and re-scoped in 0034.
-- Additive/safe: a plain index only; no data is changed.
DROP INDEX IF EXISTS "orders_single_active_per_customer_idx";
