import type { ServicioAgenda } from '../types';
import { ordenTurno } from './businessRules';

// =========================================================================
// PARADAS DE IDA Y VUELTA CON ETIQUETAS
//
// IDA    → se pone en los servicios del 1er turno (mañana): "🚕 IDA TAXI 1", "🚕 IDA TAXI 2"…
// VUELTA → se pone en el ÚLTIMO servicio del día de cada operario:
//          "🏠 VUELTA SOLO" (regresa por su cuenta) o "🏠 VUELTA TAXI 1"… (máx. 3 personas por taxi)
//
// Son etiquetas normales (mismas tablas que las demás), así se ven en la agenda,
// se filtran con los chips y se sincronizan en tiempo real entre equipos.
// =========================================================================

export type TipoParada = 'IDA' | 'VUELTA';

export const MAX_IDA = 4; // un taxi lleva hasta 4 operarios a sus primeros servicios
export const MAX_VUELTA = 3; // de regreso: solo o con máximo 3 personas por taxi

export const COLOR_IDA = '#FFB62E';
export const COLOR_VUELTA = '#B197FC';
export const SOLO = 'SOLO';

export const nombreEtiquetaParada = (tipo: TipoParada, grupo: string) =>
  tipo === 'IDA' ? `🚕 IDA ${grupo}` : `🏠 VUELTA ${grupo}`;

/** Lee una etiqueta de parada: "🚕 IDA TAXI 2" → { tipo: 'IDA', grupo: 'TAXI 2' } */
export const leerEtiquetaParada = (nombre: string): { tipo: TipoParada; grupo: string } | null => {
  const t = (nombre || '').toUpperCase();
  const ida = t.match(/\bIDA\s+(TAXI\s*\d+)/);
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
    const ids = tipo === 'IDA' ? idsOperarios(s) : quienesVuelvenDesde(s, servicios);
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
  ida: esDeManana(servicio),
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
