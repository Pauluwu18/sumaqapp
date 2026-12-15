import type { Operario, ServicioAgenda } from '../types';
import type { MovimientoCaja } from '../integrations/supabase-main/caja';
import { leerMetaConcepto } from '../integrations/supabase-main/cajaCategorias';
import { ordenTurno } from './businessRules';

// =========================================================================
// GASTOS DE TAXI LIGADOS A LOS SERVICIOS
// Se guardan como SALIDA de Caja con categoría TAXIS y el número de servicio del
// operario en el día ("[#TAXIS:2]"), igual que al registrarlos en Caja. Así entran
// solos a la casilla correcta del Excel semanal.
// =========================================================================

const sinTildes = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '');
/** Mismo criterio que el Excel semanal: primer nombre en mayúsculas y sin tildes */
export const claveOperario = (nombre: string) => sinTildes((nombre || '').trim().split(/\s+/)[0] || '').toUpperCase();

export const nombreOperario = (o?: Operario) => (o ? o.nombres || o.nombre_completo || '' : '');

const idsDe = (s: ServicioAgenda): string[] =>
  s.operario_ids?.length ? s.operario_ids : s.operario_id ? [s.operario_id] : [];

/** Número del servicio (1°, 2°, 3°…) en el día del operario, ordenado como en el Excel semanal. */
export const nroServicioDelOperario = (servicio: ServicioAgenda, operarioId: string, serviciosDelDia: ServicioAgenda[]): number => {
  const suyos = serviciosDelDia
    .filter(s => s.estado !== 'CANCELADO' && s.fecha === servicio.fecha && idsDe(s).includes(operarioId))
    .sort((a, b) => ordenTurno(a.horario) - ordenTurno(b.horario) || (Number(a.orden) || 0) - (Number(b.orden) || 0));
  const i = suyos.findIndex(s => s.id === servicio.id);
  return i >= 0 ? i + 1 : suyos.length + 1;
};

/** El servicio anterior del operario ese día (para proponer "Taxi Comas → Los Olivos"). */
export const servicioAnteriorDelOperario = (servicio: ServicioAgenda, operarioId: string, serviciosDelDia: ServicioAgenda[]) => {
  const suyos = serviciosDelDia
    .filter(s => s.estado !== 'CANCELADO' && s.fecha === servicio.fecha && idsDe(s).includes(operarioId))
    .sort((a, b) => ordenTurno(a.horario) - ordenTurno(b.horario) || (Number(a.orden) || 0) - (Number(b.orden) || 0));
  const i = suyos.findIndex(s => s.id === servicio.id);
  return i > 0 ? suyos[i - 1] : null;
};

/** Total de taxi registrado en Caja para cada servicio del día (por operario y número de servicio). */
export const taxisPorServicio = (
  serviciosDelDia: ServicioAgenda[],
  operarios: Operario[],
  movimientos: MovimientoCaja[]
): Record<string, number> => {
  // Gastos de taxi agrupados por "OPERARIO|fecha|nro"
  const gastos = new Map<string, number>();
  for (const m of movimientos) {
    if (m.tipo !== 'SALIDA' || !m.operario.trim()) continue;
    const meta = leerMetaConcepto(m.concepto);
    if (meta.categoria !== 'TAXIS') continue;
    const k = `${claveOperario(m.operario)}|${m.fecha}|${meta.nro || 1}`;
    gastos.set(k, (gastos.get(k) || 0) + m.monto);
  }
  const res: Record<string, number> = {};
  if (!gastos.size) return res;
  for (const s of serviciosDelDia) {
    const opId = idsDe(s)[0];
    const op = operarios.find(o => o.id === opId);
    if (!op) continue;
    const k = `${claveOperario(nombreOperario(op))}|${s.fecha}|${nroServicioDelOperario(s, opId, serviciosDelDia)}`;
    if (gastos.has(k)) res[s.id] = gastos.get(k)!;
  }
  return res;
};
