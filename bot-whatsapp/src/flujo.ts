import {
  interpretarAgendaRapida, esAgendaArmada, emparejarServicios, leerHora, detectarDistrito,
  PLANTILLA_AGENDA, type BorradorAgenda, type ItemLeido
} from '../../src/utils/agendaRapida.ts';
import { HORAS_POR_TURNO, TURNOS } from '../../src/utils/businessRules.ts';
import type { CategoriaCatalogo, SubcategoriaCatalogo } from '../../src/types/index.ts';
import type { ServicioNuevo } from './datos.ts';

// =========================================================================
// Conversación del bot. No sabe nada de WhatsApp: recibe un texto y devuelve respuestas.
// Así se puede probar en la consola (npm run simular) sin celular.
// =========================================================================

export interface Dependencias {
  leerCatalogo: () => Promise<CategoriaCatalogo[]>;
  agregarAlCatalogo: (nombre: string, precio: number, etiqueta: string) => Promise<SubcategoriaCatalogo>;
  existeServicio: (fecha: string, telefono: string) => Promise<boolean>;
  guardarServicio: (s: ServicioNuevo) => Promise<string>;
}

interface Libre { texto: string; frase: string; cantidad: number }
interface Resuelto { nombre: string; cantidad: number; precioUnidad: number }

interface Caso {
  b: BorradorAgenda;
  items: Resuelto[];
  /** Partes del servicio que el catálogo no reconoce y aún hay que preguntar */
  pendientes: Libre[];
  /** Partes que el usuario no quiso crear: van en el texto pero sin precio */
  sinPrecio: string[];
  nuevo?: { libre: Libre; nombre?: string };
}

type Estado =
  | { paso: 'distrito'; caso: Caso }
  | { paso: 'crear'; caso: Caso }
  | { paso: 'nombre'; caso: Caso }
  | { paso: 'precio'; caso: Caso }
  | { paso: 'confirmar'; caso: Caso; resumen: ServicioNuevo; duplicado: boolean };

const estados = new Map<string, Estado>();

const sinTildes = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const esSi = (t: string) => /^(si|s|sii+|ok|dale|claro|yes|y|confirmo|confirmar|listo)\b/.test(sinTildes(t));
const esNo = (t: string) => /^(no|n|nop|nel|cancelar|cancela)\b/.test(sinTildes(t));
const soles = (n: number) => `S/ ${n.toLocaleString('es-PE', { maximumFractionDigits: 2 })}`;
const mayuscula = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

/** "2 banquetas" → 2 y "banquetas"; "banqueta x3" → 3 y "banqueta". */
const separarCantidad = (texto: string): { cantidad: number; frase: string } => {
  const t = texto.trim();
  const ini = t.match(/^(\d+)\s+(?!plazas|cuerpos|metros|asientos|piezas)(\D.*)$/i);
  if (ini) return { cantidad: Number(ini[1]), frase: ini[2].trim() };
  const fin = t.match(/^(.*?)\s*(?:\bx\s*(\d+)|\((\d+)\))$/i);
  if (fin && fin[1]) return { cantidad: Number(fin[2] || fin[3]), frase: fin[1].trim() };
  return { cantidad: 1, frase: t };
};

const fechaBonita = (f: string) =>
  mayuscula(new Date(`${f}T12:00:00`).toLocaleDateString('es-PE', { weekday: 'long', day: 'numeric', month: 'long' }));

export const AYUDA = `Hola 👋 Soy el bot de agenda de SUMAQ.
Envíame la plantilla rellenada y la agendo en el sistema:

${PLANTILLA_AGENDA}

Si un servicio no está en el catálogo te pregunto si lo creo, con qué nombre y a qué precio.
Escribe *cancelar* en cualquier momento para empezar de nuevo.`;

