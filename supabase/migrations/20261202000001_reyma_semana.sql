-- Semana de despacho de Reyma: el furgón como documento, no como JSON.
--
-- `packLines` sigue proponiendo. Estas tablas guardan lo que Alexis manda,
-- la factura que cierra cada furgón (una sola) y, cuando él los escribe, la
-- meta de volumen y la zona de cobertura de un código.
--
-- Aplicar a mano en el editor SQL. Idempotente.

CREATE TABLE IF NOT EXISTS reyma_semana (
  id            UUID PRIMARY KEY DEFAULT uuidv7(),
  corte         DATE NOT NULL UNIQUE,
  estado        VARCHAR(12) NOT NULL CHECK (estado IN ('abierta', 'enviada', 'cerrada')),
  capacidad_m3  NUMERIC(10,2) NOT NULL CHECK (capacidad_m3 > 0),
  dias          TEXT[] NOT NULL,
  max_por_dia   INTEGER NOT NULL CHECK (max_por_dia >= 1),
  autor         VARCHAR(500) NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  enviada_at    TIMESTAMPTZ,
  cerrada_at    TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS reyma_furgon (
  id            UUID PRIMARY KEY DEFAULT uuidv7(),
  semana_id     UUID NOT NULL REFERENCES reyma_semana(id) ON DELETE CASCADE,
  numero        INTEGER NOT NULL,
  dia           VARCHAR(20),
  dedicado      BOOLEAN NOT NULL DEFAULT false,
  destino       VARCHAR(40) NOT NULL DEFAULT 'bodega-san-jose',
  cliente       VARCHAR(200),
  estado        VARCHAR(12) NOT NULL CHECK (estado IN ('propuesto', 'editado', 'enviado', 'facturado', 'recibido')),
  folio_fiscal  VARCHAR(36) UNIQUE,
  recibido_el   DATE,
  nota          TEXT,
  UNIQUE (semana_id, numero),
  CHECK (destino <> 'entrega-directa' OR (cliente IS NOT NULL AND length(btrim(cliente)) > 0))
);

CREATE TABLE IF NOT EXISTS reyma_furgon_linea (
  id                UUID PRIMARY KEY DEFAULT uuidv7(),
  furgon_id         UUID NOT NULL REFERENCES reyma_furgon(id) ON DELETE CASCADE,
  codigo            VARCHAR(20) NOT NULL,
  cajas_propuestas  NUMERIC(12,4) NOT NULL,
  cajas             NUMERIC(12,4) NOT NULL,
  UNIQUE (furgon_id, codigo)
);

CREATE INDEX IF NOT EXISTS idx_reyma_furgon_semana ON reyma_furgon (semana_id, numero);

CREATE TABLE IF NOT EXISTS reyma_meta_volumen (
  id               UUID PRIMARY KEY DEFAULT uuidv7(),
  codigo           VARCHAR(20),
  nombre           VARCHAR(200) NOT NULL,
  mes              DATE NOT NULL,
  meta_cajas       NUMERIC(12,4) NOT NULL CHECK (meta_cajas >= 0),
  descuento_tipo   VARCHAR(20) NOT NULL CHECK (descuento_tipo IN ('porcentaje', 'por_caja')),
  descuento_valor  NUMERIC(12,4) NOT NULL,
  autor            VARCHAR(500) NOT NULL,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (nombre, mes)
);

CREATE TABLE IF NOT EXISTS reyma_cobertura_override (
  codigo      VARCHAR(20) PRIMARY KEY,
  semanas     NUMERIC(6,2) NOT NULL CHECK (semanas > 0),
  autor       VARCHAR(500) NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE reyma_semana ENABLE ROW LEVEL SECURITY;
ALTER TABLE reyma_furgon ENABLE ROW LEVEL SECURITY;
ALTER TABLE reyma_furgon_linea ENABLE ROW LEVEL SECURITY;
ALTER TABLE reyma_meta_volumen ENABLE ROW LEVEL SECURITY;
ALTER TABLE reyma_cobertura_override ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS reyma_semana_read ON reyma_semana;
CREATE POLICY reyma_semana_read ON reyma_semana FOR SELECT USING (auth_role() IS NOT NULL);
DROP POLICY IF EXISTS reyma_semana_service ON reyma_semana;
CREATE POLICY reyma_semana_service ON reyma_semana FOR ALL USING (auth.role() = 'service_role');

DROP POLICY IF EXISTS reyma_furgon_read ON reyma_furgon;
CREATE POLICY reyma_furgon_read ON reyma_furgon FOR SELECT USING (auth_role() IS NOT NULL);
DROP POLICY IF EXISTS reyma_furgon_service ON reyma_furgon;
CREATE POLICY reyma_furgon_service ON reyma_furgon FOR ALL USING (auth.role() = 'service_role');

DROP POLICY IF EXISTS reyma_furgon_linea_read ON reyma_furgon_linea;
CREATE POLICY reyma_furgon_linea_read ON reyma_furgon_linea FOR SELECT USING (auth_role() IS NOT NULL);
DROP POLICY IF EXISTS reyma_furgon_linea_service ON reyma_furgon_linea;
CREATE POLICY reyma_furgon_linea_service ON reyma_furgon_linea FOR ALL USING (auth.role() = 'service_role');

DROP POLICY IF EXISTS reyma_meta_volumen_read ON reyma_meta_volumen;
CREATE POLICY reyma_meta_volumen_read ON reyma_meta_volumen FOR SELECT USING (auth_role() IS NOT NULL);
DROP POLICY IF EXISTS reyma_meta_volumen_service ON reyma_meta_volumen;
CREATE POLICY reyma_meta_volumen_service ON reyma_meta_volumen FOR ALL USING (auth.role() = 'service_role');

DROP POLICY IF EXISTS reyma_cobertura_override_read ON reyma_cobertura_override;
CREATE POLICY reyma_cobertura_override_read ON reyma_cobertura_override FOR SELECT USING (auth_role() IS NOT NULL);
DROP POLICY IF EXISTS reyma_cobertura_override_service ON reyma_cobertura_override;
CREATE POLICY reyma_cobertura_override_service ON reyma_cobertura_override FOR ALL USING (auth.role() = 'service_role');

GRANT SELECT ON reyma_semana, reyma_furgon, reyma_furgon_linea, reyma_meta_volumen, reyma_cobertura_override TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON reyma_semana, reyma_furgon, reyma_furgon_linea, reyma_meta_volumen, reyma_cobertura_override TO service_role;

-- Lectura para quien ya ve el modelo. Escritura para quien ya carga facturas.
-- El asterisco cubre /semana y /semana/furgon/… 
INSERT INTO route_permissions (role, route_pattern, methods, description) VALUES
  ('compras_internacionales', '/api/compras-internacionales/reyma/semana*', ARRAY['GET','POST','PATCH'],
   'Semana de despacho Reyma'),
  ('gerencia', '/api/compras-internacionales/reyma/semana*', ARRAY['GET','POST','PATCH'],
   'Semana de despacho Reyma'),
  ('admin', '/api/compras-internacionales/reyma/semana*', ARRAY['GET','POST','PATCH'],
   'Semana de despacho Reyma'),
  ('ceo', '/api/compras-internacionales/reyma/semana*', ARRAY['GET'],
   'Semana de despacho Reyma, sólo lectura'),
  ('sales_manager', '/api/compras-internacionales/reyma/semana*', ARRAY['GET'],
   'Semana de despacho Reyma, sólo lectura')
ON CONFLICT (role, route_pattern) DO UPDATE SET
  methods = EXCLUDED.methods,
  description = EXCLUDED.description;
