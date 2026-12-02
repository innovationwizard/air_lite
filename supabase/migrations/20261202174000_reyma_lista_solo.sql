-- Códigos de Reyma que llenan un furgón solos.
-- Una sola fila. Si no existe, la pantalla usa el comodín del modelo.
-- Aplicar a mano en el editor SQL. Idempotente.

CREATE TABLE IF NOT EXISTS reyma_lista_solo (
  id          INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  codigos     TEXT[] NOT NULL,
  autor       VARCHAR(500) NOT NULL,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE reyma_lista_solo ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS reyma_lista_solo_read ON reyma_lista_solo;
CREATE POLICY reyma_lista_solo_read ON reyma_lista_solo FOR SELECT USING (auth_role() IS NOT NULL);
DROP POLICY IF EXISTS reyma_lista_solo_service ON reyma_lista_solo;
CREATE POLICY reyma_lista_solo_service ON reyma_lista_solo FOR ALL USING (auth.role() = 'service_role');

GRANT SELECT ON reyma_lista_solo TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON reyma_lista_solo TO service_role;
