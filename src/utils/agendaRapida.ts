import { MetodoPago, CategoriaCatalogo, SubcategoriaCatalogo } from '../types';
import { DISTRITOS_LIMA } from '../integrations/supabase-main/services';

/**
 * Datos que se leen del texto pegado para agendar rápido. Sirve para dos plantillas:
 * - la de datos del cliente (Nombre completo, Número de celular, Dirección exacta…)
 * - la de la agenda ya armada (Fecha 📆, Hora de llegada⌚, Nombre 📛, Dirección 🧭, Ref, Servicio 🧽, Precio 🏷️…)
 */
export interface BorradorAgenda {
  nombre: string;
  telefono: string;
  telefonoSecundario?: string;
  direccion: string;
  distrito: string;
  metodoPago: MetodoPago | '';
  referencia: string;
  linkMaps: string;
  /** Solo en la plantilla de agenda armada */
  fecha?: string; // YYYY-MM-DD
  hora?: string;
  servicio?: string;
  precio?: number;
  observaciones?: string;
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

/** Plantilla de agenda que rellena Ventas (mismo formato que la confirmación que recibe el cliente). */
export const PLANTILLA_AGENDA = `Fecha 📆: 
Hora de llegada⌚: 
Nombre 📛: 
Teléfono📱: 
Dirección 🧭: 
(link de Google Maps)
Servicio 🧽: 
Precio 🏷️: 
Método de pago 💰: `;

const sinTildes = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

type Clave = 'nombre' | 'telefono' | 'direccion' | 'metodoPago' | 'referencia' | 'fecha' | 'hora' | 'servicio' | 'precio' | 'observaciones';

// Entre la etiqueta y los dos puntos puede haber espacios y emojis (ej. "Fecha 📆:", "Hora de llegada⌚:")
const SEP = String.raw`[\s\p{Extended_Pictographic}\uFE0F\u200D]*[:：]`;
const etiqueta = (patron: string) => new RegExp(String.raw`(?<![\p{L}])(?:${patron})${SEP}`, 'iu');

// Cada campo se reconoce por su etiqueta; el valor llega hasta la siguiente etiqueta (puede ocupar varias líneas)
const ETIQUETAS: { clave: Clave; re: RegExp }[] = [
  { clave: 'nombre', re: etiqueta(String.raw`nombre(?:\s+completo)?`) },
  { clave: 'telefono', re: etiqueta(String.raw`n[uú]mero(?:\s+de\s+(?:celular|tel[eé]fono|whats\s*app))?|celular|tel[eé]fono|cel\.?`) },
  { clave: 'direccion', re: etiqueta(String.raw`direcci[oó]n(?:\s+exacta)?`) },
  { clave: 'metodoPago', re: etiqueta(String.raw`(?:m[eé]todo|forma|medio)\s+de\s+pago|pago`) },
  { clave: 'referencia', re: etiqueta(String.raw`ubicaci[oó]n(?:\s+actual)?(?:\s*\/\s*referencia)?(?:\s*\(opcional\))?|referencia(?:\s*\(opcional\))?|ref\.?`) },
  { clave: 'fecha', re: etiqueta('fecha') },
  { clave: 'hora', re: etiqueta(String.raw`hora(?:\s+de\s+llegada)?`) },
  { clave: 'servicio', re: etiqueta(String.raw`servicios?`) },
  { clave: 'precio', re: etiqueta(String.raw`precio(?:\s+total)?|total`) },
  { clave: 'observaciones', re: etiqueta(String.raw`observaci[oó]n(?:es)?`) }
];

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

/** "Miércoles 9 Diciembre" / "9 de diciembre" / "09/12" → YYYY-MM-DD (elige el año más cercano a hoy). */
const DIAS_SEMANA = ['domingo', 'lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado'];
const claveFecha = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export const leerFecha = (v: string, hoy = new Date()): string => {
  const t = sinTildes(v);
  // "hoy", "mañana", "pasado mañana"
  const mas = (n: number) => claveFecha(new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate() + n));
  if (/pasado\s+manana/.test(t)) return mas(2);
  if (/\bmanana\b/.test(t) && !/\d/.test(t)) return mas(1);
  if (/\bhoy\b/.test(t) && !/\d/.test(t)) return mas(0);
  // Solo el día de la semana ("este jueves"): el próximo, hoy incluido
  if (!/\d/.test(t)) {
    const d = DIAS_SEMANA.findIndex(x => new RegExp(`\\b${x}\\b`).test(t));
    if (d >= 0) return mas((d - hoy.getDay() + 7) % 7);
  }
  let dia = 0;
  let mes = -1;
  let anio = 0;
  const conNombre = t.match(/(\d{1,2})\s*(?:de\s+)?([a-z]+)(?:\s+(?:de\s+|del\s+)?(\d{4}))?/);
  if (conNombre) {
    const idx = MESES.findIndex(m => conNombre[2].startsWith(m.slice(0, 3)) && m.startsWith(conNombre[2].slice(0, 3)));
    if (idx >= 0) { dia = Number(conNombre[1]); mes = idx; anio = Number(conNombre[3] || 0); }
  }
  if (mes < 0) {
    const num = t.match(/(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2,4}))?/);
    if (num) { dia = Number(num[1]); mes = Number(num[2]) - 1; anio = num[3] ? Number(num[3].length === 2 ? `20${num[3]}` : num[3]) : 0; }
  }
  if (mes < 0 || mes > 11 || dia < 1 || dia > 31) return '';
  if (!anio) {
    // El año que deja la fecha más cerca de hoy (ej. en diciembre, "3 enero" es del año siguiente)
    const base = hoy.getFullYear();
    anio = [base - 1, base, base + 1].reduce((mejor, a) =>
      Math.abs(new Date(a, mes, dia).getTime() - hoy.getTime()) < Math.abs(new Date(mejor, mes, dia).getTime() - hoy.getTime()) ? a : mejor, base);
  }
  return `${anio}-${String(mes + 1).padStart(2, '0')}-${String(dia).padStart(2, '0')}`;
};

