import { fetchMovimientos } from '../../integrations/supabase-main/caja';
import { fetchServiciosEnRango } from '../../integrations/supabase-main/services';
import { fetchOperarios } from '../../integrations/supabase-operators/operators';
import { descargarArchivo } from '../../utils/descargarArchivo';
import { sincronizarConfig } from '../../integrations/supabase-main/config';
import { construirLibro, lunesDeSemana, sumarDias, TODOS_LOS_ESTADOS, FiltroEstados } from './reporteSemanalCore';
import { getCatalogoPersonalizado, getPagoPorPunto } from '../../integrations/supabase-main/services';

export { lunesDeSemana } from './reporteSemanalCore';

/** Descarga el Excel de la semana que contiene la fecha dada. */
export const descargarReporteSemanal = async (fechaReferencia: string, estados: FiltroEstados = TODOS_LOS_ESTADOS) => {
  await sincronizarConfig(); // puntos y pago por punto al día, vengan de donde vengan
  const lunes = lunesDeSemana(fechaReferencia);
  const domingo = sumarDias(lunes, 6);
  const [servicios, movimientos, operarios, ExcelJS, plantilla] = await Promise.all([
    fetchServiciosEnRango(lunes, domingo),
    fetchMovimientos(lunes, domingo),
    fetchOperarios(),
    import('exceljs').then(m => m.default),
    fetch(`${import.meta.env.BASE_URL}plantilla-reportes.xlsx`).then(r => {
      if (!r.ok) throw new Error('No se encontró la plantilla del reporte semanal');
      return r.arrayBuffer();
    })
  ]);

  const res = await construirLibro(ExcelJS, plantilla, { lunes, servicios, movimientos, operarios, estados, catalogo: getCatalogoPersonalizado(), pagoPorPunto: getPagoPorPunto() });
  const blob = new Blob([res.buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  await descargarArchivo(blob, `REPORTE_SEMANAL_SUMAQ_${lunes.replace(/-/g, '')}.xlsx`);
  return { ...res, lunes, domingo };
};
