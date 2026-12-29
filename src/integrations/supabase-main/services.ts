import { 
  ServicioAgenda, Cliente, Empresa, CanalOrigen, 
  CategoriaCatalogo, Vehiculo, TurnoHorario, EstadoServicio, Operario 
} from '../../types';
import { escucharCanal } from './realtimeHub';
import { getMainSupabase, isMainSupabaseConfigured } from './client';
import { fetchOperarios, getOperariosCacheados } from '../supabase-operators/operators';
import { normalizarTurno } from '../../utils/businessRules';
import { PAGO_POR_PUNTO_DEFAULT } from '../../utils/puntos';
import { publicarConfig } from './config';

// =========================================================================
// DATOS DE CATÁLOGO Y CONFIGURACIÓN REAL DE SUMAQ
// =========================================================================
export const EMPRESAS_DEFAULT: Empresa[] = [
  { id: 'emp-1', nombre: 'SUMAQ', color: '#00CED1', activo: true },
  { id: 'emp-2', nombre: 'SUMAQ Limpieza', color: '#60A5FA', activo: true },
  { id: 'emp-3', nombre: 'SUMAQ Flota', color: '#FB923C', activo: true },
  { id: 'emp-4', nombre: 'CLEANIX', color: '#A855F7', activo: true },
  { id: 'emp-5', nombre: 'SUMAQ Express', color: '#22C55E', activo: true }
];

export const CANALES_DEFAULT: CanalOrigen[] = [
  { id: 'can-1', nombre: 'WhatsApp', activo: true },
  { id: 'can-2', nombre: 'Instagram', activo: true },
  { id: 'can-3', nombre: 'Facebook', activo: true },
  { id: 'can-4', nombre: 'Llamada Directa', activo: true },
  { id: 'can-5', nombre: 'Recomendación / Referido', activo: true }
];

export const TAXIS_DEFAULT = ['TAXI 1', 'TAXI 2', 'TAXI 3', 'TAXI 4', 'TAXI 5'];

export const DEFAULT_VANS: Vehiculo[] = [
  { id: 'van-manuel', nombre: 'VAN Manuel', placa: '', estado: 'ACTIVO' }
];

export const VANS_DEFAULT: Vehiculo[] = DEFAULT_VANS;

export const CATALOGO_DEFAULT: CategoriaCatalogo[] = [
  {
    id: 'cat-muebles',
    nombre: 'Muebles y Tapices',
    icono: 'Sofa',
    subcategorias: [
      { id: 'sub-mueble-321', categoria_id: 'cat-muebles', nombre: 'Mueble 3-2-1', tipo_medida: 'unidad', precio_sugerido: 140.0 },
      { id: 'sub-mueble-l-peq', categoria_id: 'cat-muebles', nombre: 'Mueble en L Pequeño', tipo_medida: 'unidad', precio_sugerido: 130.0 },
      { id: 'sub-mueble-l-gde', categoria_id: 'cat-muebles', nombre: 'Mueble en L Grande', tipo_medida: 'unidad', precio_sugerido: 180.0 },
      { id: 'sub-mueble-3c', categoria_id: 'cat-muebles', nombre: 'Mueble 3 Cuerpos', tipo_medida: 'unidad', precio_sugerido: 100.0 },
      { id: 'sub-mueble-2c', categoria_id: 'cat-muebles', nombre: 'Mueble 2 Cuerpos', tipo_medida: 'unidad', precio_sugerido: 80.0 },
      { id: 'sub-sillon-1c', categoria_id: 'cat-muebles', nombre: 'Sillón / Sofá 1 Cuerpo', tipo_medida: 'unidad', precio_sugerido: 50.0 },
      { id: 'sub-butaca', categoria_id: 'cat-muebles', nombre: 'Butaca', tipo_medida: 'unidad', precio_sugerido: 40.0 },
      { id: 'sub-banqueta', categoria_id: 'cat-muebles', nombre: 'Banqueta', tipo_medida: 'unidad', precio_sugerido: 40.0 },
      { id: 'sub-puff', categoria_id: 'cat-muebles', nombre: 'Puff', tipo_medida: 'unidad', precio_sugerido: 25.0 },
      { id: 'sub-sillas-6', categoria_id: 'cat-muebles', nombre: '6 Sillas de Comedor', tipo_medida: 'unidad', precio_sugerido: 90.0 },
      { id: 'sub-sillas-x1', categoria_id: 'cat-muebles', nombre: 'Silla de Comedor (unidad)', tipo_medida: 'unidad', precio_sugerido: 15.0 },
      { id: 'sub-silla-gamer', categoria_id: 'cat-muebles', nombre: 'Silla Gamer / Oficina', tipo_medida: 'unidad', precio_sugerido: 40.0 }
    ]
  },
  {
    id: 'cat-colchones',
    nombre: 'Colchones',
    icono: 'Bed',
    subcategorias: [
      { id: 'sub-colchon-2p', categoria_id: 'cat-colchones', nombre: 'Colchón 2 Plazas', tipo_medida: 'unidad', precio_sugerido: 90.0, etiquetas: ['2plz', '2 plz', 'matrimonial', 'colchon doble'] },
      { id: 'sub-colchon-queen', categoria_id: 'cat-colchones', nombre: 'Colchón Queen', tipo_medida: 'unidad', precio_sugerido: 110.0, etiquetas: ['queen', 'colchon 2.5 plazas'] },
      { id: 'sub-colchon-king', categoria_id: 'cat-colchones', nombre: 'Colchón King', tipo_medida: 'unidad', precio_sugerido: 130.0, etiquetas: ['king', 'colchon 3 plazas'] },
      { id: 'sub-colchon-15p', categoria_id: 'cat-colchones', nombre: 'Colchón 1.5 Plazas', tipo_medida: 'unidad', precio_sugerido: 75.0, etiquetas: ['1.5plz', '1.5 plz', 'plaza y media', '1 1/2 plaza'] },
      { id: 'sub-colchon-1p', categoria_id: 'cat-colchones', nombre: 'Colchón 1 Plaza', tipo_medida: 'unidad', precio_sugerido: 60.0, etiquetas: ['1plz', '1 plz', 'colchon individual', 'una plaza'] }
    ]
  },
  {
    id: 'cat-alfombras',
    nombre: 'Alfombras',
    icono: 'Layers',
    subcategorias: [
      { id: 'sub-alfombra-dec', categoria_id: 'cat-alfombras', nombre: 'Alfombra Decorativa', tipo_medida: 'unidad', precio_sugerido: 80.0 },
      { id: 'sub-alfombra-m2', categoria_id: 'cat-alfombras', nombre: 'Alfombra por m2', tipo_medida: 'm2', precio_sugerido: 18.0, etiquetas: ['alfombra m2', 'alfombra metros'] }
    ]
  },
  {
    id: 'cat-autos',
    nombre: 'Vehículos',
    icono: 'Car',
    subcategorias: [
      { id: 'sub-auto-tapiz', categoria_id: 'cat-autos', nombre: 'Lavado de Tapiz Auto', tipo_medida: 'unidad', precio_sugerido: 120.0 },
      { id: 'sub-suv-tapiz', categoria_id: 'cat-autos', nombre: 'Lavado de Tapiz Camioneta / SUV', tipo_medida: 'unidad', precio_sugerido: 150.0 }
    ]
  },
  {
    id: 'cat-otros',
    nombre: 'Otros / Personalizado',
    icono: 'Sparkles',
    subcategorias: [
      { id: 'sub-custom-1', categoria_id: 'cat-otros', nombre: 'Servicio Personalizado', tipo_medida: 'unidad', precio_sugerido: 100.0 }
    ]
  }
];

