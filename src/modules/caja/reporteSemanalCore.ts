import type { MovimientoCaja } from '../../integrations/supabase-main/caja';
import { leerMetaConcepto } from '../../integrations/supabase-main/cajaCategorias';
import { ordenTurno } from '../../utils/businessRules';
import type { CategoriaCatalogo, Operario, ServicioAgenda } from '../../types';
import { puntosDeServicio, PAGO_POR_PUNTO_DEFAULT } from '../../utils/puntos';
import { razonDescuento } from '../../utils/descuentos';

// =========================================================================
// REPORTE SEMANAL (Excel) con el formato de "REPORTES SEMANALES SUMAQ".
// Un bloque por operario; 7 días (LUN a DOM) × 6 servicios por día.
// Los servicios salen de la agenda; los gastos (taxis, insumos, kits, fundas,
// adelanto, descuento, bono) salen de los reportes de Caja con su categoría.
// =========================================================================

const SERVICIOS_POR_DIA = 6;
const FILA_INICIO = 5; // fila del encabezado del primer bloque en la plantilla
const PASO_BLOQUE = 26; // filas entre bloques
const FILAS_BLOQUE = 25; // filas 5..29 de la plantilla
const COL_DIA0 = 11; // columna K = lunes
const ANCHO_DIA = 13;
const ULTIMA_COL = 101; // CW

const DIAS = ['LUNES', 'MARTES', 'MIÉRCOLES', 'JUEVES', 'VIERNES', 'SÁBADO', 'DOMINGO'];
const MESES = ['ENE', 'FEB', 'MAR', 'ABR', 'MAY', 'JUN', 'JUL', 'AGO', 'SEP', 'OCT', 'NOV', 'DIC'];

const ABREV_DISTRITO: Record<string, string> = {
  'santiago de surco': 'SURCO',
  'la molina': 'MOLINA',
  'san martin de porres': 'SMP',
  'san juan de lurigancho': 'SJL',
  'san juan de miraflores': 'SJM',
  'villa maria del triunfo': 'VMT',
  'villa el salvador': 'VES',
  'los olivos': 'OLIVOS',
  'lima': 'CERCADO',
  'magdalena del mar': 'MAGDALENA',
  'jesus maria': 'JESUS MARIA',
  'puente piedra': 'P. PIEDRA',
  'san miguel': 'SAN MIGUEL'
};

const sinTildes = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '');
const clave = (nombre: string) => sinTildes(nombre.trim().split(/\s+/)[0] || '').toUpperCase();
const primerNombre = (o: Operario) => (o.nombres || o.nombre_completo || '').trim().split(/\s+/)[0].toUpperCase();

const abreviarDistrito = (d: string) => ABREV_DISTRITO[sinTildes(d || '').toLowerCase().trim()] || (d || '').toUpperCase();
const abreviarMetodo = (m: string) => {
  const v = sinTildes(m || '').toLowerCase();
  if (v.includes('yape') || v.includes('plin')) return 'YAPE';
  if (v.includes('efectivo')) return 'EFECTIVO';
  if (v.includes('transf')) return 'TRANSF.';
  if (v.includes('tarjeta')) return 'TARJETA';
  return (m || '').toUpperCase();
};


const aISO = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const sumarDias = (iso: string, n: number) => {
  const d = new Date(iso + 'T12:00:00');
  d.setDate(d.getDate() + n);
  return aISO(d);
};

export const lunesDeSemana = (iso: string) => {
  const d = new Date(iso + 'T12:00:00');
  return sumarDias(iso, -((d.getDay() + 6) % 7));
};

const etiquetaFecha = (iso: string) => {
  const d = new Date(iso + 'T12:00:00');
  return `${d.getDate()} ${MESES[d.getMonth()]}`;
};

interface Slot {
  serv?: ServicioAgenda;
  taxis: number;
  insumos: number;
  kits: number;
  fundas: number;
}
interface Dia {
  slots: Slot[];
  adelanto: number;
  descuento: number;
  /** Razón de cada descuento del día (va como nota en la celda del descuento) */
  razonesDescuento: string[];
  bono: number;
}
interface BloqueOperario {
  nombre: string;
  dias: Dia[];
}

