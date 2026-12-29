import { TurnoHorario } from '../types';

export const TURNOS: TurnoHorario[] = ['1er turno', '2do turno', '3er turno', '4to turno', '5to turno'];

/** Hora de llegada de cada turno (la primera opción al elegirlo) */
export const HORA_TURNO: Record<TurnoHorario, string> = {
  '1er turno': '8:00am - 8:30am Aprox',
  '2do turno': '11:30am - 12:00pm Aprox',
  '3er turno': '3:00pm - 3:30pm Aprox',
  '4to turno': '5:00pm - 5:30pm Aprox',
  '5to turno': '7:00pm Aprox'
};

/** Desde qué minuto del día empieza cada turno (8:00am · 11:30am · 3:00pm · 5:00pm · 7:00pm), con margen hacia atrás */
const LIMITES: [number, TurnoHorario][] = [
  [0, '1er turno'],
  [10 * 60 + 30, '2do turno'], // desde 10:30am
  [14 * 60, '3er turno'],      // desde 2:00pm
  [16 * 60 + 30, '4to turno'], // desde 4:30pm
  [18 * 60 + 30, '5to turno']  // desde 6:30pm
];

/** Turno que le toca a una hora (en minutos del día) */
export const turnoPorMinutos = (min: number): TurnoHorario => {
  let t: TurnoHorario = '1er turno';
  for (const [desde, turno] of LIMITES) if (min >= desde) t = turno;
  return t;
};

/** Minutos del día de la hora de inicio de un texto ("3:00pm - 3:30pm Aprox" → 900); null si no se entiende */
export const minutosDeTexto = (v: unknown): number | null => {
  const m = String(v ?? '').toLowerCase().match(/(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm|a\.\s*m\.?|p\.\s*m\.?)?/);
  if (!m) return null;
  let h = Number(m[1]);
  const suf = (m[3] || '').replace(/[\s.]/g, '');
  if (suf === 'pm' && h < 12) h += 12;
  if (suf === 'am' && h === 12) h = 0;
  if (!suf && h >= 1 && h <= 7) h += 12; // "4:00" sin am/pm en este negocio es de tarde
  return h * 60 + Number(m[2] || 0);
};

/**
 * Turnos antiguos → los 5 de ahora. Antes había 7 turnos (y antes Mañana/Tarde/Extras):
 * se ubican por su hora de llegada; si no hay hora, por el turno viejo.
 */
const VIEJOS: Record<string, TurnoHorario> = {
  '1er turno': '1er turno', '2do turno': '1er turno', '3er turno': '2do turno', '4to turno': '2do turno',
  '5to turno': '3er turno', '6to turno': '3er turno', '7mo turno': '4to turno'
};
export const normalizarTurno = (h: unknown, hora?: unknown): TurnoHorario => {
  const v = String(h ?? '').trim();
  const min = hora ? minutosDeTexto(hora) : null;
  if (min !== null) return turnoPorMinutos(min);
  if ((TURNOS as string[]).includes(v)) return v as TurnoHorario;
  if (VIEJOS[v]) return VIEJOS[v];
  if (/^ma[ñn]ana$/i.test(v)) return '1er turno';
  if (/^tarde$/i.test(v)) return '3er turno';
  if (/^extras?$/i.test(v)) return '4to turno';
  return '1er turno';
};

/**
 * Revisa que la hora escrita y el turno elegido digan lo mismo. La agenda ubica el servicio por la hora
 * escrita (no por el turno): con "11:00pm" y "3er turno" el servicio se iba a la casilla de 7pm y no
 * aparecía donde se agendó. Devuelve el texto del problema, o '' si está bien.
 */
export const problemaHoraTurno = (horario: TurnoHorario, hora: string): string => {
  const min = minutosDeTexto(hora);
  if (min === null) return '';
  if (min < 7 * 60 || min > 21 * 60 + 30) {
    return `La hora "${hora.trim()}" está fuera del horario de trabajo. Revisa si es am o pm.`;
  }
  const t = turnoPorMinutos(min);
  return t === horario ? '' : `La hora "${hora.trim()}" es del ${t}, pero el turno elegido es el ${horario}. Corrige la hora o el turno.`;
};

/** Posición 0..4 del turno (para ordenar) */
export const ordenTurno = (h: unknown): number => Math.max(0, TURNOS.indexOf(normalizarTurno(h)));

// Franjas de media hora de 8:00am a 9:00pm (para escribir otra hora si hace falta)
const fmtMin = (min: number) => {
  const h24 = Math.floor(min / 60);
  const m = min % 60;
  const h = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h}:${String(m).padStart(2, '0')}${h24 >= 12 ? 'pm' : 'am'}`;
};
export const FRANJAS: string[] = [];
for (let ini = 8 * 60; ini <= 20 * 60 + 30; ini += 30) FRANJAS.push(`${fmtMin(ini)} - ${fmtMin(ini + 30)} Aprox`);

/** Horas de cada turno: la del turno primero y luego las medias horas que caen en ese turno */
export const HORAS_POR_TURNO: Record<TurnoHorario, string[]> = Object.fromEntries(
  TURNOS.map(t => {
    const propias = FRANJAS.filter(f => turnoPorMinutos(minutosDeTexto(f) ?? 0) === t && f !== HORA_TURNO[t]);
    return [t, [HORA_TURNO[t], ...propias]];
  })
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