export { DISTRITOS_LIMA } from '../../utils/distritos';

// =========================================================================
// GESTIÓN DE CATÁLOGO PERSONALIZADO
// =========================================================================
export const getCatalogoPersonalizado = (): CategoriaCatalogo[] => {
  try {
    const raw = localStorage.getItem('sumaq_catalogo_servicios');
    if (raw) return JSON.parse(raw);
  } catch {}
  return CATALOGO_DEFAULT;
};

export const saveCatalogoPersonalizado = (catalogo: CategoriaCatalogo[]) => {
  localStorage.setItem('sumaq_catalogo_servicios', JSON.stringify(catalogo));
  publicarConfig('catalogo_servicios', catalogo);
};

/** Etiquetas limpias: minúsculas, sin espacios dobles, sin repetidas ni vacías */
export const limpiarEtiquetas = (lista: string[]): string[] => {
  const vistas = new Set<string>();
  const res: string[] = [];
  for (const e of lista) {
    const t = e.toLowerCase().replace(/\s+/g, ' ').trim();
    if (t && t.length <= 60 && !vistas.has(t)) { vistas.add(t); res.push(t); }
  }
  return res.slice(0, 30);
};

/**
 * Aprende una forma de escribir un servicio: si en Agenda rápida reconoció mal un ítem y lo corrigieron,
 * lo que venía escrito queda como etiqueta del servicio correcto (y se quita del que eligió mal).
 */
export const aprenderEtiqueta = (subcategoriaId: string, texto: string, quitarDeId?: string) => {
  const t = texto.toLowerCase().replace(/\s+/g, ' ').trim();
  if (!t || t.length > 60) return;
  const cats = getCatalogoPersonalizado();
  let cambio = false;
  for (const cat of cats) {
    for (const sub of cat.subcategorias) {
      if (sub.id === subcategoriaId && !(sub.etiquetas || []).includes(t)) {
        sub.etiquetas = limpiarEtiquetas([...(sub.etiquetas || []), t]);
        cambio = true;
      }
      if (quitarDeId && sub.id === quitarDeId && (sub.etiquetas || []).includes(t)) {
        sub.etiquetas = (sub.etiquetas || []).filter(e => e !== t);
        cambio = true;
      }
    }
  }
  if (cambio) saveCatalogoPersonalizado(cats);
};

export const addServicioToCatalog = (categoriaNombre: string, subcategoriaNombre: string, precio: number, puntos?: number, etiquetas?: string[]) => {
  const cats = getCatalogoPersonalizado();
  let cat = cats.find(c => c.nombre.toLowerCase().trim() === categoriaNombre.toLowerCase().trim());
  if (!cat) {
    cat = {
      id: `cat-${Date.now()}`,
      nombre: categoriaNombre.trim(),
      icono: 'Sparkles',
      subcategorias: []
    };
    cats.push(cat);
  }
  const id = `sub-${Date.now()}`;
  cat.subcategorias.push({
    id,
    categoria_id: cat.id,
    nombre: subcategoriaNombre.trim(),
    tipo_medida: 'unidad',
    precio_sugerido: Number(precio) || 0,
    ...(typeof puntos === 'number' ? { puntos } : {}),
    ...(etiquetas && etiquetas.length ? { etiquetas: limpiarEtiquetas(etiquetas) } : {})
  });
  saveCatalogoPersonalizado(cats);
  return cats;
};

export const deleteServicioFromCatalog = (subcategoriaId: string) => {
  const cats = getCatalogoPersonalizado();
  for (const cat of cats) {
    cat.subcategorias = cat.subcategorias.filter(s => s.id !== subcategoriaId);
  }
  saveCatalogoPersonalizado(cats);
  return cats;
};