const nuevoDia = (): Dia => ({
  slots: Array.from({ length: SERVICIOS_POR_DIA }, () => ({ taxis: 0, insumos: 0, kits: 0, fundas: 0 })),
  adelanto: 0,
  descuento: 0,
  razonesDescuento: [],
  bono: 0
});

/** Qué agendas entran al reporte: pendientes (pendiente / en camino), terminadas (atendidas) y rectificaciones */
export interface FiltroEstados {
  pendientes: boolean;
  terminados: boolean;
  rectificaciones: boolean;
}
export const TODOS_LOS_ESTADOS: FiltroEstados = { pendientes: true, terminados: true, rectificaciones: true };

export interface DatosSemana {
  lunes: string;
  servicios: ServicioAgenda[];
  movimientos: MovimientoCaja[];
  operarios: Operario[];
  catalogo?: CategoriaCatalogo[];
  pagoPorPunto?: number;
  estados?: FiltroEstados;
}

const entraAlReporte = (s: ServicioAgenda, f: FiltroEstados) => {
  if (s.estado === 'CANCELADO') return false;
  if (s.es_rectificacion) return f.rectificaciones;
  return s.estado === 'COMPLETADO' ? f.terminados : f.pendientes;
};

/** Agrupa agenda y caja por operario → día → servicio. Devuelve los bloques y avisos. */
export const armarBloques = (datos: DatosSemana) => {
  const avisos: string[] = [];
  const porId = new Map(datos.operarios.map(o => [o.id, o]));
  const bloques = new Map<string, BloqueOperario>();
  const obtener = (k: string, nombre: string) => {
    let b = bloques.get(k);
    if (!b) {
      b = { nombre, dias: Array.from({ length: 7 }, nuevoDia) };
      bloques.set(k, b);
    }
    return b;
  };
  const indiceDia = (fecha: string) => {
    const i = Math.round((new Date(fecha + 'T12:00:00').getTime() - new Date(datos.lunes + 'T12:00:00').getTime()) / 86400000);
    return i >= 0 && i <= 6 ? i : -1;
  };

  // --- Servicios de la agenda ---
  const porOperarioDia = new Map<string, ServicioAgenda[]>();
  let sinOperario = 0;
  for (const s of datos.servicios) {
    if (!entraAlReporte(s, datos.estados || TODOS_LOS_ESTADOS)) continue;
    const di = indiceDia(s.fecha);
    if (di < 0) continue;
    const op = (s.operario_ids || []).map(id => porId.get(id)).find(Boolean) || (s.operarios || [])[0];
    if (!op) {
      sinOperario++;
      continue;
    }
    const k = clave(primerNombre(op));
    obtener(k, primerNombre(op));
    const key = `${k}|${di}`;
    porOperarioDia.set(key, [...(porOperarioDia.get(key) || []), s]);
  }
  if (sinOperario) avisos.push(`${sinOperario} servicio(s) sin operario asignado no se incluyeron.`);

  for (const [key, lista] of porOperarioDia) {
    const [k, di] = key.split('|');
    const dia = bloques.get(k)!.dias[Number(di)];
    lista.sort((a, b) => ordenTurno(a.horario) - ordenTurno(b.horario) || (Number(a.orden) || 0) - (Number(b.orden) || 0));
    lista.slice(0, SERVICIOS_POR_DIA).forEach((s, i) => (dia.slots[i].serv = s));
    if (lista.length > SERVICIOS_POR_DIA) {
      avisos.push(`${bloques.get(k)!.nombre} tiene ${lista.length} servicios el ${etiquetaFecha(sumarDias(datos.lunes, Number(di)))}; el Excel solo tiene ${SERVICIOS_POR_DIA} filas.`);
    }
  }

  // --- Gastos de Caja con categoría ---
  let sinOperarioCaja = 0;
  for (const m of datos.movimientos) {
    if (m.tipo !== 'SALIDA') continue;
    const meta = leerMetaConcepto(m.concepto);
    if (!meta.categoria) continue;
    const di = indiceDia(m.fecha);
    if (di < 0) continue;
    if (!m.operario.trim()) {
      sinOperarioCaja++;
      continue;
    }
    const k = clave(m.operario);
    const b = obtener(k, sinTildes(m.operario.trim().split(/\s+/)[0]).toUpperCase());
    const dia = b.dias[di];
    const slot = dia.slots[Math.min(Math.max((meta.nro || 1) - 1, 0), SERVICIOS_POR_DIA - 1)];
    switch (meta.categoria) {
      case 'TAXIS': slot.taxis += m.monto; break;
      case 'INSUMOS': slot.insumos += m.monto; break;
      case 'KITS': slot.kits += 1; break;
      case 'FUNDAS': slot.fundas += 1; break;
      case 'ADELANTO': dia.adelanto += m.monto; break;
      case 'DESCUENTO':
        dia.descuento += m.monto;
        dia.razonesDescuento.push(`-S/ ${Math.round(m.monto * 100) / 100}: ${razonDescuento(m.concepto)}${meta.nro ? ` (${meta.nro}° servicio)` : ''}`);
        break;
      case 'BONO': dia.bono += m.monto; break;
    }
  }
  if (sinOperarioCaja) avisos.push(`${sinOperarioCaja} gasto(s) de Caja sin operario no se incluyeron.`);

  const lista = [...bloques.values()].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  return { bloques: lista, avisos };
};

