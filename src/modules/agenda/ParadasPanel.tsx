import React, { useEffect, useMemo, useState } from 'react';
import { X, Car, Home, Check } from 'lucide-react';
import type { Operario, ServicioAgenda } from '../../types';
import { useEtiquetas, ponerParadaServicio } from '../../integrations/supabase-main/etiquetas';
import { fetchServiciosPorFecha, getServiciosCacheadosPorFecha } from '../../integrations/supabase-main/services';
import { getOperariosCacheados } from '../../integrations/supabase-operators/operators';
import { claveOperario } from '../../utils/taxiServicio';
import {
  MAX_IDA, MAX_VUELTA, SOLO, crearParadasDe, esDeManana, idsOperarios, opcionesTaxi, personasEnGrupo,
  quienesVuelvenDesde, vueltasDesactualizadas, type TipoParada
} from '../../utils/paradas';

interface PanelProps {
  servicio: ServicioAgenda;
  /** Servicios del mismo día (si no incluye a `servicio`, se agrega) */
  servicios: ServicioAgenda[];
  operarios: Operario[];
}

const chip = (activo: boolean, deshabilitado: boolean) =>
  `inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-black transition ${
    activo
      ? 'bg-[#252D38] border-[#00CED1] text-[#F0F4F8]'
      : deshabilitado
        ? 'bg-[#13171C] border-[#252D38] text-[#4A5A70] cursor-not-allowed'
        : 'bg-[#13171C] border-[#2E3847] text-[#C9D4E0] cursor-pointer hover:bg-[#1E2530]'
  }`;

/** Elegir con qué taxi va a la IDA (mañana) y cómo vuelve desde su último servicio. */
export const ParadasPanel: React.FC<PanelProps> = ({ servicio, servicios, operarios }) => {
  const { nombresDe, catalogo } = useEtiquetas();
  const [guardando, setGuardando] = useState(false);
  const delDia = useMemo(
    () => (servicios.some(s => s.id === servicio.id) ? servicios : [...servicios, servicio]).filter(s => s.fecha === servicio.fecha),
    [servicios, servicio]
  );
  const paradasDe = useMemo(() => crearParadasDe(nombresDe), [nombresDe, catalogo]); // eslint-disable-line react-hooks/exhaustive-deps
  const actual = paradasDe(servicio.id);

  const nombre = (id: string) => {
    const o = operarios.find(x => x.id === id);
    return o ? claveOperario(o.nombres || o.nombre_completo || '') : '?';
  };
  const vanIda = idsOperarios(servicio);
  const vuelven = quienesVuelvenDesde(servicio, delDia);
  const pideIda = esDeManana(servicio);
  const pideVuelta = vuelven.length > 0;

  const elegir = async (tipo: TipoParada, grupo: string | null) => {
    if (guardando) return;
    setGuardando(true);
    try {
      await ponerParadaServicio(servicio.id, tipo, grupo);
      // Si este pasó a ser el último servicio, se limpia la VUELTA que quedó en el anterior
      if (tipo === 'VUELTA' && grupo) {
        for (const viejo of vueltasDesactualizadas(delDia, paradasDe)) {
          if (viejo.id !== servicio.id) await ponerParadaServicio(viejo.id, 'VUELTA', null);
        }
      }
    } finally {
      setGuardando(false);
    }
  };

  const fila = (tipo: TipoParada, cuantos: number, max: number) => {
    const elegido = tipo === 'IDA' ? actual.ida : actual.vuelta;
    return opcionesTaxi(tipo, delDia, paradasDe).map(taxi => {
      const ya = personasEnGrupo(tipo, taxi, delDia, paradasDe, servicio.id);
      const activo = elegido === taxi;
      const lleno = !activo && ya + cuantos > max;
      return (
        <button key={taxi} type="button" disabled={lleno || guardando} onClick={() => elegir(tipo, activo ? null : taxi)} className={chip(activo, lleno)}>
          {activo && <Check className="w-3.5 h-3.5 text-[#00CED1]" />}
          {taxi}
          <span className={`text-[10px] ${lleno ? 'text-rose-400' : 'opacity-70'}`}>{ya + (activo ? cuantos : 0)}/{max}</span>
        </button>
      );
    });
  };

  if (!pideIda && !pideVuelta) {
    return (
      <p className="text-[11px] text-[#8A9BB0] p-3 rounded-xl bg-[#13171C] border border-[#252D38]">
        Este servicio no es del 1er turno ni el último del día de su operario, así que no lleva parada de ida ni de vuelta.
      </p>
    );
  }

  return (
    <div className="space-y-3">
      {pideIda && (
        <section className="space-y-2 p-3 rounded-xl bg-[#13171C] border border-[#252D38]">
          <h5 className="text-xs font-black text-amber-400 flex items-center gap-1.5"><Car className="w-4 h-4" />IDA · 1er turno</h5>
          <p className="text-[11px] text-[#8A9BB0]">
            {vanIda.length ? vanIda.map(nombre).join(' y ') : 'Sin operario asignado'} · ¿en qué taxi va? (máx. {MAX_IDA} por taxi)
          </p>
          <div className="flex flex-wrap gap-1.5">
            {fila('IDA', Math.max(1, vanIda.length), MAX_IDA)}
            <button type="button" disabled={guardando} onClick={() => elegir('IDA', null)} className={chip(!actual.ida, false)}>Sin taxi</button>
          </div>
        </section>
      )}

      {pideVuelta && (
        <section className="space-y-2 p-3 rounded-xl bg-[#13171C] border border-[#252D38]">
          <h5 className="text-xs font-black text-[#B197FC] flex items-center gap-1.5"><Home className="w-4 h-4" />VUELTA · último servicio</h5>
          <p className="text-[11px] text-[#8A9BB0]">
            Regresa{vuelven.length > 1 ? 'n' : ''} desde aquí: <b className="text-[#F0F4F8]">{vuelven.map(nombre).join(' y ')}</b> · solo o en taxi con máx. {MAX_VUELTA} personas
          </p>
          <div className="flex flex-wrap gap-1.5">
            <button type="button" disabled={guardando} onClick={() => elegir('VUELTA', actual.vuelta === SOLO ? null : SOLO)} className={chip(actual.vuelta === SOLO, false)}>
              {actual.vuelta === SOLO && <Check className="w-3.5 h-3.5 text-[#00CED1]" />}🚶 Vuelve solo
            </button>
            {fila('VUELTA', vuelven.length, MAX_VUELTA)}
          </div>
        </section>
      )}
    </div>
  );
};

