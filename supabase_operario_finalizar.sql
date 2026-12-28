-- Ejecutar en Supabase > SQL Editor > New query > Run (se puede repetir sin problema)
-- Requiere haber corrido antes supabase_asistencia.sql, supabase_caja.sql y supabase_operario_pago.sql.
-- =========================================================================
-- APP DEL OPERARIO: INICIAR Y FINALIZAR SERVICIO
-- * Nuevas columnas en servicios_agenda: iniciado_at y finalizado_at (hora real de inicio y fin).
-- * "Iniciar servicio" guarda la hora de inicio.
-- * "Finalizar servicio" acepta Efectivo, Yape Andrea y Yape Shogui (además de Yape, Plin,
--   Transferencia, Tarjeta y Link), guarda la hora de fin y, si hubo venta de espuma, la registra
--   en Caja como venta de espumadoras (id "esp-<id del servicio>", comisión S/ 1).
-- * "Mis servicios" devuelve también las horas de inicio y fin y la espuma reportada.
-- =========================================================================

ALTER TABLE servicios_agenda ADD COLUMN IF NOT EXISTS iniciado_at TIMESTAMPTZ;
ALTER TABLE servicios_agenda ADD COLUMN IF NOT EXISTS finalizado_at TIMESTAMPTZ;

CREATE OR REPLACE FUNCTION op_iniciar_servicio(p_token TEXT, p_servicio TEXT) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE v_op TEXT := asist_op_de_sesion(p_token); v_s servicios_agenda%ROWTYPE;
BEGIN
  SELECT * INTO v_s FROM servicios_agenda
   WHERE id::text = p_servicio AND COALESCE(comentarios, '') LIKE '%[OP:' || v_op || ']%'
   FOR UPDATE;
  IF v_s.id IS NULL THEN RAISE EXCEPTION 'SERVICIO_NO_ENCONTRADO'; END IF;
  IF COALESCE(v_s.estado, '') = 'CANCELADO' THEN RAISE EXCEPTION 'SERVICIO_CANCELADO'; END IF;
  IF v_s.fecha > asist_hoy() OR v_s.fecha < asist_hoy() - 1 THEN RAISE EXCEPTION 'FUERA_DE_FECHA'; END IF;
  UPDATE servicios_agenda SET iniciado_at = COALESCE(iniciado_at, now()) WHERE id = v_s.id
  RETURNING iniciado_at INTO v_s.iniciado_at;
  RETURN jsonb_build_object('iniciado_at', v_s.iniciado_at);
END $$;

DROP FUNCTION IF EXISTS op_terminar_servicio(TEXT, TEXT, TEXT, INT);
DROP FUNCTION IF EXISTS op_terminar_servicio(TEXT, TEXT, TEXT, INT, NUMERIC, TEXT, TEXT);
CREATE OR REPLACE FUNCTION op_terminar_servicio(
  p_token TEXT, p_servicio TEXT, p_metodo TEXT, p_nro INT DEFAULT 0,
  p_extra NUMERIC DEFAULT NULL, p_foto_url TEXT DEFAULT '', p_observacion TEXT DEFAULT '',
  p_espuma_cant INT DEFAULT 0, p_espuma_precio NUMERIC DEFAULT 0, p_espuma_metodo TEXT DEFAULT NULL
) RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE
  v_op TEXT := asist_op_de_sesion(p_token);
  v_s servicios_agenda%ROWTYPE;
  v_extra NUMERIC(10,2);
  v_monto NUMERIC(10,2);
  v_ya BOOLEAN;
  v_ordinal TEXT;
  v_obs TEXT := left(btrim(regexp_replace(COALESCE(p_observacion, ''), '[()\[\]]', '', 'g')), 200);
  v_foto TEXT := CASE WHEN COALESCE(p_foto_url, '') ~ '^https://[a-z0-9]+\.supabase\.co/storage/v1/object/public/caja-fotos/[A-Za-z0-9/_.-]+$'
                      THEN p_foto_url ELSE '' END;
  v_esp_metodo TEXT := COALESCE(NULLIF(p_espuma_metodo, ''), p_metodo);
  v_metodos TEXT[] := ARRAY['Efectivo', 'Yape Andrea', 'Yape Shogui', 'Yape', 'Plin', 'Transferencia', 'Tarjeta', 'Link'];
  v_ordinales TEXT[] := ARRAY['Primer', 'Segundo', 'Tercer', 'Cuarto', 'Quinto', 'Sexto', 'Séptimo', 'Octavo'];
