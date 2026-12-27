import { createClient } from '@supabase/supabase-js';
import { REPO_DEFAULT_MAIN_KEY, REPO_DEFAULT_MAIN_URL } from '../integrations/supabase-main/client';

const sb = createClient(REPO_DEFAULT_MAIN_URL, REPO_DEFAULT_MAIN_KEY, { auth: { persistSession: false, autoRefreshToken: false } });

export interface Sesion { token: string; operario_id: string; nombre: string }
export interface ServicioOp {
  id: string; fecha: string; horario: string; hora_estimada: string; cliente_nombre: string;
  distrito: string; direccion: string; link_maps: string; referencia: string; servicio_detalle: string;
  precio_final: number; monto_extra: number; metodo_pago: string; estado: string; es_taxi: boolean;
  van: string; geo: string; comentarios: string; companeros: string[];
}
export interface MiAsistencia { hora: string; tardanza: boolean; origen: string }
export interface Yo { nombre: string; hoy: string; asistencia: MiAsistencia | null }
export interface FilaHistorial { fecha: string; hora: string; tardanza: boolean; origen: string }

export class ErrorSesion extends Error {}

const call = async <T>(fn: string, args: Record<string, unknown>): Promise<T> => {
  const { data, error } = await sb.rpc(fn, args);
  if (error) {
    if (/SESION_INVALIDA/.test(error.message)) throw new ErrorSesion('Tu sesión venció. Ingresa de nuevo.');
    if (/QR_INVALIDO/.test(error.message)) throw new Error('Este QR ya no es válido. Pide el QR vigente.');
    if (fn === 'op_terminar_servicio') {
      if (/METODO_INVALIDO/.test(error.message)) throw new Error('Elige cómo pagó el cliente.');
      if (/SERVICIO_NO_ENCONTRADO/.test(error.message)) throw new Error('Este servicio ya no está asignado a ti. Actualiza la lista.');
      if (/SERVICIO_CANCELADO/.test(error.message)) throw new Error('Este servicio fue cancelado.');
      if (/FUERA_DE_FECHA/.test(error.message)) throw new Error('Solo puedes terminar servicios de hoy o de ayer.');
      if (/does not exist|Could not find the function/i.test(error.message)) throw new Error('Terminar servicios desde la app aún no está activado. Avisa a la oficina.');
    }
    if (/does not exist|Could not find the function/i.test(error.message)) throw new Error('El sistema de asistencia aún no está activado.');
    throw new Error(error.message || 'Error de conexión');
  }
  return data as T;
};

/** El DNI está registrado pero aún no tiene PIN: hay que pedirle que cree uno */
export class FaltaCrearPin extends Error {}

export const login = async (dni: string, pin: string): Promise<Sesion> => {
  const r = await call<any>('op_login', { p_dni: dni, p_pin: pin });
  if (r?.error === 'CREAR_PIN') throw new FaltaCrearPin('Crea tu PIN');
  if (r?.error === 'BLOQUEADO') throw new Error('Demasiados intentos. Espera 15 minutos.');
  if (r?.error) throw new Error('DNI o PIN incorrecto.');
  return r as Sesion;
};
export const crearPin = async (dni: string, pin: string): Promise<Sesion> => {
  const r = await call<any>('op_crear_pin', { p_dni: dni, p_pin: pin });
  if (r?.error === 'PIN_INVALIDO') throw new Error('El PIN debe tener 4 números.');
  if (r?.error) throw new Error('No se pudo crear tu cuenta. Puede ser que tu DNI aún no esté registrado o que ya tengas un PIN. Si ya lo creaste, toca "Ya tengo cuenta" e ingresa; si lo olvidaste, pide al administrador que lo reinicie.');
  return r as Sesion;
};
export const logout = (token: string) => call<void>('op_logout', { p_token: token }).catch(() => undefined);
export const yo = (token: string) => call<Yo>('op_yo', { p_token: token });
export const registrar = (token: string, qr: string) => call<{ estado: 'OK' | 'YA'; hora: string; tardanza: boolean }>('op_registrar', { p_token: token, p_qr: qr });
export const historial = (token: string) => call<FilaHistorial[]>('op_historial', { p_token: token, p_desde: null });
export const misServicios = (token: string, fecha: string) => call<ServicioOp[]>('op_mis_servicios', { p_token: token, p_fecha: fecha });

export const METODOS_PAGO = ['Efectivo', 'Yape', 'Plin', 'Transferencia'] as const;
export type MetodoPagoOp = typeof METODOS_PAGO[number];
export interface ResultadoTerminar { estado: 'COMPLETADO'; metodo_pago: string; monto: number; corregido: boolean }
/** Marca el servicio como terminado con el método de pago; el cobro entra solo a Caja */
export const terminarServicio = (token: string, servicio: string, metodo: MetodoPagoOp, nro: number) =>
  call<ResultadoTerminar>('op_terminar_servicio', { p_token: token, p_servicio: servicio, p_metodo: metodo, p_nro: nro });
