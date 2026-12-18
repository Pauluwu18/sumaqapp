import React, { useEffect, useMemo, useState } from 'react';
import { ChevronDown, Minus, Plus, ShoppingBag, X, Check, Pencil, Trash2 } from 'lucide-react';
import type { Operario } from '../../types';
import {
  fetchMovimientos,
  getMovimientosCacheados,
  guardarMovimiento,
  eliminarMovimiento,
  nuevoIdMovimiento,
  horaLocalAhora,
  suscribirCaja,
  PRECIO_ESPUMA,
  armarConceptoEspuma,
  cantidadEspuma,
  type MovimientoCaja
} from '../../integrations/supabase-main/caja';
import { fetchOperarios, getOperariosCacheados } from '../../integrations/supabase-operators/operators';
import { claveOperario } from '../../utils/taxiServicio';
import { lunesDeSemana, sumarDias } from './reporteSemanalCore';

// =========================================================================
// VENTAS DE ESPUMADORAS (aparte de los reportes de servicios)
// Cada espumadora vendida por un operario es una venta de S/ 5 que entra a Caja.
// Aquí se registra y se ve el resumen por día y por semana, por operario.
// =========================================================================

const DIAS = ['L', 'M', 'M', 'J', 'V', 'S', 'D'];
const METODOS = ['Efectivo', 'Yape', 'Plin'];
const soles = (n: number) => `S/ ${n.toFixed(2)}`;
const etiqueta = (iso: string) => new Date(iso + 'T12:00:00').toLocaleDateString('es-PE', { weekday: 'short', day: 'numeric', month: 'short' });
const primerNombre = (o: Operario) => (o.nombres || o.nombre_completo || '').trim().split(/\s+/)[0] || 'Operario';

const usuarioActual = (): string => {
  try {
    return JSON.parse(localStorage.getItem('sumaq_auth_user') || 'null')?.username || '';
  } catch {
    return '';
  }
};

interface Props {
  /** Día que se está viendo en Caja */
  fecha: string;
}

