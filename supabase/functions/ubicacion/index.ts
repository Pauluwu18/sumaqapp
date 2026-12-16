// Edge Function "ubicacion" (Supabase, Deno)
//
// 1) accion "coords": recibe un link de Google Maps (también los cortos maps.app.goo.gl),
//    sigue la redirección y devuelve la latitud y longitud.
// 2) accion "matriz": recibe una lista de puntos [lat, lng] y devuelve los km y minutos
//    por calles entre todos ellos, usando OpenRouteService.
// 3) accion "ruta": recibe puntos en orden de visita y devuelve el trazado por las calles
//    (para dibujarlo en el mapa) y los km y minutos de cada tramo.
//
// La clave de OpenRouteService vive solo aquí (secreto ORS_API_KEY), nunca en la app.
// Despliegue: ver README, sección "Distancias con OpenRouteService".

const ORS_API_KEY = Deno.env.get('ORS_API_KEY') ?? '';
const MAX_PUNTOS = 25;
const MAX_SALTOS = 6;

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS'
};

const responder = (cuerpo: unknown, status = 200) =>
  new Response(JSON.stringify(cuerpo), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

// Solo se abren enlaces de Google: evita que alguien use la función para visitar otras webs
const HOST_PERMITIDO = /^(maps\.app\.goo\.gl|goo\.gl|(www\.|maps\.)?google\.[a-z.]+|consent\.google\.[a-z.]+)$/i;

const enLima = (lat: number, lng: number) => lat < -11.3 && lat > -12.7 && lng < -76.5 && lng > -77.4;

const coordsEnTexto = (texto: string): [number, number] | null => {
  let t = texto;
  try {
    t = decodeURIComponent(texto);
  } catch {
    /* se usa tal cual */
  }
  const patrones = [
    /!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/, // punto exacto del lugar
    /@(-?\d+\.\d+),(-?\d+\.\d+)/, // centro del mapa
    /[?&](?:q|query|ll|destination|center)=(-?\d+\.\d+),\s*\+?(-?\d+\.\d+)/,
    /\/search\/(-?\d+\.\d+),\s*\+?(-?\d+\.\d+)/,
    /\[null,null,(-?\d+\.\d+),(-?\d+\.\d+)\]/ // dentro del HTML de la página
  ];
  for (const re of patrones) {
    const m = t.match(re);
    if (m) {
      const lat = Number(m[1]);
      const lng = Number(m[2]);
      if (enLima(lat, lng)) return [lat, lng];
    }
  }
  return null;
};

const resolverLink = async (link: string): Promise<[number, number] | null> => {
  let url: URL;
  try {
    url = new URL(link.trim());
  } catch {
    return null;
  }
  for (let salto = 0; salto < MAX_SALTOS; salto++) {
    if (url.protocol !== 'https:' || !HOST_PERMITIDO.test(url.hostname)) return null;
    const directo = coordsEnTexto(url.href);
    if (directo) return directo;
    // Página de consentimiento de Google: el enlace real va en "continue"
    const sigue = url.searchParams.get('continue');
    if (url.hostname.startsWith('consent.') && sigue) {
      url = new URL(sigue);
      continue;
    }
    const res = await fetch(url.href, {
      redirect: 'manual',
      headers: { 'User-Agent': 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36', 'Accept-Language': 'es-PE,es' }
    });
    const destino = res.headers.get('location');
    if (destino) {
      await res.body?.cancel();
      url = new URL(destino, url);
      continue;
    }
    // Sin más redirecciones: se buscan las coordenadas en la página (solo el inicio)
    const html = (await res.text()).slice(0, 400_000);
    return coordsEnTexto(html);
  }
  return null;
};

const matriz = async (puntos: [number, number][]) => {
  const res = await fetch('https://api.heigit.org/openrouteservice/v2/matrix/driving-car', {
    method: 'POST',
    headers: { Authorization: ORS_API_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      locations: puntos.map(([lat, lng]) => [lng, lat]), // ORS usa [lng, lat]
      metrics: ['distance', 'duration'],
      units: 'km'
    })
  });
  if (!res.ok) throw new Error(`OpenRouteService respondió ${res.status}`);
  const data = await res.json();
  return {
    km: data.distances as (number | null)[][],
    min: (data.durations as (number | null)[][]).map(fila => fila.map(s => (s === null ? null : s / 60)))
  };
};

const ruta = async (puntos: [number, number][]) => {
  const res = await fetch('https://api.heigit.org/openrouteservice/v2/directions/driving-car/geojson', {
    method: 'POST',
    headers: { Authorization: ORS_API_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ coordinates: puntos.map(([lat, lng]) => [lng, lat]), units: 'km', instructions: false })
  });
  if (!res.ok) throw new Error(`OpenRouteService respondió ${res.status}`);
  const data = await res.json();
  const f = data.features?.[0];
  const coords = (f?.geometry?.coordinates ?? []) as [number, number][];
  const tramos = ((f?.properties?.segments ?? []) as { distance: number; duration: number }[]).map(t => ({
    km: Math.round(t.distance * 100) / 100,
    min: Math.round(t.duration / 6) / 10
  }));
  return { coords: coords.map(([lng, lat]) => [Math.round(lat * 1e5) / 1e5, Math.round(lng * 1e5) / 1e5]), tramos };
};

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return responder({ error: 'Usa POST' }, 405);

  let cuerpo: { accion?: string; link?: string; puntos?: unknown };
  try {
    cuerpo = await req.json();
  } catch {
    return responder({ error: 'JSON inválido' }, 400);
  }

  try {
    if (cuerpo.accion === 'coords') {
      if (typeof cuerpo.link !== 'string' || cuerpo.link.length > 2000) return responder({ error: 'Falta el link' }, 400);
      const c = await resolverLink(cuerpo.link);
      return responder(c ? { lat: c[0], lng: c[1] } : { lat: null, lng: null });
    }

    if (cuerpo.accion === 'matriz') {
      if (!ORS_API_KEY) return responder({ error: 'Falta configurar ORS_API_KEY' }, 500);
      const puntos = cuerpo.puntos;
      const validos =
        Array.isArray(puntos) &&
        puntos.length >= 2 &&
        puntos.length <= MAX_PUNTOS &&
        puntos.every(p => Array.isArray(p) && p.length === 2 && enLima(Number(p[0]), Number(p[1])));
      if (!validos) return responder({ error: `Entre 2 y ${MAX_PUNTOS} puntos [lat, lng] dentro de Lima` }, 400);
      return responder(await matriz((puntos as [number, number][]).map(([a, b]) => [Number(a), Number(b)])));
    }

    if (cuerpo.accion === 'ruta') {
      if (!ORS_API_KEY) return responder({ error: 'Falta configurar ORS_API_KEY' }, 500);
      const puntos = cuerpo.puntos;
      const validos =
        Array.isArray(puntos) &&
        puntos.length >= 2 &&
        puntos.length <= MAX_PUNTOS &&
        puntos.every(p => Array.isArray(p) && p.length === 2 && enLima(Number(p[0]), Number(p[1])));
      if (!validos) return responder({ error: `Entre 2 y ${MAX_PUNTOS} puntos [lat, lng] dentro de Lima` }, 400);
      return responder(await ruta((puntos as [number, number][]).map(([a, b]) => [Number(a), Number(b)])));
    }

    return responder({ error: 'accion debe ser "coords", "matriz" o "ruta"' }, 400);
  } catch (e) {
    return responder({ error: String((e as Error)?.message || e) }, 502);
  }
});