interface SheetProps {
  servicio: ServicioAgenda;
  onClose: () => void;
}

/** Hoja que aparece justo después de agendar, para dejar lista la ida y la vuelta. */
export const ParadasSheet: React.FC<SheetProps> = ({ servicio, onClose }) => {
  const [servicios, setServicios] = useState<ServicioAgenda[]>(() => getServiciosCacheadosPorFecha(servicio.fecha));
  const operarios = useMemo(() => getOperariosCacheados(), []);
  useEffect(() => {
    let vigente = true;
    fetchServiciosPorFecha(servicio.fecha).then(l => { if (vigente) setServicios(l); }).catch(() => {});
    return () => { vigente = false; };
  }, [servicio.fecha]);

  return (
    <div className="fixed inset-0 z-[75] flex items-end sm:items-center justify-center bg-black/70 p-0 sm:p-4" onClick={onClose}>
      <div className="w-full sm:max-w-sm bg-[#181D22] border border-[#2E3847] rounded-t-3xl sm:rounded-2xl p-4 space-y-3 shadow-2xl max-h-[85vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h4 className="text-sm font-black text-[#F0F4F8]">Paradas de ida y vuelta</h4>
            <p className="text-[11px] text-[#8A9BB0] truncate">{servicio.cliente_nombre} · {servicio.distrito} · {servicio.horario}</p>
          </div>
          <button type="button" onClick={onClose} className="text-[#8A9BB0] hover:text-[#F0F4F8] cursor-pointer p-1" aria-label="Cerrar"><X className="w-5 h-5" /></button>
        </div>
        <ParadasPanel servicio={servicio} servicios={servicios} operarios={operarios} />
        <button type="button" onClick={onClose} className="w-full py-2 rounded-xl bg-[#00CED1]/15 border border-[#00CED1]/40 text-[#00CED1] text-xs font-black cursor-pointer">Listo</button>
      </div>
    </div>
  );
};
