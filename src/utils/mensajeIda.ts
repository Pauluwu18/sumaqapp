import type { Operario, ServicioAgenda } from '../types';
import { ordenTurno } from './businessRules';
import { claveOperario } from './taxiServicio';
import { formatearPrecioLimpio } from './whatsapp';
import { SOLO, compararEnElDia, quienesVanA, quienesVuelvenDesde, type ParadasDe } from './paradas';

// =========================================================================
// MENSAJE DE "IDA": con quién va cada operario en el taxi a su primer servicio del día (máx. 5 por grupo).
//
//   ❌IDA❌VIE 18 DIC 📆
//
//   TAXI 3P🚕            ← 3 operarios en ese taxi
//   1. LOS OLIVOS(120) / ARAMIS 🧑🏻‍🔧   ← orden de las paradas: DISTRITO(precio) / OPERARIO
// =========================================================================

const DIAS = ['DOM', 'LUN', 'MAR', 'MIE', 'JUE', 'VIE', 'SAB'];
const MESES = ['ENE', 'FEB', 'MAR', 'ABR', 'MAY', 'JUN', 'JUL', 'AGO', 'SEP', 'OCT', 'NOV', 'DIC'];

/** Como se nombran los distritos en el grupo de trabajo */
const ABREVIATURAS: Record<string, string> = {
  'san martin de porres': 'SMP',
  'san juan de lurigancho': 'SJL',
  'san juan de miraflores': 'SJM',
  'villa el salvador': 'VES',
  'villa maria del triunfo': 'VMT',
  'lima': 'CERCADO',
  'santiago de surco': 'SURCO',
  'magdalena del mar': 'MAGDALENA'
};

const sinTildes = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '');
const nombreDistrito = (d: string) => ABREVIATURAS[sinTildes((d || '').toLowerCase().trim())] || (d || 'SIN DISTRITO').toUpperCase();

const idsDe = (s: ServicioAgenda): string[] =>
  s.operario_ids?.length ? s.operario_ids : s.operario_id ? [s.operario_id] : (s.operarios || []).map(o => o.id);

const taxiDe = (s: ServicioAgenda): string | null => {
  const v = (s.van_nombre || '').trim().toUpperCase();
  if (/TAXI/.test(v)) return v;
  return s.es_taxi ? 'TAXI 1' : null;
};

const minutosDeHora = (h?: string): number => {
  const m = (h || '').toLowerCase().match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/);
  if (!m) return 0;
  let hh = Number(m[1]) % 12;
  if (m[3] === 'pm') hh += 12;
  return hh * 60 + Number(m[2] || 0);
};

export interface ParadaIda {
  servicio: ServicioAgenda;
  distrito: string;
  precio: number;
  operarios: string[];
}
export interface TaxiIda {
  taxi: string;
  paradas: ParadaIda[];
  /** Operarios distintos que van en ese taxi */
  personas: number;
}

export const armarTaxisIda = (servicios: ServicioAgenda[], operarios: Operario[], paradasDe?: ParadasDe): TaxiIda[] => {
  const nombreDe = (id: string) => {
    const o = operarios.find(x => x.id === id);
    return o ? claveOperario(o.nombres || o.nombre_completo || '') : '';
  };
  const activos = servicios.filter(s => s.estado !== 'CANCELADO');
  // Con etiquetas de IDA en el día, mandan las etiquetas (primer servicio de cada operario);
  // si no hay ninguna, se usa la movilidad (TAXI 1, TAXI 2…) del 1er turno como antes.
  const usaEtiquetas = !!paradasDe && activos.some(s => paradasDe(s.id).ida);
  const quienes = (s: ServicioAgenda) => (usaEtiquetas ? quienesVanA(s, activos) : idsDe(s));
  const grupos = new Map<string, ServicioAgenda[]>();
  for (const s of activos) {
    if (usaEtiquetas ? !quienesVanA(s, activos).length : ordenTurno(s.horario) !== 0) continue;
    const taxi = usaEtiquetas ? paradasDe!(s.id).ida || null : taxiDe(s);
    if (!taxi) continue;
    grupos.set(taxi, [...(grupos.get(taxi) || []), s]);
  }
  return [...grupos.entries()]
    .sort(([a], [b]) => a.localeCompare(b, 'es', { numeric: true }))
    .map(([taxi, lista]) => {
      const ordenados = [...lista].sort((a, b) => compararEnElDia(a, b) || minutosDeHora(a.hora_estimada) - minutosDeHora(b.hora_estimada));
      const paradas = ordenados.map(servicio => ({
        servicio,
        distrito: nombreDistrito(servicio.distrito),
        precio: (Number(servicio.precio_final) || 0) + (Number(servicio.monto_extra) || 0),
        operarios: quienes(servicio).map(nombreDe).filter(Boolean)
      }));
      const distintos = new Set(ordenados.flatMap(quienes));
      return { taxi, paradas, personas: distintos.size || paradas.length };
    })
    // Primero los taxis con más gente (3P, 3P, 2P, 1P), como se manda en el grupo
    .sort((a, b) => b.personas - a.personas);
};

