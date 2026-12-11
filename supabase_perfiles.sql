-- Ejecutar UNA vez en Supabase > SQL Editor > New query > Run
-- =========================================================================
-- PERFILES DE USUARIO (creados solo por un Administrador desde la app)
-- La clave se guarda como hash SHA-256 con sal; nunca en texto plano.
-- El usuario ADMIN integrado sigue funcionando aparte y no depende de esta tabla.
-- =========================================================================
CREATE TABLE IF NOT EXISTS perfiles_usuario (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  nombre TEXT NOT NULL DEFAULT '',
  rol TEXT NOT NULL DEFAULT 'Ventas' CHECK (rol IN ('Administrador', 'Ventas', 'Asistente')),
  password_hash TEXT NOT NULL,
  salt TEXT NOT NULL,
  activo BOOLEAN NOT NULL DEFAULT true,
  creado_por TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE perfiles_usuario ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Permitir todo perfiles" ON perfiles_usuario;
CREATE POLICY "Permitir todo perfiles" ON perfiles_usuario FOR ALL USING (true) WITH CHECK (true);

-- Si ya habías ejecutado la versión anterior de este archivo: permitir el rol Ventas
ALTER TABLE perfiles_usuario DROP CONSTRAINT IF EXISTS perfiles_usuario_rol_check;
ALTER TABLE perfiles_usuario ADD CONSTRAINT perfiles_usuario_rol_check CHECK (rol IN ('Administrador', 'Ventas', 'Asistente'));
ALTER TABLE perfiles_usuario ALTER COLUMN rol SET DEFAULT 'Ventas';
UPDATE perfiles_usuario SET rol = 'Ventas' WHERE rol = 'Asistente';
