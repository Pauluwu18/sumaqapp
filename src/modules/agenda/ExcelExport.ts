import * as XLSX from 'xlsx';
import { descargarArchivo } from '../../utils/descargarArchivo';
import { ServicioAgenda } from '../../types';
import { formatearFechaEspanol } from '../../utils/whatsapp';
import { TURNOS, normalizarTurno } from '../../utils/businessRules';

export const exportarAgendaExcel = (servicios: ServicioAgenda[], fechaStr: string) => {
  const fechaBonita = formatearFechaEspanol(fechaStr) || fechaStr;
  const titulo = `Agenda del Día — ${fechaBonita}`;

  // Solo los turnos que tienen servicios (siempre al menos el 1er turno)
  const grupos = TURNOS
    .map(t => ({ turno: t, lista: servicios.filter(s => normalizarTurno(s.horario) === t) }))
    .filter((g, i) => g.lista.length > 0 || i === 0);

  const maxRows = Math.max(...grupos.map(g => g.lista.length), 1);
  const colsPorTurno = 7;
  const totalCols = 2 + grupos.length * colsPorTurno;

  const filaTitulo: any[] = [titulo];
  for (let c = 1; c < totalCols; c++) filaTitulo.push('');

  const filaTurnos: any[] = ['', ''];
  grupos.forEach(g => {
    filaTurnos.push(g.turno.toUpperCase());
    for (let c = 1; c < colsPorTurno; c++) filaTurnos.push('');
  });

  const filaColumnas: any[] = ['MOVILIDAD', 'OPERARIO'];
  grupos.forEach(() => filaColumnas.push('Cliente', 'Teléfono', 'Distrito', 'Monto (S/)', 'Extra (S/)', 'Método Pago', 'Ingreso Total'));

  const aoa: any[][] = [filaTitulo, filaTurnos, filaColumnas];

  for (let i = 0; i < maxRows; i++) {
    const anyS = grupos.map(g => g.lista[i]).find(Boolean);
    const movilidad = anyS?.van_nombre || (anyS?.es_taxi ? 'TAXI 1' : 'Sin movilidad');
    const operarioNombre = anyS?.operarios && anyS.operarios.length > 0
      ? anyS.operarios.map(o => o.nombres || o.nombre_completo).join(', ')
      : 'Sin asignar';

    const row: any[] = [movilidad, operarioNombre];
    grupos.forEach(g => {
      const s = g.lista[i];
      row.push(
        s ? s.cliente_nombre : '',
        s ? s.telefono : '',
        s ? s.distrito : '',
        s ? Number(s.precio_final) || 0 : '',
        s && s.monto_extra ? Number(s.monto_extra) : '',
        s ? s.metodo_pago : '',
        s ? (Number(s.precio_final) || 0) + (Number(s.monto_extra) || 0) : ''
      );
    });
    aoa.push(row);
  }

  const worksheet = XLSX.utils.aoa_to_sheet(aoa);

  worksheet['!cols'] = [{ wch: 14 }, { wch: 28 }];
  grupos.forEach(() => worksheet['!cols']!.push({ wch: 22 }, { wch: 12 }, { wch: 18 }, { wch: 11 }, { wch: 10 }, { wch: 14 }, { wch: 12 }));

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Agenda');

  const cleanDate = fechaStr.replace(/-/g, '');
  const bytes = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' });
  void descargarArchivo(new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), `SUMAQ_Agenda_${cleanDate}.xlsx`);
};
