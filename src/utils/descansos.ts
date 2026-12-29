import { CLAVES_CONFIG, EVENTO_CONFIG, publicarConfig } from '../integrations/supabase-main/config';
import { getMainSupabase } from '../integrations/supabase-main/client';

// =========================================================================
// OPERARIOS QUE DESCANSAN (por día)
// En el tablero del día, mantener presionado el nombre de un operario permite
// marcarlo "Descansando" o "Activo". Vale solo para ese día y se comparte entre
// celular y PC (config_app, clave "descansos"): { "2026-12-29": ["idOperario", ...] }.
// Se guarda solo lo de los últimos 60 días.
// =========================================================================
export type Descansos = Record<string, string[]>;

const DIAS_GUARDADOS = 60;

const limpiar = (v: unknown): Descansos => {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return {};
  const limite = new Date(Date.now() - DIAS_GUARDADOS * 86400000).toISOString().slice(0, 10);
  const out: Descansos = {};
  for (const [fecha, ids] of Object.entries(v as Record<string, unknown>)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha) || fecha < limite || !Array.isArray(ids)) continue;
    const lista = [...new Set(ids.filter((x): x is string => typeof x === 'string' && x !== ''))];
    if (lista.length) out[fecha] = lista;
  }
  return out;
};

export const leerDescansos = (): Descansos => {
  try {
    return limpiar(JSON.parse(localStorage.getItem(CLAVES_CONFIG.descansos) || '{}'));
  } catch {
    return {};
  }
};

/** Ids de los operarios que descansan ese día */
export const descansanEl = (fecha: string): string[] => leerDescansos()[fecha] || [];

const aplicar = (base: Descansos, fecha: string, operarioId: string, descansa: boolean): Descansos => {
  const lista = (base[fecha] || []).filter(id => id !== operarioId);
  if (descansa) lista.push(operarioId);
  const n = { ...base };
  if (lista.length) n[fecha] = lista;
  else delete n[fecha];
  return limpiar(n);
};

const guardarLocal = (v: Descansos) => {
  try {
    localStorage.setItem(CLAVES_CONFIG.descansos, JSON.stringify(v));
  } catch {
    /* sin espacio: queda solo en pantalla */
  }
};

/**
 * Marca a un operario como descansando (o activo otra vez) ese día.
 * Se ve al instante en este dispositivo. Antes de publicar, trae lo último guardado
 * para no borrar lo que otro celular marcó mientras tanto.
 */
export const marcarDescanso = async (fecha: string, operarioId: string, descansa: boolean): Promise<void> => {
  const local = aplicar(leerDescansos(), fecha, operarioId, descansa);
  guardarLocal(local);

  let base = local;
  const supa = getMainSupabase();
  if (supa) {
    try {
      const { data, error } = await supa.from('config_app').select('valor').eq('clave', 'descansos').maybeSingle();
      if (!error && data) base = aplicar(limpiar(data.valor), fecha, operarioId, descansa);
    } catch {
      /* sin conexión: se publica lo local y se reintenta luego */
    }
  }
  if (JSON.stringify(base) !== JSON.stringify(local)) {
    guardarLocal(base);
    window.dispatchEvent(new Event(EVENTO_CONFIG));
  }
  publicarConfig('descansos', base);
};