export const updateServicioInCatalog = (
  subcategoriaId: string, 
  nuevoNombre: string, 
  nuevoPrecio: number, 
  nuevaCategoria?: string,
  nuevosPuntos?: number,
  nuevasEtiquetas?: string[]
): CategoriaCatalogo[] => {
  const cats = getCatalogoPersonalizado();
  for (const cat of cats) {
    const idx = cat.subcategorias.findIndex(s => s.id === subcategoriaId);
    if (idx !== -1) {
      const sub = { ...cat.subcategorias[idx] };
      sub.nombre = nuevoNombre.trim();
      sub.precio_sugerido = Number(nuevoPrecio) || 0;
      if (typeof nuevosPuntos === 'number' && nuevosPuntos >= 0) sub.puntos = nuevosPuntos;
      if (nuevasEtiquetas) sub.etiquetas = limpiarEtiquetas(nuevasEtiquetas);

      if (nuevaCategoria && nuevaCategoria.trim() !== cat.nombre.trim()) {
        cat.subcategorias.splice(idx, 1);
        let targetCat = cats.find(c => c.nombre.trim().toLowerCase() === nuevaCategoria.trim().toLowerCase());
        if (!targetCat) {
          targetCat = {
            id: `cat-${Date.now()}`,
            nombre: nuevaCategoria.trim(),
            icono: 'Sparkles',
            subcategorias: []
          };
          cats.push(targetCat);
        }
        sub.categoria_id = targetCat.id;
        targetCat.subcategorias.push(sub);
      } else {
        cat.subcategorias[idx] = sub;
      }
      break;
    }
  }
  saveCatalogoPersonalizado(cats);
  return cats;
};

// Pago por punto (sueldo del operario = puntos × este valor). Se guarda en el dispositivo.
export const getPagoPorPunto = (): number => {
  const v = Number(localStorage.getItem('sumaq_pago_punto'));
  return v > 0 ? v : PAGO_POR_PUNTO_DEFAULT;
};
export const setPagoPorPunto = (v: number) => {
  const valor = v > 0 ? v : PAGO_POR_PUNTO_DEFAULT;
  localStorage.setItem('sumaq_pago_punto', JSON.stringify(valor));
  publicarConfig('pago_por_punto', valor);
};

// =========================================================================
// GESTIÓN DE VANS PERSONALIZADAS
// =========================================================================
export const getVansPersonalizadas = (): Vehiculo[] => {
  try {
    const raw = localStorage.getItem('sumaq_vans_personalizadas');
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch {}
  return DEFAULT_VANS;
};

export const saveVansPersonalizadas = (vans: Vehiculo[]) => {
  try {
    localStorage.setItem('sumaq_vans_personalizadas', JSON.stringify(vans));
    notifyServiciosChange();
  } catch {}
};

export const addVanToFlota = (nombreChofer: string): Vehiculo[] => {
  let clean = nombreChofer.trim();
  if (!clean.toUpperCase().startsWith('VAN')) {
    clean = `VAN ${clean}`;
  }
  const vans = getVansPersonalizadas();
  const newVan: Vehiculo = {
    id: `van-${Date.now()}`,
    nombre: clean,
    placa: '',
    estado: 'ACTIVO'
  };
  const updated = [...vans, newVan];
  saveVansPersonalizadas(updated);
  return updated;
};

export const deleteVanFromFlota = (vanId: string): Vehiculo[] => {
  const vans = getVansPersonalizadas().filter(v => v.id !== vanId);
  saveVansPersonalizadas(vans);
  return vans;
};

// =========================================================================
// CODIFICACIÓN LIMPIA DE METADATOS (VAN, OPERARIO Y TELÉFONO 2 EN COMENTARIOS)
// =========================================================================
/** Coordenadas como texto corto para guardarlas en los metadatos: "-12.034512,-77.041230" */
export const geoTexto = (s?: { lat?: number; lng?: number } | null): string =>
  s && typeof s.lat === 'number' && typeof s.lng === 'number' ? `${s.lat.toFixed(6)},${s.lng.toFixed(6)}` : '';

const geoDeTexto = (g: string): { lat?: number; lng?: number } => {
  const m = g.match(/^(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)$/);
  return m ? { lat: Number(m[1]), lng: Number(m[2]) } : {};
};

/** Puntos fijados a mano para el servicio (vacío = se calculan del catálogo) */
export const ptsTexto = (s?: { puntos_manual?: number } | null): string =>
  s && typeof s.puntos_manual === 'number' && s.puntos_manual >= 0 ? String(Math.round(s.puntos_manual * 100) / 100) : '';

export const encodeMetadataComentarios = (comentarios = '', vanNombre = '', operarioId = '', tel2 = '', geo = '', pts = ''): string => {
  const cleanCom = (comentarios || '')
    .replace(/\[VAN:[^\]]*\]\s*/g, '')
    .replace(/\[OP:[^\]]*\]\s*/g, '')
    .replace(/\[TEL2:[^\]]*\]\s*/g, '')
    .replace(/\[GEO:[^\]]*\]\s*/g, '')
    .replace(/\[PTS:[^\]]*\]\s*/g, '')
    .trim();

  const parts: string[] = [];
  if (vanNombre) parts.push(`[VAN:${vanNombre}]`);
  if (operarioId) parts.push(`[OP:${operarioId}]`);
  if (tel2) parts.push(`[TEL2:${tel2}]`);
  if (geo) parts.push(`[GEO:${geo}]`);
  if (pts) parts.push(`[PTS:${pts}]`);
  if (cleanCom) parts.push(cleanCom);

  return parts.join(' ').trim();
};

export const decodeMetadataComentarios = (comentarios = '') => {
  let vanNombre = '';
  let operarioId = '';
  let tel2 = '';
  let clean = comentarios || '';

  const vanMatch = clean.match(/\[VAN:([^\]]+)\]/);
  if (vanMatch) {
    vanNombre = vanMatch[1].trim();
    clean = clean.replace(/\[VAN:[^\]]*\]\s*/g, '');
  }

  const opMatch = clean.match(/\[OP:([^\]]+)\]/);
  if (opMatch) {
    operarioId = opMatch[1].trim();
    clean = clean.replace(/\[OP:[^\]]*\]\s*/g, '');
  }

  const tel2Match = clean.match(/\[TEL2:([^\]]+)\]/);
  if (tel2Match) {
    tel2 = tel2Match[1].trim();
    clean = clean.replace(/\[TEL2:[^\]]*\]\s*/g, '');
  }

  let geo = '';
  const geoMatch = clean.match(/\[GEO:([^\]]+)\]/);
  if (geoMatch) {
    geo = geoMatch[1].trim();
    clean = clean.replace(/\[GEO:[^\]]*\]\s*/g, '');
  }

  let pts = '';
  const ptsMatch = clean.match(/\[PTS:([^\]]+)\]/);
  if (ptsMatch) {
    pts = ptsMatch[1].trim();
    clean = clean.replace(/\[PTS:[^\]]*\]\s*/g, '');
  }

  return {
    vanNombre,
    operarioId,
    tel2,
    geo,
    pts,
    comentarios: clean.trim()
  };
};