// Quita paréntesis sueltos que quedan al cortar "Dirección (Ref: …)" en dos campos
const equilibrarParentesis = (v: string): string => {
  let t = v.replace(/^[)\s]+/, '').replace(/[(\s]+$/, '');
  while ((t.match(/\)/g) || []).length > (t.match(/\(/g) || []).length && /\)\s*$/.test(t)) t = t.replace(/\)\s*$/, '').trim();
  return t;
};

const limpiar = (v: string) =>
  equilibrarParentesis(
    v
      .replace(/muchas\s+gracias[\s\S]*$/i, '')
      .replace(/[\p{Extended_Pictographic}\uFE0F\u200D]/gu, '')
      .replace(/\s*\n\s*/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
  );

const normalizarTelefono = (v: string): string => {
  const d = v.replace(/\D/g, '');
  if (d.length >= 11 && d.startsWith('51')) return d.slice(-9);
  return d.length > 9 ? d.slice(-9) : d;
};

const normalizarMetodo = (v: string): MetodoPago | '' => {
  const t = sinTildes(v);
  // Yape y Plin van separados; si escriben los dos ("Yape / Plin"), vale el primero
  const y = t.search(/yape/);
  const p = t.search(/plin/);
  if (y >= 0 && (p < 0 || y <= p)) return 'Yape';
  if (p >= 0) return 'Plin';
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
  ['sjl', 'San Juan de Lurigancho'], ['smp', 'San Martín de Porres'], ['san martin', 'San Martín de Porres'],
  ['canto grande', 'San Juan de Lurigancho'], ['zarate', 'San Juan de Lurigancho'],
  ['cercado', 'Lima'], ['cercado de lima', 'Lima'], ['lima cercado', 'Lima'],
  ['p. piedra', 'Puente Piedra'], ['p.piedra', 'Puente Piedra'], ['ppiedra', 'Puente Piedra'],
  ['villa el salvador', 'Villa El Salvador'], ['villa maria', 'Villa María del Triunfo'],
  ['jesus maria', 'Jesús María'], ['rimac', 'Rímac'], ['brena', 'Breña'], ['la molina', 'La Molina'],
  ['sta anita', 'Santa Anita'], ['sta. anita', 'Santa Anita'], ['olivos', 'Los Olivos']
];

/** Distrito al que se refiere un texto corto (nombre completo o alias), o '' */
const distritoDeNombre = (texto: string): string => {
  const p = sinTildes(texto).replace(/\s+/g, ' ').trim();
  const reales = DISTRITOS_LIMA.filter(d => d !== 'Otro');
  return reales.find(x => sinTildes(x) === p) || ALIAS_DISTRITO.find(([a, d]) => a === p && reales.includes(d))?.[1] || '';
};

const escaparRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export const detectarDistrito = (texto: string): string => {
  const t = sinTildes(texto);
  const reales = DISTRITOS_LIMA.filter(d => d !== 'Otro');
  // 1) Lo que esté entre paréntesis (ej. "... (Rimac)") manda si es un distrito conocido.
  //    Si no lo es (ej. "(condominio ...)"), se sigue buscando en el resto del texto.
  for (const m of t.matchAll(/\(([^)]+)\)/g)) {
    const d = distritoDeNombre(m[1]);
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

/** Tiene lo mínimo para agendar: nombre, dirección y celular de 9 dígitos (en la agenda armada el celular puede faltar: se pide en el formulario). */
export const borradorCompleto = (b: BorradorAgenda): boolean =>
  Boolean(b.nombre.trim() && b.direccion.trim() && (/^9\d{8}$/.test(b.telefono) || (esAgendaArmada(b) && !b.telefono)));

/** Lee el texto pegado y devuelve los datos solo si es la plantilla rellenada (con lo mínimo para agendar). */
export const leerPlantillaRellenada = (texto: string): BorradorAgenda | null => {
  const b = interpretarAgendaRapida(texto);
  return borradorCompleto(b) ? b : null;
};

const capitalizar = (v: string) => v.replace(/\b\w/g, c => c.toUpperCase()).replace(/\B\w+/g, w => w.toLowerCase());

export const interpretarAgendaRapida = (textoPegado: string): BorradorAgenda => {
  const b: BorradorAgenda = { ...BORRADOR_VACIO };
  const texto = textoPegado
    // Si dejaron la línea de ejemplo de la plantilla sin reemplazar, no cuenta
    .replace(/\(link de google maps\)/gi, '')
    // Copiado de WhatsApp: "[21:05, 15/12/2026] Ventas: " al inicio de las líneas
    .replace(/^\s*\[\d{1,2}:\d{2}(?:\s*[ap]\.?\s*m\.?)?,\s*\d{1,2}\/\d{1,2}\/\d{2,4}\]\s*[^:\n]{1,40}:\s*/gim, '')
    // Negritas, cursivas y tachados de WhatsApp (*texto*, _texto_, ~texto~), sin tocar los links
    .replace(/(^|[\s:(])[*_~]+|[*_~]+(?=[\s:),.]|$)/gm, '$1');
  if (!texto.trim()) return b;

  const hallazgos: { clave: Clave; ini: number; fin: number }[] = [];
  for (const e of ETIQUETAS) {
    const m = e.re.exec(texto);
    if (m) hallazgos.push({ clave: e.clave, ini: m.index, fin: m.index + m[0].length });
  }
  hallazgos.sort((a, z) => a.ini - z.ini);
  hallazgos.forEach((h, i) => {
    const bruto = texto.slice(h.fin, i + 1 < hallazgos.length ? hallazgos[i + 1].ini : texto.length);
    const valor = limpiar(bruto);
    switch (h.clave) {
      case 'telefono': {
        // "987654321 / 912345678": el segundo es el teléfono de contacto
        const [uno, ...otros] = valor.split(/\s*(?:\/|\by\b|,|\|)\s*/i);
        b.telefono = normalizarTelefono(uno);
        const dos = otros.map(normalizarTelefono).find(x => /^9\d{8}$/.test(x));
        if (dos) b.telefonoSecundario = dos;
        break;
      }
      case 'metodoPago': b.metodoPago = normalizarMetodo(valor); break;
      case 'referencia': b.referencia = valor; break;
      case 'nombre': b.nombre = capitalizar(valor); break;
      case 'direccion': b.direccion = valor; break;
      case 'fecha': b.fecha = leerFecha(valor) || undefined; break;
      case 'hora': if (valor) b.hora = valor; break;
      case 'servicio': if (valor) b.servicio = valor; break;
      case 'precio': {
        // Si hay precio tachado (~S/335~ S/300) vale el último
        const montos = [...valor.replace(/,/g, '').matchAll(/(\d+(?:\.\d+)?)/g)].map(m => Number(m[1]));
        if (montos.length) b.precio = montos[montos.length - 1];
        break;
      }
      case 'observaciones': if (valor) b.observaciones = valor; break;
    }
  });

  // Un enlace de ubicación (Google Maps, WhatsApp) va al campo de link; el resto, como texto
  const url = texto.match(/https?:\/\/[^\s]+/i);
  if (url) {
    b.linkMaps = url[0].replace(/[).,;]+$/, '');
    const quitar = (v: string) => v.replace(b.linkMaps, '').replace(/\s+/g, ' ').trim();
    b.referencia = quitar(b.referencia);
    b.direccion = quitar(b.direccion);
    if (b.servicio) b.servicio = quitar(b.servicio);
  }

  // Sin etiquetas (mensaje libre): si hay un número de 9 dígitos lo tomamos
  if (!b.telefono) {
    const t9 = texto.replace(/[\s-]/g, '').match(/(?:\+?51)?(9\d{8})/);
    if (t9) b.telefono = t9[1];
  }
  b.distrito = detectarDistrito(b.direccion || texto);
  // "Jirón Solidaridad 738 (Los Olivos)": el distrito ya va en su campo; al enviar se vuelve a poner entre paréntesis
  if (b.distrito) {
    const sinDistrito = b.direccion
      .replace(/\s*\(([^)]+)\)/g, (m, p) => (distritoDeNombre(p) === b.distrito ? '' : m))
      // "Jr. Los Pinos 455 - Surco": el distrito al final tras un guion o coma
      .replace(/\s*[-–,]\s*([^-–,()]+)$/, (m, p) => (distritoDeNombre(p) === b.distrito ? '' : m))
      .trim();
    if (sinDistrito) b.direccion = sinDistrito;
  }
  return b;
};

