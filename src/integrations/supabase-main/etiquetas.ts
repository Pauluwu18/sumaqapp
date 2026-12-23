import { useEffect, useState } from 'react';
import { escucharCanal } from './realtimeHub';
import { getMainSupabase } from './client';
import { colorEtiquetaParada, colorPorDefecto, leerEtiquetaParada, nombreEtiquetaParada, type TipoParada } from '../../utils/paradas';

// =========================================================================
// ETIQUETAS DE AGENDA (estilo WhatsApp Business)
// El nombre es texto libre (normalmente con un emoji al inicio) y tiene un color.
// Local-first: se guarda al instante en el equipo y se sincroniza con Supabase
// (tablas etiquetas_agenda y servicio_etiquetas). Si las tablas aún no existen,
// todo sigue funcionando en este equipo hasta que se ejecute supabase_etiquetas.sql.
// =========================================================================

export interface Etiqueta {
  id: string;
  nombre: string;
  color: string;
  created_at?: string;
}
export type Asignaciones = Record<string, string[]>; // servicio_id -> etiqueta_id[]

export const COLORES_ETIQUETA = [
  '#25D366', '#0A84FF', '#FF7043', '#FFB62E', '#B197FC', '#E53935', '#E06BF5',
  '#9CA3AF', '#C6D152', '#FF3B7A', '#8D6E4C', '#14B8A6', '#FFABC8', '#FACC15'
];
export const EMOJIS_SUGERIDOS = ['📌', '✅', '⏳', '❗', '📞', '💰', '🚫', '⭐', '🔁', '🆕', '🛋️', '🚗'];

const T_CAT = 'etiquetas_agenda';
const T_ASIG = 'servicio_etiquetas';
const LS_CAT = 'sumaq_etiquetas';
const LS_ASIG = 'sumaq_etiquetas_asig';
const LS_SUCIO = 'sumaq_etiquetas_sucio';
const EVT = 'sumaq-etiquetas-cambio';

const leer = <T,>(k: string, vacio: T): T => {
  try {
    const raw = localStorage.getItem(k);
    return raw ? (JSON.parse(raw) as T) : vacio;
  } catch {
    return vacio;
  }
};
const escribir = (k: string, v: unknown) => {
  try {
    localStorage.setItem(k, JSON.stringify(v));
  } catch {
    /* sin espacio */
  }
};
const avisar = () => window.dispatchEvent(new Event(EVT));

export const leerEtiquetasLocal = () => ({
  // Los grupos de taxi se ven cada uno con su color (las etiquetas viejas tenían todas el mismo)
  catalogo: leer<Etiqueta[]>(LS_CAT, []).map(e => ({ ...e, color: colorEtiquetaParada(e.nombre, e.color) })),
  asignaciones: leer<Asignaciones>(LS_ASIG, {})
});

const marcarSucio = () => localStorage.setItem(LS_SUCIO, '1');

// ---------------- Sincronización ----------------
let enCurso: Promise<void> | null = null;

export const refrescarEtiquetas = (): Promise<void> => {
  if (enCurso) return enCurso;
  enCurso = (async () => {
    const supa = getMainSupabase();
    if (!supa) return;
    try {
      // Cambios hechos sin conexión (o antes de crear las tablas): se suben primero
      if (localStorage.getItem(LS_SUCIO)) {
        const { catalogo, asignaciones } = leerEtiquetasLocal();
        if (catalogo.length) {
          const r = await supa.from(T_CAT).upsert(catalogo.map(({ id, nombre, color }) => ({ id, nombre, color })), { onConflict: 'id' });
          if (r.error) throw r.error;
        }
        const filas = Object.entries(asignaciones).flatMap(([servicio_id, ids]) => ids.map(etiqueta_id => ({ servicio_id, etiqueta_id })));
        if (filas.length) {
          const r = await supa.from(T_ASIG).upsert(filas, { onConflict: 'servicio_id,etiqueta_id', ignoreDuplicates: true });
          if (r.error) throw r.error;
        }
        localStorage.removeItem(LS_SUCIO);
      }
      const [c, a] = await Promise.all([
        supa.from(T_CAT).select('*').order('created_at', { ascending: true }),
        supa.from(T_ASIG).select('servicio_id,etiqueta_id')
      ]);
      if (c.error) throw c.error;
      if (a.error) throw a.error;
      const asignaciones: Asignaciones = {};
      for (const f of (a.data || []) as { servicio_id: string; etiqueta_id: string }[]) {
        (asignaciones[f.servicio_id] ||= []).push(f.etiqueta_id);
      }
      escribir(LS_CAT, c.data || []);
      escribir(LS_ASIG, asignaciones);
      avisar();
    } catch {
      /* sin conexión o sin tablas: se sigue con lo local */
    }
  })().finally(() => {
    enCurso = null;
  });
  return enCurso;
};

