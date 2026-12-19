import { createClient } from '@supabase/supabase-js';
import type { CategoriaCatalogo, SubcategoriaCatalogo } from '../../src/types/index.ts';
import { esDuplicado } from '../../src/utils/duplicados.ts';

// Mismo proyecto de Supabase que usa la app (clave pública, igual que en la app).
const URL = process.env.SUPABASE_URL || 'https://eszshwdyvfuzynnvedxi.supabase.co';
const KEY = process.env.SUPABASE_KEY || 'sb_publishable_0jQCEYJ-jUqdhnehK7X3ig_bIgiOChy';
export const supa = createClient(URL, KEY, { auth: { persistSession: false } });

export interface ServicioNuevo {
  cliente_nombre: string;
  telefono: string;
  telefono_secundario?: string;
  distrito: string;
  direccion: string;
  referencia: string; // link de Maps (o texto de referencia)
  fecha: string;
  horario: string;
  hora_estimada: string;
  servicio_detalle: string;
  precio_final: number;
  metodo_pago: string;
  comentarios: string;
}

/** Catálogo compartido (el mismo que ve la app en Servicios). */
export const leerCatalogo = async (): Promise<CategoriaCatalogo[]> => {
  const { data, error } = await supa.from('config_app').select('valor').eq('clave', 'catalogo_servicios').maybeSingle();
  if (error) throw new Error(`No pude leer el catálogo: ${error.message}`);
  if (!Array.isArray(data?.valor) || !data!.valor.length) {
    throw new Error('El catálogo aún no está compartido: abre la app una vez (pestaña Servicios) para que se sincronice.');
  }
  return data!.valor as CategoriaCatalogo[];
};

/** Agrega un servicio nuevo al catálogo (categoría "Otros") sin pisar cambios hechos desde la app. */
export const agregarAlCatalogo = async (nombre: string, precio: number, etiqueta: string): Promise<SubcategoriaCatalogo> => {
  const cats = await leerCatalogo();
  let cat = cats.find(c => c.id === 'cat-otros') || cats.find(c => /otros/i.test(c.nombre));
  if (!cat) {
    cat = { id: `cat-${Date.now()}`, nombre: 'Otros / Personalizado', icono: 'Sparkles', subcategorias: [] };
    cats.push(cat);
  }
  const sub: SubcategoriaCatalogo = {
    id: `sub-${Date.now()}`,
    categoria_id: cat.id,
    nombre: nombre.trim(),
    tipo_medida: 'unidad',
    precio_sugerido: Number(precio) || 0,
    // Así la próxima vez que escriban "banqueta" se reconoce solo
    etiquetas: [...new Set([etiqueta.trim().toLowerCase()].filter(Boolean))]
  };
  cat.subcategorias.push(sub);
  const { error } = await supa.from('config_app').upsert({ clave: 'catalogo_servicios', valor: cats, updated_at: new Date().toISOString() });
  if (error) throw new Error(`No pude guardar el servicio nuevo: ${error.message}`);
  return sub;
};

/** ¿Ya hay ese día un servicio con la misma dirección y los mismos ítems? (para avisar antes de duplicar) */
export const existeServicio = async (fecha: string, direccion: string, detalle: string): Promise<boolean> => {
  if (!direccion) return false;
  const { data } = await supa.from('servicios_agenda').select('id,estado,direccion,servicio_detalle').eq('fecha', fecha);
  return (data || []).some(s => s.estado !== 'CANCELADO' && esDuplicado({ direccion, servicio_detalle: detalle }, s));
};

/** Guarda el servicio igual que la app (mismas columnas). Devuelve el id. */
export const guardarServicio = async (s: ServicioNuevo): Promise<string> => {
  if (s.telefono) {
    const { data: ya } = await supa.from('clientes').select('id').eq('telefono', s.telefono).limit(1);
    if (!ya?.length) {
      await supa.from('clientes').insert([{ nombre: s.cliente_nombre, telefono: s.telefono, distrito: s.distrito, direccion: s.direccion }]);
    }
  }
  const { telefono_secundario: _t2, ...resto } = s;
  const { data, error } = await supa
    .from('servicios_agenda')
    .insert([{ ...resto, monto_extra: 0, estado: 'PENDIENTE', es_taxi: false, orden: 0 }])
    .select('id')
    .single();
  if (error) throw new Error(`No pude agendar: ${error.message}`);
  return String(data.id);
};