BEGIN
  IF p_metodo IS NULL OR NOT (p_metodo = ANY (v_metodos)) THEN RAISE EXCEPTION 'METODO_INVALIDO'; END IF;
  IF COALESCE(p_espuma_cant, 0) <> 0 AND (p_espuma_cant < 1 OR p_espuma_cant > 20
      OR COALESCE(p_espuma_precio, 0) <= 0 OR p_espuma_precio > 500 OR NOT (v_esp_metodo = ANY (v_metodos))) THEN
    RAISE EXCEPTION 'ESPUMA_INVALIDA';
  END IF;
  IF p_extra IS NOT NULL AND (p_extra < 0 OR p_extra > 5000) THEN RAISE EXCEPTION 'EXTRA_INVALIDO'; END IF;

  SELECT * INTO v_s FROM servicios_agenda
   WHERE id::text = p_servicio AND COALESCE(comentarios, '') LIKE '%[OP:' || v_op || ']%'
   FOR UPDATE;
  IF v_s.id IS NULL THEN RAISE EXCEPTION 'SERVICIO_NO_ENCONTRADO'; END IF;
  IF COALESCE(v_s.estado, '') = 'CANCELADO' THEN RAISE EXCEPTION 'SERVICIO_CANCELADO'; END IF;
  IF v_s.fecha > asist_hoy() OR v_s.fecha < asist_hoy() - 1 THEN RAISE EXCEPTION 'FUERA_DE_FECHA'; END IF;

  v_ya := COALESCE(v_s.estado, '') = 'COMPLETADO';
  v_extra := round(COALESCE(p_extra, v_s.monto_extra, 0), 2);
  UPDATE servicios_agenda
     SET estado = 'COMPLETADO', metodo_pago = p_metodo, monto_extra = v_extra,
         finalizado_at = COALESCE(finalizado_at, now())
   WHERE id = v_s.id;

  v_ordinal := CASE
    WHEN COALESCE(p_nro, 0) BETWEEN 1 AND 8 THEN v_ordinales[p_nro] || ' servicio'
    WHEN COALESCE(p_nro, 0) BETWEEN 9 AND 30 THEN p_nro || '° servicio'
    ELSE 'Servicio' END;

  v_monto := round(COALESCE(v_s.precio_final, 0) + v_extra, 2);
  IF v_monto > 0 THEN
    INSERT INTO movimientos_caja (id, fecha, hora, tipo, monto, operario, concepto, metodo_pago, foto_url, tiene_foto, registrado_por)
    VALUES (
      'ing-' || v_s.id::text,
      v_s.fecha,
      to_char(now() AT TIME ZONE 'America/Lima', 'HH24:MI'),
      'ENTRADA',
      v_monto,
      op_nombre_caja(v_op),
      v_ordinal || ' · ' || COALESCE(v_s.cliente_nombre, '') || ' · ' || COALESCE(v_s.distrito, '')
        || CASE WHEN v_extra > 0 THEN ' · extra S/' || rtrim(rtrim(v_extra::text, '0'), '.') ELSE '' END
        || CASE WHEN v_obs <> '' THEN ' (' || v_obs || ')' ELSE '' END,
      p_metodo,
      v_foto, v_foto <> '',
      'App operario'
    )
    ON CONFLICT (id) DO UPDATE
      SET monto = EXCLUDED.monto, metodo_pago = EXCLUDED.metodo_pago, operario = EXCLUDED.operario,
          concepto = EXCLUDED.concepto,
          foto_url = CASE WHEN EXCLUDED.foto_url <> '' THEN EXCLUDED.foto_url ELSE movimientos_caja.foto_url END,
          tiene_foto = movimientos_caja.tiene_foto OR EXCLUDED.tiene_foto;
  END IF;

  -- Venta de espuma en este servicio: ENTRADA aparte, igual que Caja > Ventas de espumadoras (comisión S/ 1)
  IF COALESCE(p_espuma_cant, 0) > 0 THEN
    INSERT INTO movimientos_caja (id, fecha, hora, tipo, monto, operario, concepto, metodo_pago, foto_url, tiene_foto, registrado_por)
    VALUES (
      'esp-' || v_s.id::text, v_s.fecha, to_char(now() AT TIME ZONE 'America/Lima', 'HH24:MI'), 'ENTRADA',
      round(p_espuma_cant * p_espuma_precio, 2), op_nombre_caja(v_op),
      'Venta de espumadora' || CASE WHEN p_espuma_cant > 1 THEN 's x' || p_espuma_cant ELSE '' END
        || ' · ' || v_ordinal || ' · ' || COALESCE(v_s.cliente_nombre, '')
        || ' [#ESPUMA:' || p_espuma_cant || ':' || rtrim(rtrim(round(p_espuma_precio, 2)::text, '0'), '.') || ':1]',
      v_esp_metodo, '', false, 'App operario'
    )
    ON CONFLICT (id) DO UPDATE
      SET monto = EXCLUDED.monto, operario = EXCLUDED.operario, concepto = EXCLUDED.concepto, metodo_pago = EXCLUDED.metodo_pago;
  ELSE
    DELETE FROM movimientos_caja WHERE id = 'esp-' || v_s.id::text AND registrado_por = 'App operario';
  END IF;

  RETURN jsonb_build_object('estado', 'COMPLETADO', 'metodo_pago', p_metodo, 'monto', v_monto, 'extra', v_extra,
    'espuma', CASE WHEN COALESCE(p_espuma_cant, 0) > 0 THEN round(p_espuma_cant * p_espuma_precio, 2) ELSE 0 END,
    'corregido', v_ya);