// Fallback local store
const getLocalServices = (): ServicioAgenda[] => {
  try {
    const raw = localStorage.getItem('sumaq_servicios_local');
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
};

const setLocalServices = (list: ServicioAgenda[]) => {
  localStorage.setItem('sumaq_servicios_local', JSON.stringify(list));
};

// =========================================================================
// CONSULTA DE AGENDAS POR FECHA (SUPABASE DIRECTO)
// =========================================================================
// Convierte una fila de servicios_agenda al modelo de la app (compartido por las consultas)
const mapServicioRemoto = (item: any, allOperators: Operario[]): ServicioAgenda => {
  const { vanNombre: decVan, operarioId: decOp, tel2: decTel2, geo: decGeo, pts: decPts, comentarios: cleanCom } = decodeMetadataComentarios(item.comentarios);
  const vanNombre = decVan || (item.es_taxi ? 'TAXI 1' : 'Sin movilidad');
  const opIds = decOp ? [decOp] : [];
  const operariosAsignados = allOperators.filter(o => opIds.includes(o.id));

  return {
    ...item,
    horario: normalizarTurno(item.horario, item.hora_estimada),
    telefono_secundario: decTel2 || item.telefono_secundario || '',
    ...geoDeTexto(decGeo),
    ...(decPts !== '' && !isNaN(Number(decPts)) ? { puntos_manual: Number(decPts) } : {}),
    van_nombre: vanNombre,
    operario_ids: opIds,
    operarios: operariosAsignados,
    comentarios: cleanCom,
    link_maps: (item.referencia && item.referencia.startsWith('http')) ? item.referencia : '',
    empresa_nombre: 'SUMAQ',
    items: item.items || [{
      subcategoria_nombre: item.servicio_detalle,
      subcategoria_id: 'sub-main',
      categoria_id: 'cat-main',
      categoria_nombre: 'Servicio',
      precio: item.precio_final,
      tipo_medida: 'unidad',
      valor_editable: 1
    }]
  };
};

const mapServiciosLocalesPorFecha = (fechaStr: string, allOperators: Operario[]): ServicioAgenda[] => {
  const local = getLocalServices();
  return local
    .filter(s => s.fecha === fechaStr)
    .sort((a, b) => (Number(a.orden) || 0) - (Number(b.orden) || 0))
    .map(s => {
      const opIds = s.operario_ids || (s.operario_id ? [s.operario_id] : []);
      const operariosAsignados = allOperators.filter(o => opIds.includes(o.id));
      return { ...s, horario: normalizarTurno(s.horario, s.hora_estimada), operario_ids: opIds, operarios: operariosAsignados };
    });
};

// Lectura síncrona del caché local: permite mostrar la agenda al instante
export const getServiciosCacheadosPorFecha = (fechaStr: string): ServicioAgenda[] =>
  mapServiciosLocalesPorFecha(fechaStr, getOperariosCacheados());

export const fetchServiciosPorFecha = async (fechaStr: string): Promise<ServicioAgenda[]> => {
  const supa = getMainSupabase();
  // Operarios y servicios se piden en paralelo (antes iban en serie)
  const operatorsPromise = fetchOperarios();

  if (supa) {
    try {
      const [{ data, error }, allOperators] = await Promise.all([
        supa
          .from('servicios_agenda')
          .select('*')
          .eq('fecha', fechaStr)
          .order('orden', { ascending: true })
          .order('created_at', { ascending: true }),
        operatorsPromise
      ]);

      if (!error && data) {
        const mapped: ServicioAgenda[] = data.map((item: any) => mapServicioRemoto(item, allOperators));

        // Actualizar cache local para disponibilidad offline
        try {
          const local = getLocalServices();
          const filtered = local.filter(s => s.fecha !== fechaStr);
          setLocalServices([...filtered, ...mapped]);
        } catch (e) {}

        return mapped;
      }
    } catch (e) {
      console.warn('Fallo Supabase principal servicios, usando local:', e);
    }
  }

  // Fallback Local
  return mapServiciosLocalesPorFecha(fechaStr, await operatorsPromise);
};

// =========================================================================
// CONSULTA POR RANGO DE FECHAS (Modo PRO: filtros y finanzas). Solo lectura.
// =========================================================================
export const fetchServiciosEnRango = async (desde: string, hasta: string): Promise<ServicioAgenda[]> => {
  const supa = getMainSupabase();
  const operatorsPromise = fetchOperarios();

  if (supa) {
    try {
      const [{ data, error }, allOperators] = await Promise.all([
        supa
          .from('servicios_agenda')
          .select('*')
          .gte('fecha', desde)
          .lte('fecha', hasta)
          .order('fecha', { ascending: true })
          .order('orden', { ascending: true }),
        operatorsPromise
      ]);
      if (!error && data) return data.map((item: any) => mapServicioRemoto(item, allOperators));
    } catch (e) {
      console.warn('Fallo consulta por rango, usando caché local:', e);
    }
  }

  const allOperators = await operatorsPromise;
  return getLocalServices()
    .filter(s => s.fecha >= desde && s.fecha <= hasta)
    .map(s => {
      const opIds = s.operario_ids || (s.operario_id ? [s.operario_id] : []);
      return { ...s, operario_ids: opIds, operarios: allOperators.filter(o => opIds.includes(o.id)) };
    });
};

// =========================================================================
// CUÁNTAS VECES AGENDÓ CADA CLIENTE (por celular, sin contar cancelados)
// =========================================================================
const LS_CONTEO = 'sumaq_conteo_clientes';
export const telClave = (t?: string) => (t || '').replace(/\D/g, '').slice(-9);

const contarPorTelefono = (filas: { telefono?: string; estado?: string }[]) => {
  const m: Record<string, number> = {};
  for (const f of filas) {
    const k = telClave(f.telefono);
    if (k.length >= 7 && f.estado !== 'CANCELADO') m[k] = (m[k] || 0) + 1;
  }
  return m;
};

/** Lo último que se contó; si nunca se contó, lo que hay guardado en este equipo */
export const getConteoServiciosCacheado = (): Record<string, number> => {
  try {
    const c = JSON.parse(localStorage.getItem(LS_CONTEO) || '{}') || {};
    return Object.keys(c).length ? c : contarPorTelefono(getLocalServices());
  } catch { return {}; }
};

export const fetchConteoServiciosPorCliente = async (): Promise<Record<string, number>> => {
  const contar = contarPorTelefono;
  const supa = getMainSupabase();
  if (supa) {
    try {
      const filas: { telefono?: string; estado?: string }[] = [];
      for (let desde = 0; desde < 100000; desde += 1000) {
        const { data, error } = await supa.from('servicios_agenda').select('telefono,estado').range(desde, desde + 999);
        if (error) throw error;
        filas.push(...(data || []));
        if (!data || data.length < 1000) break;
      }
      const m = contar(filas);
      localStorage.setItem(LS_CONTEO, JSON.stringify(m));
      return m;
    } catch (e) {
      console.warn('No se pudo contar servicios por cliente:', e);
    }
  }
  return getConteoServiciosCacheado();
};

// =========================================================================
// BÚSQUEDA DE CLIENTE POR TELÉFONO
// =========================================================================
export const buscarClientePorTelefono = async (telefono: string): Promise<Cliente | null> => {
  const clean = telefono.replace(/\D/g, '');
  if (clean.length < 5) return null;

  const supa = getMainSupabase();
  if (supa) {
    try {
      const { data, error } = await supa
        .from('clientes')
        .select('*')
        .ilike('telefono', `%${clean}%`)
        .limit(1);

      if (!error && data && data.length > 0) {
        return data[0];
      }
    } catch (e) {
      console.warn('Error buscando cliente en Supabase:', e);
    }
  }

  const raw = localStorage.getItem('sumaq_clientes_local');
  const clientes: Cliente[] = raw ? JSON.parse(raw) : [];
  return clientes.find(c => c.telefono && c.telefono.includes(clean)) || null;
};

// =========================================================================
// GUARDAR SERVICIO / AGENDAR CITA
// =========================================================================
export const saveServicioAgenda = async (
  servicioData: Partial<ServicioAgenda>,
  operarioIds: string[] = []
): Promise<ServicioAgenda> => {
  // Guardar o actualizar cliente
  if (servicioData.telefono && servicioData.cliente_nombre) {
    await saveClienteRecord({
      nombre: servicioData.cliente_nombre,
      telefono: servicioData.telefono,
      distrito: servicioData.distrito,
      direccion: servicioData.direccion
    });
  }

  const supa = getMainSupabase();
  const van = servicioData.van_nombre || (servicioData.es_taxi ? 'TAXI 1' : 'Sin movilidad');
  const opId = operarioIds[0] || servicioData.operario_id || '';
  // Con link de Maps, la columna "referencia" guarda el link: la referencia escrita
  // ("frente al parque", "puerta verde") se pasa a los comentarios para que el operario la vea.
  const refTexto = (servicioData.referencia || '').trim();
  const comentariosConRef = servicioData.link_maps && refTexto && !/^https?:\/\//i.test(refTexto)
    && !(servicioData.comentarios || '').includes(refTexto)
    ? [`Ref: ${refTexto}`, (servicioData.comentarios || '').trim()].filter(Boolean).join(' · ')
    : servicioData.comentarios;
  const comentariosEncoded = encodeMetadataComentarios(
    comentariosConRef, 
    van, 
    opId, 
    servicioData.telefono_secundario,
    geoTexto(servicioData),
    ptsTexto(servicioData)
  );

  // Columnas exactas de la tabla servicios_agenda en Supabase
  const dbPayload = {
    cliente_nombre: servicioData.cliente_nombre?.trim(),
    telefono: servicioData.telefono?.trim(),
    distrito: servicioData.distrito?.trim(),
    direccion: servicioData.direccion?.trim(),
    referencia: servicioData.link_maps || servicioData.referencia || '',
    fecha: servicioData.fecha,
    horario: servicioData.horario,
    hora_estimada: servicioData.hora_estimada || '',
    servicio_detalle: servicioData.servicio_detalle,
    precio_final: Number(servicioData.precio_final) || 0,
    monto_extra: Number(servicioData.monto_extra) || 0,
    metodo_pago: servicioData.metodo_pago || 'Yape',
    comentarios: comentariosEncoded,
    estado: servicioData.estado || 'PENDIENTE',
    es_taxi: Boolean(servicioData.es_taxi || van.toUpperCase().includes('TAXI')),
    orden: Number(servicioData.orden) || 0
  };

  let savedRecord: ServicioAgenda | null = null;

  if (supa) {
    try {
      if (servicioData.id && !servicioData.id.startsWith('srv-')) {
        const { data, error } = await supa
          .from('servicios_agenda')
          .update(dbPayload)
          .eq('id', servicioData.id)
          .select()
          .single();

        if (!error && data) {
          savedRecord = {
            ...servicioData,
            ...data,
            van_nombre: van,
            operario_ids: operarioIds,
            comentarios: (servicioData.comentarios || '').replace(/\[VAN:[^\]]*\]\s*/g, '').replace(/\[OP:[^\]]*\]\s*/g, '').trim()
          } as ServicioAgenda;
        }
      } else {
        const { data, error } = await supa
          .from('servicios_agenda')
          .insert([dbPayload])
          .select()
          .single();

        if (!error && data) {
          savedRecord = {
            ...servicioData,
            ...data,
            van_nombre: van,
            operario_ids: operarioIds,
            comentarios: (servicioData.comentarios || '').replace(/\[VAN:[^\]]*\]\s*/g, '').replace(/\[OP:[^\]]*\]\s*/g, '').trim()
          } as ServicioAgenda;
        }
      }
    } catch (e) {
      console.warn('Error guardando en Supabase:', e);
    }
  }

  if (!savedRecord) {
    const id = servicioData.id || `srv-${Date.now()}`;
    savedRecord = {
      ...servicioData,
      id,
      van_nombre: van,
      operario_ids: operarioIds,
      created_at: new Date().toISOString()
    } as ServicioAgenda;
  }

  // Guardado Local
  const list = getLocalServices();
  const idx = list.findIndex(s => s.id === savedRecord!.id);
  if (idx >= 0) {
    list[idx] = savedRecord;
  } else {
    list.push(savedRecord);
  }
  setLocalServices(list);
  notifyServiciosChange();
  return savedRecord;
};

