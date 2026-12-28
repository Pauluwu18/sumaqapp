import { escucharCanal } from './realtimeHub';
import { getMainSupabase } from './client';

// =========================================================================
// REPORTES DE CAJA - ENTRADAS Y SALIDAS DE DINERO
// Local-first: se guarda al instante en el teléfono y se sincroniza con
// Supabase (tabla movimientos_caja + bucket caja-fotos) cuando hay conexión.
// =========================================================================

export type TipoMovimiento = 'ENTRADA' | 'SALIDA';

export interface MovimientoCaja {
  id: string;
  fecha: string; // YYYY-MM-DD (hora local de Perú)
  hora: string; // HH:mm
  tipo: TipoMovimiento;
  monto: number;
  operario: string;
  concepto: string;
  metodo_pago: string;
  foto_url: string; // URL pública en Supabase Storage (vacía si no hay foto o aún no se subió)
  tiene_foto: boolean;
  registrado_por: string;
  created_at: string;
  sincronizado?: boolean; // solo local: false mientras no llegue a Supabase
}

export { CATEGORIAS_EXCEL, leerMetaConcepto, limpiarConcepto, armarConcepto, PRECIO_ESPUMA, COMISION_ESPUMA, armarConceptoEspuma, cantidadEspuma, datosEspuma } from './cajaCategorias';
export type { CategoriaExcel } from './cajaCategorias';
import { limpiarConcepto } from './cajaCategorias';
import { anularDescuentoAuto } from '../../utils/descuentosAnulados';

const TABLA = 'movimientos_caja';
const BUCKET = 'caja-fotos';
const LS_KEY = 'sumaq_caja_local';
const LS_BORRADOS = 'sumaq_caja_borrados';

