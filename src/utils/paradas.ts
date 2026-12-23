import type { ServicioAgenda } from '../types';
import { ordenTurno } from './businessRules';

// =========================================================================
// PARADAS DE IDA Y VUELTA CON ETIQUETAS
//
// IDA    → se pone en el PRIMER servicio del día de cada operario: "🚕 IDA TAXI 1", "🚕 IDA TAXI 2"…
// VUELTA → se pone en el ÚLTIMO servicio del día de cada operario:
//          "🏠 VUELTA SOLO" (regresa por su cuenta) o "🏠 VUELTA TAXI 1"…
// Máximo 5 personas por grupo (taxi), tanto de ida como de vuelta.
//
// Son etiquetas normales (mismas tablas que las demás), así se ven en la agenda,
// se filtran con los chips y se sincronizan en tiempo real entre equipos.
// =========================================================================

export type TipoParada = 'IDA' | 'VUELTA';

export const MAX_IDA = 5; // máximo 5 personas por grupo (taxi) de ida
export const MAX_VUELTA = 5; // de regreso: solo o con máximo 5 personas por grupo
export const MAX_POR_TAXI = 5;

export const COLOR_IDA = '#FFB62E';
export const COLOR_VUELTA = '#B197FC';
export const SOLO = 'SOLO';

export const nombreEtiquetaParada = (tipo: TipoParada, grupo: string) =>
  tipo === 'IDA' ? `🚕 IDA ${grupo}` : `🏠 VUELTA ${grupo}`;

/** Lee una etiqueta de parada: "🚕 IDA TAXI 2" → { tipo: 'IDA', grupo: 'TAXI 2' } */
export const leerEtiquetaParada = (nombre: string): { tipo: TipoParada; grupo: string } | null => {
  const t = (nombre || '').toUpperCase();
  const ida = t.match(/\bIDA\s+(TAXI\s*\d+|SOLO)/);
  if (ida) return { tipo: 'IDA', grupo: ida[1].replace(/\s+/g, ' ').replace(/TAXI(\d)/, 'TAXI $1') };
  const vuelta = t.match(/\bVUELTA\s+(TAXI\s*\d+|SOLO)/);
  if (vuelta) return { tipo: 'VUELTA', grupo: vuelta[1].replace(/\s+/g, ' ').replace(/TAXI(\d)/, 'TAXI $1') };
  return null;
};

export const idsOperarios = (s: ServicioAgenda): string[] =>
  s.operario_ids?.length ? s.operario_ids : s.operario_id ? [s.operario_id] : (s.operarios || []).map(o => o.id);

const minutosDeHora = (h?: string): number => {
  const m = (h || '').toLowerCase().match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/);
  if (!m) return 0;
  let hh = Number(m[1]) % 12;
  if (m[3] === 'pm') hh += 12;
  return hh * 60 + Number(m[2] || 0);
};

/** Orden del día: turno, luego el orden de la lista, luego la hora */
export const compararEnElDia = (a: ServicioAgenda, b: ServicioAgenda) =>
  ordenTurno(a.horario) - ordenTurno(b.horario) ||
  (Number(a.orden) || 0) - (Number(b.orden) || 0) ||
  minutosDeHora(a.hora_estimada) - minutosDeHora(b.hora_estimada);

const activos = (servicios: ServicioAgenda[]) => servicios.filter(s => s.estado !== 'CANCELADO');

export const esDeManana = (s: ServicioAgenda) => ordenTurno(s.horario) === 0;

/** Último servicio del día de cada operario */
export const ultimoPorOperario = (servicios: ServicioAgenda[]): Map<string, ServicioAgenda> => {
  const m = new Map<string, ServicioAgenda>();
  for (const s of [...activos(servicios)].sort(compararEnElDia)) {
    for (const id of idsOperarios(s)) m.set(id, s); // el que queda al final es el último
  }
  return m;
};

/** Primer servicio del día de cada operario */
export const primeroPorOperario = (servicios: ServicioAgenda[]): Map<string, ServicioAgenda> => {
  const m = new Map<string, ServicioAgenda>();
  for (const s of [...activos(servicios)].sort(compararEnElDia)) {
    for (const id of idsOperarios(s)) if (!m.has(id)) m.set(id, s);
  }
  return m;
};

/** Operarios para los que este servicio es el primero del día (los que van en taxi a este servicio) */
export const quienesVanA = (servicio: ServicioAgenda, servicios: ServicioAgenda[]): string[] => {
  const primeros = primeroPorOperario(servicios.some(s => s.id === servicio.id) ? servicios : [...servicios, servicio]);
  return idsOperarios(servicio).filter(id => primeros.get(id)?.id === servicio.id);
};

/** Operarios para los que este servicio es el último del día (los que regresan desde aquí) */
export const quienesVuelvenDesde = (servicio: ServicioAgenda, servicios: ServicioAgenda[]): string[] => {
  const ultimos = ultimoPorOperario(servicios.some(s => s.id === servicio.id) ? servicios : [...servicios, servicio]);
  return idsOperarios(servicio).filter(id => ultimos.get(id)?.id === servicio.id);
};

export type ParadasDe = (servicioId: string) => { ida?: string; vuelta?: string };

/** Fábrica: a partir de los nombres de las etiquetas de cada servicio */
export const crearParadasDe = (nombresDe: (servicioId: string) => string[]): ParadasDe => servicioId => {
  const r: { ida?: string; vuelta?: string } = {};
  for (const n of nombresDe(servicioId)) {
    const p = leerEtiquetaParada(n);
    if (p?.tipo === 'IDA') r.ida = p.grupo;
    if (p?.tipo === 'VUELTA') r.vuelta = p.grupo;
  }
  return r;
};

