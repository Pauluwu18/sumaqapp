import * as XLSX from 'xlsx';
import { descargarArchivo } from '../../utils/descargarArchivo';
import { MovimientoCaja, calcularTotales, limpiarConcepto } from '../../integrations/supabase-main/caja';

const fechaPeru = (iso: string) => {
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
};

export const exportarCajaExcel = (movimientos: MovimientoCaja[], desde: string, hasta: string) => {
  const rango = desde === hasta ? fechaPeru(desde) : `${fechaPeru(desde)} al ${fechaPeru(hasta)}`;
  const wb = XLSX.utils.book_new();

  // ---------- Hoja 1: Movimientos ----------
  const cabecera = ['Fecha', 'Hora', 'Tipo', 'Entrada (S/)', 'Salida (S/)', 'Operario', 'Concepto', 'Método de pago', 'Registrado por', 'Foto'];
  const aoa: any[][] = [[`Reporte de Caja SUMAQ — ${rango}`], [], cabecera];

  for (const m of movimientos) {
    aoa.push([
      fechaPeru(m.fecha),
      m.hora,
      m.tipo,
      m.tipo === 'ENTRADA' ? m.monto : '',
      m.tipo === 'SALIDA' ? m.monto : '',
      m.operario,
      limpiarConcepto(m.concepto),
      m.metodo_pago,
      m.registrado_por,
      m.foto_url ? 'Ver foto' : m.tiene_foto ? 'Pendiente de subir' : ''
    ]);
  }

  const t = calcularTotales(movimientos);
  aoa.push([]);
  aoa.push(['', '', 'TOTAL ENTRADAS', t.entradas]);
  aoa.push(['', '', 'TOTAL SALIDAS', '', t.salidas]);
  aoa.push(['', '', 'SALDO EN CAJA', t.saldo]);

  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!merges'] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: cabecera.length - 1 } }];
  ws['!cols'] = [
    { wch: 11 }, { wch: 7 }, { wch: 16 }, { wch: 13 }, { wch: 13 },
    { wch: 20 }, { wch: 32 }, { wch: 15 }, { wch: 15 }, { wch: 18 }
  ];

  // Enlace clicable a la foto en Supabase
  movimientos.forEach((m, i) => {
    if (!m.foto_url) return;
    const ref = XLSX.utils.encode_cell({ r: 3 + i, c: 9 });
    if (ws[ref]) ws[ref].l = { Target: m.foto_url, Tooltip: 'Abrir foto del comprobante' };
  });

  // Formato de moneda en columnas de montos
  const rangoHoja = XLSX.utils.decode_range(ws['!ref'] || 'A1');
  for (let r = 3; r <= rangoHoja.e.r; r++) {
    for (const c of [3, 4]) {
      const cell = ws[XLSX.utils.encode_cell({ r, c })];
      if (cell && typeof cell.v === 'number') cell.z = '"S/ "#,##0.00';
    }
  }
  XLSX.utils.book_append_sheet(wb, ws, 'Movimientos');

  // ---------- Hoja 2: Resumen por día ----------
  const porDia = new Map<string, MovimientoCaja[]>();
  for (const m of movimientos) {
    if (!porDia.has(m.fecha)) porDia.set(m.fecha, []);
    porDia.get(m.fecha)!.push(m);
  }
  const resumen: any[][] = [['Fecha', 'N° entradas', 'Total entradas (S/)', 'N° salidas', 'Total salidas (S/)', 'Saldo del día (S/)']];
  for (const [fecha, lista] of [...porDia.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const d = calcularTotales(lista);
    resumen.push([fechaPeru(fecha), d.nEntradas, d.entradas, d.nSalidas, d.salidas, d.saldo]);
  }
  resumen.push(['TOTAL', t.nEntradas, t.entradas, t.nSalidas, t.salidas, t.saldo]);
  const ws2 = XLSX.utils.aoa_to_sheet(resumen);
  ws2['!cols'] = [{ wch: 12 }, { wch: 12 }, { wch: 18 }, { wch: 11 }, { wch: 17 }, { wch: 17 }];
  XLSX.utils.book_append_sheet(wb, ws2, 'Resumen por día');

  const nombre = desde === hasta ? `Caja_SUMAQ_${desde}.xlsx` : `Caja_SUMAQ_${desde}_a_${hasta}.xlsx`;
  const bytes = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  void descargarArchivo(new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), nombre);
};