// ---------------- Fechas locales (no UTC) ----------------
export const fechaLocalHoy = (d = new Date()): string => {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

export const horaLocalAhora = (d = new Date()): string =>
  `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

// ---------------- Fotos en IndexedDB ----------------
const IDB_NAME = 'sumaq_caja';
const IDB_STORE = 'fotos';

const abrirIDB = (): Promise<IDBDatabase> =>
  new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(IDB_STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

const idb = async <T>(modo: IDBTransactionMode, op: (s: IDBObjectStore) => IDBRequest): Promise<T> => {
  const db = await abrirIDB();
  return new Promise<T>((resolve, reject) => {
    const req = op(db.transaction(IDB_STORE, modo).objectStore(IDB_STORE));
    req.onsuccess = () => resolve(req.result as T);
    req.onerror = () => reject(req.error);
  });
};

export const getFotoLocal = async (id: string): Promise<Blob | null> => {
  try {
    return (await idb<Blob | undefined>('readonly', s => s.get(id))) || null;
  } catch {
    return null;
  }
};

const setFotoLocal = (id: string, blob: Blob) => idb('readwrite', s => s.put(blob, id)).catch(() => {});
const delFotoLocal = (id: string) => idb('readwrite', s => s.delete(id)).catch(() => {});

// ---------------- Caché local de movimientos ----------------
const leerLocal = (): MovimientoCaja[] => {
  try {
    const raw = localStorage.getItem(LS_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
};

const escribirLocal = (list: MovimientoCaja[]) => {
  try {
    localStorage.setItem(LS_KEY, JSON.stringify(list));
  } catch {}
};

const leerBorrados = (): string[] => {
  try {
    return JSON.parse(localStorage.getItem(LS_BORRADOS) || '[]');
  } catch {
    return [];
  }
};

const escribirBorrados = (ids: string[]) => {
  try {
    localStorage.setItem(LS_BORRADOS, JSON.stringify(ids));
  } catch {}
};

const ordenar = (list: MovimientoCaja[]) =>
  [...list].sort((a, b) => (a.fecha + a.hora + a.created_at).localeCompare(b.fecha + b.hora + b.created_at));

export const getMovimientosCacheados = (desde: string, hasta = desde): MovimientoCaja[] =>
  ordenar(leerLocal().filter(m => m.fecha >= desde && m.fecha <= hasta));

// ---------------- Sincronización con Supabase ----------------
const subirFoto = async (mov: MovimientoCaja, blob: Blob): Promise<string> => {
  const supa = getMainSupabase();
  if (!supa) return '';
  const path = `${mov.fecha}/${mov.id}.jpg`;
  const { error } = await supa.storage.from(BUCKET).upload(path, blob, {
    contentType: 'image/jpeg',
    upsert: true
  });
  if (error) throw error;
  return supa.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
};

const aFila = (m: MovimientoCaja) => {
  const { sincronizado, ...fila } = m;
  return fila;
};

const enviarMovimiento = async (mov: MovimientoCaja): Promise<MovimientoCaja> => {
  const supa = getMainSupabase();
  if (!supa) throw new Error('Supabase no configurado');

  let actualizado = mov;
  if (mov.tiene_foto && !mov.foto_url) {
    const blob = await getFotoLocal(mov.id);
    if (blob) actualizado = { ...mov, foto_url: await subirFoto(mov, blob) };
  }

  const { error } = await supa.from(TABLA).upsert(aFila(actualizado));
  if (error) throw error;
  return { ...actualizado, sincronizado: true };
};

const reemplazarLocal = (mov: MovimientoCaja) => {
  const list = leerLocal();
  const idx = list.findIndex(m => m.id === mov.id);
  if (idx >= 0) list[idx] = mov;
  else list.push(mov);
  escribirLocal(list);
};

let sincronizando: Promise<void> | null = null;

// Reintenta subir lo que quedó pendiente (sin conexión, proyecto caído, etc.)
export const sincronizarPendientes = (): Promise<void> => {
  if (sincronizando) return sincronizando;
  sincronizando = (async () => {
    const supa = getMainSupabase();
    if (!supa) return;

    const borrados = leerBorrados();
    if (borrados.length) {
      const { error } = await supa.from(TABLA).delete().in('id', borrados);
      if (!error) escribirBorrados([]);
    }

    for (const mov of leerLocal().filter(m => m.sincronizado === false)) {
      try {
        reemplazarLocal(await enviarMovimiento(mov));
      } catch {
        break; // sin conexión: se reintenta en la próxima carga
      }
    }
  })()
    .catch(() => {})
    .finally(() => {
      sincronizando = null;
    });
  return sincronizando;
};

export const fetchMovimientos = async (desde: string, hasta = desde): Promise<MovimientoCaja[]> => {
  await sincronizarPendientes();
  const supa = getMainSupabase();
  if (supa) {
    try {
      const { data, error } = await supa
        .from(TABLA)
        .select('*')
        .gte('fecha', desde)
        .lte('fecha', hasta)
        .order('fecha', { ascending: true })
        .order('hora', { ascending: true });

      if (!error && data) {
        const remotos: MovimientoCaja[] = data.map((d: any) => ({
          ...d,
          monto: Number(d.monto) || 0,
          sincronizado: true
        }));
        // Mantener en caché lo remoto + lo local aún no subido
        const idsRemotos = new Set(remotos.map(m => m.id));
        const borrados = new Set(leerBorrados());
        const local = leerLocal();
        const fueraDeRango = local.filter(m => m.fecha < desde || m.fecha > hasta);
        const pendientes = local.filter(
          m => m.fecha >= desde && m.fecha <= hasta && m.sincronizado === false && !idsRemotos.has(m.id)
        );
        escribirLocal([...fueraDeRango, ...remotos.filter(m => !borrados.has(m.id)), ...pendientes]);
        return getMovimientosCacheados(desde, hasta);
      }
    } catch (e) {
      console.warn('No se pudo leer caja de Supabase, usando caché local:', e);
    }
  }
  return getMovimientosCacheados(desde, hasta);
};

export const nuevoIdMovimiento = (): string =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `c_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

export const guardarMovimiento = async (mov: MovimientoCaja, foto?: Blob | null): Promise<MovimientoCaja> => {
  if (foto) await setFotoLocal(mov.id, foto);
  const local: MovimientoCaja = { ...mov, tiene_foto: Boolean(foto) || mov.tiene_foto, sincronizado: false };
  reemplazarLocal(local);
  avisarCambioCaja();

  try {
    const enviado = await enviarMovimiento(local);
    reemplazarLocal(enviado);
    return enviado;
  } catch (e) {
    console.warn('Movimiento guardado solo en el teléfono, se sincronizará luego:', e);
    return local;
  }
};

export const eliminarMovimiento = async (mov: MovimientoCaja): Promise<void> => {
  anularDescuentoAuto(mov.id); // un descuento automático borrado no se vuelve a crear
  escribirLocal(leerLocal().filter(m => m.id !== mov.id));
  delFotoLocal(mov.id);
  avisarCambioCaja();

  if (mov.sincronizado === false) return; // nunca llegó a Supabase

  const supa = getMainSupabase();
  try {
    if (!supa) throw new Error('sin supabase');
    const { error } = await supa.from(TABLA).delete().eq('id', mov.id);
    if (error) throw error;
    if (mov.foto_url) await supa.storage.from(BUCKET).remove([`${mov.fecha}/${mov.id}.jpg`]);
  } catch {
    escribirBorrados([...leerBorrados(), mov.id]);
  }
};

// URL para mostrar la foto: la de Supabase, o la copia local si aún no se subió
export const urlFotoMovimiento = async (mov: MovimientoCaja): Promise<string> => {
  if (mov.foto_url) return mov.foto_url;
  if (!mov.tiene_foto) return '';
  const blob = await getFotoLocal(mov.id);
  return blob ? URL.createObjectURL(blob) : '';
};

// ---------------- Totales y texto para WhatsApp ----------------
export const calcularTotales = (list: MovimientoCaja[]) => {
  let entradas = 0;
  let salidas = 0;
  let nEntradas = 0;
  let nSalidas = 0;
  for (const m of list) {
    if (m.tipo === 'ENTRADA') {
      entradas += m.monto;
      nEntradas++;
    } else {
      salidas += m.monto;
      nSalidas++;
    }
  }
  return { entradas, salidas, saldo: entradas - salidas, nEntradas, nSalidas };
};

const montoCorto = (n: number) => (n % 1 === 0 ? String(n) : n.toFixed(2));

export const formatearMovimiento = (m: MovimientoCaja): string => {
  const linea1 = `${m.tipo} S/${montoCorto(m.monto)}${m.operario ? ' ' + m.operario : ''}`;
  const detalle = [limpiarConcepto(m.concepto), m.metodo_pago && m.metodo_pago !== 'Efectivo' ? `(${m.metodo_pago})` : '']
    .filter(Boolean)
    .join(' ');
  return detalle ? `${linea1}\n*${detalle}*` : linea1;
};

export const generarReporteCajaTexto = (fechaTitulo: string, list: MovimientoCaja[]): string => {
  const header = `*REPORTE DE CAJA - ${fechaTitulo}*\n*SUMAQ*`;
  if (!list.length) return `${header}\n\nNo hay movimientos registrados.`;
  const t = calcularTotales(list);
  return [
    header,
    list.map(formatearMovimiento).join('\n\n'),
    `----------------------------------------\n*TOTAL ENTRADAS:* S/ ${t.entradas.toFixed(2)}\n*TOTAL SALIDAS:*  S/ ${t.salidas.toFixed(2)}\n*SALDO EN CAJA:*  S/ ${t.saldo.toFixed(2)}`
  ].join('\n\n');
};

// ---------------- Procesado de foto ----------------
const cargarImagen = (file: Blob): Promise<HTMLImageElement> =>
  new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('No se pudo leer la imagen'));
    };
    img.src = url;
  });