/** Personas que ya van en un grupo (taxi) de ida o de vuelta, sin contar un servicio */
export const personasEnGrupo = (
  tipo: TipoParada,
  grupo: string,
  servicios: ServicioAgenda[],
  paradasDe: ParadasDe,
  excepto?: string
): number => {
  const gente = new Set<string>();
  for (const s of activos(servicios)) {
    if (s.id === excepto) continue;
    const p = paradasDe(s.id);
    if ((tipo === 'IDA' ? p.ida : p.vuelta) !== grupo) continue;
    const ids = tipo === 'IDA' ? quienesVanA(s, servicios) : quienesVuelvenDesde(s, servicios);
    (ids.length ? ids : [s.id]).forEach(id => gente.add(id));
  }
  return gente.size;
};

/** Taxis ya usados en el día para ese tipo (TAXI 1, TAXI 2…) */
export const taxisUsados = (tipo: TipoParada, servicios: ServicioAgenda[], paradasDe: ParadasDe): string[] => {
  const set = new Set<string>();
  for (const s of activos(servicios)) {
    const g = tipo === 'IDA' ? paradasDe(s.id).ida : paradasDe(s.id).vuelta;
    if (g && g !== SOLO) set.add(g);
  }
  return [...set].sort((a, b) => a.localeCompare(b, 'es', { numeric: true }));
};

/** Taxis que se muestran como opción: los usados + uno nuevo */
export const opcionesTaxi = (tipo: TipoParada, servicios: ServicioAgenda[], paradasDe: ParadasDe): string[] => {
  const usados = taxisUsados(tipo, servicios, paradasDe);
  const max = usados.reduce((m, t) => Math.max(m, Number(t.replace(/\D/g, '')) || 0), 0);
  return [...usados, `TAXI ${max + 1}`];
};

/** Qué pedir después de agendar un servicio */
export const paradasPendientes = (servicio: ServicioAgenda, servicios: ServicioAgenda[]) => ({
  ida: quienesVanA(servicio, servicios).length > 0,
  vuelta: quienesVuelvenDesde(servicio, servicios).length > 0
});

/** Servicios con etiqueta de VUELTA que ya no son el último de nadie (se agendó otro después) */
export const vueltasDesactualizadas = (servicios: ServicioAgenda[], paradasDe: ParadasDe): ServicioAgenda[] =>
  activos(servicios).filter(s => paradasDe(s.id).vuelta && quienesVuelvenDesde(s, servicios).length === 0);

/** Operarios con trabajo en el día cuyo último servicio aún no tiene etiqueta de VUELTA */
export const operariosSinVuelta = (servicios: ServicioAgenda[], paradasDe: ParadasDe): { operarioId: string; servicio: ServicioAgenda }[] =>
  [...ultimoPorOperario(servicios).entries()]
    .filter(([, s]) => !paradasDe(s.id).vuelta)
    .map(([operarioId, servicio]) => ({ operarioId, servicio }));

/** Servicios con etiqueta de IDA que ya no son el primero de nadie (se agendó otro antes) */
export const idasDesactualizadas = (servicios: ServicioAgenda[], paradasDe: ParadasDe): ServicioAgenda[] =>
  activos(servicios).filter(s => paradasDe(s.id).ida && quienesVanA(s, servicios).length === 0);

/** Operarios cuyo primer servicio del día aún no tiene etiqueta de IDA */
export const operariosSinIda = (servicios: ServicioAgenda[], paradasDe: ParadasDe): { operarioId: string; servicio: ServicioAgenda }[] =>
  [...primeroPorOperario(servicios).entries()]
    .filter(([, s]) => !paradasDe(s.id).ida)
    .map(([operarioId, servicio]) => ({ operarioId, servicio }));

/** Cómo se muestra una etiqueta de parada: "🚕 IDA TAXI 2" → "🚖 IDA GRUPO 2"; "🚕 IDA SOLO" → "🚶🏻 IDA SOLO" */
export const nombreVisibleEtiqueta = (nombre: string): string => {
  const p = leerEtiquetaParada(nombre);
  if (!p) return nombre;
  return `${p.grupo === SOLO ? '🚶🏻' : '🚖'} ${p.tipo} ${p.grupo === SOLO ? 'SOLO' : p.grupo.replace('TAXI', 'GRUPO')}`;
};

/** Colores de cada grupo de taxi (Grupo 1, 2, 3…); se pueden cambiar en la pantalla Taxis */
export const COLORES_GRUPO = ['#FFB62E', '#22D3EE', '#B197FC', '#FF3B7A', '#25D366', '#FF7043', '#0A84FF', '#E53935', '#C6D152', '#14B8A6'];
export const COLOR_SOLO = '#9CA3AF';

/** Color por defecto de un grupo: "TAXI 3" → el 3er color; "SOLO" → gris */
export const colorPorDefecto = (grupo: string): string => {
  if (grupo === SOLO) return COLOR_SOLO;
  const n = Number(grupo.replace(/\D/g, '')) || 1;
  return COLORES_GRUPO[(n - 1) % COLORES_GRUPO.length];
};

/**
 * Color con que se muestra una etiqueta de parada: el elegido a mano, o el del grupo
 * (las etiquetas viejas tenían todas el mismo amarillo/morado: esas toman el color del grupo).
 */
export const colorEtiquetaParada = (nombre: string, color: string): string => {
  const p = leerEtiquetaParada(nombre);
  if (!p) return color;
  const viejo = color.toUpperCase() === (p.tipo === 'IDA' ? COLOR_IDA : COLOR_VUELTA).toUpperCase();
  return viejo && !(p.tipo === 'IDA' && p.grupo === 'TAXI 1') ? colorPorDefecto(p.grupo) : color;
};
