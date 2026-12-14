import type { Operario, ServicioAgenda, TurnoHorario } from '../types';
import { ordenTurno } from './businessRules';
import { CLAVES_CONFIG, EVENTO_CONFIG, publicarConfig } from '../integrations/supabase-main/config';

// ---------------------------------------------------------------------------
// Ajuste: sugerir operario por distancia (opcional, por rol). Se comparte entre celular y PC.
// ---------------------------------------------------------------------------
export interface AjusteSugerirDistancia {
  administrador: boolean;
  ventas: boolean;
}

export const leerSugerirDistancia = (): AjusteSugerirDistancia => {
  try {
    const v = JSON.parse(localStorage.getItem(CLAVES_CONFIG.sugerir_distancia) || 'null');
    return { administrador: Boolean(v?.administrador), ventas: Boolean(v?.ventas) };
  } catch {
    return { administrador: false, ventas: false };
  }
};

export const guardarSugerirDistancia = (v: AjusteSugerirDistancia) => {
  localStorage.setItem(CLAVES_CONFIG.sugerir_distancia, JSON.stringify(v));
  publicarConfig('sugerir_distancia', v);
  window.dispatchEvent(new Event(EVENTO_CONFIG));
};

/** ¿Está activa para el usuario con sesión? (Ventas usa su propio interruptor; el resto, el de Administración) */
export const sugerirDistanciaActiva = (): boolean => {
  let rol = '';
  try {
    rol = JSON.parse(localStorage.getItem('sumaq_auth_user') || 'null')?.role || '';
  } catch {
    /* sin sesión */
  }
  const a = leerSugerirDistancia();
  return rol === 'Ventas' ? a.ventas : a.administrador;
};

// ---------------------------------------------------------------------------
// Sugerencia de operario por cercanía
//
// Idea: el servicio nuevo le conviene al operario que ese día ya tiene un servicio
// justo antes y/o justo después cerca de la dirección nueva. Se mide cuánto se
// alarga su recorrido del día si se le mete este servicio en medio:
//   antes → nuevo → después   (en vez de   antes → después)
// Gana quien menos kilómetros extra hace. Sin GPS: se usa el punto del link de
// Google Maps cuando el link es largo (trae coordenadas) y, si no, el centro del distrito.
// ---------------------------------------------------------------------------

/** Centro aproximado de cada distrito (lat, lng). */
const CENTRO_DISTRITO: Record<string, [number, number]> = {
  'San Martín de Porres': [-12.0, -77.075],
  Callao: [-12.05, -77.12],
  'San Juan de Lurigancho': [-11.985, -77.005],
  'La Victoria': [-12.07, -77.02],
  Ate: [-12.035, -76.93],
  Lima: [-12.05, -77.045],
  'Santiago de Surco': [-12.14, -76.99],
  Miraflores: [-12.12, -77.03],
  'San Isidro': [-12.098, -77.035],
  'San Borja': [-12.1, -76.997],
  'La Molina': [-12.08, -76.93],
  'Magdalena del Mar': [-12.093, -77.07],
  'Jesús María': [-12.077, -77.047],
  Lince: [-12.084, -77.035],
  Surquillo: [-12.113, -77.015],
  Barranco: [-12.145, -77.02],
  'San Miguel': [-12.08, -77.09],
  'Pueblo Libre': [-12.075, -77.063],
  Chorrillos: [-12.175, -77.015],
  'Los Olivos': [-11.97, -77.07],
  Independencia: [-11.99, -77.05],
  'San Juan de Miraflores': [-12.16, -76.97],
  Bellavista: [-12.06, -77.11],
  'La Perla': [-12.068, -77.105],
  Rímac: [-12.03, -77.04],
  Breña: [-12.058, -77.052],
  Comas: [-11.94, -77.05],
  Carabayllo: [-11.87, -77.03],
  'Puente Piedra': [-11.865, -77.075],
  'El Agustino': [-12.045, -76.995],
  'Santa Anita': [-12.045, -76.97],
  'San Luis': [-12.075, -76.995],
  'Villa El Salvador': [-12.215, -76.94],
  'Villa María del Triunfo': [-12.16, -76.935],
  Chaclacayo: [-11.975, -76.765],
  Ventanilla: [-11.875, -77.125]
};

/** Dentro del mismo distrito sin coordenadas exactas se cuenta este recorrido. */
const KM_MISMO_DISTRITO = 2;
/** Las calles no van en línea recta: factor para pasar de distancia en línea recta a recorrido. */
const FACTOR_CALLES = 1.3;
/** Operario sin servicios ese día: se le cuenta como si tuviera que cruzar media ciudad. */
const KM_DIA_LIBRE = 8;
/** Entre turnos seguidos, más de esto es ir muy justo de tiempo. */
const KM_JUSTO = 12;

const coordsDeLink = (link?: string): [number, number] | null => {
  if (!link) return null;
  const l = decodeURIComponent(link);
  const m =
    l.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/) ||
    l.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/) ||
    l.match(/[?&](?:q|query|ll|destination)=(-?\d+\.\d+),\s*(-?\d+\.\d+)/);
  if (!m) return null;
  const lat = Number(m[1]);
  const lng = Number(m[2]);
  // Solo si cae en Lima (evita leer otros números del link)
  return lat < -11.5 && lat > -12.6 && lng < -76.6 && lng > -77.3 ? [lat, lng] : null;
};