// =========================================================================
// REORDENAMIENTO DE SERVICIOS (DRAG & DROP CON DEDO O RATÓN)
// =========================================================================
export const reorderServicios = async (reordered: ServicioAgenda[]): Promise<void> => {
  const supa = getMainSupabase();
  const list = getLocalServices();

  for (let i = 0; i < reordered.length; i++) {
    const s = reordered[i];
    s.orden = i;

    // Actualizar local
    const localIdx = list.findIndex(item => item.id === s.id);
    if (localIdx >= 0) {
      list[localIdx].orden = i;
    }

    // Actualizar Supabase
    if (supa && !s.id.startsWith('srv-')) {
      try { await supa.from('servicios_agenda').update({ orden: i }).eq('id', s.id); } catch (e) {}
    }
  }

  setLocalServices(list);
  notifyServiciosChange();
};

/**
 * Guarda el lugar de cada servicio en la lista de su turno (solo el campo `orden`).
 * Recibe únicamente los que cambiaron. Devuelve cuántos no se pudieron guardar en Supabase.
 */
export const guardarOrdenServicios = async (cambios: { id: string; orden: number }[]): Promise<number> => {
  if (!cambios.length) return 0;
  const supa = getMainSupabase();
  const list = getLocalServices();
  for (const c of cambios) {
    const item = list.find(s => s.id === c.id);
    if (item) item.orden = c.orden;
  }
  setLocalServices(list);

  let fallidos = 0;
  if (supa) {
    const resultados = await Promise.all(cambios
      .filter(c => !c.id.startsWith('srv-'))
      .map(async c => {
        try {
          const { error } = await supa.from('servicios_agenda').update({ orden: c.orden }).eq('id', c.id);
          return !error;
        } catch {
          return false;
        }
      }));
    fallidos = resultados.filter(ok => !ok).length;
  }
  notifyServiciosChange();
  return fallidos;
};

