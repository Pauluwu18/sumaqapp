-- Ejecutar UNA vez en Supabase > SQL Editor > New query > Run
-- =========================================================================
-- CONFIGURACIÓN COMPARTIDA (celular y PC ven lo mismo)
-- Guarda el catálogo de servicios con sus puntos y el pago por punto.
-- =========================================================================
CREATE TABLE IF NOT EXISTS config_app (
  clave TEXT PRIMARY KEY,
  valor JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE config_app ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Permitir todo config_app" ON config_app;
CREATE POLICY "Permitir todo config_app" ON config_app FOR ALL USING (true) WITH CHECK (true);