END $$;

GRANT EXECUTE ON FUNCTION op_terminar_servicio(TEXT, TEXT, TEXT, INT, NUMERIC, TEXT, TEXT, INT, NUMERIC, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION op_iniciar_servicio(TEXT, TEXT) TO anon, authenticated;

-- MIS SERVICIOS (misma función de supabase_asistencia.sql, ahora con horas de inicio/fin y espuma)
CREATE OR REPLACE FUNCTION op_mis_servicios(p_token TEXT, p_fecha DATE DEFAULT NULL) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE v_op TEXT := asist_op_de_sesion(p_token); v_f DATE := COALESCE(p_fecha, asist_hoy()); v_res JSONB;
BEGIN
  SELECT COALESCE(jsonb_agg(x.fila ORDER BY x.orden, x.hora_estimada), '[]'::jsonb) INTO v_res FROM (
    SELECT s.orden, s.hora_estimada,
      jsonb_build_object(
        'id', s.id,
        'fecha', s.fecha,
        'horario', s.horario,
        'hora_estimada', s.hora_estimada,
        'cliente_nombre', s.cliente_nombre,
        'distrito', s.distrito,
        'direccion', s.direccion,
        'link_maps', CASE WHEN s.referencia ~* '^https?://' THEN s.referencia ELSE '' END,
        'referencia', CASE WHEN s.referencia ~* '^https?://' THEN '' ELSE COALESCE(s.referencia, '') END,
        'servicio_detalle', s.servicio_detalle,
        'precio_final', s.precio_final,
        'monto_extra', s.monto_extra,
        'metodo_pago', s.metodo_pago,
        'estado', s.estado,
        'es_taxi', s.es_taxi,
        'iniciado_at', s.iniciado_at,
        'finalizado_at', s.finalizado_at,
        'espuma', (SELECT jsonb_build_object('cantidad', COALESCE(substring(m.concepto from '\[#ESPUMA:(\d+)')::int, 0),
                                             'precio', COALESCE(substring(m.concepto from '\[#ESPUMA:\d+:([\d.]+)')::numeric, 0),
                                             'metodo', m.metodo_pago)
                     FROM movimientos_caja m WHERE m.id = 'esp-' || s.id::text),
        'van', COALESCE(substring(s.comentarios from '\[VAN:([^\]]*)\]'), ''),
        'geo', COALESCE(substring(s.comentarios from '\[GEO:([^\]]*)\]'), ''),
        'comentarios', btrim(regexp_replace(COALESCE(s.comentarios, ''), '\[(VAN|OP|TEL2|GEO|PTS):[^\]]*\]', '', 'g')),
        'companeros', COALESCE((
          SELECT jsonb_agg(asist_nombre_op(t.mm[1]))
            FROM (SELECT regexp_matches(COALESCE(s.comentarios, ''), '\[OP:([^\]]+)\]', 'g') AS mm) t
           WHERE t.mm[1] <> v_op), '[]'::jsonb)
      ) AS fila
    FROM servicios_agenda s
    WHERE s.fecha = v_f AND COALESCE(s.estado, '') <> 'CANCELADO'
      AND s.comentarios LIKE '%[OP:' || v_op || ']%'
  ) x;
  RETURN v_res;
END $$;

GRANT EXECUTE ON FUNCTION op_mis_servicios(TEXT, DATE) TO anon, authenticated;