const desplazarFormula = (f: string, delta: number) =>
  f.replace(/(\$?[A-Z]{1,3})(\$?)(\d+)/g, (_m, col: string, abs: string, row: string) => (abs ? `${col}${abs}${row}` : `${col}${Number(row) + delta}`));

/** Construye el libro a partir de la plantilla (ExcelJS se pasa como parámetro para poder cargarlo bajo demanda). */
export const construirLibro = async (ExcelJS: any, plantilla: ArrayBuffer | Uint8Array, datos: DatosSemana) => {
  const { bloques, avisos } = armarBloques(datos);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(plantilla as any);
  const ws = wb.worksheets[0];
  ws.name = 'Semana';

  const total = Math.max(bloques.length, 1);

  // 1) Clonar el bloque base (estilos, fórmulas, combinaciones) para cada operario
  const merges: string[] = (ws.model.merges || []).filter((r: string) => {
    const fila = Number(r.match(/\d+/)![0]);
    return fila >= FILA_INICIO && fila < FILA_INICIO + FILAS_BLOQUE;
  });
  for (let i = 1; i < total; i++) {
    const delta = PASO_BLOQUE * i;
    for (let r = FILA_INICIO; r < FILA_INICIO + FILAS_BLOQUE; r++) {
      const fila = ws.getRow(r);
      ws.getRow(r + delta).height = fila.height;
      for (let c = 1; c <= ULTIMA_COL; c++) {
        const src = ws.getCell(r, c);
        const dst = ws.getCell(r + delta, c);
        dst.style = { ...src.style };
        if (src.type === ExcelJS.ValueType.Merge) continue; // las celdas "esclavas" no llevan valor propio
        const v = src.value;
        if (v && typeof v === 'object' && 'formula' in v) dst.value = { formula: desplazarFormula(v.formula, delta) };
        else if (v !== null && v !== undefined) dst.value = v;
      }
    }
    for (const rango of merges) {
      ws.mergeCells(rango.replace(/([A-Z]+)(\d+)/g, (_m, col: string, row: string) => `${col}${Number(row) + delta}`));
    }
  }

  // Pago por punto configurable (la plantilla trae 40): se reemplaza en las fórmulas de SUELDO
  const pago = datos.pagoPorPunto && datos.pagoPorPunto > 0 ? datos.pagoPorPunto : PAGO_POR_PUNTO_DEFAULT;
  if (pago !== 40) {
    ws.eachRow((fila: any) =>
      fila.eachCell((cell: any) => {
        const v = cell.value;
        if (v && typeof v === 'object' && typeof v.formula === 'string' && /\*40\)/.test(v.formula)) {
          cell.value = { formula: v.formula.replace(/\*40\)/g, `*${pago})`) };
        }
      })
    );
  }

  // 2) Encabezado de la semana
  const domingo = sumarDias(datos.lunes, 6);
  ws.getCell(2, 2).value = `LUN ${etiquetaFecha(datos.lunes)} - DOM ${etiquetaFecha(domingo)}`;
  for (let d = 0; d < 7; d++) {
    ws.getCell(2, COL_DIA0 + ANCHO_DIA * d).value = `${DIAS[d]} ${etiquetaFecha(sumarDias(datos.lunes, d))}`;
  }

  // 3) Datos por operario
  bloques.forEach((b, i) => {
    const h = FILA_INICIO + PASO_BLOQUE * i;
    ws.getCell(h + 5, 2).value = i + 1;
    ws.getCell(h + 20, 2).value = b.nombre;
    b.dias.forEach((dia, d) => {
      const c0 = COL_DIA0 + ANCHO_DIA * d;
      dia.slots.forEach((slot, k) => {
        const fila = h + 2 + 3 * k;
        const poner = (off: number, valor: string | number | undefined) => {
          if (valor === undefined || valor === '' || valor === 0) return;
          ws.getCell(fila, c0 + off).value = valor;
        };
        if (slot.serv) {
          poner(1, (slot.serv.es_rectificacion ? 'RECT. ' : '') + abreviarDistrito(slot.serv.distrito));
          poner(2, Number(slot.serv.precio_final) || 0);
          poner(3, abreviarMetodo(slot.serv.metodo_pago));
          poner(6, Number(slot.serv.monto_extra) || 0);
          poner(10, puntosDeServicio(slot.serv, datos.catalogo || []));
        }
        poner(4, Math.round(slot.taxis * 100) / 100);
        poner(5, Math.round(slot.insumos * 100) / 100);
        poner(8, slot.kits);
        poner(9, slot.fundas);
      });
      const filaTotal = h + 23;
      if (dia.adelanto) ws.getCell(filaTotal, c0).value = Math.round(dia.adelanto * 100) / 100;
      if (dia.descuento) {
        const celda = ws.getCell(filaTotal, c0 + 1);
        celda.value = Math.round(dia.descuento * 100) / 100;
        if (dia.razonesDescuento.length) celda.note = `Descuentos:\n${dia.razonesDescuento.join('\n')}`;
      }
      if (dia.bono) ws.getCell(filaTotal, c0 + 3).value = Math.round(dia.bono * 100) / 100;
    });
  });

  // 4) Hoja aparte con cada descuento y su razón
  const descuentos = datos.movimientos
    .filter(m => m.tipo === 'SALIDA' && leerMetaConcepto(m.concepto).categoria === 'DESCUENTO' && m.fecha >= datos.lunes && m.fecha <= domingo)
    .sort((a, b) => (a.fecha + a.operario).localeCompare(b.fecha + b.operario));
  if (descuentos.length) {
    const hd = wb.addWorksheet('Descuentos');
    hd.columns = [
      { header: 'Fecha', key: 'fecha', width: 12 },
      { header: 'Operario', key: 'operario', width: 16 },
      { header: 'Servicio del día', key: 'nro', width: 15 },
      { header: 'Razón del descuento', key: 'razon', width: 48 },
      { header: 'Monto (S/)', key: 'monto', width: 12 }
    ];
    hd.getRow(1).font = { bold: true };
    for (const m of descuentos) {
      const nro = leerMetaConcepto(m.concepto).nro;
      hd.addRow({
        fecha: m.fecha.split('-').reverse().join('/'),
        operario: sinTildes(m.operario.trim().split(/\s+/)[0] || '').toUpperCase(),
        nro: nro ? `${nro}°` : 'Del día',
        razon: razonDescuento(m.concepto),
        monto: Math.round(m.monto * 100) / 100
      });
    }
    const totalFila = hd.addRow({ razon: 'TOTAL', monto: Math.round(descuentos.reduce((a, m) => a + m.monto, 0) * 100) / 100 });
    totalFila.font = { bold: true };
  }

  wb.calcProperties = { fullCalcOnLoad: true };
  const buffer: ArrayBuffer = await wb.xlsx.writeBuffer();
  return { buffer, avisos, operarios: bloques.length };
};

