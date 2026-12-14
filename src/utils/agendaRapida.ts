import { MetodoPago } from '../types';
import { DISTRITOS_LIMA } from '../integrations/supabase-main/services';

/** Datos que se leen del mensaje que rellena el cliente (o el vendedor) para agendar rápido. */
export interface BorradorAgenda {
  nombre: string;
  telefono: string;
  direccion: string;
  distrito: string;
  metodoPago: MetodoPago | '';
  referencia: string;
  linkMaps: string;
}

export const BORRADOR_VACIO: BorradorAgenda = { nombre: '', telefono: '', direccion: '', distrito: '', metodoPago: '', referencia: '', linkMaps: '' };

/** Mensaje que se le envía al cliente para que lo rellene. */
export const PLANTILLA_DATOS_CLIENTE = `Para terminar de agendar su servicio compártanos los siguientes datos ✨

👤 Nombre completo:
📞 Número de celular:
📍 Dirección exacta:
💰 Método de pago:
📌 Ubicación actual / referencia (opcional):

Muchas gracias por su preferencia 😊🙌🏻`;

const sinTildes = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

// Cada campo se reconoce por su etiqueta; el valor llega hasta la siguiente etiqueta (puede ocupar varias líneas)
const ETIQUETAS: { clave: keyof BorradorAgenda; re: RegExp }[] = [
  { clave: 'nombre', re: /nombre(?:\s+completo)?\s*[:：]/i },
  { clave: 'telefono', re: /(?:n[uú]mero(?:\s+de\s+(?:celular|tel[eé]fono|whats\s*app))?|celular|tel[eé]fono|cel\.?)\s*[:：]/i },
  { clave: 'direccion', re: /direcci[oó]n(?:\s+exacta)?\s*[:：]/i },
  { clave: 'metodoPago', re: /m[eé]todo\s+de\s+pago\s*[:：]/i },
  { clave: 'referencia', re: /ubicaci[oó]n(?:\s+actual)?(?:\s*\/\s*referencia)?(?:\s*\(opcional\))?\s*[:：]|referencia(?:\s*\(opcional\))?\s*[:：]/i }
];

const limpiar = (v: string) =>
  v
    .replace(/muchas\s+gracias[\s\S]*$/i, '')
    .replace(/[\p{Extended_Pictographic}\uFE0F\u200D]/gu, '')
    .replace(/\s*\n\s*/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const normalizarTelefono = (v: string): string => {
  const d = v.replace(/\D/g, '');
  if (d.length >= 11 && d.startsWith('51')) return d.slice(-9);
  return d.length > 9 ? d.slice(-9) : d;
};

const normalizarMetodo = (v: string): MetodoPago | '' => {
  const t = sinTildes(v);
  if (/yape|plin/.test(t)) return 'Yape / Plin';
  if (/efectivo|cash/.test(t)) return 'Efectivo';
  if (/transfer|banco|bcp|interbank|bbva/.test(t)) return 'Transferencia';
  if (/tarjeta|visa|master/.test(t)) return 'Tarjeta';
  return '';
};

// Formas cortas o mal escritas con las que la gente nombra un distrito
const ALIAS_DISTRITO: [string, string][] = [
  ['el agustin', 'El Agustino'], ['agustino', 'El Agustino'],
  ['surco', 'Santiago de Surco'], ['magdalena', 'Magdalena del Mar'],
  ['sjm', 'San Juan de Miraflores'], ['ves', 'Villa El Salvador'], ['vmt', 'Villa María del Triunfo'],
  ['jesus maria', 'Jesús María'], ['rimac', 'Rímac'], ['brena', 'Breña']
];

const escaparRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export const detectarDistrito = (texto: string): string => {
  const t = sinTildes(texto);
  const reales = DISTRITOS_LIMA.filter(d => d !== 'Otro');
  // 1) Lo que esté entre paréntesis (ej. "... (Rimac)") manda si es un distrito conocido.
  //    Si no lo es (ej. "(condominio ...)"), se sigue buscando en el resto del texto.
  for (const m of t.matchAll(/\(([^)]+)\)/g)) {
    const p = m[1].trim();
    const d = reales.find(x => sinTildes(x) === p);
    if (d) return d;
  }
  // 2) El distrito suele ir al final, así que gana la mención más tardía
  //    (evita confundir calles como "Calle Independencia" con el distrito)
  const candidatos: [string, string][] = [
    ...reales.map(d => [sinTildes(d), d] as [string, string]),
    ...ALIAS_DISTRITO.filter(([, d]) => reales.includes(d))
  ];
  let mejor = '';
  let mejorPos = -1;
  let mejorLargo = 0;
  for (const [buscar, d] of candidatos) {
    const re = new RegExp(`(^|[^a-z])(${escaparRe(buscar)})(?![a-z])`, 'g');
    let m: RegExpExecArray | null;
    while ((m = re.exec(t))) {
      const pos = m.index + m[1].length;
      if (pos > mejorPos || (pos === mejorPos && buscar.length > mejorLargo)) {
        mejor = d;
        mejorPos = pos;
        mejorLargo = buscar.length;
      }
    }
  }
  return mejor;
};

