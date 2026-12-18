-- Parejas de Reyma que viajan con las mismas cajas en cada furgón.
-- Una sola fila. Si no existe, la pantalla usa la pareja inicial
-- 77201014 + 77201041. Una fila con arreglo vacío quiere decir ninguna.
-- Aplicar a mano en el editor SQL. Idempotente.

CREATE TABLE IF NOT EXISTS reyma_lista_pareja (
  id          INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  parejas     JSONB NOT NULL,
  autor       VARCHAR(500) NOT NULL,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE reyma_lista_pareja ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS reyma_lista_pareja_read ON reyma_lista_pareja;
CREATE POLICY reyma_lista_pareja_read ON reyma_lista_pareja FOR SELECT USING (auth_role() IS NOT NULL);
DROP POLICY IF EXISTS reyma_lista_pareja_service ON reyma_lista_pareja;
CREATE POLICY reyma_lista_pareja_service ON reyma_lista_pareja FOR ALL USING (auth.role() = 'service_role');

GRANT SELECT ON reyma_lista_pareja TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON reyma_lista_pareja TO service_role;
