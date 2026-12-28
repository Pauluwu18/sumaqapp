-- Ejecutar UNA vez en Supabase > SQL Editor > New query > Run (se puede repetir sin problema)
-- =========================================================================
-- ASISTENCIA POR QR + "MIS SERVICIOS" PARA LA APP DEL OPERARIO
-- * Los operarios entran con DNI + PIN (hash bcrypt, nunca en texto plano).
-- * Las tablas con claves/sesiones NO son legibles con la clave pública: solo
--   se usan mediante las funciones de abajo.
-- * "Mis servicios" devuelve los servicios del día del operario SIN teléfonos
--   del cliente (se quitan dentro de la base de datos).
-- =========================================================================
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;

CREATE TABLE IF NOT EXISTS asistencia_acceso (
  operario_id TEXT PRIMARY KEY,
  dni TEXT NOT NULL UNIQUE,
  pin_hash TEXT,
  activo BOOLEAN NOT NULL DEFAULT true,
  intentos INT NOT NULL DEFAULT 0,
  bloqueado_hasta TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS asistencia_sesion (
  token TEXT PRIMARY KEY,
  operario_id TEXT NOT NULL,
  expira TIMESTAMPTZ NOT NULL
);
CREATE TABLE IF NOT EXISTS asistencia_config (
  clave TEXT PRIMARY KEY,
  valor TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS asistencias (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  operario_id TEXT NOT NULL,
  operario_nombre TEXT NOT NULL DEFAULT '',
  fecha DATE NOT NULL,
  hora TIMESTAMPTZ NOT NULL DEFAULT now(),
  tardanza BOOLEAN NOT NULL DEFAULT false,
  origen TEXT NOT NULL DEFAULT 'QR',
  UNIQUE (operario_id, fecha)
);

-- Si la tabla ya existía con PIN obligatorio: el PIN puede quedar pendiente (lo crea el operario)
ALTER TABLE asistencia_acceso ALTER COLUMN pin_hash DROP NOT NULL;

ALTER TABLE asistencia_acceso ENABLE ROW LEVEL SECURITY;
ALTER TABLE asistencia_sesion ENABLE ROW LEVEL SECURITY;
ALTER TABLE asistencia_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE asistencias ENABLE ROW LEVEL SECURITY;
-- Solo la lista de asistencias es legible (escribir se hace por funciones)
DROP POLICY IF EXISTS "Leer asistencias" ON asistencias;
CREATE POLICY "Leer asistencias" ON asistencias FOR SELECT USING (true);

-- ---------------------------------------------------------------- utilidades
CREATE OR REPLACE FUNCTION asist_hoy() RETURNS DATE
LANGUAGE sql STABLE AS $$ SELECT (now() AT TIME ZONE 'America/Lima')::date $$;

CREATE OR REPLACE FUNCTION asist_op_de_sesion(p_token TEXT) RETURNS TEXT
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE v_op TEXT;
BEGIN
  SELECT s.operario_id INTO v_op
    FROM asistencia_sesion s JOIN asistencia_acceso a ON a.operario_id = s.operario_id
   WHERE s.token = p_token AND s.expira > now() AND a.activo;
  IF v_op IS NULL THEN RAISE EXCEPTION 'SESION_INVALIDA'; END IF;
  RETURN v_op;
END $$;

CREATE OR REPLACE FUNCTION asist_nombre_op(p_op TEXT) RETURNS TEXT
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE v TEXT;
BEGIN
  SELECT regexp_replace(COALESCE(nombre, ''), '\s+', ' ', 'g') INTO v FROM operarios WHERE id::text = p_op;
  RETURN COALESCE(v, '');
END $$;

-- ------------------------------------------------------------ administración
CREATE OR REPLACE FUNCTION adm_qr_token() RETURNS TEXT
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE v TEXT;
BEGIN
  SELECT valor INTO v FROM asistencia_config WHERE clave = 'qr';
  IF v IS NULL THEN
    v := encode(gen_random_bytes(12), 'hex');
    INSERT INTO asistencia_config VALUES ('qr', v);
  END IF;
  RETURN v;
END $$;

CREATE OR REPLACE FUNCTION adm_rotar_qr() RETURNS TEXT
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE v TEXT := encode(gen_random_bytes(12), 'hex');
BEGIN
  INSERT INTO asistencia_config VALUES ('qr', v)
    ON CONFLICT (clave) DO UPDATE SET valor = EXCLUDED.valor;
  RETURN v;
END $$;

-- Hora límite de puntualidad (formato HH:MM, hora de Lima). Sin argumento solo consulta.
CREATE OR REPLACE FUNCTION adm_hora_limite(p_hora TEXT DEFAULT NULL) RETURNS TEXT
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE v TEXT;
BEGIN
  IF p_hora IS NOT NULL THEN
    IF p_hora !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' THEN RAISE EXCEPTION 'HORA_INVALIDA'; END IF;
    INSERT INTO asistencia_config VALUES ('hora_limite', p_hora)
      ON CONFLICT (clave) DO UPDATE SET valor = EXCLUDED.valor;
  END IF;
  SELECT valor INTO v FROM asistencia_config WHERE clave = 'hora_limite';
  RETURN COALESCE(v, '07:45');
END $$;

-- Crea o actualiza el acceso de un operario. PIN vacío = conservar el actual
-- (o, si es un acceso nuevo, dejarlo pendiente para que el operario cree su PIN al entrar).
CREATE OR REPLACE FUNCTION adm_set_acceso(p_operario TEXT, p_dni TEXT, p_pin TEXT DEFAULT '', p_activo BOOLEAN DEFAULT true)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE v_old asistencia_acceso%ROWTYPE;
BEGIN
  IF p_dni !~ '^[0-9]{8}$' THEN RAISE EXCEPTION 'DNI_INVALIDO'; END IF;
  SELECT * INTO v_old FROM asistencia_acceso WHERE operario_id = p_operario;
  IF v_old.operario_id IS NULL THEN
    IF COALESCE(p_pin, '') <> '' AND p_pin !~ '^[0-9]{4}$' THEN RAISE EXCEPTION 'PIN_INVALIDO'; END IF;
    INSERT INTO asistencia_acceso (operario_id, dni, pin_hash, activo)
      VALUES (p_operario, p_dni, CASE WHEN COALESCE(p_pin, '') = '' THEN NULL ELSE crypt(p_pin, gen_salt('bf')) END, p_activo);
  ELSE
    IF COALESCE(p_pin, '') <> '' THEN
      IF p_pin !~ '^[0-9]{4}$' THEN RAISE EXCEPTION 'PIN_INVALIDO'; END IF;
      UPDATE asistencia_acceso SET pin_hash = crypt(p_pin, gen_salt('bf')), intentos = 0, bloqueado_hasta = NULL
       WHERE operario_id = p_operario;
    END IF;
    UPDATE asistencia_acceso SET dni = p_dni, activo = p_activo WHERE operario_id = p_operario;
    IF v_old.dni <> p_dni OR NOT p_activo THEN DELETE FROM asistencia_sesion WHERE operario_id = p_operario; END IF;
  END IF;
END $$;

DROP FUNCTION IF EXISTS adm_listar_acceso();
CREATE OR REPLACE FUNCTION adm_listar_acceso() RETURNS TABLE (operario_id TEXT, dni TEXT, activo BOOLEAN, tiene_pin BOOLEAN)
LANGUAGE sql SECURITY DEFINER SET search_path = public, extensions AS $$
  SELECT a.operario_id, a.dni, a.activo, (a.pin_hash IS NOT NULL) FROM asistencia_acceso a
$$;

-- El administrador borra el PIN: el operario crea uno nuevo la próxima vez que entre
CREATE OR REPLACE FUNCTION adm_reset_pin(p_operario TEXT) RETURNS VOID
LANGUAGE sql SECURITY DEFINER SET search_path = public, extensions AS $$
  UPDATE asistencia_acceso SET pin_hash = NULL, intentos = 0, bloqueado_hasta = NULL WHERE operario_id = p_operario;
  DELETE FROM asistencia_sesion WHERE operario_id = p_operario;
$$;

-- Marcar/corregir asistencia a mano (p_hora = 'HH:MM', hora de Lima)
CREATE OR REPLACE FUNCTION adm_marcar_asistencia(p_operario TEXT, p_nombre TEXT, p_fecha DATE, p_hora TEXT)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE v_ts TIMESTAMPTZ; v_lim TEXT;
BEGIN
  IF p_hora !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' THEN RAISE EXCEPTION 'HORA_INVALIDA'; END IF;
  v_ts := ((p_fecha::text || ' ' || p_hora)::timestamp) AT TIME ZONE 'America/Lima';
  v_lim := adm_hora_limite();
  INSERT INTO asistencias (operario_id, operario_nombre, fecha, hora, tardanza, origen)
    VALUES (p_operario, COALESCE(p_nombre, ''), p_fecha, v_ts, p_hora >= v_lim, 'MANUAL')
  ON CONFLICT (operario_id, fecha) DO UPDATE
    SET hora = EXCLUDED.hora, tardanza = EXCLUDED.tardanza, origen = 'MANUAL';
END $$;

CREATE OR REPLACE FUNCTION adm_borrar_asistencia(p_id UUID) RETURNS VOID
LANGUAGE sql SECURITY DEFINER SET search_path = public, extensions AS $$
  DELETE FROM asistencias WHERE id = p_id
$$;

-- -------------------------------------------------------------- app operario
CREATE OR REPLACE FUNCTION op_login(p_dni TEXT, p_pin TEXT) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE v asistencia_acceso%ROWTYPE; v_token TEXT;
BEGIN
  SELECT * INTO v FROM asistencia_acceso WHERE dni = trim(p_dni);
  IF v.operario_id IS NULL OR NOT v.activo THEN RETURN jsonb_build_object('error', 'CREDENCIALES'); END IF;
  IF v.bloqueado_hasta IS NOT NULL AND v.bloqueado_hasta > now() THEN RETURN jsonb_build_object('error', 'BLOQUEADO'); END IF;
  IF v.pin_hash IS NULL THEN RETURN jsonb_build_object('error', 'CREAR_PIN'); END IF;
  IF v.pin_hash <> crypt(COALESCE(p_pin, ''), v.pin_hash) THEN
    UPDATE asistencia_acceso
       SET intentos = CASE WHEN intentos + 1 >= 5 THEN 0 ELSE intentos + 1 END,
           bloqueado_hasta = CASE WHEN intentos + 1 >= 5 THEN now() + interval '15 minutes' ELSE NULL END
     WHERE operario_id = v.operario_id;
    RETURN jsonb_build_object('error', 'CREDENCIALES');
  END IF;
  UPDATE asistencia_acceso SET intentos = 0, bloqueado_hasta = NULL WHERE operario_id = v.operario_id;
  DELETE FROM asistencia_sesion WHERE expira < now();
  v_token := encode(gen_random_bytes(24), 'hex');
  INSERT INTO asistencia_sesion VALUES (v_token, v.operario_id, now() + interval '30 days');
  RETURN jsonb_build_object('token', v_token, 'operario_id', v.operario_id, 'nombre', asist_nombre_op(v.operario_id));
END $$;

-- Primer ingreso: el operario (con su DNI ya registrado) crea su PIN de 4 dígitos.
-- Solo funciona mientras el PIN esté pendiente; después entra con op_login.
CREATE OR REPLACE FUNCTION op_crear_pin(p_dni TEXT, p_pin TEXT) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE v asistencia_acceso%ROWTYPE;
BEGIN
  IF COALESCE(p_pin, '') !~ '^[0-9]{4}$' THEN RETURN jsonb_build_object('error', 'PIN_INVALIDO'); END IF;
  SELECT * INTO v FROM asistencia_acceso WHERE dni = trim(p_dni);
  IF v.operario_id IS NULL OR NOT v.activo OR v.pin_hash IS NOT NULL THEN RETURN jsonb_build_object('error', 'CREDENCIALES'); END IF;
  UPDATE asistencia_acceso SET pin_hash = crypt(p_pin, gen_salt('bf')), intentos = 0, bloqueado_hasta = NULL WHERE operario_id = v.operario_id;
  RETURN op_login(p_dni, p_pin);
END $$;

CREATE OR REPLACE FUNCTION op_logout(p_token TEXT) RETURNS VOID
LANGUAGE sql SECURITY DEFINER SET search_path = public, extensions AS $$
  DELETE FROM asistencia_sesion WHERE token = p_token
$$;

CREATE OR REPLACE FUNCTION op_yo(p_token TEXT) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE v_op TEXT := asist_op_de_sesion(p_token); v_a asistencias%ROWTYPE;
BEGIN
  SELECT * INTO v_a FROM asistencias WHERE operario_id = v_op AND fecha = asist_hoy();
  RETURN jsonb_build_object('nombre', asist_nombre_op(v_op), 'hoy', asist_hoy(),
    'asistencia', CASE WHEN v_a.id IS NULL THEN NULL
                  ELSE jsonb_build_object('hora', v_a.hora, 'tardanza', v_a.tardanza, 'origen', v_a.origen) END);
END $$;

CREATE OR REPLACE FUNCTION op_registrar(p_token TEXT, p_qr TEXT) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE
  v_op TEXT := asist_op_de_sesion(p_token);
  v_qr TEXT := adm_qr_token();
  v_ahora TIMESTAMPTZ := now();
  v_local TEXT := to_char(now() AT TIME ZONE 'America/Lima', 'HH24:MI');
  v_a asistencias%ROWTYPE;
BEGIN
  IF p_qr IS DISTINCT FROM v_qr THEN RAISE EXCEPTION 'QR_INVALIDO'; END IF;
  SELECT * INTO v_a FROM asistencias WHERE operario_id = v_op AND fecha = asist_hoy();
  IF v_a.id IS NOT NULL THEN
    RETURN jsonb_build_object('estado', 'YA', 'hora', v_a.hora, 'tardanza', v_a.tardanza);
  END IF;
  INSERT INTO asistencias (operario_id, operario_nombre, fecha, hora, tardanza, origen)
    VALUES (v_op, asist_nombre_op(v_op), asist_hoy(), v_ahora, v_local >= adm_hora_limite(), 'QR')
  RETURNING * INTO v_a;
  RETURN jsonb_build_object('estado', 'OK', 'hora', v_a.hora, 'tardanza', v_a.tardanza);
END $$;

CREATE OR REPLACE FUNCTION op_historial(p_token TEXT, p_desde DATE DEFAULT NULL) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE v_op TEXT := asist_op_de_sesion(p_token);
BEGIN
  RETURN COALESCE((SELECT jsonb_agg(jsonb_build_object('fecha', fecha, 'hora', hora, 'tardanza', tardanza, 'origen', origen) ORDER BY fecha DESC)
    FROM asistencias WHERE operario_id = v_op AND fecha >= COALESCE(p_desde, asist_hoy() - 60)), '[]'::jsonb);
END $$;

-- MIS SERVICIOS: servicios del día asignados al operario, SIN teléfonos del cliente.
-- Los datos ocultos de la app ([OP:] [VAN:] [GEO:] [PTS:] [TEL2:]) se separan aquí.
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

-- Permisos: solo las funciones públicas necesarias
GRANT EXECUTE ON FUNCTION adm_qr_token(), adm_rotar_qr(), adm_hora_limite(TEXT), adm_set_acceso(TEXT, TEXT, TEXT, BOOLEAN),
  adm_listar_acceso(), adm_reset_pin(TEXT), op_crear_pin(TEXT, TEXT), adm_marcar_asistencia(TEXT, TEXT, DATE, TEXT), adm_borrar_asistencia(UUID),
  op_login(TEXT, TEXT), op_logout(TEXT), op_yo(TEXT), op_registrar(TEXT, TEXT), op_historial(TEXT, DATE), op_mis_servicios(TEXT, DATE)
  TO anon, authenticated;
REVOKE EXECUTE ON FUNCTION asist_op_de_sesion(TEXT), asist_nombre_op(TEXT) FROM anon, authenticated, PUBLIC;