/** Es la plantilla de una agenda ya armada (trae fecha o servicio), no solo los datos del cliente. */
export const esAgendaArmada = (b: BorradorAgenda): boolean => Boolean(b.fecha || b.servicio);

// ---------------------------------------------------------------------------
// Servicio escrito a mano ("mueble en L + banqueta + colchón 2plz") → ítems del catálogo
// ---------------------------------------------------------------------------
const VACIAS = new Set(['en', 'de', 'del', 'y', 'la', 'el', 'los', 'las', 'con', 'para', 'por', 'un', 'una', 'x']);

const fichas = (v: string): string[] =>
  sinTildes(v)
    .replace(/(\d),(\d)/g, '$1.$2')
    .replace(/\b1\s*1\/2\b|\bmedia\b/g, '1.5')
    .replace(/(\d(?:\.\d)?)\s*(?:plz|pl|plazas?|p)\b\.?/g, '$1 plazas')
    .replace(/\bplz\b/g, 'plazas')
    .replace(/[^a-z0-9.\s]/g, ' ')
    .split(/\s+/)
    .map(w => w.replace(/\.$/, ''))
    .filter(w => w && !VACIAS.has(w))
    .map(w => (/^[a-z]{4,}(es|s)$/.test(w) ? w.replace(/(es|s)$/, '') : w));

