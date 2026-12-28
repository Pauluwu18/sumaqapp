import React, { useEffect, useMemo, useState } from 'react';
import { Award, ChevronDown, RefreshCw } from 'lucide-react';
import type { Operario, ServicioAgenda } from '../../types';
import { fetchServiciosEnRango, getServiciosCacheadosPorFecha, getCatalogoPersonalizado, getPagoPorPunto } from '../../integrations/supabase-main/services';
import { fetchMovimientos, getMovimientosCacheados, leerMetaConcepto, suscribirCaja, type MovimientoCaja } from '../../integrations/supabase-main/caja';
import { fetchOperarios, getOperariosCacheados } from '../../integrations/supabase-operators/operators';
import { subscribeToServiciosRealtime } from '../../integrations/supabase-main/services';
import { puntosDeServicio } from '../../utils/puntos';
import { claveOperario } from '../../utils/taxiServicio';
import { lunesDeSemana, sumarDias } from './reporteSemanalCore';
import { razonDescuento } from '../../utils/descuentos';

// =========================================================================
// PUNTOS Y SUELDO DE LA SEMANA
// Cada servicio TERMINADO suma sus puntos al operario. Sueldo = puntos × pago por punto
// (S/ 40 por defecto, se cambia en Servicios), menos adelantos y descuentos, más bonos de Caja.
// =========================================================================

interface Fila {
  nombre: string;
  terminados: number;
  puntos: number;
  bruto: number;
  adelantos: number;
  descuentos: number;
  /** Cada descuento con su día y su razón (tardanza, daño…) */
  detalleDescuentos: { fecha: string; monto: number; razon: string; nro?: number }[];
  bonos: number;
  neto: number;
}

const idsDe = (s: ServicioAgenda): string[] =>
  s.operario_ids?.length ? s.operario_ids : s.operario_id ? [s.operario_id] : [];

const soles = (n: number) => `S/ ${n.toFixed(2)}`;
const etiquetaDia = (iso: string) => new Date(iso + 'T12:00:00').toLocaleDateString('es-PE', { weekday: 'short', day: 'numeric' });
const etiqueta = (iso: string) => new Date(iso + 'T12:00:00').toLocaleDateString('es-PE', { day: 'numeric', month: 'short' });

export const calcularSueldos = (
  servicios: ServicioAgenda[],
  movimientos: MovimientoCaja[],
  operarios: Operario[],
  pago: number
): Fila[] => {
  const catalogo = getCatalogoPersonalizado();
  const filas = new Map<string, Fila>();
  const fila = (nombre: string) => {
    const k = claveOperario(nombre);
    if (!filas.has(k)) filas.set(k, { nombre: nombre.split(' ')[0], terminados: 0, puntos: 0, bruto: 0, adelantos: 0, descuentos: 0, detalleDescuentos: [], bonos: 0, neto: 0 });
    return filas.get(k)!;
  };

  for (const s of servicios) {
    if (s.estado !== 'COMPLETADO') continue;
    // Igual que el Excel semanal: los puntos van al operario asignado (el primero)
    const op = idsDe(s).map(id => operarios.find(o => o.id === id)).find(Boolean) || s.operarios?.[0];
    if (!op) continue;
    const f = fila(op.nombres || op.nombre_completo || '');
    f.terminados += 1;
    f.puntos += puntosDeServicio(s, catalogo);
  }

  for (const m of movimientos) {
    if (m.tipo !== 'SALIDA' || !m.operario.trim()) continue;
    const { categoria: cat, nro } = leerMetaConcepto(m.concepto);
    if (cat === 'ADELANTO') fila(m.operario).adelantos += m.monto;
    else if (cat === 'DESCUENTO') {
      const f = fila(m.operario);
      f.descuentos += m.monto;
      f.detalleDescuentos.push({ fecha: m.fecha, monto: m.monto, razon: razonDescuento(m.concepto), nro });
    }
    else if (cat === 'BONO') fila(m.operario).bonos += m.monto;
  }

  return [...filas.values()]
    .map(f => {
      const puntos = Math.round(f.puntos * 100) / 100;
      const bruto = Math.round(puntos * pago * 100) / 100;
      return { ...f, puntos, bruto, neto: Math.round((bruto - f.adelantos - f.descuentos + f.bonos) * 100) / 100 };
    })
    .sort((a, b) => b.puntos - a.puntos || a.nombre.localeCompare(b.nombre, 'es'));
};

