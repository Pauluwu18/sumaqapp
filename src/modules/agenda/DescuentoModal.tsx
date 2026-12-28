import React, { useEffect, useMemo, useRef, useState } from 'react';
import { X, MinusCircle, Check, Clock } from 'lucide-react';
import type { Operario, ServicioAgenda } from '../../types';
import { guardarMovimiento, nuevoIdMovimiento, horaLocalAhora, type MovimientoCaja } from '../../integrations/supabase-main/caja';
import { listarAsistencias, obtenerHoraLimite, horaLima } from '../../integrations/supabase-main/asistencia';
import { nroServicioDelOperario, nombreOperario } from '../../utils/taxiServicio';
import {
  MOTIVO_TARDANZA, armarConceptoDescuento, leerReglasDescuento, minutosTarde, montoPorTardanza, soles, type DescuentoAplicado
} from '../../utils/descuentos';

interface Props {
  /** Servicio al que se liga el descuento (si no hay, queda para el día del operario) */
  servicio?: ServicioAgenda | null;
  serviciosDelDia: ServicioAgenda[];
  operarios: Operario[];
  fecha: string;
  operarioInicial?: string;
  motivoInicial?: string;
  /** Descuentos ya registrados para este servicio (para avisar y no duplicar) */
  yaAplicados?: DescuentoAplicado[];
  onClose: () => void;
  onGuardado: (mov: MovimientoCaja) => void;
}

const usuarioActual = (): string => {
  try {
    return JSON.parse(localStorage.getItem('sumaq_auth_user') || 'null')?.username || '';
  } catch {
    return '';
  }
};

const idsDe = (s?: ServicioAgenda | null): string[] =>
  !s ? [] : s.operario_ids?.length ? s.operario_ids : s.operario_id ? [s.operario_id] : [];

/**
 * Aplicar un descuento al operario (tardanza, falta, daño…). Se guarda en Caja como SALIDA con
 * casilla Descuento y el número de servicio del día, así sale como nota en el servicio y en reportes.
 */
