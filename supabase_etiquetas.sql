-- Ejecutar UNA vez en Supabase > SQL Editor > New query > Run
-- =========================================================================
-- ETIQUETAS DE AGENDA (como las etiquetas de WhatsApp Business)
-- etiquetas_agenda: catálogo (texto con emoji + color)
-- servicio_etiquetas: qué etiquetas tiene cada servicio
-- =========================================================================
CREATE TABLE IF NOT EXISTS etiquetas_agenda (
  id TEXT PRIMARY KEY,
  nombre TEXT NOT NULL,
  color TEXT NOT NULL DEFAULT '#0A84FF',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS servicio_etiquetas (
  servicio_id TEXT NOT NULL,
  etiqueta_id TEXT NOT NULL REFERENCES etiquetas_agenda(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (servicio_id, etiqueta_id)
);

CREATE INDEX IF NOT EXISTS idx_servicio_etiquetas_servicio ON servicio_etiquetas (servicio_id);

ALTER TABLE etiquetas_agenda ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Permitir todo etiquetas" ON etiquetas_agenda;
CREATE POLICY "Permitir todo etiquetas" ON etiquetas_agenda FOR ALL USING (true) WITH CHECK (true);

ALTER TABLE servicio_etiquetas ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Permitir todo servicio_etiquetas" ON servicio_etiquetas;
CREATE POLICY "Permitir todo servicio_etiquetas" ON servicio_etiquetas FOR ALL USING (true) WITH CHECK (true);

-- Tiempo real: las etiquetas aparecen al instante en todos los equipos
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND tablename = 'etiquetas_agenda') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE etiquetas_agenda;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND tablename = 'servicio_etiquetas') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE servicio_etiquetas;
  END IF;
END $$;