export const SueldosSemana: React.FC<{ fecha: string }> = ({ fecha }) => {
  const lunes = lunesDeSemana(fecha);
  const domingo = sumarDias(lunes, 6);
  const [abierto, setAbierto] = useState(false);
  const [cargando, setCargando] = useState(false);
  const [datos, setDatos] = useState<{ servicios: ServicioAgenda[]; movimientos: MovimientoCaja[]; operarios: Operario[] }>({
    servicios: [],
    movimientos: [],
    operarios: getOperariosCacheados()
  });

  useEffect(() => {
    if (!abierto) return;
    let vigente = true;
    // Primero lo guardado en el teléfono (al instante); luego lo de Supabase
    setDatos({
      servicios: Array.from({ length: 7 }, (_, i) => getServiciosCacheadosPorFecha(sumarDias(lunes, i))).flat(),
      movimientos: getMovimientosCacheados(lunes, domingo),
      operarios: getOperariosCacheados()
    });
    const cargar = async () => {
      setCargando(true);
      try {
        const [servicios, movimientos, operarios] = await Promise.all([
          fetchServiciosEnRango(lunes, domingo),
          fetchMovimientos(lunes, domingo),
          fetchOperarios()
        ]);
        if (vigente) setDatos({ servicios, movimientos, operarios });
      } finally {
        if (vigente) setCargando(false);
      }
    };
    cargar();
    const q1 = suscribirCaja(cargar);
    const q2 = subscribeToServiciosRealtime(cargar);
    return () => {
      vigente = false;
      q1();
      q2();
    };
  }, [abierto, lunes, domingo]);

  const pago = getPagoPorPunto();
  const filas = useMemo(() => calcularSueldos(datos.servicios, datos.movimientos, datos.operarios, pago), [datos, pago]);
  const total = filas.reduce((a, f) => a + f.neto, 0);

  return (
    <section className="bg-[#13171C] border border-[#252D38] rounded-2xl">
      <button type="button" onClick={() => setAbierto(a => !a)} className="w-full flex items-center justify-between gap-2 p-4 cursor-pointer">
        <span className="flex items-center gap-2 text-left">
          <Award className="w-5 h-5 text-amber-400" />
          <span>
            <span className="block text-sm font-black text-[#F0F4F8]">Puntos y sueldos de la semana</span>
            <span className="block text-[10px] text-[#8A9BB0]">
              {etiqueta(lunes)} – {etiqueta(domingo)} · S/ {pago} por punto · solo servicios terminados
            </span>
          </span>
        </span>
        <ChevronDown className={`w-4 h-4 text-[#8A9BB0] transition ${abierto ? 'rotate-180' : ''}`} />
      </button>

      {abierto && (
        <div className="px-4 pb-4 space-y-2">
          {cargando && filas.length === 0 ? (
            <p className="text-xs text-[#8A9BB0] flex items-center gap-1.5"><RefreshCw className="w-3.5 h-3.5 animate-spin" /> Calculando…</p>
          ) : filas.length === 0 ? (
            <p className="text-xs text-[#8A9BB0]">Aún no hay servicios terminados esta semana.</p>
          ) : (
            <>
              {filas.map(f => (
                <div key={f.nombre} className="rounded-xl bg-[#181D22] border border-[#252D38] px-3 py-2">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-xs font-black text-[#F0F4F8] uppercase">{f.nombre}</span>
                    <span className="text-sm font-black text-emerald-400">{soles(f.neto)}</span>
                  </div>
                  <p className="text-[10.5px] text-[#8A9BB0]">
                    {f.terminados} servicio{f.terminados === 1 ? '' : 's'} · <b className="text-amber-400">{f.puntos} pts</b> × S/ {pago} = {soles(f.bruto)}
                    {f.adelantos > 0 && <> · adelantos −{soles(f.adelantos)}</>}
                    {f.descuentos > 0 && <> · descuentos −{soles(f.descuentos)}</>}
                    {f.bonos > 0 && <> · bonos +{soles(f.bonos)}</>}
                  </p>
                  {f.detalleDescuentos.length > 0 && (
                    <ul className="mt-1 space-y-0.5">
                      {[...f.detalleDescuentos].sort((a, b) => a.fecha.localeCompare(b.fecha)).map((d, i) => (
                        <li key={i} className="text-[10.5px] text-rose-300">
                          −{soles(d.monto)} · {d.razon} <span className="text-[#8A9BB0]">({etiquetaDia(d.fecha)}{d.nro ? `, ${d.nro}° servicio` : ''})</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              ))}
              <div className="flex justify-between px-1 pt-1 text-xs font-black">
                <span className="text-[#8A9BB0]">Total a pagar</span>
                <span className="text-[#F0F4F8]">{soles(total)}</span>
              </div>
            </>
          )}
        </div>
      )}
    </section>
  );
};