// =========================================================================
// ACTUALIZAR ASIGNACIÓN DIRECTA DE OPERARIO DESDE LA TABLA
// =========================================================================
export const updateServicioOperario = async (
  servicioId: string, 
  operarioId: string, 
  operarioNombre: string
): Promise<void> => {
  const supa = getMainSupabase();
  const list = getLocalServices();
  const item = list.find(s => s.id === servicioId);

  const van = item?.van_nombre || (item?.es_taxi ? 'TAXI 1' : 'Sin movilidad');
  const dec = decodeMetadataComentarios(item?.comentarios);
  const tel2 = item?.telefono_secundario || dec.tel2;
  const newComentarios = encodeMetadataComentarios(dec.comentarios, van, operarioId, tel2, geoTexto(item) || dec.geo, ptsTexto(item) || dec.pts);

  if (supa && !servicioId.startsWith('srv-')) {
    try {
      await supa.from('servicios_agenda').update({
        comentarios: newComentarios
      }).eq('id', servicioId);
    } catch (e) {}
  }

  if (item) {
    item.operario_id = operarioId || undefined;
    item.operario_ids = operarioId ? [operarioId] : [];
    setLocalServices(list);
  }
  notifyServiciosChange();
};

// =========================================================================
// ACTUALIZAR MOVILIDAD (TAXI 1, VAN, ETC.) DIRECTAMENTE
// =========================================================================
export const updateServicioMovilidad = async (servicioId: string, vanNombre: string): Promise<void> => {
  const esTaxi = vanNombre.toUpperCase().includes('TAXI');
  const supa = getMainSupabase();
  const list = getLocalServices();
  const item = list.find(s => s.id === servicioId);

  const opId = item?.operario_ids?.[0] || item?.operario_id || '';
  const dec = decodeMetadataComentarios(item?.comentarios);
  const tel2 = item?.telefono_secundario || dec.tel2;
  const newComentarios = encodeMetadataComentarios(dec.comentarios, vanNombre, opId, tel2, geoTexto(item) || dec.geo, ptsTexto(item) || dec.pts);

  if (supa && !servicioId.startsWith('srv-')) {
    try {
      await supa.from('servicios_agenda').update({
        es_taxi: esTaxi,
        comentarios: newComentarios
      }).eq('id', servicioId);
    } catch (e) {}
  }

  if (item) {
    item.van_nombre = vanNombre;
    item.es_taxi = esTaxi;
    setLocalServices(list);
  }
  notifyServiciosChange();
};

// =========================================================================
// AGREGAR COBRO EXTRA (+ EXTRA) DIRECTAMENTE
// =========================================================================
export const updateServicioMontoExtra = async (servicioId: string, nuevoExtra: number): Promise<void> => {
  const supa = getMainSupabase();

  if (supa && !servicioId.startsWith('srv-')) {
    try {
      await supa.from('servicios_agenda').update({
        monto_extra: nuevoExtra
      }).eq('id', servicioId);
    } catch (e) {}
  }

  const list = getLocalServices();
  const item = list.find(s => s.id === servicioId);
  if (item) {
    item.monto_extra = nuevoExtra;
    setLocalServices(list);
  }
  notifyServiciosChange();
};

