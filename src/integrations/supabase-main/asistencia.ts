import { getMainSupabase } from './client';

/** Dirección pública de la app independiente del operario */
export const URL_APP_OPERARIO = 'https://pauluwu18.github.io/sumaqapp/operario/';

export interface Asistencia {
  id: string;
  operario_id: string;
  operario_nombre: string;
  fecha: string;
  hora: string;
  tardanza: boolean;
  origen: 'QR' | 'MANUAL' | string;
}
export interface AccesoOperario { operario_id: string; dni: string; activo: boolean; tiene_pin: boolean }

const sb = () => {
  const c = getMainSupabase();
  if (!c) throw new Error('Sin conexión con Supabase');
  return c;
};
const rpc = async <T>(fn: string, args: Record<string, unknown> = {}): Promise<T> => {
  const { data, error } = await sb().rpc(fn, args);
  if (error) {
    const m = error.message || '';
    if (/function .* does not exist|Could not find the function/i.test(m)) {
      throw new Error('Falta ejecutar supabase_asistencia.sql en Supabase');
    }
    throw new Error(m);
  }
  return data as T;
};

export const obtenerTokenQR = () => rpc<string>('adm_qr_token');
export const rotarQR = () => rpc<string>('adm_rotar_qr');
export const urlDelQR = (token: string) => `${URL_APP_OPERARIO}?qr=${encodeURIComponent(token)}`;

export const obtenerHoraLimite = () => rpc<string>('adm_hora_limite');
export const guardarHoraLimite = (hora: string) => rpc<string>('adm_hora_limite', { p_hora: hora });

export const listarAccesos = () => rpc<AccesoOperario[]>('adm_listar_acceso');
export const resetearPin = (operarioId: string) => rpc<void>('adm_reset_pin', { p_operario: operarioId });
export const guardarAcceso = (operarioId: string, dni: string, pin: string, activo = true) =>
  rpc<void>('adm_set_acceso', { p_operario: operarioId, p_dni: dni, p_pin: pin, p_activo: activo });

export const marcarAsistencia = (operarioId: string, nombre: string, fecha: string, hora: string) =>
  rpc<void>('adm_marcar_asistencia', { p_operario: operarioId, p_nombre: nombre, p_fecha: fecha, p_hora: hora });
export const borrarAsistencia = (id: string) => rpc<void>('adm_borrar_asistencia', { p_id: id });

export const listarAsistencias = async (desde: string, hasta: string): Promise<Asistencia[]> => {
  const { data, error } = await sb()
    .from('asistencias').select('*').gte('fecha', desde).lte('fecha', hasta).order('hora', { ascending: true });
  if (error) throw new Error(/does not exist|schema cache/i.test(error.message) ? 'Falta ejecutar supabase_asistencia.sql en Supabase' : error.message);
  return (data || []) as Asistencia[];
};

export const horaLima = (iso: string) =>
  new Date(iso).toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'America/Lima' });
export const hoyLima = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(new Date());
