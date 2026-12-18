import type { CategoriaCatalogo, ItemServicio, ServicioAgenda, SubcategoriaCatalogo } from '../types';

export const PAGO_POR_PUNTO_DEFAULT = 40;

/**
 * Puntos por el precio total del servicio: 1 punto hasta S/ 199 (mínimo 1),
 * 2 desde S/ 200, 3 desde S/ 300… (un punto por cada S/ 100). Sin precio = 0.
 */
export const puntosPorPrecio = (precio: number): number => {
  const p = Number(precio) || 0;
  return p > 0 ? Math.max(1, Math.floor(p / 100)) : 0;
};

/** @deprecated usar puntosPorPrecio */
export const puntosPorDefecto = puntosPorPrecio;

export const puntosDeSubcategoria = (sub: Pick<SubcategoriaCatalogo, 'puntos' | 'precio_sugerido'>): number =>
  typeof sub.puntos === 'number' && sub.puntos >= 0 ? sub.puntos : puntosPorDefecto(sub.precio_sugerido);

const buscarSub = (catalogo: CategoriaCatalogo[], item: ItemServicio): SubcategoriaCatalogo | undefined => {
  const todas = catalogo.flatMap(c => c.subcategorias);
  return (
    todas.find(s => item.subcategoria_id && s.id === item.subcategoria_id) ||
    todas.find(s => s.nombre.trim().toLowerCase() === (item.subcategoria_nombre || '').trim().toLowerCase())
  );
};

/**
 * Puntos de un servicio agendado: los puestos a mano si hay; si no, por el precio total
 * (1 punto hasta S/ 199, 2 desde S/ 200, 3 desde S/ 300…). Ya no dependen de los ítems,
 * así salen iguales en todos los celulares.
 */
export const puntosDeServicio = (
  s: Pick<ServicioAgenda, 'precio_final'> & { items?: ItemServicio[]; puntos_manual?: number },
  _catalogo?: CategoriaCatalogo[]
): number => {
  if (typeof s.puntos_manual === 'number' && s.puntos_manual >= 0) return s.puntos_manual;
  return puntosPorPrecio(s.precio_final);
};

// Se mantiene por compatibilidad (ítems guardados con sus puntos), ya no entra al cálculo del sueldo
export const _buscarSub = buscarSub;
