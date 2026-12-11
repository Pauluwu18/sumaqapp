-- Ejecutar UNA vez en Supabase > SQL Editor > New query > Run
-- =========================================================================
-- REPORTES DE CAJA (Entradas y salidas de dinero con foto)
-- =========================================================================
CREATE TABLE IF NOT EXISTS movimientos_caja (
  id TEXT PRIMARY KEY,
  fecha DATE NOT NULL,
  hora TEXT NOT NULL DEFAULT '',
  tipo TEXT NOT NULL CHECK (tipo IN ('ENTRADA', 'SALIDA')),
  monto NUMERIC(10,2) NOT NULL CHECK (monto > 0),
  operario TEXT NOT NULL DEFAULT '',
  concepto TEXT NOT NULL DEFAULT '',
  metodo_pago TEXT NOT NULL DEFAULT 'Efectivo',
  foto_url TEXT NOT NULL DEFAULT '',
  tiene_foto BOOLEAN NOT NULL DEFAULT false,
  registrado_por TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_movimientos_caja_fecha ON movimientos_caja (fecha);

ALTER TABLE movimientos_caja ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Permitir todo caja" ON movimientos_caja;
CREATE POLICY "Permitir todo caja" ON movimientos_caja FOR ALL USING (true) WITH CHECK (true);

-- Bucket público para las fotos de billetes / comprobantes
INSERT INTO storage.buckets (id, name, public)
VALUES ('caja-fotos', 'caja-fotos', true)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "Caja fotos lectura" ON storage.objects;
CREATE POLICY "Caja fotos lectura" ON storage.objects FOR SELECT USING (bucket_id = 'caja-fotos');
DROP POLICY IF EXISTS "Caja fotos subida" ON storage.objects;
CREATE POLICY "Caja fotos subida" ON storage.objects FOR INSERT WITH CHECK (bucket_id = 'caja-fotos');
DROP POLICY IF EXISTS "Caja fotos actualizar" ON storage.objects;
CREATE POLICY "Caja fotos actualizar" ON storage.objects FOR UPDATE USING (bucket_id = 'caja-fotos');
DROP POLICY IF EXISTS "Caja fotos borrar" ON storage.objects;
CREATE POLICY "Caja fotos borrar" ON storage.objects FOR DELETE USING (bucket_id = 'caja-fotos');

-- Tiempo real: los movimientos aparecen al instante en todos los celulares
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND tablename = 'movimientos_caja'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE movimientos_caja;
  END IF;
END $$;
