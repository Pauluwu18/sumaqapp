import type { EstadoServicio, Operario, ServicioAgenda } from '../types';
import { ordenTurno } from './businessRules';
import { kmEntreServicios } from './sugerenciaOperarios';
import { buscarDuplicados } from './duplicados';
import { nroServicioDelOperario } from './taxiServicio';
import { puntosDeServicio } from './puntos';
import { updateServicio, deleteServicioRecord, getCatalogoPersonalizado, getPagoPorPunto } from '../integrations/supabase-main/services';
import { guardarMovimiento, eliminarMovimiento, horaLocalAhora, type MovimientoCaja } from '../integrations/supabase-main/caja';

// =========================================================================
// ESTADO DE CADA SERVICIO Y ALERTAS DE LA RUTA (tablero y lista de agenda)
// =========================================================================

export const ESTADO_INFO: Record<EstadoServicio, { etiqueta: string; color: string }> = {
  PENDIENTE: { etiqueta: 'Pendiente', color: '#8A9BB0' },
  EN_CAMINO: { etiqueta: 'En camino', color: '#f59e0b' },
  COMPLETADO: { etiqueta: 'Terminado', color: '#10b981' },
  CANCELADO: { etiqueta: 'Cancelado', color: '#ef4444' }
};

/** Al tocar el estado: Pendiente → En camino → Terminado → Pendiente */
export const siguienteEstado = (e: EstadoServicio): EstadoServicio =>
  e === 'PENDIENTE' ? 'EN_CAMINO' : e === 'EN_CAMINO' ? 'COMPLETADO' : 'PENDIENTE';

export interface AlertaServicio {
  tipo: 'choque' | 'lejos' | 'duplicado';
  texto: string;
}

/** Más de esto entre turnos seguidos es un salto muy largo. */
const KM_SALTO_LARGO = 12;

const minutosDeHora = (h?: string): number => {
  const m = (h || '').toLowerCase().match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm)/);
  if (!m) return 0;
  return (Number(m[1]) % 12 + (m[3] === 'pm' ? 12 : 0)) * 60 + Number(m[2] || 0);
};

const idsDe = (s: ServicioAgenda): string[] =>
  s.operario_ids?.length ? s.operario_ids : s.operario_id ? [s.operario_id] : [];

/**
 * Revisa la ruta de cada operario en el día:
 * - choque: tiene dos servicios en el mismo turno
 * - lejos: entre dos turnos seguidos tiene que cruzar más de 12 km
 * Devuelve las alertas por id de servicio.
 */
export const calcularAlertas = (servicios: ServicioAgenda[], operarios: Operario[]): Record<string, AlertaServicio[]> => {
  const alertas: Record<string, AlertaServicio[]> = {};
  const agregar = (id: string, a: AlertaServicio) => (alertas[id] = [...(alertas[id] || []), a]);
  const nombre = (id: string) => {
    const o = operarios.find(x => x.id === id);
    return (o?.nombres || o?.nombre_completo || 'El operario').split(' ')[0];
  };

  // Mismo servicio (misma dirección y mismos ítems) agendado dos veces el mismo día
  for (const s of servicios) {
    if (s.estado === 'CANCELADO') continue;
    const otros = buscarDuplicados(s, servicios);
    if (otros.length) {
      agregar(s.id, { tipo: 'duplicado', texto: `Posible duplicado: misma dirección y mismos ítems que ${otros.length === 1 ? 'otro servicio' : `${otros.length} servicios más`} este día (${otros.map(o => o.horario).join(', ')})` });
    }
  }

  const porOperario = new Map<string, ServicioAgenda[]>();
  for (const s of servicios) {
    if (s.estado === 'CANCELADO') continue;
    for (const id of idsDe(s)) porOperario.set(id, [...(porOperario.get(id) || []), s]);
  }

  for (const [opId, lista] of porOperario) {
    lista.sort((a, z) => ordenTurno(a.horario) - ordenTurno(z.horario) || minutosDeHora(a.hora_estimada) - minutosDeHora(z.hora_estimada));
    for (let i = 0; i < lista.length; i++) {
      const s = lista[i];
      const mismos = lista.filter(x => x !== s && ordenTurno(x.horario) === ordenTurno(s.horario));
      if (mismos.length) {
        agregar(s.id, { tipo: 'choque', texto: `Choque: ${nombre(opId)} también tiene a ${mismos.map(x => x.cliente_nombre).join(', ')} en este turno` });
      }
      const previo = lista[i - 1];
      if (previo && ordenTurno(s.horario) - ordenTurno(previo.horario) === 1) {
        const km = kmEntreServicios(previo, s);
        if (km !== null && km > KM_SALTO_LARGO) {
          agregar(s.id, { tipo: 'lejos', texto: `Salto largo: ~${Math.round(km)} km desde ${previo.distrito} en un turno` });
        }
      }
    }
  }
  return alertas;
};

// =========================================================================
// AL TERMINAR UN SERVICIO: ingreso a Caja + puntos del operario
// =========================================================================

/** Aviso corto para mostrar en pantalla (lo escucha la agenda) */
export const EVENTO_AVISO = 'sumaq-aviso';
const avisar = (texto: string) => window.dispatchEvent(new CustomEvent(EVENTO_AVISO, { detail: texto }));

const ORDINALES = ['Primer', 'Segundo', 'Tercer', 'Cuarto', 'Quinto', 'Sexto', 'Séptimo', 'Octavo'];

/** Id fijo del ingreso de cada servicio: si se marca "terminado" dos veces, no se duplica en Caja */
export const idIngresoDeServicio = (servicioId: string) => `ing-${servicioId}`;

