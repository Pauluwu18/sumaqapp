import type { Operario, ServicioAgenda } from '../types';
import type { MovimientoCaja } from '../integrations/supabase-main/caja';
import { armarConcepto, leerMetaConcepto, limpiarConcepto } from '../integrations/supabase-main/cajaCategorias';
import { CLAVES_CONFIG, EVENTO_CONFIG, publicarConfig } from '../integrations/supabase-main/config';
import { claveOperario, nombreOperario, nroServicioDelOperario } from './taxiServicio';

// =========================================================================
// DESCUENTOS AL OPERARIO (tardanza, falta, daño…) CON SU RAZÓN
// * Las reglas (cuánto se descuenta por cada motivo y por minutos de tardanza)
//   se configuran en Ajustes y se comparten entre celular y PC (config_app).
// * Cada descuento es una SALIDA de Caja con casilla DESCUENTO y el número de
//   servicio del operario en el día ("[#DESCUENTO:2]"), igual que los taxis.
//   Así sale como nota en ese servicio, en Sueldos de la semana y en el Excel.
// =========================================================================

export interface MotivoDescuento {
  id: string;
  nombre: string;
  /** Monto sugerido en soles (0 = se escribe cada vez) */
  monto: number;
}

/** Desde cuántos minutos tarde se aplica cada monto (el tramo más alto que se alcance) */
export interface TramoTardanza {
  desdeMin: number;
  monto: number;
}

/** Descuento automático: al registrarse una llegada tarde, se aplica solo según los tramos */
export interface AutoDescuento {
  tardanza: boolean;
  /** Solo a quienes tienen su primer servicio del día en el 1er turno (la hora límite es de la mañana) */
  soloPrimerTurno: boolean;
  /** Día desde el que se activó (no se cobra hacia atrás) */
  desde: string;
}

export interface ReglasDescuento {
  motivos: MotivoDescuento[];
  tardanza: TramoTardanza[];
  auto: AutoDescuento;
}

export const MOTIVO_TARDANZA = 'tardanza';

// Los mismos motivos que ya tenía Caja. Los montos quedan en 0 hasta que se configuren.
const REGLAS_INICIALES: ReglasDescuento = {
  motivos: [
    { id: MOTIVO_TARDANZA, nombre: 'Tardanza', monto: 0 },
    { id: 'falta', nombre: 'Falta', monto: 0 },
    { id: 'dano', nombre: 'Daño', monto: 0 },
    { id: 'mala-atencion', nombre: 'Mala atención', monto: 0 },
    { id: 'uniforme', nombre: 'Uniforme', monto: 0 }
  ],
  tardanza: [],
  auto: { tardanza: false, soloPrimerTurno: true, desde: '' }
};

const redondear = (n: number) => Math.round((Number(n) || 0) * 100) / 100;

const normalizar = (v: any): ReglasDescuento => {
  const motivos: MotivoDescuento[] = Array.isArray(v?.motivos)
    ? v.motivos
        .filter((m: any) => m && String(m.nombre || '').trim())
        .map((m: any, i: number) => ({ id: String(m.id || `m${i}`), nombre: String(m.nombre).trim(), monto: Math.max(0, redondear(m.monto)) }))
    : REGLAS_INICIALES.motivos.map(m => ({ ...m }));
  if (!motivos.some(m => m.id === MOTIVO_TARDANZA)) motivos.unshift({ id: MOTIVO_TARDANZA, nombre: 'Tardanza', monto: 0 });
  const tardanza: TramoTardanza[] = Array.isArray(v?.tardanza)
    ? v.tardanza
        .map((t: any) => ({ desdeMin: Math.max(0, Math.round(Number(t?.desdeMin) || 0)), monto: Math.max(0, redondear(t?.monto)) }))
        .sort((a: TramoTardanza, b: TramoTardanza) => a.desdeMin - b.desdeMin)
    : [];
  const auto: AutoDescuento = {
    tardanza: Boolean(v?.auto?.tardanza),
    soloPrimerTurno: v?.auto?.soloPrimerTurno === undefined ? true : Boolean(v.auto.soloPrimerTurno),
    desde: typeof v?.auto?.desde === 'string' ? v.auto.desde : ''
  };
  return { motivos, tardanza, auto };
};

export const leerReglasDescuento = (): ReglasDescuento => {
  try {
    const raw = localStorage.getItem(CLAVES_CONFIG.reglas_descuento);
    return normalizar(raw ? JSON.parse(raw) : null);
  } catch {
    return normalizar(null);
  }
};

export const guardarReglasDescuento = (r: ReglasDescuento) => {
  const valor = normalizar(r);
  localStorage.setItem(CLAVES_CONFIG.reglas_descuento, JSON.stringify(valor));
  publicarConfig('reglas_descuento', valor);
  window.dispatchEvent(new Event(EVENTO_CONFIG));
};

