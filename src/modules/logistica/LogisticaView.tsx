import React, { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Trash2, Zap, ListChecks } from 'lucide-react';
import { fetchMovimientos, getMovimientosCacheados, eliminarMovimiento, suscribirCaja, type MovimientoCaja } from '../../integrations/supabase-main/caja';
import { hoyLima } from '../../integrations/supabase-main/asistencia';
import { ReglasDescuentoPanel } from '../settings/ReglasDescuento';
import { aDescuento, esDescuento, soles } from '../../utils/descuentos';
import { esDescuentoAutomatico } from '../../utils/descuentosAnulados';
import { lunesDeSemana, sumarDias } from '../caja/reporteSemanalCore';

const etiquetaDia = (iso: string) =>
  new Date(iso + 'T12:00:00').toLocaleDateString('es-PE', { weekday: 'short', day: 'numeric', month: 'short' });

/**
 * Personas › Logística: reglas de descuentos (automático por tardanza y montos por razón)
 * y la lista de descuentos de la semana con su razón, para revisarlos o anularlos.
 */
export const LogisticaView: React.FC = () => {
  const [lunes, setLunes] = useState(() => lunesDeSemana(hoyLima()));
  const domingo = sumarDias(lunes, 6);
  const [movs, setMovs] = useState<MovimientoCaja[]>(() => getMovimientosCacheados(lunes, domingo));
  const [aviso, setAviso] = useState('');

  useEffect(() => {
    let vivo = true;
    setMovs(getMovimientosCacheados(lunes, domingo));
    const cargar = () => fetchMovimientos(lunes, domingo).then(l => vivo && setMovs(l)).catch(() => {});
    cargar();
    const quitar = suscribirCaja(cargar);
    return () => { vivo = false; quitar(); };
  }, [lunes, domingo]);

  const descuentos = useMemo(
    () => movs.filter(esDescuento).sort((a, b) => (b.fecha + b.hora).localeCompare(a.fecha + a.hora)),
    [movs]
  );
  const total = descuentos.reduce((a, m) => a + m.monto, 0);

  const anular = async (m: MovimientoCaja) => {
    const d = aDescuento(m);
    if (!window.confirm(`¿Quitar el descuento de ${soles(d.monto)} a ${m.operario} (${d.razon})?${esDescuentoAutomatico(m.id) ? ' No se volverá a poner solo.' : ''}`)) return;
    await eliminarMovimiento(m);
    setMovs(getMovimientosCacheados(lunes, domingo));
    setAviso('Descuento quitado');
    setTimeout(() => setAviso(''), 2000);
  };

  return (
    <div className="space-y-3.5">
      <ReglasDescuentoPanel />

      <div className="bg-[#181D22] p-4 rounded-2xl border border-[#252D38] space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-extrabold text-xs text-[#F0F4F8] flex items-center gap-1.5"><ListChecks className="w-4 h-4 text-rose-400" />Descuentos de la semana</h3>
          <div className="flex items-center gap-1">
            <button type="button" onClick={() => setLunes(sumarDias(lunes, -7))} className="p-1.5 rounded-lg bg-[#111418] border border-[#252D38] text-[#8A9BB0] cursor-pointer" aria-label="Semana anterior"><ChevronLeft className="w-3.5 h-3.5" /></button>
            <span className="text-[10.5px] font-bold text-[#8A9BB0] px-1">{etiquetaDia(lunes)} – {etiquetaDia(domingo)}</span>
            <button type="button" onClick={() => setLunes(sumarDias(lunes, 7))} className="p-1.5 rounded-lg bg-[#111418] border border-[#252D38] text-[#8A9BB0] cursor-pointer" aria-label="Semana siguiente"><ChevronRight className="w-3.5 h-3.5" /></button>
          </div>
        </div>
        {aviso && <p className="text-[11px] font-bold text-emerald-400">{aviso}</p>}
        {descuentos.length === 0 ? (
          <p className="text-[11px] text-[#8A9BB0]">No hay descuentos esta semana.</p>
        ) : (
          <>
            {descuentos.map(m => {
              const d = aDescuento(m);
              return (
                <div key={m.id} className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-[#111418] border border-[#252D38]">
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-[#F0F4F8] truncate">
                      {m.operario} <span className="text-rose-400 font-black">−{soles(m.monto)}</span>
                    </p>
                    <p className="text-[10.5px] text-[#8A9BB0]">
                      {etiquetaDia(m.fecha)}{d.nro ? ` · ${d.nro}° servicio` : ''} · {d.razon}
                      {esDescuentoAutomatico(m.id) && <span className="ml-1 inline-flex items-center gap-0.5 text-rose-300"><Zap className="w-3 h-3" />automático</span>}
                    </p>
                  </div>
                  <button type="button" onClick={() => anular(m)} className="p-1.5 rounded-lg bg-[#0A0E11] border border-[#2E3847] text-red-400 shrink-0 cursor-pointer" aria-label="Quitar descuento"><Trash2 className="w-3.5 h-3.5" /></button>
                </div>
              );
            })}
            <div className="flex justify-between px-1 text-xs font-black">
              <span className="text-[#8A9BB0]">Total descontado</span>
              <span className="text-rose-400">−{soles(total)}</span>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
