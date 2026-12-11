-- The monthly baseline is the clock, not a row someone typed once.
-- reyma_po_lineas gains the month the sync assigned, in America/Guatemala.
-- A line with no month is an old snapshot (the August seed) and is not a baseline.

ALTER TABLE reyma_po_lineas ADD COLUMN IF NOT EXISTS mes DATE;

CREATE INDEX IF NOT EXISTS idx_reyma_po_lineas_sync_mes
  ON reyma_po_lineas (sync_id, mes);