export const VentasEspuma: React.FC<Props> = ({ fecha }) => {
  const lunes = lunesDeSemana(fecha);
  const domingo = sumarDias(lunes, 6);
  const diasSemana = Array.from({ length: 7 }, (_, i) => sumarDias(lunes, i));

  const [abierto, setAbierto] = useState(false);
  const [vista, setVista] = useState<'dia' | 'semana'>('dia');
  const [movs, setMovs] = useState<MovimientoCaja[]>(() => getMovimientosCacheados(lunes, domingo));
  const [operarios, setOperarios] = useState<Operario[]>(getOperariosCacheados);
  const [registrando, setRegistrando] = useState(false);
  const [editando, setEditando] = useState<MovimientoCaja | null>(null);
  const [borrando, setBorrando] = useState<string | null>(null);

  useEffect(() => {
    if (!abierto && !registrando && !editando) return;
    let vigente = true;
    setMovs(getMovimientosCacheados(lunes, domingo));
    const cargar = () => fetchMovimientos(lunes, domingo).then(l => { if (vigente) setMovs(l); }).catch(() => {});
    cargar();
    fetchOperarios().then(o => { if (vigente) setOperarios(o); }).catch(() => {});
    const quitar = suscribirCaja(cargar);
    return () => { vigente = false; quitar(); };
  }, [abierto, registrando, editando, lunes, domingo]);

  // Ventas de la semana: operario → día → cantidad
  const ventas = useMemo(() => {
    const porOp = new Map<string, { nombre: string; dias: Record<string, number> }>();
    for (const m of movs) {
      if (m.tipo !== 'ENTRADA') continue;
      const n = cantidadEspuma(m.concepto);
      if (!n) continue;
      const k = claveOperario(m.operario || 'Sin operario');
      if (!porOp.has(k)) porOp.set(k, { nombre: (m.operario || 'Sin operario').split(/\s+/)[0], dias: {} });
      const f = porOp.get(k)!;
      f.dias[m.fecha] = (f.dias[m.fecha] || 0) + n;
    }
    return [...porOp.values()]
      .map(f => ({ ...f, dia: f.dias[fecha] || 0, semana: Object.values(f.dias).reduce((a, x) => a + x, 0) }))
      .sort((a, b) => (vista === 'dia' ? b.dia - a.dia : b.semana - a.semana) || a.nombre.localeCompare(b.nombre, 'es'));
  }, [movs, fecha, vista]);

  // Cada venta registrada (para editar o quitar), la más reciente arriba
  const registros = useMemo(
    () =>
      movs
        .filter(m => m.tipo === 'ENTRADA' && cantidadEspuma(m.concepto) > 0 && (vista === 'semana' || m.fecha === fecha))
        .sort((a, b) => (b.fecha + b.hora).localeCompare(a.fecha + a.hora)),
    [movs, vista, fecha]
  );

  const quitar = async (m: MovimientoCaja) => {
    setBorrando(null);
    setMovs(l => l.filter(x => x.id !== m.id));
    await eliminarMovimiento(m);
  };

  const totalDia = ventas.reduce((a, f) => a + f.dia, 0);
  const totalSemana = ventas.reduce((a, f) => a + f.semana, 0);
  const filas = vista === 'dia' ? ventas.filter(f => f.dia > 0) : ventas.filter(f => f.semana > 0);

  return (
    <section className="bg-[#13171C] border border-[#252D38] rounded-2xl">
      <div className="flex items-center gap-2 p-4">
        <button type="button" onClick={() => setAbierto(a => !a)} className="flex-1 flex items-center gap-2 text-left cursor-pointer">
          <ShoppingBag className="w-5 h-5 text-pink-400" />
          <span className="flex-1">
            <span className="block text-sm font-black text-[#F0F4F8]">Ventas de espumadoras</span>
            <span className="block text-[10px] text-[#8A9BB0]">S/ {PRECIO_ESPUMA} cada una · se cuenta por día y por semana</span>
          </span>
          <ChevronDown className={`w-4 h-4 text-[#8A9BB0] transition ${abierto ? 'rotate-180' : ''}`} />
        </button>
        <button
          type="button"
          onClick={() => setRegistrando(true)}
          className="px-3 py-2 rounded-xl bg-pink-500 text-slate-950 text-xs font-black flex items-center gap-1 cursor-pointer"
        >
          <Plus className="w-4 h-4" /> Venta
        </button>
      </div>

      {abierto && (
        <div className="px-4 pb-4 space-y-3">
          <div className="grid grid-cols-2 gap-1 p-1 bg-[#111418] rounded-xl border border-[#252D38]">
            {(['dia', 'semana'] as const).map(v => (
              <button
                key={v}
                type="button"
                onClick={() => setVista(v)}
                className={`py-1.5 rounded-lg text-xs font-black cursor-pointer ${vista === v ? 'bg-pink-500 text-slate-950' : 'text-[#8A9BB0]'}`}
              >
                {v === 'dia' ? `Día · ${etiqueta(fecha)}` : `Semana · ${etiqueta(lunes)} – ${etiqueta(domingo)}`}
              </button>
            ))}
          </div>

          {filas.length === 0 ? (
            <p className="text-xs text-[#8A9BB0]">{vista === 'dia' ? 'Sin ventas este día.' : 'Sin ventas esta semana.'}</p>
          ) : (
            <div className="space-y-1.5">
              {filas.map(f => {
                const n = vista === 'dia' ? f.dia : f.semana;
                return (
                  <div key={f.nombre} className="rounded-xl bg-[#181D22] border border-[#252D38] px-3 py-2">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-xs font-black text-[#F0F4F8] uppercase">{f.nombre}</span>
                      <span className="text-sm font-black text-pink-400">{soles(n * PRECIO_ESPUMA)}</span>
                    </div>
                    <p className="text-[10.5px] text-[#8A9BB0]">
                      {n} espumadora{n === 1 ? '' : 's'} × S/ {PRECIO_ESPUMA}
                    </p>
                    {vista === 'semana' && (
                      <div className="grid grid-cols-7 gap-1 mt-1.5">
                        {diasSemana.map((d, i) => (
                          <div key={d} className={`text-center rounded-md py-0.5 ${d === fecha ? 'bg-pink-500/15' : 'bg-[#111418]'}`}>
                            <span className="block text-[9px] text-[#5A6D82]">{DIAS[i]}</span>
                            <span className={`block text-[11px] font-black ${f.dias[d] ? 'text-[#F0F4F8]' : 'text-[#2E3847]'}`}>{f.dias[d] || 0}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
              <div className="flex justify-between px-1 pt-1 text-xs font-black">
                <span className="text-[#8A9BB0]">
                  Total {vista === 'dia' ? 'del día' : 'de la semana'} · {vista === 'dia' ? totalDia : totalSemana} und.
                </span>
                <span className="text-[#F0F4F8]">{soles((vista === 'dia' ? totalDia : totalSemana) * PRECIO_ESPUMA)}</span>
              </div>
            </div>
          )}
          {registros.length > 0 && (
            <div className="space-y-1 pt-1">
              <p className="text-[10px] font-black uppercase tracking-wide text-[#8A9BB0]">
                Ventas registradas {vista === 'dia' ? 'del día' : 'de la semana'}
              </p>
              {registros.map(m => {
                const n = cantidadEspuma(m.concepto);
                return (
                  <div key={m.id} className="flex items-center gap-2 rounded-lg bg-[#111418] border border-[#252D38] px-2.5 py-1.5">
                    <span className="flex-1 min-w-0 text-[11px] text-[#F0F4F8] truncate">
                      {vista === 'semana' && <span className="text-[#5A6D82]">{etiqueta(m.fecha).split(',')[0]} · </span>}
                      <span className="text-[#5A6D82]">{m.hora.slice(0, 5)}</span> · <b>{(m.operario || 'Sin operario').split(/\s+/)[0]}</b> · {n} und. ·{' '}
                      <span className="text-pink-400 font-black">S/ {m.monto}</span> · <span className="text-[#8A9BB0]">{m.metodo_pago}</span>
                    </span>
                    {borrando === m.id ? (
                      <span className="flex items-center gap-1 shrink-0">
                        <button type="button" onClick={() => quitar(m)} className="px-2 py-1 rounded-md bg-red-600 text-white text-[10px] font-black cursor-pointer">Quitar</button>
                        <button type="button" onClick={() => setBorrando(null)} className="px-2 py-1 rounded-md bg-[#1E2530] text-[#F0F4F8] text-[10px] font-black cursor-pointer">No</button>
                      </span>
                    ) : (
                      <span className="flex items-center gap-1 shrink-0">
                        <button type="button" onClick={() => setEditando(m)} aria-label="Editar venta" className="p-1.5 rounded-md text-[#8A9BB0] hover:text-[#00CED1] cursor-pointer">
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button type="button" onClick={() => setBorrando(m.id)} aria-label="Quitar venta" className="p-1.5 rounded-md text-[#8A9BB0] hover:text-red-400 cursor-pointer">
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          )}
          <p className="text-[10px] text-[#5A6D82]">Cada venta entra a Caja como ingreso. Con el lápiz la corriges y con el tacho la quitas.</p>
        </div>
      )}

      {(registrando || editando) && (
        <RegistrarVenta
          fecha={editando?.fecha || fecha}
          editando={editando}
          operarios={operarios.filter(o => o.estado === 'ACTIVO')}
          onClose={() => { setRegistrando(false); setEditando(null); }}
          onGuardado={mov => {
            setMovs(l => [...l.filter(m => m.id !== mov.id), mov]);
            setRegistrando(false);
            setEditando(null);
            setAbierto(true);
          }}
        />
      )}
    </section>
  );
};

const RegistrarVenta: React.FC<{
  fecha: string;
  /** Venta a corregir (si no hay, es una venta nueva) */
  editando?: MovimientoCaja | null;
  operarios: Operario[];
  onClose: () => void;
  onGuardado: (m: MovimientoCaja) => void;
}> = ({ fecha, editando, operarios, onClose, onGuardado }) => {
  const opInicial = editando
    ? operarios.find(o => claveOperario(o.nombres || o.nombre_completo || '') === claveOperario(editando.operario))?.id || ''
    : '';
  const [opId, setOpId] = useState(opInicial);
  const [cantidad, setCantidad] = useState(editando ? cantidadEspuma(editando.concepto) || 1 : 1);
  const [metodo, setMetodo] = useState(editando?.metodo_pago || 'Efectivo');
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');

  const guardar = async () => {
    const op = operarios.find(o => o.id === opId);
    if (!op) {
      setError('Elige el operario que vendió');
      return;
    }
    setGuardando(true);
    setError('');
    const ahora = new Date();
    const mov: MovimientoCaja = {
      ...(editando || {}),
      id: editando?.id || nuevoIdMovimiento(),
      fecha,
      hora: editando?.hora || horaLocalAhora(ahora),
      tipo: 'ENTRADA',
      monto: cantidad * PRECIO_ESPUMA,
      operario: (op.nombres || op.nombre_completo || '').trim(),
      concepto: armarConceptoEspuma(cantidad),
      metodo_pago: metodo,
      foto_url: '',
      tiene_foto: false,
      registrado_por: editando?.registrado_por || usuarioActual(),
      created_at: editando?.created_at || ahora.toISOString()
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
      activo ? 'bg-pink-500 text-slate-950 border-pink-500' : 'bg-[#111418] text-[#F0F4F8] border-[#2E3847]'
    }`;

  return (
    <div className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center bg-black/75" onClick={onClose}>
      <div className="w-full sm:max-w-md bg-[#181D22] border border-[#2E3847] rounded-t-3xl sm:rounded-2xl p-4 space-y-4" onClick={e => e.stopPropagation()}>
        <div className="flex items-start justify-between">
          <div>
            <h3 className="text-sm font-black text-[#F0F4F8] flex items-center gap-1.5">
              <ShoppingBag className="w-4 h-4 text-pink-400" /> {editando ? 'Corregir venta' : 'Venta de espumadoras'}
            </h3>
            <p className="text-[11px] text-[#8A9BB0]">{etiqueta(fecha)} · S/ {PRECIO_ESPUMA} cada una</p>
          </div>
          <button type="button" onClick={onClose} className="text-[#8A9BB0] p-1 cursor-pointer" aria-label="Cerrar">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="space-y-2">
          <label className="text-[10px] font-black uppercase tracking-wide text-[#8A9BB0]">¿Quién vendió?</label>
          <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
            {operarios.map(o => (
              <button key={o.id} type="button" onClick={() => setOpId(o.id)} className={pill(opId === o.id)}>
                {primerNombre(o)}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center justify-between">
          <label className="text-[10px] font-black uppercase tracking-wide text-[#8A9BB0]">Cantidad</label>
          <div className="flex items-center gap-3">
            <button type="button" onClick={() => setCantidad(c => Math.max(1, c - 1))} aria-label="Menos" className="w-10 h-10 rounded-xl bg-[#111418] border border-[#2E3847] text-[#F0F4F8] flex items-center justify-center cursor-pointer">
              <Minus className="w-4 h-4" />
            </button>
            <span className="w-8 text-center text-2xl font-black text-[#F0F4F8]">{cantidad}</span>
            <button type="button" onClick={() => setCantidad(c => Math.min(99, c + 1))} aria-label="Más" className="w-10 h-10 rounded-xl bg-[#111418] border border-[#2E3847] text-[#F0F4F8] flex items-center justify-center cursor-pointer">
              <Plus className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex gap-1.5">
          {METODOS.map(m => (
            <button key={m} type="button" onClick={() => setMetodo(m)} className={pill(metodo === m)}>
              {m}
            </button>
          ))}
        </div>

        {error && <p className="text-[11px] font-bold text-red-400">{error}</p>}

        <button
          type="button"
          onClick={guardar}
          disabled={guardando}
          className="w-full h-12 rounded-xl bg-pink-500 disabled:opacity-60 text-slate-950 text-sm font-black flex items-center justify-center gap-1.5 cursor-pointer"
        >
          <Check className="w-4 h-4" /> {guardando ? 'Guardando…' : `${editando ? 'Guardar cambios' : 'Registrar'} · ${soles(cantidad * PRECIO_ESPUMA)}`}
        </button>
      </div>
    </div>
  );
};
