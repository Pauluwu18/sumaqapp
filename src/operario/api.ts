import { createClient } from '@supabase/supabase-js';
import { REPO_DEFAULT_MAIN_KEY, REPO_DEFAULT_MAIN_URL } from '../integrations/supabase-main/client';

const sb = createClient(REPO_DEFAULT_MAIN_URL, REPO_DEFAULT_MAIN_KEY, { auth: { persistSession: false, autoRefreshToken: false } });

export interface Sesion { token: string; operario_id: string; nombre: string }
export interface ServicioOp {
  id: string; fecha: string; horario: string; hora_estimada: string; cliente_nombre: string;
  distrito: string; direccion: string; link_maps: string; referencia: string; servicio_detalle: string;
  precio_final: number; monto_extra: number; metodo_pago: string; estado: string; es_taxi: boolean;
  van: string; geo: string; comentarios: string; companeros: string[];
  iniciado_at?: string | null; finalizado_at?: string | null;
  espuma?: { cantidad: number; precio: number; metodo: string } | null;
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
    if (fn === 'op_terminar_servicio' || fn === 'op_iniciar_servicio') {
      if (/METODO_INVALIDO/.test(error.message)) throw new Error('Elige cómo pagó el cliente.');
      if (/EXTRA_INVALIDO/.test(error.message)) throw new Error('Revisa el extra cobrado.');
      if (/ESPUMA_INVALIDA/.test(error.message)) throw new Error('Revisa la venta de espuma: cantidad y precio.');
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

/** Los tres de siempre primero; los demás quedan en "Otros métodos" */
export const METODOS_PRINCIPALES = ['Efectivo', 'Yape Andrea', 'Yape Shogui'] as const;
export const METODOS_OTROS = ['Plin', 'Transferencia', 'Tarjeta', 'Link', 'Yape'] as const;
export const METODOS_PAGO = [...METODOS_PRINCIPALES, ...METODOS_OTROS] as const;
export type MetodoPagoOp = typeof METODOS_PAGO[number];
export interface ResultadoTerminar { estado: 'COMPLETADO'; metodo_pago: string; monto: number; extra: number; espuma: number; corregido: boolean }
export interface DatosTerminar {
  metodo: MetodoPagoOp; nro: number; extra: number | null; fotoUrl: string; observacion: string;
  espuma: { cantidad: number; precio: number; metodo: MetodoPagoOp } | null;
}
/** Marca el servicio como terminado con el método de pago; el cobro entra solo a Caja */
export const terminarServicio = (token: string, servicio: string, d: DatosTerminar) =>
  call<ResultadoTerminar>('op_terminar_servicio', {
    p_token: token, p_servicio: servicio, p_metodo: d.metodo, p_nro: d.nro,
    p_extra: d.extra, p_foto_url: d.fotoUrl, p_observacion: d.observacion,
    p_espuma_cant: d.espuma?.cantidad || 0, p_espuma_precio: d.espuma?.precio || 0, p_espuma_metodo: d.espuma?.metodo || null
  });

/** Guarda la hora en que el operario empezó el servicio */
export const iniciarServicio = (token: string, servicio: string) =>
  call<{ iniciado_at: string }>('op_iniciar_servicio', { p_token: token, p_servicio: servicio });

/** Sube la foto del billete o comprobante al mismo lugar que usa Caja; devuelve su URL pública */
export const subirFotoPago = async (foto: Blob, fecha: string, servicioId: string): Promise<string> => {
  const path = `${fecha}/ing-${servicioId}-${Date.now().toString(36)}.jpg`;
  const { error } = await sb.storage.from('caja-fotos').upload(path, foto, { contentType: 'image/jpeg', upsert: true });
  if (error) throw new Error('No se pudo subir la foto. Revisa tu internet.');
  return sb.storage.from('caja-fotos').getPublicUrl(path).data.publicUrl;
};

// ------------------------------------------------------------- Mis logros
export interface ServicioLogro {
  id: string; fecha: string; horario: string; hora_estimada: string; orden: number;
  cliente_nombre: string; distrito: string; servicio_detalle: string; precio_final: number; estado: string;
  /** Puntos puestos a mano en la agenda ([PTS:n]); null = se calculan por el precio */
  puntos_manual: string | null;
  /** true si los puntos son suyos (es el operario asignado, el primero) */
  principal: boolean;
  inicio: string | null; fin: string | null;
  /** inicio/fin = iniciado_at/finalizado_at del servicio. Hora "HH:MM" del cobro en Caja (para servicios terminados antes de guardar la hora de fin) */
  hora_caja: string | null;
}
export interface DescuentoLogro { fecha: string; monto: number; concepto: string }
export interface DatosLogros { servicios: ServicioLogro[]; descuentos: DescuentoLogro[]; asistencias: FilaHistorial[] }

const llamarLogros = async <T>(fn: string, args: Record<string, unknown>): Promise<T> => {
  try {
    return await call<T>(fn, args);
  } catch (e: any) {
    if (e instanceof ErrorSesion) throw e;
    const m = String(e?.message || '');
    if (/activado|does not exist|Could not find the function/i.test(m)) throw new Error('Mis logros aún no está activado. Avisa a la oficina.');
    throw e;
  }
};

/** Servicios, descuentos y asistencias del operario entre dos fechas (máx. 7 días) */
export const misLogros = (token: string, desde: string, hasta: string) =>
  llamarLogros<DatosLogros>('op_mis_logros', { p_token: token, p_desde: desde, p_hasta: hasta });
