import type { Operario, ServicioAgenda } from '../types';
import { ordenTurno } from './businessRules';
import { claveOperario } from './taxiServicio';
import { formatearPrecioLimpio } from './whatsapp';

// =========================================================================
// MENSAJE DE "IDA": con quién va cada operario en el taxi a su primer servicio (8:00 – 8:30am aprox).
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

export const armarTaxisIda = (servicios: ServicioAgenda[], operarios: Operario[]): TaxiIda[] => {
  const nombreDe = (id: string) => {
    const o = operarios.find(x => x.id === id);
    return o ? claveOperario(o.nombres || o.nombre_completo || '') : '';
  };
  const grupos = new Map<string, ServicioAgenda[]>();
  for (const s of servicios) {
    if (s.estado === 'CANCELADO' || ordenTurno(s.horario) !== 0) continue;
    const taxi = taxiDe(s);
    if (!taxi) continue;
    grupos.set(taxi, [...(grupos.get(taxi) || []), s]);
  }
  return [...grupos.entries()]
    .sort(([a], [b]) => a.localeCompare(b, 'es', { numeric: true }))
    .map(([taxi, lista]) => {
      const ordenados = [...lista].sort((a, b) => (Number(a.orden) || 0) - (Number(b.orden) || 0) || minutosDeHora(a.hora_estimada) - minutosDeHora(b.hora_estimada));
      const paradas = ordenados.map(servicio => ({
        servicio,
        distrito: nombreDistrito(servicio.distrito),
        precio: (Number(servicio.precio_final) || 0) + (Number(servicio.monto_extra) || 0),
        operarios: idsDe(servicio).map(nombreDe).filter(Boolean)
      }));
      const distintos = new Set(ordenados.flatMap(idsDe));
      return { taxi, paradas, personas: distintos.size || paradas.length };
    })
    // Primero los taxis con más gente (3P, 3P, 2P, 1P), como se manda en el grupo
    .sort((a, b) => b.personas - a.personas);
};

export const armarMensajeIda = (fecha: string, servicios: ServicioAgenda[], operarios: Operario[]): string => {
  const taxis = armarTaxisIda(servicios, operarios);
  if (!taxis.length) return '';
  const d = new Date(`${fecha}T12:00:00`);
  const cabecera = `❌IDA❌${DIAS[d.getDay()]} ${d.getDate()} ${MESES[d.getMonth()]} 📆`;
  const bloques = taxis.map(t =>
    [
      `TAXI ${t.personas}P🚕`,
      ...t.paradas.map((p, i) => `${i + 1}. ${p.distrito}(${formatearPrecioLimpio(p.precio).replace('S/', '')}) / ${p.operarios.join(' Y ') || 'SIN ASIGNAR'} 🧑🏻‍🔧`)
    ].join('\n')
  );
  return `${cabecera}\n\n${bloques.join('\n\n')}`;
};