/** Tiene lo mínimo para agendar: nombre, celular de 9 dígitos y dirección. */
export const borradorCompleto = (b: BorradorAgenda): boolean =>
  Boolean(b.nombre.trim() && /^9\d{8}$/.test(b.telefono) && b.direccion.trim());

/** Lee el texto pegado y devuelve los datos solo si es la plantilla rellenada (con lo mínimo para agendar). */
export const leerPlantillaRellenada = (texto: string): BorradorAgenda | null => {
  const b = interpretarAgendaRapida(texto);
  return borradorCompleto(b) ? b : null;
};

export const interpretarAgendaRapida = (texto: string): BorradorAgenda => {
  const b: BorradorAgenda = { ...BORRADOR_VACIO };
  if (!texto.trim()) return b;

  const hallazgos: { clave: keyof BorradorAgenda; ini: number; fin: number }[] = [];
  for (const e of ETIQUETAS) {
    const m = e.re.exec(texto);
    if (m) hallazgos.push({ clave: e.clave, ini: m.index, fin: m.index + m[0].length });
  }
  hallazgos.sort((a, z) => a.ini - z.ini);
  hallazgos.forEach((h, i) => {
    const bruto = texto.slice(h.fin, i + 1 < hallazgos.length ? hallazgos[i + 1].ini : texto.length);
    const valor = limpiar(bruto);
    if (h.clave === 'telefono') b.telefono = normalizarTelefono(valor);
    else if (h.clave === 'metodoPago') b.metodoPago = normalizarMetodo(valor);
    else if (h.clave === 'referencia') b.referencia = valor;
    else if (h.clave === 'nombre') b.nombre = valor.replace(/\b\w/g, c => c.toUpperCase()).replace(/\B\w+/g, w => w.toLowerCase());
    else if (h.clave === 'direccion') b.direccion = valor;
  });

  // Un enlace de ubicación (Google Maps, WhatsApp) va al campo de link; el resto de la referencia, como texto
  const url = texto.match(/https?:\/\/[^\s]+/i);
  if (url) {
    b.linkMaps = url[0].replace(/[).,;]+$/, '');
    b.referencia = b.referencia.replace(b.linkMaps, '').replace(/\s+/g, ' ').trim();
    b.direccion = b.direccion.replace(b.linkMaps, '').replace(/\s+/g, ' ').trim();
  }

  // Sin etiquetas (mensaje libre): si hay un número de 9 dígitos lo tomamos
  if (!b.telefono) {
    const t9 = texto.replace(/[\s-]/g, '').match(/(?:\+?51)?(9\d{8})/);
    if (t9) b.telefono = t9[1];
  }
  b.distrito = detectarDistrito(b.direccion || texto);
  return b;
};

/** Saca el enlace de un texto compartido (ej. "Ubicación: https://maps.app.goo.gl/..."); si no hay enlace, devuelve el texto tal cual. */
export const extraerLinkMaps = (texto: string): string => {
  const url = texto.match(/https?:\/\/[^\s]+/i);
  return url ? url[0].replace(/[).,;]+$/, '') : texto.trim();
};

export const esLinkMaps = (v: string): boolean =>
  /^https?:\/\/(maps\.app\.goo\.gl|goo\.gl\/maps|(www\.)?google\.[a-z.]+\/maps|maps\.google\.[a-z.]+)/i.test(v.trim());
