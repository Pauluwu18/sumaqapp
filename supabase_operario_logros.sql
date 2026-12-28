-- Ejecutar UNA vez en Supabase > SQL Editor > New query > Run (se puede repetir sin problema)
-- Requiere haber corrido antes supabase_asistencia.sql, supabase_caja.sql, supabase_operario_pago.sql
-- y supabase_operario_finalizar.sql.
-- =========================================================================
-- APP DEL OPERARIO: "MIS LOGROS"
-- * El operario ve sus servicios de la semana, los puntos de cada uno (por día y por
--   semana), la hora en que empezó y terminó cada servicio y si tuvo algún descuento.
-- * Hora de inicio: el botón "Iniciar servicio" de Mis servicios (iniciado_at).
-- * Hora de fin: el botón "Finalizar servicio" (finalizado_at), o la hora en que la oficina
--   lo marca terminado en la agenda. Para servicios anteriores se usa la hora del cobro en Caja.
-- * Solo devuelve los datos del propio operario (sin teléfonos del cliente).
-- =========================================================================

-- Las horas se guardan en servicios_agenda.iniciado_at / finalizado_at (columnas que crea
-- supabase_operario_finalizar.sql con los botones "Iniciar servicio" y "Finalizar servicio").
-- Por si acaso, se crean aquí también si aún no existen.
ALTER TABLE servicios_agenda ADD COLUMN IF NOT EXISTS iniciado_at TIMESTAMPTZ;
ALTER TABLE servicios_agenda ADD COLUMN IF NOT EXISTS finalizado_at TIMESTAMPTZ;

-- ------------------------------------------------ hora de fin cuando la oficina lo marca terminado
-- "Finalizar servicio" en la app ya guarda finalizado_at. Si el servicio queda terminado desde la
-- agenda (oficina), aquí se pone la hora en ese momento. Nunca cambia una hora ya guardada.
CREATE OR REPLACE FUNCTION logros_marcar_fin() RETURNS TRIGGER
LANGUAGE plpgsql AS $$
BEGIN
  NEW.finalizado_at := COALESCE(NEW.finalizado_at, OLD.finalizado_at, now());
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_logros_marcar_fin ON servicios_agenda;
CREATE TRIGGER trg_logros_marcar_fin
  BEFORE UPDATE OF estado ON servicios_agenda
  FOR EACH ROW
  WHEN (NEW.estado = 'COMPLETADO' AND OLD.estado IS DISTINCT FROM 'COMPLETADO')
  EXECUTE FUNCTION logros_marcar_fin();

-- ------------------------------------------------ Mis logros
-- Servicios del operario entre dos fechas (máx. 7 días), con sus horas, más los
-- descuentos de Caja que llevan su nombre y sus asistencias de esos días.
CREATE OR REPLACE FUNCTION op_mis_logros(p_token TEXT, p_desde DATE, p_hasta DATE) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE
  v_op TEXT := asist_op_de_sesion(p_token);
  v_desde DATE := COALESCE(p_desde, asist_hoy());
  v_hasta DATE := LEAST(COALESCE(p_hasta, v_desde), v_desde + 6);
  v_clave TEXT;
  v_servicios JSONB;
  v_descuentos JSONB;
  v_asistencias JSONB;
BEGIN
  IF v_hasta < v_desde THEN v_hasta := v_desde; END IF;
  -- Clave del nombre como en el Excel semanal: primer nombre, mayúsculas, sin tildes
  v_clave := upper(translate(split_part(btrim(COALESCE(op_nombre_caja(v_op), '')), ' ', 1), 'áéíóúàèìòùäëïöüñÁÉÍÓÚÀÈÌÒÙÄËÏÖÜÑ', 'aeiouaeiouaeiounAEIOUAEIOUAEIOUN'));

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'id', s.id,
      'fecha', s.fecha,
      'horario', s.horario,
      'hora_estimada', s.hora_estimada,
      'orden', COALESCE(s.orden, 0),
      'cliente_nombre', s.cliente_nombre,
      'distrito', s.distrito,
      'servicio_detalle', s.servicio_detalle,
      'precio_final', s.precio_final,
      'estado', s.estado,
      'puntos_manual', substring(COALESCE(s.comentarios, '') from '\[PTS:([^\]]+)\]'),
      -- Los puntos van al operario asignado (el primero), igual que en Puntos y sueldos de la semana
      'principal', COALESCE(substring(s.comentarios from '\[OP:([^\]]+)\]'), '') = v_op,
      'inicio', s.iniciado_at,
      'fin', s.finalizado_at,
      'hora_caja', (SELECT NULLIF(m.hora, '') FROM movimientos_caja m WHERE m.id = 'ing-' || s.id::text)
    ) ORDER BY s.fecha, s.orden), '[]'::jsonb)
    INTO v_servicios
    FROM servicios_agenda s
   WHERE s.fecha BETWEEN v_desde AND v_hasta
     AND COALESCE(s.estado, '') <> 'CANCELADO'
     AND COALESCE(s.comentarios, '') LIKE '%[OP:' || v_op || ']%';

  SELECT COALESCE(jsonb_agg(jsonb_build_object('fecha', m.fecha, 'monto', m.monto, 'concepto', m.concepto) ORDER BY m.fecha, m.hora), '[]'::jsonb)
    INTO v_descuentos
    FROM movimientos_caja m
   WHERE m.fecha BETWEEN v_desde AND v_hasta
     AND m.tipo = 'SALIDA'
     AND m.concepto ~ '\[#DESCUENTO(:\d+)?\]'
     AND v_clave <> ''
     AND upper(translate(split_part(btrim(m.operario), ' ', 1), 'áéíóúàèìòùäëïöüñÁÉÍÓÚÀÈÌÒÙÄËÏÖÜÑ', 'aeiouaeiouaeiounAEIOUAEIOUAEIOUN')) = v_clave;

  SELECT COALESCE(jsonb_agg(jsonb_build_object('fecha', a.fecha, 'hora', a.hora, 'tardanza', a.tardanza) ORDER BY a.fecha), '[]'::jsonb)
    INTO v_asistencias
    FROM asistencias a
   WHERE a.operario_id = v_op AND a.fecha BETWEEN v_desde AND v_hasta;

  RETURN jsonb_build_object('servicios', v_servicios, 'descuentos', v_descuentos, 'asistencias', v_asistencias);
END $$;

GRANT EXECUTE ON FUNCTION op_mis_logros(TEXT, DATE, DATE) TO anon, authenticated;
REVOKE EXECUTE ON FUNCTION logros_marcar_fin() FROM anon, authenticated, PUBLIC;
