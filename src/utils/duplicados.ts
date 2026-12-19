import type { ServicioAgenda } from '../types';

// =========================================================================
// SERVICIOS DUPLICADOS
// Mismo día, misma dirección y mismos ítems.
// (Pasa al pegar dos veces la misma plantilla o al agendar desde dos celulares.)
// Un cliente con dos servicios distintos el mismo día NO es duplicado.
// =========================================================================

const sinTildes = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const texto = (t?: string) => sinTildes((t || '').toLowerCase()).replace(/[^a-z0-9]+/g, ' ').trim();

/** Palabras sin tildes ni plural, sin relleno ("6 Sillas de Comedor" → "6 silla") */
const RELLENO = new Set(['de', 'del', 'la', 'el', 'los', 'las', 'y', 'con', 'x', 'unidad', 'aprox', 'comedor']);
const palabra = (w: string) => (w.length > 4 && w.endsWith('es') && !/[aeiou]es$/.test(w) ? w.slice(0, -2) : w.length > 3 && w.endsWith('s') ? w.slice(0, -1) : w);
const parte = (p: string) => texto(p).split(' ').filter(w => w && !RELLENO.has(w)).map(palabra).sort().join(' ');

/** Ítems de un servicio como una "huella" que no depende del orden ni de mayúsculas, tildes o plurales */
export const huellaItems = (detalle?: string): string =>
  (detalle || '').split(/\+|,|\by\b|\n/i).map(parte).filter(Boolean).sort().join(' | ');

/** Misma dirección (sin mayúsculas, tildes ni signos) */
export const mismaDireccion = (a?: string, b?: string): boolean => {
  const da = texto(a);
  return Boolean(da) && da === texto(b);
};

/** Duplicado = mismo día, misma dirección y mismos ítems (el mismo cliente puede tener otro servicio ese día) */
export const esDuplicado = (
  a: { direccion?: string; servicio_detalle?: string },
  b: { direccion?: string; servicio_detalle?: string }
): boolean => {
  if (!mismaDireccion(a.direccion, b.direccion)) return false;
  const ha = huellaItems(a.servicio_detalle);
  return Boolean(ha) && ha === huellaItems(b.servicio_detalle);
};

/** Servicios (no cancelados) ya agendados ese día con la misma dirección y los mismos ítems. */
export const buscarDuplicados = (
  nuevo: { id?: string; fecha: string; direccion?: string; servicio_detalle?: string },
  servicios: ServicioAgenda[]
): ServicioAgenda[] =>
  servicios.filter(s => s.id !== nuevo.id && s.fecha === nuevo.fecha && s.estado !== 'CANCELADO' && esDuplicado(nuevo, s));
