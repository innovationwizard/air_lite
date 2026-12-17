-- Armar y rearmar la semana en una sola escritura.
--
-- El almacén insertaba el furgón y después sus líneas. Si las líneas fallaban,
-- quedaba el furgón vacío. Acá el reemplazo entra junto y sale junto.
-- Aplicar a mano en el editor SQL, después de 20261217000001. Idempotente.
-- La API llama estas funciones con service_role.

CREATE OR REPLACE FUNCTION reyma_guardar_propuesta(
  p_corte date,
  p_capacidad numeric,
  p_dias text[],
  p_max_por_dia integer,
  p_autor text,
  p_furgones jsonb
) RETURNS uuid
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_id uuid;
  v_estado varchar;
  v_furgon jsonb;
  v_furgon_id uuid;
BEGIN
  SELECT id, estado INTO v_id, v_estado
  FROM reyma_semana
  WHERE corte = p_corte
  FOR UPDATE;

  IF v_id IS NOT NULL THEN
    IF v_estado <> 'abierta' OR EXISTS (
      SELECT 1 FROM reyma_furgon
      WHERE semana_id = v_id AND folio_fiscal IS NOT NULL
    ) THEN
      RAISE EXCEPTION 'Esa semana ya se envió o ya tiene factura. Editá las líneas, no la rearmes.'
        USING ERRCODE = 'P0001';
    END IF;

    DELETE FROM reyma_furgon WHERE semana_id = v_id;

    UPDATE reyma_semana
    SET capacidad_m3 = p_capacidad,
        dias = p_dias,
        max_por_dia = p_max_por_dia
    WHERE id = v_id;
  ELSE
    INSERT INTO reyma_semana (corte, estado, capacidad_m3, dias, max_por_dia, autor)
    VALUES (p_corte, 'abierta', p_capacidad, p_dias, p_max_por_dia, p_autor)
    RETURNING id INTO v_id;
  END IF;

  FOR v_furgon IN
    SELECT value FROM jsonb_array_elements(COALESCE(p_furgones, '[]'::jsonb))
  LOOP
    INSERT INTO reyma_furgon (semana_id, numero, dia, dedicado, destino, estado)
    VALUES (
      v_id,
      (v_furgon->>'no')::integer,
      NULLIF(v_furgon->>'dia', ''),
      COALESCE((v_furgon->>'dedicado')::boolean, false),
      'bodega-san-jose',
      'propuesto'
    )
    RETURNING id INTO v_furgon_id;

    INSERT INTO reyma_furgon_linea (furgon_id, codigo, cajas_propuestas, cajas, cubicaje)
    SELECT
      v_furgon_id,
      linea->>'codigo',
      (linea->>'cajas')::numeric,
      (linea->>'cajas')::numeric,
      (linea->>'cubicaje')::numeric
    FROM jsonb_array_elements(COALESCE(v_furgon->'lineas', '[]'::jsonb)) AS linea;
  END LOOP;

  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION reyma_rearmar_desde(
  p_semana_id uuid,
  p_desde integer,
  p_furgones jsonb
) RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_estado varchar;
  v_furgon jsonb;
  v_furgon_id uuid;
  v_estado_furgon varchar;
BEGIN
  SELECT estado INTO v_estado
  FROM reyma_semana
  WHERE id = p_semana_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'No está esa semana'
      USING ERRCODE = 'P0002';
  END IF;

  IF v_estado = 'cerrada' THEN
    RAISE EXCEPTION 'La semana está cerrada'
      USING ERRCODE = 'P0001';
  END IF;

  IF EXISTS (
    SELECT 1 FROM reyma_furgon
    WHERE semana_id = p_semana_id
      AND numero >= p_desde
      AND folio_fiscal IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'Hay un furgón con factura de aquí en adelante'
      USING ERRCODE = 'P0001';
  END IF;

  DELETE FROM reyma_furgon
  WHERE semana_id = p_semana_id AND numero >= p_desde;

  v_estado_furgon := CASE WHEN v_estado = 'enviada' THEN 'enviado' ELSE 'propuesto' END;

  FOR v_furgon IN
    SELECT value FROM jsonb_array_elements(COALESCE(p_furgones, '[]'::jsonb))
  LOOP
    INSERT INTO reyma_furgon (semana_id, numero, dia, dedicado, destino, estado)
    VALUES (
      p_semana_id,
      (v_furgon->>'no')::integer,
      NULLIF(v_furgon->>'dia', ''),
      COALESCE((v_furgon->>'dedicado')::boolean, false),
      'bodega-san-jose',
      v_estado_furgon
    )
    RETURNING id INTO v_furgon_id;

    INSERT INTO reyma_furgon_linea (furgon_id, codigo, cajas_propuestas, cajas, cubicaje)
    SELECT
      v_furgon_id,
      linea->>'codigo',
      (linea->>'cajas')::numeric,
      (linea->>'cajas')::numeric,
      (linea->>'cubicaje')::numeric
    FROM jsonb_array_elements(COALESCE(v_furgon->'lineas', '[]'::jsonb)) AS linea;
  END LOOP;
END;
$$;

REVOKE ALL ON FUNCTION reyma_guardar_propuesta(date, numeric, text[], integer, text, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION reyma_guardar_propuesta(date, numeric, text[], integer, text, jsonb) TO service_role;

REVOKE ALL ON FUNCTION reyma_rearmar_desde(uuid, integer, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION reyma_rearmar_desde(uuid, integer, jsonb) TO service_role;