export interface ItemLeido {
  texto: string;
  /** Lo escrito sin la cantidad (ej. "sillas" de "6 sillas"): es lo que se aprende como etiqueta */
  frase: string;
  sub: SubcategoriaCatalogo;
  cat: CategoriaCatalogo;
  cantidad: number;
  /** Había otra opción igual de parecida (ej. Mueble en L Pequeño / Grande) */
  dudoso: boolean;
}

export const emparejarServicios = (texto: string, catalogo: CategoriaCatalogo[]): { items: ItemLeido[]; sinEncontrar: string[] } => {
  const items: ItemLeido[] = [];
  const sinEncontrar: string[] = [];
  // Cada servicio se reconoce por su nombre y por sus etiquetas (otras formas de escribirlo: "2plz", "matrimonial"…)
  const opciones = catalogo.flatMap(cat =>
    cat.subcategorias.map(sub => {
      const variantes = [sub.nombre, ...(sub.etiquetas || [])].map(fichas).filter(f => f.length);
      return { cat, sub, variantes, frases: new Set(variantes.map(f => f.join(' '))) };
    })
  );

  for (let parte of texto.split(/\s*\+\s*|\s*,\s*|\n+/).map(x => x.trim()).filter(Boolean)) {
    const buscar = (fs: string[]) => {
      const nums = fs.filter(w => /^\d/.test(w));
      const frase = fs.join(' ');
      const puntuar = (f: string[]) => {
        const oNums = f.filter(w => /^\d/.test(w));
        // Si los dos traen medida (2 plazas / 1.5 plazas), tienen que coincidir
        if (nums.length && oNums.length && !nums.some(n => oNums.includes(n))) return 0;
        const coinciden = fs.filter(w => f.some(x => x === w || (w.length >= 4 && x.startsWith(w)) || (x.length >= 4 && w.startsWith(x)))).length;
        return coinciden / fs.length + coinciden / (f.length * 10);
      };
      const puntuados = opciones
        .map(o => {
          // Igual a una etiqueta (o al nombre) = reconocido sin dudas
          if (o.frases.has(frase)) return { o, p: 10, v: fs };
          let p = 0;
          let v = o.variantes[0];
          for (const f of o.variantes) {
            const x = puntuar(f);
            if (x > p) { p = x; v = f; }
          }
          return { o, p, v };
        })
        .filter(x => x.p >= 0.6)
        .sort((a, z) => z.p - a.p);
      return puntuados;
    };

    const original = parte;
    // "silla x6", "sillas x 6", "sillas (6)": la cantidad va al final
    const alFinal = parte.match(/\s*(?:\bx\s*(\d+)|\((\d+)\))\s*$/i);
    if (alFinal) parte = `${alFinal[1] || alFinal[2]} ${parte.slice(0, alFinal.index).trim()}`;
    // "alfombra 6m2" / "alfombra de 6 metros": el área es la cantidad de un servicio por m²
    const area = sinTildes(parte).match(/(\d+(?:[.,]\d+)?)\s*(?:m2|m²|mts2?|metros?(?:\s+cuadrados)?)\b/);
    const fs = fichas(area ? parte.replace(area[1], ' ').replace(/(m²|mts2?|metros?(?:\s+cuadrados)?)/i, 'm2') : parte);
    if (!fs.length) continue;
    let cantidad = 1;
    let candidatos = buscar(fs);
    if (area && candidatos.length && candidatos[0].o.sub.tipo_medida === 'm2') {
      const [mejor, segundo] = candidatos;
      items.push({ texto: original, frase: parte.replace(area[0], ' ').replace(/\s+/g, ' ').trim(), sub: mejor.o.sub, cat: mejor.o.cat, cantidad: Number(area[1].replace(',', '.')), dudoso: Boolean(segundo && Math.abs(segundo.p - mejor.p) < 0.0001) });
      continue;
    }
    // "2 banquetas": el número inicial es la cantidad si el catálogo no lo trae en el nombre
    const inicial = fs[0].match(/^(\d+)$/);
    // "2 colchones 1.5 plz": si hay otro número (la medida), el primero es la cantidad
    const otraMedida = fs.slice(1).some(w => /^\d/.test(w));
    const exacto = candidatos.length > 0 && candidatos[0].p >= 10;
    // "2 colchones …": número + palabra en plural = cantidad (salvo medidas: "2 plazas", "3 cuerpos")
    const plural = /^\s*\d+\s+(?!plazas|cuerpos|metros|asientos|piezas)[a-záéíóúñ]+(?:es|s)\b/i.test(parte);
    if (inicial && fs.length > 1 && !exacto && (otraMedida || plural || !candidatos.length || !candidatos[0].v.includes(fs[0]))) {
      const sinNumero = buscar(fs.slice(1));
      if (sinNumero.length) { candidatos = sinNumero; cantidad = Number(inicial[1]); }
    }
    if (!candidatos.length) { sinEncontrar.push(original); continue; }
    const [mejor, segundo] = candidatos;
    const frase = cantidad > 1 ? parte.replace(/^\s*\d+\s*/, '') : parte;
    items.push({ texto: original, frase: frase.trim(), sub: mejor.o.sub, cat: mejor.o.cat, cantidad, dudoso: Boolean(segundo && Math.abs(segundo.p - mejor.p) < 0.0001) });
  }
  return { items, sinEncontrar };
};

