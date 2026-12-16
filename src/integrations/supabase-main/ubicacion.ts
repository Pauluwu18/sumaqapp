import { getMainSupabase } from './client';

// =========================================================================
// UBICACIÓN Y DISTANCIAS (Edge Function "ubicacion" + OpenRouteService)
// La app nunca ve la clave de OpenRouteService: la usa la Edge Function.
// Todo es opcional: si la función no está desplegada o falla, se sigue con
// la distancia aproximada por distrito.
// =========================================================================

// Nombre de la función en la URL de Supabase (en tu proyecto quedó como "clever-api")
const FUNCION_UBICACION = 'clever-api';

export type Coords = { lat: number; lng: number };

const LS_COORDS = 'sumaq_coords_links';
const enLima = (lat: number, lng: number) => lat < -11.3 && lat > -12.7 && lng < -76.5 && lng > -77.4;

/** Coordenadas que ya vienen escritas en un link largo de Google Maps (sin pedir nada a internet). */
export const coordsDeLinkLocal = (link?: string): Coords | null => {
  if (!link) return null;
  let l = link;
  try {
    l = decodeURIComponent(link);
  } catch {
    /* tal cual */
  }
  const m =
    l.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/) ||
    l.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/) ||
    l.match(/[?&](?:q|query|ll|destination|center)=(-?\d+\.\d+),\s*\+?(-?\d+\.\d+)/);
  if (!m) return null;
  const lat = Number(m[1]);
  const lng = Number(m[2]);
  return enLima(lat, lng) ? { lat, lng } : null;
};

const leerCache = (): Record<string, Coords | null> => {
  try {
    return JSON.parse(localStorage.getItem(LS_COORDS) || '{}');
  } catch {
    return {};
  }
};

/**
 * Coordenadas de un link de Maps. Los links cortos (maps.app.goo.gl) se resuelven con la
 * Edge Function. Se recuerdan en el dispositivo para no preguntar dos veces por el mismo link.
 */
export const resolverCoordenadas = async (link: string): Promise<Coords | null> => {
  const limpio = link.trim();
  if (!/^https?:\/\//i.test(limpio)) return null;
  const local = coordsDeLinkLocal(limpio);
  if (local) return local;

  const cache = leerCache();
  if (limpio in cache && cache[limpio]) return cache[limpio];

  const supa = getMainSupabase();
  if (!supa) return null;
  try {
    const { data, error } = await supa.functions.invoke(FUNCION_UBICACION, { body: { accion: 'coords', link: limpio } });
    if (error) throw error;
    const c = typeof data?.lat === 'number' && typeof data?.lng === 'number' ? { lat: data.lat, lng: data.lng } : null;
    // Solo se recuerda lo encontrado: si falló, se vuelve a intentar la próxima vez
    if (c) {
      const nuevo = { ...cache, [limpio]: c };
      const claves = Object.keys(nuevo);
      if (claves.length > 300) claves.slice(0, claves.length - 300).forEach(k => delete nuevo[k]);
      localStorage.setItem(LS_COORDS, JSON.stringify(nuevo));
    }
    return c;
  } catch (e) {
    console.warn('No se pudo leer la ubicación del link (¿Edge Function "ubicacion" desplegada?):', e);
    return null;
  }
};

export interface MatrizDistancias {
  km: (number | null)[][];
  min: (number | null)[][];
}

const cacheMatriz = new Map<string, MatrizDistancias>();

/** Km y minutos por calles entre todos los puntos (OpenRouteService, vía Edge Function). */
export const matrizDistancias = async (puntos: Coords[]): Promise<MatrizDistancias | null> => {
  if (puntos.length < 2 || puntos.length > 25) return null;
  const clave = puntos.map(p => `${p.lat.toFixed(5)},${p.lng.toFixed(5)}`).join('|');
  const enCache = cacheMatriz.get(clave);
  if (enCache) return enCache;

  const supa = getMainSupabase();
  if (!supa) return null;
  try {
    const { data, error } = await supa.functions.invoke(FUNCION_UBICACION, {
      body: { accion: 'matriz', puntos: puntos.map(p => [p.lat, p.lng]) }
    });
    if (error || !Array.isArray(data?.km)) throw error || new Error('Respuesta sin km');
    const m: MatrizDistancias = { km: data.km, min: data.min };
    cacheMatriz.set(clave, m);
    return m;
  } catch (e) {
    console.warn('No se pudo calcular la distancia por calles (OpenRouteService):', e);
    return null;
  }
};

export interface RutaPorCalles {
  /** Trazado por las calles, [lat, lng] */
  coords: [number, number][];
  /** Km y minutos de cada tramo (punto 1→2, 2→3...) */
  tramos: { km: number; min: number }[];
}

const cacheRuta = new Map<string, RutaPorCalles>();
const LS_RUTAS = 'sumaq_rutas_calles';

const leerRutas = (): Record<string, RutaPorCalles> => {
  try {
    return JSON.parse(localStorage.getItem(LS_RUTAS) || '{}');
  } catch {
    return {};
  }
};

/** Recorrido por las calles pasando por los puntos en orden (OpenRouteService, vía Edge Function). */
export const rutaPorCalles = async (puntos: Coords[]): Promise<RutaPorCalles | null> => {
  if (puntos.length < 2 || puntos.length > 25) return null;
  const clave = puntos.map(p => `${p.lat.toFixed(5)},${p.lng.toFixed(5)}`).join('|');
  const enMemoria = cacheRuta.get(clave);
  if (enMemoria) return enMemoria;
  const guardadas = leerRutas();
  if (guardadas[clave]) {
    cacheRuta.set(clave, guardadas[clave]);
    return guardadas[clave];
  }

  const supa = getMainSupabase();
  if (!supa) return null;
  try {
    const { data, error } = await supa.functions.invoke(FUNCION_UBICACION, {
      body: { accion: 'ruta', puntos: puntos.map(p => [p.lat, p.lng]) }
    });
    if (error || !Array.isArray(data?.coords) || !Array.isArray(data?.tramos)) throw error || new Error('Respuesta sin ruta');
    const r: RutaPorCalles = { coords: data.coords, tramos: data.tramos };
    cacheRuta.set(clave, r);
    try {
      const nuevo = { ...guardadas, [clave]: r };
      const claves = Object.keys(nuevo);
      if (claves.length > 25) claves.slice(0, claves.length - 25).forEach(k => delete nuevo[k]);
      localStorage.setItem(LS_RUTAS, JSON.stringify(nuevo));
    } catch {
      /* sin espacio: solo queda en memoria */
    }
    return r;
  } catch (e) {
    console.warn('No se pudo calcular la ruta por calles (¿función "ubicacion" actualizada y ORS_API_KEY?):', e);
    return null;
  }
};