export const DescuentoModal: React.FC<Props> = ({
  servicio, serviciosDelDia, operarios, fecha, operarioInicial, motivoInicial, yaAplicados = [], onClose, onGuardado
}) => {
  const reglas = useMemo(() => leerReglasDescuento(), []);
  const activos = operarios.filter(o => o.estado === 'ACTIVO');
  const [opId, setOpId] = useState<string>(operarioInicial || idsDe(servicio)[0] || '');
  const [motivoId, setMotivoId] = useState<string>(motivoInicial || '');
  const [monto, setMonto] = useState('');
  const [detalle, setDetalle] = useState('');
  const [llegada, setLlegada] = useState<{ hora: string; minutos: number; tardanza: boolean } | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');
  const montoRef = useRef<HTMLInputElement>(null);

  const motivo = reglas.motivos.find(m => m.id === motivoId);
  const nro = servicio && opId ? nroServicioDelOperario(servicio, opId, serviciosDelDia) : undefined;

  // Llegada del operario ese día (asistencia por QR o manual), para la tardanza
  useEffect(() => {
    let vivo = true;
    setLlegada(null);
    if (!opId) return;
    Promise.all([listarAsistencias(fecha, fecha), obtenerHoraLimite()])
      .then(([lista, limite]) => {
        const a = lista.find(x => x.operario_id === opId);
        if (vivo && a) setLlegada({ hora: horaLima(a.hora), minutos: minutosTarde(a.hora, limite), tardanza: a.tardanza });
      })
      .catch(() => {});
    return () => { vivo = false; };
  }, [opId, fecha]);

  // Al elegir motivo (o al saber la llegada): proponer el monto configurado
  useEffect(() => {
    if (!motivo) return;
    if (motivo.id === MOTIVO_TARDANZA) {
      const sugerido = llegada?.tardanza ? montoPorTardanza(llegada.minutos, reglas) : motivo.monto;
      setMonto(sugerido > 0 ? String(sugerido) : '');
      setDetalle(llegada?.tardanza ? `llegó ${llegada.hora}, ${llegada.minutos} min tarde` : '');
    } else {
      setMonto(motivo.monto > 0 ? String(motivo.monto) : '');
      setDetalle('');
    }
  }, [motivoId, llegada]); // eslint-disable-line react-hooks/exhaustive-deps

  const guardar = async () => {
    if (!motivo) return setError('Elige la razón del descuento');
    const valor = parseFloat(monto.replace(',', '.'));
    if (!valor || valor <= 0) {
      setError('Ingresa el monto del descuento');
      montoRef.current?.focus();
      return;
    }
    const op = operarios.find(o => o.id === opId);
    if (!op) return setError('Elige el operario');
    setGuardando(true);
    setError('');
    const ahora = new Date();
    const mov: MovimientoCaja = {
      id: nuevoIdMovimiento(),
      fecha: servicio?.fecha || fecha,
      hora: horaLocalAhora(ahora),
      tipo: 'SALIDA',
      monto: Math.round(valor * 100) / 100,
      operario: nombreOperario(op).trim(),
      concepto: armarConceptoDescuento(motivo.nombre, detalle, nro, servicio?.cliente_nombre),
      metodo_pago: 'Efectivo',
      foto_url: '',
      tiene_foto: false,
      registrado_por: usuarioActual(),
      created_at: ahora.toISOString()
    };
    try {
      onGuardado(await guardarMovimiento(mov));
    } catch {
      setError('No se pudo guardar. Inténtalo otra vez.');
      setGuardando(false);
    }
  };

  const pill = (activo: boolean) =>
    `px-3 py-1.5 rounded-full border text-xs font-black cursor-pointer ${
      activo ? 'bg-rose-500 text-white border-rose-500' : 'bg-[#111418] text-[#F0F4F8] border-[#2E3847]'
    }`;

  return (
    <div className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center bg-black/75" onClick={onClose}>
      <div className="w-full sm:max-w-md bg-[#181D22] border border-[#2E3847] rounded-t-3xl sm:rounded-2xl p-4 space-y-3.5 max-h-[90vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-sm font-black text-[#F0F4F8] flex items-center gap-1.5">
              <MinusCircle className="w-4 h-4 text-rose-400" /> Descuento al operario
            </h3>
            <p className="text-[11px] text-[#8A9BB0]">
              {servicio ? `${servicio.cliente_nombre} · ${servicio.distrito}` : 'Para el día'} · se guarda en Caja (Descuento) con su razón
            </p>
          </div>
          <button type="button" onClick={onClose} className="text-[#8A9BB0] p-1 cursor-pointer" aria-label="Cerrar">
            <X className="w-5 h-5" />
          </button>
        </div>

        {yaAplicados.length > 0 && (
          <div className="text-[11px] font-bold text-rose-300 bg-rose-950/40 border border-rose-900 rounded-xl px-3 py-2 space-y-0.5">
            <p>Este servicio ya tiene descuento:</p>
            {yaAplicados.map(d => <p key={d.id} className="font-medium">−{soles(d.monto)} · {d.razon}</p>)}
          </div>
        )}

        {/* Operario */}
        <div className="space-y-2">
          <label className="text-[10px] font-black uppercase tracking-wide text-[#8A9BB0]">
            Operario {nro ? <span className="normal-case text-[#00CED1]">· {nro}° servicio del día</span> : null}
          </label>
          <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
            {activos.map(o => (
              <button key={o.id} type="button" onClick={() => setOpId(o.id)} className={pill(opId === o.id)}>
                {nombreOperario(o).split(' ')[0]}
              </button>
            ))}
          </div>
          {llegada && (
            <p className={`text-[11px] font-bold flex items-center gap-1 ${llegada.tardanza ? 'text-amber-400' : 'text-emerald-400'}`}>
              <Clock className="w-3.5 h-3.5" /> Llegó a las {llegada.hora} · {llegada.tardanza ? `${llegada.minutos} min tarde` : 'puntual'}
            </p>
          )}
        </div>

        {/* Razón */}
        <div className="space-y-2">
          <label className="text-[10px] font-black uppercase tracking-wide text-[#8A9BB0]">Razón del descuento</label>
          <div className="flex flex-wrap gap-1.5">
            {reglas.motivos.map(m => (
              <button key={m.id} type="button" onClick={() => setMotivoId(m.id)} className={pill(motivoId === m.id)}>
                {m.nombre}{m.monto > 0 && m.id !== MOTIVO_TARDANZA ? ` · ${soles(m.monto)}` : ''}
              </button>
            ))}
          </div>
          <input
            type="text"
            value={detalle}
            onChange={e => setDetalle(e.target.value)}
            placeholder="Detalle (opcional): ej. llegó 8:50, mancha en el sofá…"
            className="w-full h-10 px-3 text-xs font-bold bg-[#111418] border border-[#2E3847] rounded-xl text-[#F0F4F8] placeholder-[#4A5A70] focus:border-[#00CED1] focus:outline-none"
          />
        </div>

        {/* Monto */}
        <div className="space-y-2">
          <label className="text-[10px] font-black uppercase tracking-wide text-[#8A9BB0]">Monto a descontar</label>
          <div className="flex items-center gap-2">
            <span className="text-lg font-black text-[#8A9BB0]">S/</span>
            <input
              ref={montoRef}
              type="number"
              inputMode="decimal"
              min="0"
              step="0.5"
              value={monto}
              onChange={e => setMonto(e.target.value)}
              placeholder="0"
              className="flex-1 min-w-0 h-12 px-3 text-2xl font-black bg-[#111418] border border-[#2E3847] rounded-xl text-rose-400 focus:border-rose-500 focus:outline-none"
            />
          </div>
          {motivo && !(Number(monto) > 0) && (
            <p className="text-[11px] text-[#8A9BB0]">Puedes dejar un monto fijo para «{motivo.nombre}» en Ajustes › Descuentos y tardanzas.</p>
          )}
        </div>

        {error && <p className="text-[11px] font-bold text-red-400">{error}</p>}

        <button
          type="button"
          onClick={guardar}
          disabled={guardando}
          className="w-full h-12 rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-60 text-white text-sm font-black flex items-center justify-center gap-1.5 cursor-pointer"
        >
          <Check className="w-4 h-4" /> {guardando ? 'Guardando…' : 'Aplicar descuento'}
        </button>
      </div>
    </div>
  );
};