const fechaCorta = (fecha: string) => {
  const d = new Date(`${fecha}T12:00:00`);
  return `${DIAS[d.getDay()]} ${d.getDate()} ${MESES[d.getMonth()]}`;
};

/** Bloque de un taxi como se manda al grupo: *TAXI 2P*🚕 (varios) o *TAXI 1P*🚖 (uno solo) */
const bloqueTaxi = (personas: number, lineas: string[]) =>
  [`*TAXI ${personas}P*${personas > 1 ? '🚕' : '🚖'}`, ...lineas.map((l, i) => `${i + 1}. ${l}`)].join('\n');

export const armarMensajeIda = (fecha: string, servicios: ServicioAgenda[], operarios: Operario[], paradasDe?: ParadasDe): string => {
  const todos = armarTaxisIda(servicios, operarios, paradasDe);
  const linea = (p: ParadaIda) => `${p.distrito}(${formatearPrecioLimpio(p.precio).replace('S/', '')}) / ${p.operarios.join(' Y ') || 'SIN ASIGNAR'} 🧑🏻‍🔧`;
  // Grupos de taxi y, aparte, cada uno que va solo (es su propio taxi de 1P)
  const bloques: { personas: number; texto: string }[] = [];
  for (const t of todos) {
    if (t.taxi === SOLO) {
      for (const p of t.paradas) bloques.push({ personas: Math.max(1, p.operarios.length), texto: bloqueTaxi(Math.max(1, p.operarios.length), [linea(p)]) });
    } else {
      bloques.push({ personas: t.personas, texto: bloqueTaxi(t.personas, t.paradas.map(linea)) });
    }
  }
  if (!bloques.length) return '';
  bloques.sort((a, b) => b.personas - a.personas);
  return `*❌IDA❌${fechaCorta(fecha)}📆*\n\n${bloques.map(b => b.texto).join('\n\n')}`;
};

// =========================================================================
// MENSAJE DE "VUELTA": desde el último servicio de cada operario.
//
//   🏠VUELTA🏠SAB 19 DIC 📆
//
//   TAXI 3P🚕
//   1. SURCO(150) / JORGE 🧑🏻‍🔧
//
//   VUELVE SOLO 🚶        ← cada uno que vuelve solo, aparte
//   1. ATE(120) / CARLOS 🧑🏻‍🔧
// =========================================================================
export const armarMensajeVuelta = (fecha: string, servicios: ServicioAgenda[], operarios: Operario[], paradasDe: ParadasDe): string => {
  const nombreDe = (id: string) => {
    const o = operarios.find(x => x.id === id);
    return o ? claveOperario(o.nombres || o.nombre_completo || '') : '';
  };
  const activos = servicios.filter(s => s.estado !== 'CANCELADO');
  const grupos = new Map<string, { s: ServicioAgenda; quienes: string[] }[]>();
  for (const s of [...activos].sort(compararEnElDia)) {
    const g = paradasDe(s.id).vuelta;
    const quienes = quienesVuelvenDesde(s, activos);
    if (!g || !quienes.length) continue;
    grupos.set(g, [...(grupos.get(g) || []), { s, quienes }]);
  }
  if (!grupos.size) return '';
  const linea = ({ s, quienes }: { s: ServicioAgenda; quienes: string[] }) =>
    `${nombreDistrito(s.distrito)}(${formatearPrecioLimpio((Number(s.precio_final) || 0) + (Number(s.monto_extra) || 0)).replace('S/', '')}) / ${quienes.map(nombreDe).filter(Boolean).join(' Y ') || 'SIN ASIGNAR'} 🧑🏻‍🔧`;
  const bloques: { personas: number; texto: string }[] = [];
  for (const [g, lista] of grupos) {
    if (g === SOLO) {
      // Cada uno que vuelve solo es su propio taxi de 1P
      for (const x of lista) bloques.push({ personas: x.quienes.length, texto: bloqueTaxi(x.quienes.length, [linea(x)]) });
    } else {
      const personas = new Set(lista.flatMap(x => x.quienes)).size;
      bloques.push({ personas, texto: bloqueTaxi(personas, lista.map(linea)) });
    }
  }
  bloques.sort((a, b) => b.personas - a.personas);
  return `*🏠VUELTA🏠${fechaCorta(fecha)}📆*\n\n${bloques.map(b => b.texto).join('\n\n')}`;
};