// ---------------------------------------------------------------------------
// Paso final: armar el servicio y pedir confirmación
// ---------------------------------------------------------------------------
const armar = async (caso: Caso, d: Dependencias): Promise<{ resumen: ServicioNuevo; duplicado: boolean; texto: string }> => {
  const { b } = caso;
  // Turno y hora: igual que el formulario de la app
  const franjas = HORAS_POR_TURNO['1er turno'];
  let horario = '1er turno';
  let hora = franjas[0];
  if (b.hora) {
    const r = leerHora(b.hora, franjas);
    hora = r.hora;
    if (r.minutos !== null) {
      for (const t of TURNOS) {
        const ini = leerHora(HORAS_POR_TURNO[t][0], franjas).minutos;
        if (ini !== null && ini <= r.minutos) horario = t;
      }
    }
  }

  const suma = caso.items.reduce((a, i) => a + i.precioUnidad * i.cantidad, 0);
  const total = b.precio && b.precio > 0 ? b.precio : suma;
  const avisos: string[] = [];
  if (b.precio && suma > 0 && Math.round(suma) !== Math.round(b.precio)) avisos.push(`El catálogo suma ${soles(suma)}; se usa el precio de la plantilla.`);
  if (!b.precio && caso.sinPrecio.length) avisos.push(`Sin precio: ${caso.sinPrecio.join(', ')}. Corrígelo en la app.`);
  if (!total) avisos.push('No hay precio: queda en S/ 0, corrígelo en la app.');
  if (!b.telefono) avisos.push('No trae teléfono.');

  const duplicado = await d.existeServicio(b.fecha!, b.telefono);
  if (duplicado) avisos.push('⚠️ Ese cliente YA tiene un servicio ese día. ¿Seguro que lo agendo otra vez?');

  const notas = [b.observaciones, b.linkMaps && b.referencia ? `Ref: ${b.referencia}` : '', 'Agendado por el bot de WhatsApp'].filter(Boolean).join(' · ');
  const comentarios = ['[VAN:Sin movilidad]', b.telefonoSecundario ? `[TEL2:${b.telefonoSecundario}]` : '', notas].filter(Boolean).join(' ');
  const resumen: ServicioNuevo = {
    cliente_nombre: b.nombre,
    telefono: b.telefono,
    telefono_secundario: b.telefonoSecundario,
    distrito: b.distrito,
    direccion: b.direccion,
    referencia: b.linkMaps || b.referencia || '',
    fecha: b.fecha!,
    horario,
    hora_estimada: hora,
    servicio_detalle: b.servicio!.trim(),
    precio_final: total,
    metodo_pago: b.metodoPago || 'Yape',
    comentarios
  };
  const texto = [
    '📋 Voy a agendar:',
    `📆 ${fechaBonita(resumen.fecha)} · ${horario} · ${hora}`,
    `👤 ${resumen.cliente_nombre}${resumen.telefono ? ` · 📞 ${resumen.telefono}` : ''}`,
    `📍 ${resumen.direccion} (${resumen.distrito})`,
    b.linkMaps ? `🗺️ ${b.linkMaps}` : '',
    `🧽 ${resumen.servicio_detalle}`,
    `💰 ${soles(total)} · ${resumen.metodo_pago}`,
    ...avisos.map(a => `• ${a}`),
    '',
    '¿Lo agendo? Responde *sí* o *no*.'
  ].filter(l => l !== '' || true).join('\n');
  return { resumen, duplicado, texto };
};

/** Pasa al siguiente servicio sin reconocer, o al resumen final si ya no quedan. */
const siguiente = async (chat: string, caso: Caso, d: Dependencias): Promise<string[]> => {
  const libre = caso.pendientes[0];
  if (libre) {
    caso.nuevo = { libre };
    estados.set(chat, { paso: 'crear', caso });
    return [`No encuentro *«${libre.texto}»* en los servicios del sistema.\n¿Lo creo como servicio nuevo? Responde *sí* o *no*.`];
  }
  const { resumen, duplicado, texto } = await armar(caso, d);
  estados.set(chat, { paso: 'confirmar', caso, resumen, duplicado });
  return [texto];
};

