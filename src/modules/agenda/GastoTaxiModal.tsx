import React, { useMemo, useRef, useState } from 'react';
import { X, Car, Check } from 'lucide-react';
import type { Operario, ServicioAgenda } from '../../types';
import {
  guardarMovimiento,
  nuevoIdMovimiento,
  horaLocalAhora,
  armarConcepto,
  type MovimientoCaja
} from '../../integrations/supabase-main/caja';
import { nroServicioDelOperario, servicioAnteriorDelOperario, nombreOperario } from '../../utils/taxiServicio';

interface Props {
  servicio: ServicioAgenda;
  serviciosDelDia: ServicioAgenda[];
  operarios: Operario[];
  /** Taxi ya registrado para este servicio (para avisar y no duplicar sin querer) */
  yaRegistrado?: number;
  onClose: () => void;
  onGuardado: (mov: MovimientoCaja) => void;
}

const MONTOS_RAPIDOS = [8, 10, 12, 15, 20, 25];
const METODOS = ['Efectivo', 'Yape', 'Plin'];

const usuarioActual = (): string => {
  try {
    return JSON.parse(localStorage.getItem('sumaq_auth_user') || 'null')?.username || '';
  } catch {
    return '';
  }
};

/**
 * Registrar el taxi de un servicio: se guarda en Caja como SALIDA (categoría Taxis),
 * con el operario y el número de servicio del día, para que entre solo al Excel semanal.
 */
export const GastoTaxiModal: React.FC<Props> = ({ servicio, serviciosDelDia, operarios, yaRegistrado = 0, onClose, onGuardado }) => {
  const ids = servicio.operario_ids?.length ? servicio.operario_ids : servicio.operario_id ? [servicio.operario_id] : [];
  const activos = operarios.filter(o => o.estado === 'ACTIVO');
  const [opId, setOpId] = useState<string>(ids[0] || '');
  const [monto, setMonto] = useState('');
  const [metodo, setMetodo] = useState('Efectivo');
  const anterior = useMemo(() => (opId ? servicioAnteriorDelOperario(servicio, opId, serviciosDelDia) : null), [opId, servicio, serviciosDelDia]);
  const nro = opId ? nroServicioDelOperario(servicio, opId, serviciosDelDia) : 1;
  const rutaSugerida = anterior && anterior.distrito !== servicio.distrito ? `${anterior.distrito} → ${servicio.distrito}` : `a ${servicio.distrito}`;
  const [detalle, setDetalle] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');
  const montoRef = useRef<HTMLInputElement>(null);

  const guardar = async () => {
    const valor = parseFloat(monto.replace(',', '.'));
    if (!valor || valor <= 0) {
      setError('Ingresa el monto del taxi');
      montoRef.current?.focus();
      return;
    }
    const op = operarios.find(o => o.id === opId);
    if (!op) {
      setError('Elige el operario que tomó el taxi');
      return;
    }
    setGuardando(true);
    setError('');
    const ahora = new Date();
    const texto = `Taxi ${nro}° servicio · ${detalle.trim() || rutaSugerida} · ${servicio.cliente_nombre}`;
    const mov: MovimientoCaja = {
      id: nuevoIdMovimiento(),
      fecha: servicio.fecha, // el día del servicio, para que caiga en su casilla del Excel
      hora: horaLocalAhora(ahora),
      tipo: 'SALIDA',
      monto: Math.round(valor * 100) / 100,
      operario: nombreOperario(op).trim(),
      concepto: armarConcepto(texto, 'TAXIS', nro),
      metodo_pago: metodo,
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
      activo ? 'bg-[#00CED1] text-slate-950 border-[#00CED1]' : 'bg-[#111418] text-[#F0F4F8] border-[#2E3847]'
    }`;

  return (
    <div className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center bg-black/75" onClick={onClose}>
      <div className="w-full sm:max-w-md bg-[#181D22] border border-[#2E3847] rounded-t-3xl sm:rounded-2xl p-4 space-y-3.5" onClick={e => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-sm font-black text-[#F0F4F8] flex items-center gap-1.5">
              <Car className="w-4 h-4 text-amber-400" /> Registrar taxi
            </h3>
            <p className="text-[11px] text-[#8A9BB0]">
              {servicio.cliente_nombre} · {servicio.distrito} · se guarda en Caja (Taxis)
            </p>
          </div>
          <button type="button" onClick={onClose} className="text-[#8A9BB0] p-1 cursor-pointer" aria-label="Cerrar">
            <X className="w-5 h-5" />
          </button>
        </div>

        {yaRegistrado > 0 && (
          <p className="text-[11px] font-bold text-amber-300 bg-amber-950/40 border border-amber-900 rounded-xl px-3 py-2">
            Ya hay S/ {yaRegistrado} de taxi para este servicio. Lo que registres se suma.
          </p>
        )}

        {/* Monto */}
        <div className="space-y-2">
          <label className="text-[10px] font-black uppercase tracking-wide text-[#8A9BB0]">Monto</label>
          <div className="flex items-center gap-2">
            <span className="text-lg font-black text-[#8A9BB0]">S/</span>
            <input
              ref={montoRef}
              type="number"
              inputMode="decimal"
              min="0"
              step="0.5"
              autoFocus
              value={monto}
              onChange={e => setMonto(e.target.value)}
              placeholder="0"
              className="flex-1 min-w-0 h-12 px-3 text-2xl font-black bg-[#111418] border border-[#2E3847] rounded-xl text-[#F0F4F8] focus:border-[#00CED1] focus:outline-none"
            />
          </div>
          <div className="flex flex-wrap gap-1.5">
            {MONTOS_RAPIDOS.map(n => (
              <button key={n} type="button" onClick={() => setMonto(String(n))} className={pill(monto === String(n))}>
                {n}
              </button>
            ))}
          </div>
        </div>

        {/* Operario */}
        <div className="space-y-2">
          <label className="text-[10px] font-black uppercase tracking-wide text-[#8A9BB0]">
            Operario {opId && <span className="normal-case text-[#00CED1]">· {nro}° servicio del día</span>}
          </label>
          <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
            {activos.map(o => (
              <button key={o.id} type="button" onClick={() => setOpId(o.id)} className={pill(opId === o.id)}>
                {nombreOperario(o).split(' ')[0]}
              </button>
            ))}
          </div>
        </div>

        {/* Ruta y pago */}
        <div className="space-y-2">
          <label className="text-[10px] font-black uppercase tracking-wide text-[#8A9BB0]">Ruta (opcional)</label>
          <input
            type="text"
            value={detalle}
            onChange={e => setDetalle(e.target.value)}
            placeholder={rutaSugerida}
            className="w-full h-10 px-3 text-xs font-bold bg-[#111418] border border-[#2E3847] rounded-xl text-[#F0F4F8] placeholder-[#4A5A70] focus:border-[#00CED1] focus:outline-none"
          />
          <div className="flex gap-1.5">
            {METODOS.map(m => (
              <button key={m} type="button" onClick={() => setMetodo(m)} className={pill(metodo === m)}>
                {m}
              </button>
            ))}
          </div>
        </div>

        {error && <p className="text-[11px] font-bold text-red-400">{error}</p>}

        <button
          type="button"
          onClick={guardar}
          disabled={guardando}
          className="w-full h-12 rounded-xl bg-amber-500 disabled:opacity-60 text-slate-950 text-sm font-black flex items-center justify-center gap-1.5 cursor-pointer"
        >
          <Check className="w-4 h-4" /> {guardando ? 'Guardando…' : 'Guardar en Caja'}
        </button>
      </div>
    </div>
  );
};
