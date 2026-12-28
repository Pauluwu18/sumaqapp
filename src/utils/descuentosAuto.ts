import { useEffect } from 'react';
import { listarAsistencias, obtenerHoraLimite, horaLima, hoyLima } from '../integrations/supabase-main/asistencia';
import { fetchServiciosPorFecha } from '../integrations/supabase-main/services';
import { fetchMovimientos, guardarMovimiento, horaLocalAhora, type MovimientoCaja } from '../integrations/supabase-main/caja';
import { fetchOperarios } from '../integrations/supabase-operators/operators';
import { ordenTurno } from './businessRules';
import { nombreOperario, nroServicioDelOperario } from './taxiServicio';
import { armarConceptoDescuento, leerReglasDescuento, minutosTarde, montoPorTardanza, primerServicioDelOperario } from './descuentos';
import { idDescuentoAutoTardanza, leerAnulados } from './descuentosAnulados';

// =========================================================================
// DESCUENTO AUTOMÁTICO POR TARDANZA (Personas › Logística)
// Cuando un operario marca su llegada tarde (QR o manual), se crea solo el
// descuento en Caja según los tramos de minutos, ligado a su primer servicio.
// * Un id fijo por operario y día: aunque lo revisen dos celulares, no se duplica.
// * Si alguien lo borra (tardanza justificada), queda anulado y no se vuelve a crear.
// * Corre mientras Agenda Sumaq esté abierta en algún celular o PC.
// =========================================================================

let corriendo = false;

export const aplicarDescuentosAutomaticos = async (fecha = hoyLima()): Promise<MovimientoCaja[]> => {
  const reglas = leerReglasDescuento();
  if (!reglas.auto.tardanza || (reglas.auto.desde && fecha < reglas.auto.desde) || corriendo) return [];
  corriendo = true;
  const creados: MovimientoCaja[] = [];
  try {
    const asistencias = (await listarAsistencias(fecha, fecha)).filter(a => a.tardanza);
    if (!asistencias.length) return [];
    const [limite, servicios, movimientos, operarios] = await Promise.all([
      obtenerHoraLimite(),
      fetchServiciosPorFecha(fecha),
      fetchMovimientos(fecha),
      fetchOperarios()
    ]);
    const anulados = new Set(leerAnulados());
    const existentes = new Set(movimientos.map(m => m.id));

    for (const a of asistencias) {
      const id = idDescuentoAutoTardanza(fecha, a.operario_id);
      if (anulados.has(id) || existentes.has(id)) continue;
      const minutos = minutosTarde(a.hora, limite);
      const monto = montoPorTardanza(minutos, reglas);
      if (minutos <= 0 || monto <= 0) continue;

      const primero = primerServicioDelOperario(a.operario_id, servicios);
      if (reglas.auto.soloPrimerTurno && (!primero || ordenTurno(primero.horario) !== 0)) continue;

      const op = operarios.find(o => o.id === a.operario_id);
      const nombre = (op ? nombreOperario(op) : a.operario_nombre).trim();
      if (!nombre) continue;
      const nro = primero ? nroServicioDelOperario(primero, a.operario_id, servicios) : undefined;
      const ahora = new Date();
      const mov: MovimientoCaja = {
        id,
        fecha,
        hora: horaLocalAhora(ahora),
        tipo: 'SALIDA',
        monto,
        operario: nombre,
        concepto: armarConceptoDescuento('Tardanza', `automático · llegó ${horaLima(a.hora)}, ${minutos} min tarde`, nro, primero?.cliente_nombre),
        metodo_pago: 'Efectivo',
        foto_url: '',
        tiene_foto: false,
        registrado_por: 'Automático',
        created_at: ahora.toISOString()
      };
      creados.push(await guardarMovimiento(mov));
    }
  } catch (e) {
    console.warn('No se pudieron revisar las tardanzas para el descuento automático:', e);
  } finally {
    corriendo = false;
  }
  return creados;
};

/** Revisa cada minuto (con la app visible) si hay tardanzas nuevas para descontar. */
export const useDescuentosAutomaticos = (activo: boolean) => {
  useEffect(() => {
    if (!activo) return;
    const revisar = () => {
      if (document.visibilityState === 'visible') void aplicarDescuentosAutomaticos();
    };
    revisar();
    const t = window.setInterval(revisar, 60000);
    document.addEventListener('visibilitychange', revisar);
    window.addEventListener('online', revisar);
    return () => {
      window.clearInterval(t);
      document.removeEventListener('visibilitychange', revisar);
      window.removeEventListener('online', revisar);
    };
  }, [activo]);
};