interface Punto {
  distrito: string;
  coords: [number, number] | null;
  exacto: boolean;
}

const punto = (distrito: string, link?: string): Punto => {
  const exacto = coordsDeLink(link);
  return { distrito, coords: exacto || CENTRO_DISTRITO[distrito] || null, exacto: Boolean(exacto) };
};

const kmLineaRecta = ([a1, o1]: [number, number], [a2, o2]: [number, number]) => {
  const R = 6371;
  const rad = (g: number) => (g * Math.PI) / 180;
  const dLat = rad(a2 - a1);
  const dLng = rad(o2 - o1);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a1)) * Math.cos(rad(a2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
};

/** Kilómetros aproximados de recorrido entre dos puntos (null si no se sabe dónde queda alguno). */
const km = (a: Punto, b: Punto): number | null => {
  if (!a.coords || !b.coords) return null;
  if (a.distrito === b.distrito && !(a.exacto && b.exacto)) return KM_MISMO_DISTRITO;
  return Math.max(1, kmLineaRecta(a.coords, b.coords) * FACTOR_CALLES);
};

const minutosDeHora = (h?: string): number => {
  const m = (h || '').toLowerCase().match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/);
  if (!m) return 0;
  let hh = Number(m[1]) % 12;
  if (m[3] === 'pm') hh += 12;
  return hh * 60 + Number(m[2] || 0);
};

const orden = (s: { horario: TurnoHorario; hora_estimada?: string }) => ordenTurno(s.horario) * 10000 + minutosDeHora(s.hora_estimada);

const idsDe = (s: ServicioAgenda): string[] =>
  s.operario_ids?.length ? s.operario_ids : s.operarios?.length ? s.operarios.map(o => o.id) : s.operario_id ? [s.operario_id] : [];

export interface SugerenciaOperario {
  operario: Operario;
  /** Kilómetros extra que le suma al día (menos = mejor). null = no se puede calcular. */
  kmExtra: number | null;
  /** Ya tiene un servicio en ese mismo turno */
  ocupado: boolean;
  serviciosDelDia: number;
  motivo: string;
  /** Va muy justo de tiempo entre turnos seguidos */
  justo: boolean;
}

export const sugerirOperarios = (
  nuevo: { fecha: string; horario: TurnoHorario; hora_estimada?: string; distrito: string; link_maps?: string; id?: string },
  serviciosDelDia: ServicioAgenda[],
  operarios: Operario[]
): SugerenciaOperario[] => {
  const aqui = punto(nuevo.distrito, nuevo.link_maps);
  const ordenNuevo = orden(nuevo);
  const turnoNuevo = ordenTurno(nuevo.horario);
  const validos = serviciosDelDia.filter(s => s.estado !== 'CANCELADO' && s.id !== nuevo.id && s.fecha === nuevo.fecha);

  const lista = operarios.map((operario): SugerenciaOperario => {
    const suyos = validos.filter(s => idsDe(s).includes(operario.id)).sort((a, z) => orden(a) - orden(z));
    const base = { operario, serviciosDelDia: suyos.length };

    if (suyos.some(s => ordenTurno(s.horario) === turnoNuevo)) {
      return { ...base, kmExtra: null, ocupado: true, justo: false, motivo: 'Ya tiene un servicio en ese turno' };
    }
    const antes = [...suyos].reverse().find(s => orden(s) < ordenNuevo);
    const despues = suyos.find(s => orden(s) > ordenNuevo);
    if (!antes && !despues) {
      return { ...base, kmExtra: KM_DIA_LIBRE, ocupado: false, justo: false, motivo: 'Sin servicios ese día' };
    }

    const pA = antes ? punto(antes.distrito, antes.link_maps) : null;
    const pD = despues ? punto(despues.distrito, despues.link_maps) : null;
    const dA = pA ? km(pA, aqui) : null;
    const dD = pD ? km(aqui, pD) : null;
    let kmExtra: number | null;
    if (pA && pD) {
      const directo = km(pA, pD);
      kmExtra = dA !== null && dD !== null && directo !== null ? Math.max(0, dA + dD - directo) : null;
    } else {
      kmExtra = pA ? dA : dD;
    }

    const partes: string[] = [];
    if (antes) partes.push(`viene de ${antes.distrito}${dA !== null ? ` (${Math.round(dA)} km)` : ''}`);
    if (despues) partes.push(`luego va a ${despues.distrito}${dD !== null ? ` (${Math.round(dD)} km)` : ''}`);
    const seguido = (s?: ServicioAgenda) => s && Math.abs(ordenTurno(s.horario) - turnoNuevo) === 1;
    const justo = Boolean((seguido(antes) && (dA ?? 0) > KM_JUSTO) || (seguido(despues) && (dD ?? 0) > KM_JUSTO));
    const motivo = partes.join(' · ');
    return { ...base, kmExtra, ocupado: false, justo, motivo: motivo.charAt(0).toUpperCase() + motivo.slice(1) };
  });

  // Menos km extra primero; a igualdad, quien tiene menos servicios ese día. Ocupados y sin cálculo al final.
  return lista.sort((a, z) => {
    if (a.ocupado !== z.ocupado) return a.ocupado ? 1 : -1;
    const ka = a.kmExtra ?? 999;
    const kz = z.kmExtra ?? 999;
    if (Math.abs(ka - kz) > 0.5) return ka - kz;
    return a.serviciosDelDia - z.serviciosDelDia;
  });
};