/**
 * Cambia el estado del servicio. Al pasar a TERMINADO:
 *  - registra el ingreso en Caja (precio + extra, con el operario y el método de pago)
 *  - avisa los puntos que gana el operario (para su sueldo: puntos × pago por punto)
 * Si se desmarca un servicio terminado, se quita su ingreso de Caja.
 */
export const aplicarEstado = async (
  s: ServicioAgenda,
  nuevo: EstadoServicio,
  operarios: Operario[],
  serviciosDelDia: ServicioAgenda[]
): Promise<void> => {
  const antes = s.estado;
  // El estado y la Caja se guardan a la vez (cada uno ya guarda primero en el teléfono)
  const guardandoEstado = updateServicio(s.id, { estado: nuevo });

  const opId = idsDe(s)[0] || '';
  const op = operarios.find(o => o.id === opId);
  const nombreOp = op ? (op.nombres || op.nombre_completo || '').trim() : '';

  if (nuevo === 'COMPLETADO' && antes !== 'COMPLETADO') {
    const monto = Math.round(((Number(s.precio_final) || 0) + (Number(s.monto_extra) || 0)) * 100) / 100;
    const nro = opId ? nroServicioDelOperario(s, opId, serviciosDelDia) : 0;
    const puntos = puntosDeServicio(s, getCatalogoPersonalizado());
    const pago = getPagoPorPunto();
    if (monto > 0) {
      const ahora = new Date();
      let usuario = '';
      try {
        usuario = JSON.parse(localStorage.getItem('sumaq_auth_user') || 'null')?.username || '';
      } catch {
        /* sin sesión */
      }
      const ordinal = nro ? `${ORDINALES[nro - 1] || `${nro}°`} servicio` : 'Servicio';
      const mov: MovimientoCaja = {
        id: idIngresoDeServicio(s.id),
        fecha: s.fecha,
        hora: horaLocalAhora(ahora),
        tipo: 'ENTRADA',
        monto,
        operario: nombreOp,
        concepto: `${ordinal} · ${s.cliente_nombre} · ${s.distrito}`,
        metodo_pago: s.metodo_pago || 'Efectivo',
        foto_url: '',
        tiene_foto: false,
        registrado_por: usuario,
        created_at: ahora.toISOString()
      };
      const quien = nombreOp ? nombreOp.split(' ')[0] : 'sin operario';
      avisar(`✅ Terminado · S/ ${monto} a Caja · +${puntos} pt${puntos === 1 ? '' : 's'} para ${quien} (S/ ${Math.round(puntos * pago * 100) / 100})`);
      await guardarMovimiento(mov);
    } else {
      const quien = nombreOp ? nombreOp.split(' ')[0] : 'sin operario';
      avisar(`✅ Terminado · +${puntos} pt${puntos === 1 ? '' : 's'} para ${quien} (S/ ${Math.round(puntos * pago * 100) / 100})`);
    }
  } else if (antes === 'COMPLETADO' && nuevo !== 'COMPLETADO') {
    avisar(`Se quitó el ingreso de ${s.cliente_nombre} de Caja y sus puntos`);
    await eliminarMovimiento({
      id: idIngresoDeServicio(s.id),
      fecha: s.fecha,
      hora: '',
      tipo: 'ENTRADA',
      monto: 0,
      operario: '',
      concepto: '',
      metodo_pago: '',
      foto_url: '',
      tiene_foto: false,
      registrado_por: '',
      created_at: ''
    });
  }
  await guardandoEstado;
};

/**
 * Si un servicio terminado se edita después (precio, extra, método de pago u operario),
 * su ingreso en Caja se pone al día. Solo toca ingresos creados al terminar (id "ing-…").
 * Devuelve cuántos se actualizaron.
 */
export const ponerAlDiaIngresos = async (
  servicios: ServicioAgenda[],
  movimientos: MovimientoCaja[],
  operarios: Operario[]
): Promise<number> => {
  let n = 0;
  for (const s of servicios) {
    if (s.estado !== 'COMPLETADO') continue;
    const mov = movimientos.find(m => m.id === idIngresoDeServicio(s.id));
    if (!mov) continue;
    const op = operarios.find(o => o.id === idsDe(s)[0]);
    const esperado = {
      monto: Math.round(((Number(s.precio_final) || 0) + (Number(s.monto_extra) || 0)) * 100) / 100,
      operario: op ? (op.nombres || op.nombre_completo || '').trim() : mov.operario,
      metodo_pago: s.metodo_pago || mov.metodo_pago
    };
    if (esperado.monto <= 0) continue;
    if (mov.monto !== esperado.monto || mov.operario !== esperado.operario || mov.metodo_pago !== esperado.metodo_pago) {
      await guardarMovimiento({ ...mov, ...esperado });
      n++;
    }
  }
  return n;
};

/**
 * Elimina un servicio (cliente que canceló). Si ya estaba terminado, también quita su ingreso de Caja
 * para que la caja y los puntos no queden con un servicio que ya no existe.
 */
export const eliminarServicio = async (s: ServicioAgenda): Promise<void> => {
  if (s.estado === 'COMPLETADO') {
    await eliminarMovimiento({
      id: idIngresoDeServicio(s.id), fecha: s.fecha, hora: '', tipo: 'ENTRADA', monto: 0, operario: '',
      concepto: '', metodo_pago: '', foto_url: '', tiene_foto: false, registrado_por: '', created_at: ''
    });
  }
  await deleteServicioRecord(s.id);
};