// ---------------------------------------------------------------------------
// Entrada: cada mensaje de un chat
// ---------------------------------------------------------------------------
export const procesar = async (chat: string, mensaje: string, d: Dependencias): Promise<string[]> => {
  const texto = mensaje.trim();
  if (!texto) return [];

  if (/^(cancelar|cancela|reiniciar|salir)$/i.test(sinTildes(texto))) {
    estados.delete(chat);
    return ['Listo, lo cancelé. Cuando quieras, envíame otra plantilla.'];
  }
  if (/^(ayuda|plantilla|hola|menu|menú)$/i.test(sinTildes(texto))) {
    estados.delete(chat);
    return [AYUDA];
  }

  const est = estados.get(chat);

  if (est?.paso === 'distrito') {
    const dist = detectarDistrito(texto);
    if (!dist) return ['No reconocí ese distrito. Escríbelo como "Surco", "San Miguel", "SMP"…'];
    est.caso.b.distrito = dist;
    return siguiente(chat, est.caso, d);
  }

  if (est?.paso === 'crear') {
    if (esNo(texto)) {
      const libre = est.caso.pendientes.shift()!;
      est.caso.sinPrecio.push(libre.texto);
      return ['Ok, lo dejo en el texto del servicio sin precio.', ...(await siguiente(chat, est.caso, d))];
    }
    if (!esSi(texto)) return ['Responde *sí* para crearlo como servicio nuevo o *no* para dejarlo sin precio.'];
    const libre = est.caso.pendientes[0];
    estados.set(chat, { paso: 'nombre', caso: est.caso });
    return [`¿Con qué nombre lo guardo en el catálogo?\nResponde el nombre, o *igual* para guardarlo como «${mayuscula(libre.frase)}».`];
  }

  if (est?.paso === 'nombre') {
    const libre = est.caso.pendientes[0];
    const nombre = /^(igual|mismo|asi|así)$/i.test(sinTildes(texto)) ? mayuscula(libre.frase) : texto.slice(0, 80);
    est.caso.nuevo = { libre, nombre };
    estados.set(chat, { paso: 'precio', caso: est.caso });
    return [`¿Cuánto cuesta *${nombre}*${libre.cantidad > 1 ? ' (precio de cada uno)' : ''}? Escribe solo el número, por ejemplo 40.`];
  }

  if (est?.paso === 'precio') {
    const m = texto.replace(/,/g, '.').match(/(\d+(?:\.\d+)?)/);
    if (!m) return ['Escribe el precio como número, por ejemplo 40.'];
    const precio = Number(m[1]);
    const { libre, nombre } = est.caso.nuevo!;
    const sub = await d.agregarAlCatalogo(nombre!, precio, libre.frase);
    est.caso.items.push({ nombre: sub.nombre, cantidad: libre.cantidad, precioUnidad: precio });
    est.caso.pendientes.shift();
    est.caso.nuevo = undefined;
    return [`✅ Creé *${sub.nombre}* (${soles(precio)}) en el catálogo.`, ...(await siguiente(chat, est.caso, d))];
  }

  if (est?.paso === 'confirmar') {
    if (esNo(texto)) {
      estados.delete(chat);
      return ['Ok, no lo agendé. Envíame la plantilla corregida cuando quieras.'];
    }
    if (!esSi(texto)) return ['Responde *sí* para agendarlo o *no* para descartarlo.'];
    const id = await d.guardarServicio(est.resumen);
    estados.delete(chat);
    return [`✅ Agendado: ${est.resumen.cliente_nombre} · ${fechaBonita(est.resumen.fecha)} · ${est.resumen.hora_estimada}.\nYa aparece en la Agenda (código ${id.slice(0, 8)}).`];
  }

  // --- Mensaje nuevo: ¿es una plantilla? ---
  const b = interpretarAgendaRapida(texto);
  if (!esAgendaArmada(b)) return [AYUDA];
  const falta = [
    !b.fecha && 'Fecha',
    !b.nombre.trim() && 'Nombre',
    !b.direccion.trim() && 'Dirección',
    !b.servicio && 'Servicio'
  ].filter(Boolean);
  if (falta.length) return [`Me falta: *${falta.join(', ')}*.\nEnvíame la plantilla completa:\n\n${PLANTILLA_AGENDA}`];

  const catalogo = await d.leerCatalogo();
  const r = emparejarServicios(b.servicio!, catalogo);
  const caso: Caso = {
    b,
    items: r.items.map((i: ItemLeido) => ({ nombre: i.sub.nombre, cantidad: i.cantidad, precioUnidad: Number(i.sub.precio_sugerido) || 0 })),
    pendientes: r.sinEncontrar.map(t => {
      const { cantidad, frase } = separarCantidad(t);
      return { texto: t, frase, cantidad };
    }),
    sinPrecio: []
  };
  if (!b.distrito) {
    estados.set(chat, { paso: 'distrito', caso });
    return ['¿En qué distrito es el servicio? (ej. Surco, Los Olivos, SMP)'];
  }
  return siguiente(chat, caso, d);
};