// =========================================================================
// ACTUALIZAR ESTADO / ASIGNACIÓN / VEHÍCULO DE UN SERVICIO
// =========================================================================
export const updateServicio = async (
  id: string, 
  updates: Partial<ServicioAgenda>
): Promise<void> => {
  const supa = getMainSupabase();
  const list = getLocalServices();
  const current = list.find(s => s.id === id);

  const currentDec = decodeMetadataComentarios(current?.comentarios);
  const van = updates.van_nombre ?? current?.van_nombre ?? (updates.es_taxi ? 'TAXI 1' : 'Sin movilidad');
  const opId = updates.operario_ids?.[0] ?? current?.operario_ids?.[0] ?? currentDec.operarioId;
  const tel2 = updates.telefono_secundario !== undefined ? updates.telefono_secundario : (current?.telefono_secundario ?? currentDec.tel2);
  const rawCom = updates.comentarios ?? currentDec.comentarios;
  // Coordenadas: las nuevas si vienen; si cambió el link sin coordenadas nuevas, se descartan las viejas
  const linkCambio = updates.link_maps !== undefined && updates.link_maps !== (current?.link_maps ?? '');
  const geo = updates.lat !== undefined || updates.lng !== undefined
    ? geoTexto(updates)
    : linkCambio ? '' : (geoTexto(current) || currentDec.geo);
  // Puntos a mano: los nuevos si vienen (null = volver a calcular del catálogo)
  const pts = 'puntos_manual' in updates
    ? ptsTexto(updates as { puntos_manual?: number })
    : (ptsTexto(current) || currentDec.pts);
  const newComentarios = encodeMetadataComentarios(rawCom, van, opId, tel2, geo, pts);

  const dbUpdates: any = {};
  if (updates.servicio_detalle !== undefined) dbUpdates.servicio_detalle = updates.servicio_detalle;
  if (updates.telefono !== undefined) dbUpdates.telefono = updates.telefono;
  if (updates.fecha !== undefined) dbUpdates.fecha = updates.fecha;
  if (updates.horario !== undefined) dbUpdates.horario = updates.horario;
  if (updates.hora_estimada !== undefined) dbUpdates.hora_estimada = updates.hora_estimada;
  if (updates.direccion !== undefined) dbUpdates.direccion = updates.direccion;
  if (updates.distrito !== undefined) dbUpdates.distrito = updates.distrito;
  if (updates.link_maps !== undefined || updates.referencia !== undefined) {
    dbUpdates.referencia = updates.link_maps || updates.referencia || '';
  }
  if (updates.precio_final !== undefined) dbUpdates.precio_final = Number(updates.precio_final) || 0;
  if (updates.monto_extra !== undefined) dbUpdates.monto_extra = Number(updates.monto_extra) || 0;
  if (updates.metodo_pago !== undefined) dbUpdates.metodo_pago = updates.metodo_pago;
  if (updates.estado !== undefined) dbUpdates.estado = updates.estado;
  if (updates.es_taxi !== undefined || updates.van_nombre !== undefined) {
    dbUpdates.es_taxi = Boolean(updates.es_taxi || van.toUpperCase().includes('TAXI'));
  }
  // Los metadatos (operario, movilidad, tel. 2, ubicación) viven en "comentarios": solo se reescriben
  // si el cambio los toca. Así un cambio de estado no pisa una asignación hecha desde otro celular.
  const tocaMetadatos = ['comentarios', 'van_nombre', 'es_taxi', 'operario_ids', 'operario_id', 'telefono_secundario', 'lat', 'lng', 'link_maps']
    .some(k => (updates as Record<string, unknown>)[k] !== undefined) || 'puntos_manual' in updates;
  if (tocaMetadatos) dbUpdates.comentarios = newComentarios;

  if (supa && !id.startsWith('srv-')) {
    try {
      await supa
        .from('servicios_agenda')
        .update(dbUpdates)
        .eq('id', id);
    } catch (e) {
      console.warn('Error actualizando servicio en Supabase:', e);
    }
  }

  if (current) {
    if (linkCambio && updates.lat === undefined) {
      delete current.lat;
      delete current.lng;
    }
    Object.assign(current, updates);
    if ('puntos_manual' in updates && typeof updates.puntos_manual !== 'number') delete current.puntos_manual;
    setLocalServices(list);
  }
  notifyServiciosChange();
};

export const deleteServicioRecord = async (id: string): Promise<void> => {
  const supa = getMainSupabase();
  if (supa && !id.startsWith('srv-')) {
    try {
      await supa.from('servicios_agenda').delete().eq('id', id);
    } catch (e) {
      console.warn('Error eliminando servicio en Supabase:', e);
    }
  }

  const list = getLocalServices();
  setLocalServices(list.filter(s => s.id !== id));
  notifyServiciosChange();
};

