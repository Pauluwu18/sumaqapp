import type { Operario, ServicioAgenda, TurnoHorario } from '../types';
import { ordenTurno } from './businessRules';
import { CLAVES_CONFIG, EVENTO_CONFIG, publicarConfig } from '../integrations/supabase-main/config';
import { coordsDeLinkLocal, type Coords } from '../integrations/supabase-main/ubicacion';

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
// Google Maps (guardado al agendar o leído del link largo) y, si no, el centro del distrito.
// Si la Edge Function "ubicacion" está desplegada, los km salen de la ruta real por calles
// (OpenRouteService) entre las direcciones con ubicación exacta.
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

/** Entre turnos seguidos, más de estos minutos de viaje es ir muy justo. */
const MIN_JUSTO = 45;

/** Distancia real por calles entre dos coordenadas exactas (OpenRouteService), si se tiene. */
export type DistanciaReal = (a: Coords, b: Coords) => { km: number; min: number } | null;

interface Punto {
  distrito: string;
  coords: [number, number] | null;
  exacto: Coords | null;
}

/** Ubicación de un servicio: sus coordenadas guardadas, las del link largo, o el centro del distrito. */
const punto = (s: { distrito: string; link_maps?: string; lat?: number; lng?: number }): Punto => {
  const exacto = typeof s.lat === 'number' && typeof s.lng === 'number' ? { lat: s.lat, lng: s.lng } : coordsDeLinkLocal(s.link_maps);
  return {
    distrito: s.distrito,
    coords: exacto ? [exacto.lat, exacto.lng] : CENTRO_DISTRITO[s.distrito] || null,
    exacto
  };
};

/** Dónde queda un servicio: punto exacto si se conoce, si no el centro de su distrito (aproximado). */
export const ubicacionDeServicio = (s: { distrito: string; link_maps?: string; lat?: number; lng?: number }): { lat: number; lng: number; exacta: boolean } | null => {
  const p = punto(s);
  return p.coords ? { lat: p.coords[0], lng: p.coords[1], exacta: Boolean(p.exacto) } : null;
};

/** Todas las coordenadas exactas del día (el servicio nuevo primero), para pedir la matriz de una vez. */
export const coordenadasDelDia = (
  nuevo: { distrito: string; link_maps?: string; lat?: number; lng?: number },
  serviciosDelDia: ServicioAgenda[],
  max = 25
): Coords[] => {
  const lista: Coords[] = [];
  const clave = (c: Coords) => `${c.lat.toFixed(5)},${c.lng.toFixed(5)}`;
  const vistos = new Set<string>();
  for (const s of [nuevo, ...serviciosDelDia.filter(x => x.estado !== 'CANCELADO')]) {
    const e = punto(s).exacto;
    if (e && !vistos.has(clave(e)) && lista.length < max) {
      vistos.add(clave(e));
      lista.push(e);
    }
  }
  return lista;
};

const kmLineaRecta = ([a1, o1]: [number, number], [a2, o2]: [number, number]) => {
  const R = 6371;
  const rad = (g: number) => (g * Math.PI) / 180;
  const dLat = rad(a2 - a1);
  const dLng = rad(o2 - o1);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a1)) * Math.cos(rad(a2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
};

interface Tramo {
  km: number;
  min: number | null;
  porCalles: boolean;
}

/** Recorrido entre dos puntos: por calles si se tiene, si no aproximado (null si no se sabe dónde queda alguno). */
const tramo = (a: Punto, b: Punto, real?: DistanciaReal): Tramo | null => {
  if (a.exacto && b.exacto && real) {
    const r = real(a.exacto, b.exacto);
    if (r) return { km: r.km, min: r.min, porCalles: true };
  }
  if (!a.coords || !b.coords) return null;
  if (a.distrito === b.distrito && !(a.exacto && b.exacto)) return { km: KM_MISMO_DISTRITO, min: null, porCalles: false };
  return { km: Math.max(1, kmLineaRecta(a.coords, b.coords) * FACTOR_CALLES), min: null, porCalles: false };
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
  /** Los km salieron de la ruta real por calles (OpenRouteService) */
  porCalles: boolean;
}

export const sugerirOperarios = (
  nuevo: { fecha: string; horario: TurnoHorario; hora_estimada?: string; distrito: string; link_maps?: string; lat?: number; lng?: number; id?: string },
  serviciosDelDia: ServicioAgenda[],
  operarios: Operario[],
  real?: DistanciaReal
): SugerenciaOperario[] => {
  const aqui = punto(nuevo);
  const ordenNuevo = orden(nuevo);
  const turnoNuevo = ordenTurno(nuevo.horario);
  const validos = serviciosDelDia.filter(s => s.estado !== 'CANCELADO' && s.id !== nuevo.id && s.fecha === nuevo.fecha);

  const lista = operarios.map((operario): SugerenciaOperario => {
    const suyos = validos.filter(s => idsDe(s).includes(operario.id)).sort((a, z) => orden(a) - orden(z));
    const base = { operario, serviciosDelDia: suyos.length };

    if (suyos.some(s => ordenTurno(s.horario) === turnoNuevo)) {
      return { ...base, kmExtra: null, ocupado: true, justo: false, porCalles: false, motivo: 'Ya tiene un servicio en ese turno' };
    }
    const antes = [...suyos].reverse().find(s => orden(s) < ordenNuevo);
    const despues = suyos.find(s => orden(s) > ordenNuevo);
    if (!antes && !despues) {
      return { ...base, kmExtra: KM_DIA_LIBRE, ocupado: false, justo: false, porCalles: false, motivo: 'Sin servicios ese día' };
    }

    const pA = antes ? punto(antes) : null;
    const pD = despues ? punto(despues) : null;
    const tA = pA ? tramo(pA, aqui, real) : null;
    const tD = pD ? tramo(aqui, pD, real) : null;
    let kmExtra: number | null;
    let porCalles: boolean;
    if (pA && pD) {
      const directo = tramo(pA, pD, real);
      kmExtra = tA && tD && directo ? Math.max(0, tA.km + tD.km - directo.km) : null;
      porCalles = Boolean(tA?.porCalles && tD?.porCalles && directo?.porCalles);
    } else {
      const t = tA || tD;
      kmExtra = t ? t.km : null;
      porCalles = Boolean(t?.porCalles);
    }

    const texto = (t: Tramo | null) => (t ? ` (${Math.round(t.km)} km${t.min !== null ? `, ${Math.round(t.min)} min` : ''})` : '');
    const partes: string[] = [];
    if (antes) partes.push(`viene de ${antes.distrito}${texto(tA)}`);
    if (despues) partes.push(`luego va a ${despues.distrito}${texto(tD)}`);
    const seguido = (s?: ServicioAgenda) => s && Math.abs(ordenTurno(s.horario) - turnoNuevo) === 1;
    const muyLejos = (t: Tramo | null) => Boolean(t && (t.min !== null ? t.min > MIN_JUSTO : t.km > KM_JUSTO));
    const justo = Boolean((seguido(antes) && muyLejos(tA)) || (seguido(despues) && muyLejos(tD)));
    const motivo = partes.join(' · ');
    return { ...base, kmExtra, ocupado: false, justo, porCalles, motivo: motivo.charAt(0).toUpperCase() + motivo.slice(1) };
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

/** Km aproximados de recorrido entre dos servicios (por coordenadas exactas o centro del distrito). */
export const kmEntreServicios = (
  a: { distrito: string; link_maps?: string; lat?: number; lng?: number },
  b: { distrito: string; link_maps?: string; lat?: number; lng?: number }
): number | null => tramo(punto(a), punto(b))?.km ?? null;
