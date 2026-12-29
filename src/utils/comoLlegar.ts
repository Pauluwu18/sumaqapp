// =========================================================================
// "CÓMO LLEGAR": el enlace de Google Maps que abre el operario (o la oficina)
//
// 1) Si el cliente mandó su link de ubicación, se usa ese tal cual: es su puerta.
// 2) Si no hay link pero sí coordenadas guardadas, se navega directo a ese punto.
// 3) Si solo hay la dirección escrita, Google la busca y adivina: en Lima suele
//    dejar en la cuadra o en la esquina, no en la puerta. Por eso se marca como
//    aproximada, para avisarlo en pantalla y pedir la ubicación al cliente.
// =========================================================================

export interface DestinoMaps {
  link_maps?: string;
  /** Coordenadas guardadas ("lat,lng"), como llegan a la app del operario */
  geo?: string;
  lat?: number;
  lng?: number;
  direccion?: string;
  distrito?: string;
}

export interface EnlaceComoLlegar {
  url: string;
  /** true = solo se tenía la dirección escrita; Maps puede dejar a la vuelta */
  aproximada: boolean;
}

const COORDS = /^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/;

/** Dirección escrita lista para buscar: sin paréntesis repetidos, con distrito, Lima y Perú. */
export const direccionParaBuscar = (direccion = '', distrito = ''): string => {
  const dir = direccion
    .replace(/https?:\/\/\S+/gi, '') // un link pegado en la dirección no ayuda a la búsqueda
    .replace(/\s*\(([^)]*)\)/g, (m, p: string) => (distrito && p.trim().toLowerCase() === distrito.trim().toLowerCase() ? '' : m))
    .replace(/\s+/g, ' ')
    .trim();
  const partes = [dir];
  if (distrito && !dir.toLowerCase().includes(distrito.toLowerCase())) partes.push(distrito.trim());
  partes.push('Lima', 'Perú');
  return partes.filter(Boolean).join(', ');
};

export const enlaceComoLlegar = (d: DestinoMaps): EnlaceComoLlegar => {
  const link = (d.link_maps || '').trim();
  if (/^https?:\/\//i.test(link)) return { url: link, aproximada: false };

  let lat = typeof d.lat === 'number' ? d.lat : NaN;
  let lng = typeof d.lng === 'number' ? d.lng : NaN;
  const m = (d.geo || '').match(COORDS);
  if ((isNaN(lat) || isNaN(lng)) && m) {
    lat = Number(m[1]);
    lng = Number(m[2]);
  }
  if (!isNaN(lat) && !isNaN(lng)) {
    return { url: `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`, aproximada: false };
  }

  return {
    url: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(direccionParaBuscar(d.direccion, d.distrito))}`,
    aproximada: true
  };
};
