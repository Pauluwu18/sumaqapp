import type { EstadoServicio, Operario, ServicioAgenda } from '../types';
import { ordenTurno } from './businessRules';
import { kmEntreServicios } from './sugerenciaOperarios';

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
  tipo: 'choque' | 'lejos';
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