/** Monto sugerido para una tardanza de N minutos (0 si no hay tramo que la cubra). */
export const montoPorTardanza = (minutos: number, reglas: ReglasDescuento = leerReglasDescuento()): number => {
  let monto = 0;
  for (const t of reglas.tardanza) if (minutos >= t.desdeMin) monto = t.monto;
  if (!reglas.tardanza.length) monto = reglas.motivos.find(m => m.id === MOTIVO_TARDANZA)?.monto || 0;
  return monto;
};

/** Minutos tarde según la hora de llegada (ISO) y la hora límite "HH:MM" (hora de Lima). */
export const minutosTarde = (horaIso: string, horaLimite: string): number => {
  const partes = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Lima' })
    .formatToParts(new Date(horaIso));
  const h = Number(partes.find(p => p.type === 'hour')?.value || 0) % 24;
  const m = Number(partes.find(p => p.type === 'minute')?.value || 0);
  const [lh, lm] = (horaLimite || '00:00').split(':').map(Number);
  return Math.max(0, h * 60 + m - ((lh || 0) * 60 + (lm || 0)));
};

// ---------------------------------------------------------------------------
// Concepto en Caja: "Descuento por tardanza · 22 min tarde · 1° servicio · CLIENTE [#DESCUENTO:1]"
// ---------------------------------------------------------------------------
export const armarConceptoDescuento = (motivo: string, detalle: string, nro?: number, cliente?: string): string => {
  const partes = [`Descuento por ${motivo.trim().toLowerCase()}`];
  if (detalle.trim()) partes.push(detalle.trim());
  if (nro) partes.push(`${nro}° servicio`);
  if (cliente?.trim()) partes.push(cliente.trim());
  return armarConcepto(partes.join(' · '), 'DESCUENTO', nro);
};

/** La razón para mostrar: "Tardanza · 22 min tarde" (sin el número de servicio ni el cliente). */
export const razonDescuento = (concepto: string): string => {
  let t = limpiarConcepto(concepto).replace(/\s*·\s*\d+°\s*servicio\b.*$/i, '').trim();
  t = t.replace(/^descuento(\s+por)?(\s+|$)/i, '').trim();
  return t ? t.charAt(0).toUpperCase() + t.slice(1) : 'Sin razón anotada';
};

export interface DescuentoAplicado {
  id: string;
  monto: number;
  razon: string;
  operario: string;
  fecha: string;
  nro?: number;
}

export const esDescuento = (m: MovimientoCaja) => m.tipo === 'SALIDA' && leerMetaConcepto(m.concepto).categoria === 'DESCUENTO';

export const aDescuento = (m: MovimientoCaja): DescuentoAplicado => ({
  id: m.id,
  monto: m.monto,
  razon: razonDescuento(m.concepto),
  operario: m.operario,
  fecha: m.fecha,
  nro: leerMetaConcepto(m.concepto).nro
});

const idsDe = (s: ServicioAgenda): string[] =>
  s.operario_ids?.length ? s.operario_ids : s.operario_id ? [s.operario_id] : [];

/**
 * Descuentos de Caja ligados a cada servicio del día (por operario, fecha y número de servicio).
 * Los descuentos sin número de servicio (registrados en Caja para el día) no se pegan a ningún servicio.
 */
export const descuentosPorServicio = (
  serviciosDelDia: ServicioAgenda[],
  operarios: Operario[],
  movimientos: MovimientoCaja[]
): Record<string, DescuentoAplicado[]> => {
  const grupos = new Map<string, DescuentoAplicado[]>();
  for (const m of movimientos) {
    if (!esDescuento(m) || !m.operario.trim()) continue;
    const d = aDescuento(m);
    if (!d.nro) continue;
    const k = `${claveOperario(m.operario)}|${m.fecha}|${d.nro}`;
    grupos.set(k, [...(grupos.get(k) || []), d]);
  }
  const res: Record<string, DescuentoAplicado[]> = {};
  if (!grupos.size) return res;
  for (const s of serviciosDelDia) {
    if (s.estado === 'CANCELADO') continue;
    const opId = idsDe(s)[0];
    const op = operarios.find(o => o.id === opId) || s.operarios?.[0];
    if (!op || !opId) continue;
    const k = `${claveOperario(nombreOperario(op))}|${s.fecha}|${nroServicioDelOperario(s, opId, serviciosDelDia)}`;
    if (grupos.has(k)) res[s.id] = grupos.get(k)!;
  }
  return res;
};

/** Primer servicio del día de un operario (el de su llegada), para ligar la tardanza. */
export const primerServicioDelOperario = (operarioId: string, serviciosDelDia: ServicioAgenda[]): ServicioAgenda | null => {
  const suyos = serviciosDelDia.filter(s => s.estado !== 'CANCELADO' && idsDe(s).includes(operarioId));
  if (!suyos.length) return null;
  return suyos.find(s => nroServicioDelOperario(s, operarioId, serviciosDelDia) === 1) || suyos[0];
};

export const soles = (n: number) => `S/ ${(Number(n) || 0).toFixed(2).replace(/\.00$/, '')}`;
