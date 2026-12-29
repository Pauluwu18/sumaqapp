import { getMainSupabase } from './client';

// =========================================================================
// CONFIGURACIÓN COMPARTIDA ENTRE CELULAR Y PC (tabla config_app)
// Catálogo de servicios (con puntos) y pago por punto. Local-first: se guarda
// al instante en el dispositivo y se publica en Supabase; si la tabla aún no
// existe o no hay conexión, queda pendiente y se reintenta.
// =========================================================================
const TABLA = 'config_app';
const LS_PENDIENTES = 'sumaq_config_pendientes';
export const EVENTO_CONFIG = 'sumaq-config';

export const CLAVES_CONFIG = {
  catalogo_servicios: 'sumaq_catalogo_servicios',
  pago_por_punto: 'sumaq_pago_punto',
  sugerir_distancia: 'sumaq_sugerir_distancia',
  reglas_descuento: 'sumaq_reglas_descuento',
  descuentos_auto_anulados: 'sumaq_descuentos_auto_anulados',
  descansos: 'sumaq_descansos'
} as const;
type Clave = keyof typeof CLAVES_CONFIG;

const leerPendientes = (): Clave[] => {
  try {
    return JSON.parse(localStorage.getItem(LS_PENDIENTES) || '[]');
  } catch {
    return [];
  }
};
const marcarPendiente = (clave: Clave, pendiente: boolean) => {
  const set = new Set(leerPendientes());
  if (pendiente) set.add(clave);
  else set.delete(clave);
  localStorage.setItem(LS_PENDIENTES, JSON.stringify([...set]));
};

const leerLocal = (clave: Clave): unknown => {
  const raw = localStorage.getItem(CLAVES_CONFIG[clave]);
  if (raw === null) return undefined;
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
};

const subir = async (clave: Clave, valor: unknown): Promise<boolean> => {
  const supa = getMainSupabase();
  if (!supa) return false;
  try {
    const { error } = await supa.from(TABLA).upsert({ clave, valor, updated_at: new Date().toISOString() });
    if (error) throw error;
    marcarPendiente(clave, false);
    return true;
  } catch (e) {
    console.warn('No se pudo publicar la configuración (¿ya ejecutaste supabase_config.sql?):', e);
    return false;
  }
};

/** Llamar tras guardar un cambio local: lo publica para que el otro dispositivo lo vea. */
export const publicarConfig = (clave: Clave, valor: unknown) => {
  marcarPendiente(clave, true);
  void subir(clave, valor);
};

/** Trae la configuración compartida (y publica lo pendiente). Devuelve true si cambió algo local. */
export const sincronizarConfig = async (): Promise<boolean> => {
  const supa = getMainSupabase();
  if (!supa) return false;
  let filas: { clave: string; valor: unknown }[] = [];
  try {
    const { data, error } = await supa.from(TABLA).select('clave, valor');
    if (error) throw error;
    filas = data || [];
  } catch {
    return false; // sin conexión o tabla inexistente: se sigue con lo local
  }

  let cambio = false;
  for (const clave of Object.keys(CLAVES_CONFIG) as Clave[]) {
    const remoto = filas.find(f => f.clave === clave);
    const local = leerLocal(clave);
    if (leerPendientes().includes(clave) && local !== undefined) {
      await subir(clave, local);
    } else if (remoto) {
      const nuevo = JSON.stringify(remoto.valor);
      if (JSON.stringify(local) !== nuevo) {
        localStorage.setItem(CLAVES_CONFIG[clave], nuevo);
        cambio = true;
      }
    } else if (local !== undefined) {
      await subir(clave, local); // primera vez: este dispositivo siembra la configuración
    }
  }
  if (cambio) window.dispatchEvent(new Event(EVENTO_CONFIG));
  return cambio;
};
