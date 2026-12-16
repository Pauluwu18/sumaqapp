import { TurnoHorario } from '../types';

export const TURNOS: TurnoHorario[] = ['1er turno', '2do turno', '3er turno', '4to turno', '5to turno', '6to turno', '7mo turno'];

/** Turnos antiguos (Mañana/Tarde/Extras) → equivalentes nuevos; cualquier valor desconocido cae en el 1er turno */
export const normalizarTurno = (h: unknown): TurnoHorario => {
  const v = String(h ?? '').trim();
  if ((TURNOS as string[]).includes(v)) return v as TurnoHorario;
  if (/^ma[ñn]ana$/i.test(v)) return '1er turno';
  if (/^tarde$/i.test(v)) return '2do turno';
  if (/^extras?$/i.test(v)) return '3er turno';
  return '1er turno';
};

/** Posición 0..6 del turno (para ordenar) */
export const ordenTurno = (h: unknown): number => TURNOS.indexOf(normalizarTurno(h));

// Franjas de llegada disponibles (de 8:00am a 9:00pm); cualquier turno puede usar cualquiera
const generarFranjas = (): string[] => {
  const fmt = (min: number) => {
    const h24 = Math.floor(min / 60);
    const m = min % 60;
    const suf = h24 >= 12 ? 'pm' : 'am';
    const h = h24 % 12 === 0 ? 12 : h24 % 12;
    return `${h}:${String(m).padStart(2, '0')}${suf}`;
  };
  const out: string[] = [];
  for (let ini = 8 * 60; ini <= 20 * 60; ini += 30) out.push(`${fmt(ini)} - ${fmt(ini + 60)} Aprox`);
  return out;
};
const FRANJAS = generarFranjas();

// Hora sugerida al elegir cada turno (el usuario puede cambiarla)
const INICIO_SUGERIDO: Record<TurnoHorario, number> = {
  '1er turno': 0, '2do turno': 3, '3er turno': 6, '4to turno': 9, '5to turno': 12, '6to turno': 15, '7mo turno': 18
};

export const HORAS_POR_TURNO: Record<TurnoHorario, string[]> = Object.fromEntries(
  TURNOS.map(t => [t, [...FRANJAS.slice(INICIO_SUGERIDO[t]), ...FRANJAS.slice(0, INICIO_SUGERIDO[t])]])
) as Record<TurnoHorario, string[]>;

/** Fecha 'YYYY-MM-DD' en la hora del teléfono (Perú). Antes usaba la hora UTC y desde las 7pm ya daba "mañana". */
const claveLocal = (d: Date): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export const getMananaKey = (d = new Date()): string => {
  const m = new Date(d);
  m.setDate(m.getDate() + 1);
  return claveLocal(m);
};

export const getTodayKey = (d = new Date()): string => claveLocal(d);

/**
 * Regla original de SUMAQ:
 * Los servicios de mañana programados después de las 18:00 de hoy
 * requieren asignación manual por sucursal.
 */
export const corteAsignacionYaPaso = (fechaSeleccionada: string, now = new Date()): boolean => {
  const mananaKey = getMananaKey(now);
  const esManana = fechaSeleccionada === mananaKey;
  const pasoLas18 = now.getHours() >= 18;
  return esManana && pasoLas18;
};

export const formatMontoSoles = (monto: number): string => {
  return Number(monto || 0).toFixed(2);
};