// Reduce la foto (máx. 1280 px, JPEG) y opcionalmente le estampa el movimiento
export const procesarFoto = async (
  file: Blob,
  sello?: { linea1: string; linea2?: string; sub?: string; esEntrada: boolean }
): Promise<Blob> => {
  const img = await cargarImagen(file);
  const max = 1280;
  let w = img.naturalWidth;
  let h = img.naturalHeight;
  if (Math.max(w, h) > max) {
    const k = max / Math.max(w, h);
    w = Math.round(w * k);
    h = Math.round(h * k);
  }
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return file;
  ctx.drawImage(img, 0, 0, w, h);

  if (sello) {
    const banda = Math.max(90, Math.round(h * 0.22));
    const grad = ctx.createLinearGradient(0, h - banda - 20, 0, h);
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(0.3, 'rgba(0,0,0,0.7)');
    grad.addColorStop(1, 'rgba(0,0,0,0.9)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, h - banda - 20, w, banda + 20);

    const fs = Math.max(16, Math.round(w * 0.04));
    const x = Math.round(w * 0.04);
    const pie = Math.round(h * 0.04);
    ctx.font = `bold ${fs}px sans-serif`;
    ctx.fillStyle = sello.esEntrada ? '#4ade80' : '#f87171';
    ctx.fillText(sello.linea1, x, h - pie - Math.round(fs * 1.7));
    if (sello.linea2) {
      ctx.font = `600 ${Math.round(fs * 0.85)}px sans-serif`;
      ctx.fillStyle = '#ffffff';
      ctx.fillText(sello.linea2, x, h - pie - Math.round(fs * 0.6));
    }
    if (sello.sub) {
      ctx.font = `500 ${Math.round(fs * 0.65)}px sans-serif`;
      ctx.fillStyle = '#cbd5e1';
      ctx.fillText(sello.sub, x, h - pie + Math.round(fs * 0.4));
    }
  }

  return new Promise(resolve => canvas.toBlob(b => resolve(b || file), 'image/jpeg', 0.8));
};

// ---------------- Tiempo real: ver al instante lo que registran otros celulares ----------------
export const EVENTO_CAJA_LOCAL = 'sumaq_caja_cambio';
/** Avisa en este celular que Caja cambió (otras pantallas abiertas se refrescan al instante) */
export const avisarCambioCaja = () => {
  try { window.dispatchEvent(new Event(EVENTO_CAJA_LOCAL)); } catch { /* nada */ }
};

export const suscribirCaja = (onCambio: () => void): (() => void) => {
  window.addEventListener(EVENTO_CAJA_LOCAL, onCambio);
  const quitarLocal = () => window.removeEventListener(EVENTO_CAJA_LOCAL, onCambio);
  const supa = getMainSupabase();
  if (!supa) return quitarLocal;
  try {
    const quitarRemoto = escucharCanal(
      supa,
      'sumaq_caja_realtime',
      (canal, emitir) => canal.on('postgres_changes', { event: '*', schema: 'public', table: TABLA }, emitir),
      onCambio
    );
    return () => { quitarLocal(); quitarRemoto(); };
  } catch {
    return quitarLocal;
  }
};