export const getClientesCacheados = (): Cliente[] => {
  try {
    const raw = localStorage.getItem('sumaq_clientes_local');
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
};

export const fetchClientes = async (): Promise<Cliente[]> => {
  const supa = getMainSupabase();
  if (supa) {
    try {
      const { data, error } = await supa
        .from('clientes')
        .select('*')
        .order('nombre', { ascending: true });

      if (!error && data) {
        localStorage.setItem('sumaq_clientes_local', JSON.stringify(data));
        return data;
      }
    } catch (e) {
      console.warn('Error obteniendo clientes de Supabase:', e);
    }
  }

  try {
    const raw = localStorage.getItem('sumaq_clientes_local');
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
};

export const saveCliente = async (cliente: Partial<Cliente>): Promise<Cliente> => {
  const supa = getMainSupabase();
  const payload = {
    nombre: (cliente.nombre || '').trim(),
    telefono: (cliente.telefono || '').trim(),
    distrito: (cliente.distrito || '').trim(),
    direccion: (cliente.direccion || '').trim()
  };

  let saved: Cliente = {
    id: cliente.id || `cli-${Date.now()}`,
    nombre: payload.nombre,
    telefono: payload.telefono,
    distrito: payload.distrito,
    direccion: payload.direccion,
    created_at: cliente.created_at || new Date().toISOString()
  };

  if (supa) {
    try {
      if (cliente.id && !cliente.id.startsWith('cli-')) {
        const { data, error } = await supa
          .from('clientes')
          .update(payload)
          .eq('id', cliente.id)
          .select()
          .single();
        if (!error && data) {
          saved = data;
        }
      } else {
        const { data, error } = await supa
          .from('clientes')
          .insert([payload])
          .select()
          .single();
        if (!error && data) {
          saved = data;
        }
      }
    } catch (e) {
      console.warn('Error guardando cliente en Supabase:', e);
    }
  }

  // Actualizar cache local
  try {
    const raw = localStorage.getItem('sumaq_clientes_local');
    const list: Cliente[] = raw ? JSON.parse(raw) : [];
    const idx = list.findIndex(c => c.id === saved.id || (c.telefono && c.telefono === saved.telefono));
    if (idx >= 0) {
      list[idx] = saved;
    } else {
      list.unshift(saved);
    }
    localStorage.setItem('sumaq_clientes_local', JSON.stringify(list));
  } catch {}

  notifyServiciosChange();
  return saved;
};

export const deleteCliente = async (id: string, telefono?: string): Promise<void> => {
  const supa = getMainSupabase();
  if (supa) {
    try {
      if (id && !id.startsWith('cli-')) {
        await supa.from('clientes').delete().eq('id', id);
      } else if (telefono) {
        await supa.from('clientes').delete().eq('telefono', telefono);
      }
    } catch (e) {
      console.warn('Error eliminando cliente en Supabase:', e);
    }
  }

  try {
    const raw = localStorage.getItem('sumaq_clientes_local');
    const list: Cliente[] = raw ? JSON.parse(raw) : [];
    const filtered = list.filter(c => c.id !== id && (!telefono || c.telefono !== telefono));
    localStorage.setItem('sumaq_clientes_local', JSON.stringify(filtered));
  } catch {}

  notifyServiciosChange();
};

const saveClienteRecord = async (cliente: Partial<Cliente>) => {
  return await saveCliente(cliente);
};

// =========================================================================
// SINCRONIZACIÓN EN TIEMPO REAL (SUPABASE BROADCAST + POSTGRES CHANGES)
// =========================================================================
let broadcastChannel: BroadcastChannel | null = null;
try {
  if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
    broadcastChannel = new BroadcastChannel('sumaq_sync_channel');
  }
} catch (e) {}

export const notifyServiciosChange = () => {
  if (broadcastChannel) {
    try {
      broadcastChannel.postMessage({ type: 'SERVICIOS_CHANGED', time: Date.now() });
    } catch (e) {}
  }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('sumaq_servicios_changed', { detail: { time: Date.now() } }));

    try {
      localStorage.setItem('sumaq_last_sync_time', String(Date.now()));
    } catch (e) {}
  }

  const supa = getMainSupabase();
  if (supa) {
    try {
      const channel = supa.channel('sumaq_realtime_broadcast');
      channel.send({
        type: 'broadcast',
        event: 'servicios_changed',
        payload: { time: Date.now() }
      }).catch(() => {});
    } catch (e) {}
  }
};

export const subscribeToServiciosRealtime = (onUpdate: () => void): (() => void) => {
  const cleanups: (() => void)[] = [];

  const handleCustom = () => onUpdate();
  window.addEventListener('sumaq_servicios_changed', handleCustom);
  cleanups.push(() => window.removeEventListener('sumaq_servicios_changed', handleCustom));

  if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
    try {
      const bc = new BroadcastChannel('sumaq_sync_channel');
      const handleBC = (ev: MessageEvent) => {
        if (ev.data?.type === 'SERVICIOS_CHANGED') {
          onUpdate();
        }
      };
      bc.addEventListener('message', handleBC);
      cleanups.push(() => {
        bc.removeEventListener('message', handleBC);
        bc.close();
      });
    } catch (e) {}
  }

  const handleStorage = (e: StorageEvent) => {
    if (e.key === 'sumaq_last_sync_time' || e.key === 'sumaq_servicios_local') {
      onUpdate();
    }
  };
  window.addEventListener('storage', handleStorage);
  cleanups.push(() => window.removeEventListener('storage', handleStorage));

  const handleFocus = () => onUpdate();
  const handleVisibility = () => {
    if (document.visibilityState === 'visible') {
      onUpdate();
    }
  };
  window.addEventListener('focus', handleFocus);
  document.addEventListener('visibilitychange', handleVisibility);
  cleanups.push(() => window.removeEventListener('focus', handleFocus));
  cleanups.push(() => document.removeEventListener('visibilitychange', handleVisibility));

  // Polling de respaldo cada 5 segundos cuando la app está abierta
  const intervalId = setInterval(() => {
    if (document.visibilityState === 'visible') {
      onUpdate();
    }
  }, 5000);
  cleanups.push(() => clearInterval(intervalId));

  // Canal Supabase Global (Mismo nombre para todas las sesiones)
  const supa = getMainSupabase();
  if (supa) {
    try {
      // Un solo canal compartido para todas las pantallas que escuchan (ver realtimeHub)
      cleanups.push(escucharCanal(
        supa,
        'sumaq_realtime_broadcast',
        (canal, emitir) => canal
          .on('broadcast', { event: 'servicios_changed' }, emitir)
          .on('postgres_changes', { event: '*', schema: 'public', table: 'servicios_agenda' }, emitir),
        onUpdate
      ));
    } catch (err) {}
  }

  return () => {
    cleanups.forEach(fn => {
      try { fn(); } catch (e) {}
    });
  };
};
