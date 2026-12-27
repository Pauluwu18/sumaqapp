-- Ejecutar UNA vez en Supabase > SQL Editor > New query > Run (se puede repetir sin problema)
-- Requiere haber corrido antes supabase_asistencia.sql y supabase_caja.sql.
-- =========================================================================
-- APP DEL OPERARIO: TERMINAR UN SERVICIO DICIENDO CÓMO PAGÓ EL CLIENTE
-- * El operario marca su servicio como terminado y elige Efectivo, Yape, Plin o Transferencia.
-- * El servicio queda TERMINADO con ese método de pago.
-- * El cobro entra solo a Caja como ENTRADA, con el mismo id que usa la agenda
--   ("ing-<id del servicio>"): si la oficina también lo marca terminado, no se duplica.
-- * Solo puede terminar servicios que tiene asignados, de hoy o de ayer.
-- * Si se equivocó de método, puede volver a elegir: se corrige el servicio y la Caja.
-- =========================================================================

-- Nombre del operario tal como lo pone la agenda en Caja (sus nombres, no el nombre completo)
CREATE OR REPLACE FUNCTION op_nombre_caja(p_op TEXT) RETURNS TEXT
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE v_cargo TEXT; v_nombre TEXT; v_nombres TEXT; v_nom TEXT; v_ape TEXT;
BEGIN
  SELECT COALESCE(cargo, ''), btrim(regexp_replace(COALESCE(nombre, ''), '\s+', ' ', 'g')), btrim(COALESCE(nombres, ''))
    INTO v_cargo, v_nombre, v_nombres
    FROM operarios WHERE id::text = p_op;
  v_nom := btrim(COALESCE(substring(v_cargo from '\[NOM:([^\]]+)\]'), ''));
  v_ape := btrim(COALESCE(substring(v_cargo from '\[APE:([^\]]+)\]'), ''));
  IF v_nom <> '' THEN RETURN v_nom; END IF;
  IF v_ape <> '' AND v_nombre <> '' THEN RETURN btrim(replace(v_nombre, v_ape, '')); END IF;
  IF v_nombre <> '' THEN RETURN split_part(v_nombre, ' ', 1); END IF;
  RETURN COALESCE(v_nombres, '');
END $$;

CREATE OR REPLACE FUNCTION op_terminar_servicio(p_token TEXT, p_servicio TEXT, p_metodo TEXT, p_nro INT DEFAULT 0)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE
  v_op TEXT := asist_op_de_sesion(p_token);
  v_s servicios_agenda%ROWTYPE;
  v_monto NUMERIC(10,2);
  v_ya BOOLEAN;
  v_ordinal TEXT;
  v_ordinales TEXT[] := ARRAY['Primer', 'Segundo', 'Tercer', 'Cuarto', 'Quinto', 'Sexto', 'Séptimo', 'Octavo'];
BEGIN
  IF p_metodo IS NULL OR p_metodo NOT IN ('Efectivo', 'Yape', 'Plin', 'Transferencia', 'Tarjeta') THEN
    RAISE EXCEPTION 'METODO_INVALIDO';
  END IF;

  SELECT * INTO v_s FROM servicios_agenda
   WHERE id::text = p_servicio AND COALESCE(comentarios, '') LIKE '%[OP:' || v_op || ']%'
   FOR UPDATE;
  IF v_s.id IS NULL THEN RAISE EXCEPTION 'SERVICIO_NO_ENCONTRADO'; END IF;
  IF COALESCE(v_s.estado, '') = 'CANCELADO' THEN RAISE EXCEPTION 'SERVICIO_CANCELADO'; END IF;
  IF v_s.fecha > asist_hoy() OR v_s.fecha < asist_hoy() - 1 THEN RAISE EXCEPTION 'FUERA_DE_FECHA'; END IF;

  v_ya := COALESCE(v_s.estado, '') = 'COMPLETADO';
  UPDATE servicios_agenda SET estado = 'COMPLETADO', metodo_pago = p_metodo WHERE id = v_s.id;

  v_monto := round(COALESCE(v_s.precio_final, 0) + COALESCE(v_s.monto_extra, 0), 2);
  IF v_monto > 0 THEN
    v_ordinal := CASE
      WHEN COALESCE(p_nro, 0) BETWEEN 1 AND 8 THEN v_ordinales[p_nro] || ' servicio'
      WHEN COALESCE(p_nro, 0) BETWEEN 9 AND 30 THEN p_nro || '° servicio'
      ELSE 'Servicio' END;
    INSERT INTO movimientos_caja (id, fecha, hora, tipo, monto, operario, concepto, metodo_pago, foto_url, tiene_foto, registrado_por)
    VALUES (
      'ing-' || v_s.id::text,
      v_s.fecha,
      to_char(now() AT TIME ZONE 'America/Lima', 'HH24:MI'),
      'ENTRADA',
      v_monto,
      op_nombre_caja(v_op),
      v_ordinal || ' · ' || COALESCE(v_s.cliente_nombre, '') || ' · ' || COALESCE(v_s.distrito, ''),
      p_metodo,
      '', false,
      'App operario'
    )
    ON CONFLICT (id) DO UPDATE
      SET monto = EXCLUDED.monto, metodo_pago = EXCLUDED.metodo_pago, operario = EXCLUDED.operario;
  END IF;

  RETURN jsonb_build_object('estado', 'COMPLETADO', 'metodo_pago', p_metodo, 'monto', v_monto, 'corregido', v_ya);
END $$;

GRANT EXECUTE ON FUNCTION op_terminar_servicio(TEXT, TEXT, TEXT, INT) TO anon, authenticated;
REVOKE EXECUTE ON FUNCTION op_nombre_caja(TEXT) FROM anon, authenticated, PUBLIC;
