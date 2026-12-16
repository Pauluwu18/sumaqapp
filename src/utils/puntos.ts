import type { CategoriaCatalogo, ItemServicio, ServicioAgenda, SubcategoriaCatalogo } from '../types';

export const PAGO_POR_PUNTO_DEFAULT = 40;

/** Puntos por defecto cuando aún no se configuraron: 1 punto; 2 desde S/ 150. Se edita en Servicios. */
export const puntosPorDefecto = (precio: number) => (Number(precio) >= 150 ? 2 : 1);

export const puntosDeSubcategoria = (sub: Pick<SubcategoriaCatalogo, 'puntos' | 'precio_sugerido'>): number =>
  typeof sub.puntos === 'number' && sub.puntos >= 0 ? sub.puntos : puntosPorDefecto(sub.precio_sugerido);

const buscarSub = (catalogo: CategoriaCatalogo[], item: ItemServicio): SubcategoriaCatalogo | undefined => {
  const todas = catalogo.flatMap(c => c.subcategorias);
  return (
    todas.find(s => item.subcategoria_id && s.id === item.subcategoria_id) ||
    todas.find(s => s.nombre.trim().toLowerCase() === (item.subcategoria_nombre || '').trim().toLowerCase())
  );
};

/** Puntos de un servicio agendado = suma de (puntos del ítem × cantidad). */
export const puntosDeServicio = (s: Pick<ServicioAgenda, 'items' | 'precio_final'> & { puntos_manual?: number }, catalogo: CategoriaCatalogo[]): number => {
  // Si se fijaron a mano al agendar o al editar, mandan esos
  if (typeof s.puntos_manual === 'number' && s.puntos_manual >= 0) return s.puntos_manual;
  const items = s.items || [];
  if (!items.length) return puntosPorDefecto(s.precio_final);
  let total = 0;
  for (const it of items) {
    const sub = buscarSub(catalogo, it);
    const p = typeof it.puntos === 'number' ? it.puntos : sub ? puntosDeSubcategoria(sub) : puntosPorDefecto(it.precio);
    total += p * (Number(it.valor_editable) > 0 ? Number(it.valor_editable) : 1);
  }
  return Math.round(total * 100) / 100;
};
