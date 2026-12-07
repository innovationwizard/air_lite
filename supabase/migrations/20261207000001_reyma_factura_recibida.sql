-- Una guía sale de Tránsito cuando ya se recibió.
-- La carga nueva nace en tránsito (recibida = false).
-- Las guías que el archivo del 7 de diciembre ya marca RECIBIDO quedan recibidas.
-- Aplicar a mano en el editor SQL, antes de que el código nuevo lea la columna.

ALTER TABLE reyma_facturas_pdf
  ADD COLUMN IF NOT EXISTS recibida BOOLEAN NOT NULL DEFAULT false;

UPDATE reyma_facturas_pdf
SET recibida = true
WHERE substring(guia from '^G-[0-9]+') IN (
  'G-318', 'G-319', 'G-321', 'G-323', 'G-324', 'G-325', 'G-326',
  'G-327', 'G-328', 'G-329', 'G-330', 'G-331', 'G-332', 'G-333',
  'G-334', 'G-339', 'G-340', 'G-341', 'G-343', 'G-344', 'G-345',
  'G-346', 'G-347', 'G-348', 'G-349', 'G-350'
);

UPDATE reyma_facturas_pdf AS p
SET recibida = true
FROM reyma_furgon AS f
WHERE f.folio_fiscal = p.folio_fiscal
  AND f.estado = 'recibido';

COMMENT ON COLUMN reyma_facturas_pdf.recibida IS
  'La guía ya se recibió. Sale de Tránsito. Una factura nueva nace en false.';
