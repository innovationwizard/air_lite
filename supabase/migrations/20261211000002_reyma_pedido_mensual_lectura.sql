-- The monthly order is read back on a later visit of the same month.
-- Writers already POST /api/compras-internacionales/reyma/pedido.
-- Without GET, check_route_access rejects the read and the tab cannot
-- show the saved cajas. ceo and sales_manager stay read-only.

INSERT INTO route_permissions (role, route_pattern, methods, description) VALUES
  ('compras_internacionales', '/api/compras-internacionales/reyma/pedido', '{GET,POST}',
   'Pedido mensual (orden global)'),
  ('gerencia', '/api/compras-internacionales/reyma/pedido', '{GET,POST}',
   'Pedido mensual (orden global)'),
  ('admin', '/api/compras-internacionales/reyma/pedido', '{GET,POST}',
   'Pedido mensual (orden global)'),
  ('ceo', '/api/compras-internacionales/reyma/pedido', '{GET}',
   'Pedido mensual — lectura de las cajas guardadas'),
  ('sales_manager', '/api/compras-internacionales/reyma/pedido', '{GET}',
   'Pedido mensual — lectura de las cajas guardadas')
ON CONFLICT (role, route_pattern) DO UPDATE SET
  methods = CASE
    WHEN route_permissions.role IN ('ceo', 'sales_manager') THEN '{GET}'::varchar[]
    ELSE '{GET,POST}'::varchar[]
  END,
  description = EXCLUDED.description;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM route_permissions
     WHERE route_pattern = '/api/compras-internacionales/reyma/pedido'
       AND role = 'compras_internacionales'
       AND 'GET' = ANY(methods)
       AND 'POST' = ANY(methods)
  ) THEN
    RAISE EXCEPTION 'compras_internacionales no quedó con GET y POST en el pedido mensual';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM route_permissions
     WHERE route_pattern = '/api/compras-internacionales/reyma/pedido'
       AND role = 'ceo'
       AND methods = '{GET}'
  ) THEN
    RAISE EXCEPTION 'ceo no quedó con sólo GET en el pedido mensual';
  END IF;
END $$;