const nuevoId = () => (crypto.randomUUID ? crypto.randomUUID() : `etq-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);

// ---------------- Acciones ----------------
export const crearEtiqueta = async (nombre: string, color: string): Promise<Etiqueta> => {
  const limpio = nombre.trim().replace(/\s+/g, ' ');
  if (!limpio) throw new Error('Escribe el nombre de la etiqueta');
  const { catalogo } = leerEtiquetasLocal();
  if (catalogo.some(e => e.nombre.toLowerCase() === limpio.toLowerCase())) throw new Error('Ya existe una etiqueta con ese nombre');
  const et: Etiqueta = { id: nuevoId(), nombre: limpio, color, created_at: new Date().toISOString() };
  escribir(LS_CAT, [...catalogo, et]);
  avisar();
  const supa = getMainSupabase();
  if (supa) {
    const { error } = await supa.from(T_CAT).insert({ id: et.id, nombre: et.nombre, color: et.color });
    if (error) marcarSucio();
  } else marcarSucio();
  return et;
};

export const eliminarEtiqueta = async (id: string): Promise<void> => {
  const { catalogo, asignaciones } = leerEtiquetasLocal();
  escribir(LS_CAT, catalogo.filter(e => e.id !== id));
  const sin: Asignaciones = {};
  for (const [s, ids] of Object.entries(asignaciones)) {
    const resto = ids.filter(x => x !== id);
    if (resto.length) sin[s] = resto;
  }
  escribir(LS_ASIG, sin);
  avisar();
  const supa = getMainSupabase();
  if (supa) {
    const { error } = await supa.from(T_CAT).delete().eq('id', id);
    if (error) marcarSucio();
  }
};

export const alternarEtiquetaServicio = async (servicioId: string, etiquetaId: string): Promise<void> => {
  const { asignaciones } = leerEtiquetasLocal();
  const actuales = asignaciones[servicioId] || [];
  const tiene = actuales.includes(etiquetaId);
  const nuevas = tiene ? actuales.filter(x => x !== etiquetaId) : [...actuales, etiquetaId];
  const sig = { ...asignaciones };
  if (nuevas.length) sig[servicioId] = nuevas;
  else delete sig[servicioId];
  escribir(LS_ASIG, sig);
  avisar();
  const supa = getMainSupabase();
  if (!supa) return marcarSucio();
  const { error } = tiene
    ? await supa.from(T_ASIG).delete().eq('servicio_id', servicioId).eq('etiqueta_id', etiquetaId)
    : await supa.from(T_ASIG).upsert({ servicio_id: servicioId, etiqueta_id: etiquetaId }, { onConflict: 'servicio_id,etiqueta_id', ignoreDuplicates: true });
  if (error) marcarSucio();
};

/** Devuelve la etiqueta con ese nombre; si no existe, la crea */
const asegurarEtiqueta = async (nombre: string, color: string): Promise<Etiqueta> => {
  const existente = leerEtiquetasLocal().catalogo.find(e => e.nombre.toLowerCase() === nombre.toLowerCase());
  return existente || crearEtiqueta(nombre, color);
};

/**
 * Pone la parada de IDA o VUELTA de un servicio (un solo grupo por tipo).
 * grupo: 'TAXI 1', 'TAXI 2'… o 'SOLO' (solo vuelta). null = quitar la parada de ese tipo.
 */
export const ponerParadaServicio = async (servicioId: string, tipo: TipoParada, grupo: string | null): Promise<void> => {
  const { catalogo, asignaciones } = leerEtiquetasLocal();
  const porId = new Map(catalogo.map(e => [e.id, e]));
  const deseada = grupo ? nombreEtiquetaParada(tipo, grupo).toLowerCase() : '';
  // Quitar las otras etiquetas del mismo tipo
  for (const id of asignaciones[servicioId] || []) {
    const et = porId.get(id);
    const p = et ? leerEtiquetaParada(et.nombre) : null;
    if (p?.tipo === tipo && et!.nombre.toLowerCase() !== deseada) await alternarEtiquetaServicio(servicioId, id);
  }
  if (!grupo) return;
  const et = await asegurarEtiqueta(nombreEtiquetaParada(tipo, grupo), colorPorDefecto(grupo));
  if (!(leerEtiquetasLocal().asignaciones[servicioId] || []).includes(et.id)) await alternarEtiquetaServicio(servicioId, et.id);
};

/** Cambia el color de una etiqueta (por ejemplo, el de un grupo de taxi) */
export const cambiarColorEtiqueta = async (id: string, color: string): Promise<void> => {
  const { catalogo } = leerEtiquetasLocal();
  escribir(LS_CAT, catalogo.map(e => (e.id === id ? { ...e, color } : e)));
  avisar();
  const supa = getMainSupabase();
  if (!supa) return marcarSucio();
  const { error } = await supa.from(T_CAT).update({ color }).eq('id', id);
  if (error) marcarSucio();
};

/** Color con que se ve una etiqueta (los grupos de taxi tienen cada uno el suyo) */
export const colorDeEtiqueta = (e: Pick<Etiqueta, 'nombre' | 'color'>): string => colorEtiquetaParada(e.nombre, e.color);

// ---------------- Hook ----------------
export const useEtiquetas = () => {
  const [estado, setEstado] = useState(leerEtiquetasLocal);

  useEffect(() => {
    const actualizar = () => setEstado(leerEtiquetasLocal());
    window.addEventListener(EVT, actualizar);
    window.addEventListener('storage', actualizar);
    refrescarEtiquetas();

    let temporizador: number | undefined;
    const alCambiarRemoto = () => {
      window.clearTimeout(temporizador);
      temporizador = window.setTimeout(() => refrescarEtiquetas(), 300);
    };
    const supa = getMainSupabase();
    let quitarCanal: (() => void) | null = null;
    try {
      quitarCanal = supa
        ? escucharCanal(
            supa,
            'sumaq_etiquetas_realtime',
            (canal, emitir) => canal
              .on('postgres_changes', { event: '*', schema: 'public', table: T_CAT }, emitir)
              .on('postgres_changes', { event: '*', schema: 'public', table: T_ASIG }, emitir),
            alCambiarRemoto
          )
        : null;
    } catch {
      quitarCanal = null;
    }
    return () => {
      window.removeEventListener(EVT, actualizar);
      window.removeEventListener('storage', actualizar);
      window.clearTimeout(temporizador);
      try {
        quitarCanal?.();
      } catch {
        /* nada */
      }
    };
  }, []);

  const porId = new Map(estado.catalogo.map(e => [e.id, e]));
  const etiquetasDe = (servicioId: string): Etiqueta[] =>
    (estado.asignaciones[servicioId] || []).map(id => porId.get(id)).filter((e): e is Etiqueta => Boolean(e));

  const nombresDe = (servicioId: string): string[] => etiquetasDe(servicioId).map(e => e.nombre);

  return { catalogo: estado.catalogo, asignaciones: estado.asignaciones, etiquetasDe, nombresDe };
};
