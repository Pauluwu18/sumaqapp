import { CLAVES_CONFIG, publicarConfig } from '../integrations/supabase-main/config';

// =========================================================================
// DESCUENTOS AUTOMÁTICOS ANULADOS
// Si alguien borra un descuento automático (ej. la tardanza estaba justificada),
// su id queda aquí para no volver a crearlo. Se comparte entre celular y PC.
// Ids: "desc-auto-tarde-YYYY-MM-DD-<operario>".
// =========================================================================
export const PREFIJO_AUTO = 'desc-auto-';

export const idDescuentoAutoTardanza = (fecha: string, operarioId: string) => `${PREFIJO_AUTO}tarde-${fecha}-${operarioId}`;

export const esDescuentoAutomatico = (id: string) => id.startsWith(PREFIJO_AUTO);

export const leerAnulados = (): string[] => {
  try {
    const v = JSON.parse(localStorage.getItem(CLAVES_CONFIG.descuentos_auto_anulados) || '[]');
    return Array.isArray(v) ? v.filter(x => typeof x === 'string') : [];
  } catch {
    return [];
  }
};

/** Marca un descuento automático como anulado (se guarda solo lo de los últimos 60 días). */
export const anularDescuentoAuto = (id: string) => {
  if (!esDescuentoAutomatico(id)) return;
  const limite = new Date(Date.now() - 60 * 86400000).toISOString().slice(0, 10);
  const fechaDe = (x: string) => (x.match(/\d{4}-\d{2}-\d{2}/) || [''])[0];
  const lista = [...new Set([...leerAnulados(), id])].filter(x => fechaDe(x) >= limite);
  localStorage.setItem(CLAVES_CONFIG.descuentos_auto_anulados, JSON.stringify(lista));
  publicarConfig('descuentos_auto_anulados', lista);
};