/**
 * Reparte el precio total entre los ítems partiendo de su precio sugerido, en montos redondos.
 * Solo se reparte la diferencia (total − suma de sugeridos), en múltiplos de 10 (o de 5 / 1 si la diferencia
 * es chica), y lo que sobre lo absorbe el ítem más caro. Ej.: sugeridos 130 + 110 y total 220 → 120 + 100.
 */
export const repartirPrecio = (sugeridos: number[], total: number): number[] => {
  if (!sugeridos.length) return [];
  const precios = sugeridos.map(x => Math.max(0, Math.round(x)));
  const suma = precios.reduce((a, x) => a + x, 0);
  const diferencia = Math.round(total) - suma;
  if (diferencia === 0) return precios;
  if (suma <= 0) {
    // Sin precios sugeridos: partes iguales, el resto al primero
    const parte = Math.floor(total / precios.length);
    const res = precios.map(() => parte);
    res[0] += Math.round(total) - parte * precios.length;
    return res;
  }
  const paso = Math.abs(diferencia) >= 10 ? 10 : Math.abs(diferencia) >= 5 ? 5 : 1;
  const ajustes = precios.map(x => Math.round(((x / suma) * diferencia) / paso) * paso);
  let nuevos = precios.map((x, n) => Math.max(0, x + ajustes[n]));
  // Lo que falte o sobre por el redondeo va al ítem más caro
  const mayor = nuevos.indexOf(Math.max(...nuevos));
  nuevos[mayor] += Math.round(total) - nuevos.reduce((a, x) => a + x, 0);
  if (nuevos[mayor] < 0) {
    // Caso extremo (total muy bajo): proporcional simple
    nuevos = precios.map(x => Math.round((x / suma) * total));
    nuevos[mayor] += Math.round(total) - nuevos.reduce((a, x) => a + x, 0);
  }
  return nuevos;
};

