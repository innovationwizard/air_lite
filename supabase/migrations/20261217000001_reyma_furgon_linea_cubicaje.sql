-- m³ por caja en cada línea de la semana.
--
-- El almacén de la semana lee y escribe `reyma_furgon_linea.cubicaje`.
-- La tabla se creó sin esa columna. Aplicar a mano en el editor SQL.
-- Idempotente: en la base donde ya corrió, no cambia los valores cargados.

ALTER TABLE reyma_furgon_linea
  ADD COLUMN IF NOT EXISTS cubicaje NUMERIC(12,6);

UPDATE reyma_furgon_linea AS l
SET cubicaje = p.cubicaje
FROM reyma_products AS p
WHERE l.codigo = p.codigo
  AND l.cubicaje IS NULL;

ALTER TABLE reyma_furgon_linea
  ALTER COLUMN cubicaje SET NOT NULL;

COMMENT ON COLUMN reyma_furgon_linea.cubicaje IS
  'm³ por caja al armar la línea. El mismo cubicaje del modelo.';