/** "4:00pm aprox" → franja de la lista ("4:00pm - 5:00pm Aprox") si existe; si no, el texto tal cual. Devuelve también los minutos. */
export const leerHora = (v: string, franjas: string[]): { hora: string; minutos: number | null } => {
  // Si ya escribieron un rango ("11:30am - 12:00pm aprox"), se respeta tal cual
  const esRango = /\d\s*(?:am|pm|a\.\s*m\.?|p\.\s*m\.?)?\s*(?:-|–|a)\s*\d{1,2}(?::\d{2})?\s*(?:am|pm|a\.\s*m\.?|p\.\s*m\.?)/i.test(sinTildes(v));
  const m = sinTildes(v).match(/(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm|a\.\s*m\.?|p\.\s*m\.?)?/);
  if (!m) return { hora: v.trim(), minutos: null };
  let h = Number(m[1]);
  const min = Number(m[2] || 0);
  const suf = (m[3] || '').replace(/[\s.]/g, '');
  if (suf === 'pm' && h < 12) h += 12;
  if (suf === 'am' && h === 12) h = 0;
  if (!suf && h >= 1 && h <= 7) h += 12; // "4:00" sin am/pm en este negocio es de tarde
  const minutos = h * 60 + min;
  const h12 = h % 12 === 0 ? 12 : h % 12;
  const inicio = `${h12}:${String(min).padStart(2, '0')}${h >= 12 ? 'pm' : 'am'} -`;
  const franja = esRango ? undefined : franjas.find(f => f.startsWith(inicio));
  return { hora: franja || v.trim().replace(/\baprox\.?$/i, 'Aprox'), minutos };
};

/** Saca el enlace de un texto compartido (ej. "Ubicación: https://maps.app.goo.gl/..."); si no hay enlace, devuelve el texto tal cual. */
export const extraerLinkMaps = (texto: string): string => {
  const url = texto.match(/https?:\/\/[^\s]+/i);
  return url ? url[0].replace(/[).,;]+$/, '') : texto.trim();
};

export const esLinkMaps = (v: string): boolean =>
  /^https?:\/\/(maps\.app\.goo\.gl|goo\.gl\/maps|(www\.)?google\.[a-z.]+\/maps|maps\.google\.[a-z.]+)/i.test(v.trim());

/** Plural de la primera palabra en español: silla → sillas, colchón → colchones, sillón → sillones, luz → luces. */
const pluralPalabra = (w: string): string => {
  const p = w.toLowerCase();
  if (/(s|x)$/.test(p) || /ff$/.test(p)) return p; // sofás, puff (se deja igual)
  if (/z$/.test(p)) return p.replace(/z$/, 'ces');
  if (/[aeiouáéíóú]$/.test(p)) return p + 's';
  // Agudas terminadas en -ón/-án/-én/-ín pierden la tilde: colchón → colchones
  return p.replace(/á(?=[a-z]$)/, 'a').replace(/é(?=[a-z]$)/, 'e').replace(/í(?=[a-z]$)/, 'i').replace(/ó(?=[a-z]$)/, 'o').replace(/ú(?=[a-z]$)/, 'u') + 'es';
};

/** "8 sillas", "2 colchones 2 plazas", "1 banqueta" → como se escribe en la plantilla. */
export const cantidadYNombre = (cantidad: number, nombre: string): string => {
  const [primera, ...resto] = nombre.trim().split(/\s+/);
  if (!primera) return nombre;
  const cabeza = cantidad > 1 ? pluralPalabra(primera) : primera.toLowerCase();
  // En minúscula como se escribe a mano (las letras sueltas, como la "L" de "mueble en L", se quedan)
  const cola = resto.map(w => (w.length > 1 ? w.toLowerCase() : w));
  return `${cantidad > 1 ? `${cantidad} ` : ''}${[cabeza, ...cola].join(' ')}`;
};
