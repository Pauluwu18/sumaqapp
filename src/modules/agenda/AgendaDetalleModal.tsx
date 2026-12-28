import React, { useState } from 'react';
import { X, MapPin, Phone, Clock, Users, Car, Edit3, Share2, Tag, MessageSquare, Navigation, Trash2, ChevronDown, MinusCircle } from 'lucide-react';
import { soles, type DescuentoAplicado } from '../../utils/descuentos';
import { ServicioAgenda, Operario, Vehiculo } from '../../types';
import { updateServicioOperario, updateServicioMovilidad, updateServicioMontoExtra } from '../../integrations/supabase-main/services';
import type { Etiqueta } from '../../integrations/supabase-main/etiquetas';
import { formatMontoSoles } from '../../utils/businessRules';
import { formatearFechaEspanol } from '../../utils/whatsapp';

interface Props {
  servicio: ServicioAgenda;
  operariosDisponibles: Operario[];
  vehiculosDisponibles: Vehiculo[];
  etiquetas: Etiqueta[];
  onClose: () => void;
  onEdit: (s: ServicioAgenda) => void;
  onShare: (s: ServicioAgenda) => void;
  onEtiquetar: (s: ServicioAgenda) => void;
  onCancel: (id: string, cliente: string) => void;
  /** Taxi ya registrado en Caja para este servicio y acción para registrar uno */
  taxi?: number;
  onTaxi?: (s: ServicioAgenda) => void;
  /** Descuentos al operario ligados a este servicio y acción para aplicar uno */
  descuentos?: DescuentoAplicado[];
  onDescuento?: (s: ServicioAgenda) => void;
}

const nombreOp = (o: Operario) => o.nombre_completo || `${o.nombres} ${o.apellidos || ''}`.trim();

/** Ventana flotante con toda la información del servicio y quiénes irán. Se abre al tocar la tarjeta. */
export const AgendaDetalleModal: React.FC<Props> = ({ servicio: s, operariosDisponibles, vehiculosDisponibles, etiquetas, onClose, onEdit, onShare, onEtiquetar, onCancel, taxi = 0, onTaxi, descuentos = [], onDescuento }) => {
  const [opSel, setOpSel] = useState<string | null>(null); // null = sin cambios en esta ventana
  const [vanSel, setVanSel] = useState<string | null>(null);
  const [extra, setExtra] = useState(s.monto_extra ? String(s.monto_extra) : '');
  const [extraGuardado, setExtraGuardado] = useState(false);
  const ids = s.operario_ids?.length ? s.operario_ids : s.operario_id ? [s.operario_id] : [];
  const equipoBase: Operario[] = (s.operarios && s.operarios.length ? s.operarios : operariosDisponibles.filter(o => ids.includes(o.id)));
  const equipo: Operario[] = opSel === null ? equipoBase : operariosDisponibles.filter(o => o.id === opSel);
  const operarioActual = opSel ?? (ids[0] || '');
  const movilidadActual = vanSel ?? (s.van_nombre || (s.es_taxi ? 'TAXI 1' : 'Sin movilidad'));
  const campo = 'w-full h-10 pl-3 pr-8 text-xs font-bold bg-[#111418] border border-[#2E3847] rounded-xl text-[#F0F4F8] focus:border-[#00CED1] focus:outline-none appearance-none cursor-pointer';

  const asignarOperario = async (id: string) => {
    setOpSel(id);
    const op = operariosDisponibles.find(o => o.id === id);
    await updateServicioOperario(s.id, id, op ? nombreOp(op) : '');
  };
  const cambiarMovilidad = async (v: string) => {
    setVanSel(v);
    await updateServicioMovilidad(s.id, v);
  };
  const guardarExtra = async () => {
    await updateServicioMontoExtra(s.id, extra.trim() === '' ? 0 : Math.max(0, Number(extra) || 0));
    setExtraGuardado(true);
    setTimeout(() => setExtraGuardado(false), 1500);
  };
  const total = (Number(s.precio_final) || 0) + (Number(s.monto_extra) || 0);
  const maps = s.link_maps?.startsWith('http')
    ? s.link_maps
    : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${s.direccion}, ${s.distrito}`)}`;
  const telLimpio = (s.telefono || '').replace(/\D/g, '');
  const items = s.items && s.items.length ? s.items : [];

  const fila = (icon: React.ReactNode, titulo: string, children: React.ReactNode) => (
    <div className="flex gap-3">
      <div className="w-8 h-8 rounded-xl bg-[#1E2530] border border-[#2E3847] text-[#00CED1] flex items-center justify-center shrink-0">{icon}</div>
      <div className="min-w-0 flex-1">
        <p className="text-[10px] font-black uppercase tracking-wide text-[#8A9BB0]">{titulo}</p>
        <div className="text-xs font-bold text-[#F0F4F8] break-words">{children}</div>
      </div>
    </div>
  );

  return (
    <div className="fixed inset-0 z-[65] flex items-end sm:items-center justify-center bg-black/75 p-0 sm:p-4 animate-in fade-in" onClick={onClose}>
      <div className="w-full sm:max-w-md bg-[#181D22] border border-[#2E3847] rounded-t-3xl sm:rounded-2xl shadow-2xl max-h-[90vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
        <div className="sticky top-0 bg-[#181D22] border-b border-[#252D38] px-4 py-3 flex items-start justify-between gap-3 z-10">
          <div className="min-w-0">
            <h4 className="text-sm font-black text-[#F0F4F8] uppercase truncate">{s.cliente_nombre}</h4>
            <p className="text-[11px] text-[#8A9BB0]">{formatearFechaEspanol(s.fecha)} · {s.estado === 'COMPLETADO' ? 'Atendido' : s.estado === 'CANCELADO' ? 'Cancelado' : s.estado === 'EN_CAMINO' ? 'En camino' : 'Pendiente'}</p>
          </div>
          <button type="button" onClick={onClose} className="text-[#8A9BB0] hover:text-[#F0F4F8] p-1 cursor-pointer" aria-label="Cerrar"><X className="w-5 h-5" /></button>
        </div>

        <div className="p-4 space-y-4">
          {/* Quiénes irán */}
          <div className={`rounded-2xl border p-3 space-y-2 ${equipo.length ? 'bg-[#00CED1]/8 border-[#00CED1]/30' : 'bg-amber-950/30 border-amber-800/60'}`}>
            <p className="text-[10px] font-black uppercase tracking-wide text-[#8A9BB0] flex items-center gap-1.5"><Users className="w-3.5 h-3.5" /> Quiénes irán</p>
            {equipo.length ? (
              <ul className="space-y-1.5">
                {equipo.map(o => (
                  <li key={o.id} className="flex items-center gap-2.5">
                    <span className="w-8 h-8 rounded-full flex items-center justify-center text-xs font-black text-white shrink-0" style={{ background: o.color || '#0A84FF' }}>{nombreOp(o).charAt(0).toUpperCase()}</span>
                    <span className="min-w-0">
                      <span className="block text-xs font-extrabold text-[#F0F4F8] truncate">{nombreOp(o)}</span>
                      {o.rol && <span className="block text-[10px] text-[#8A9BB0]">{o.rol}</span>}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs font-bold text-amber-300">Sin operario asignado todavía</p>
            )}
            <p className="text-[11px] text-[#8A9BB0] flex items-center gap-1.5"><Car className="w-3.5 h-3.5" /> {movilidadActual}</p>
          </div>

          {/* Asignar desde aquí */}
          <div className="rounded-2xl bg-[#13171C] border border-[#252D38] p-3 space-y-2.5">
            <p className="text-[10px] font-black uppercase tracking-wide text-[#8A9BB0]">Asignar</p>
            <div className="relative">
              <select value={operarioActual} onChange={e => asignarOperario(e.target.value)} className={campo} aria-label="Operario">
                <option value="">Sin asignar</option>
                {operariosDisponibles.map(op => (<option key={op.id} value={op.id}>{nombreOp(op)}</option>))}
              </select>
              <ChevronDown className="w-4 h-4 text-[#8A9BB0] absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            </div>
            <div className="relative">
              <select value={movilidadActual} onChange={e => cambiarMovilidad(e.target.value)} className={`${campo} !border-amber-600/70 !text-amber-300 uppercase`} aria-label="Movilidad">
                <optgroup label="Taxi (grupo o solo)">
                  <option value="SOLO">🚶🏻 SOLO</option>
                  {[1, 2, 3, 4, 5, 6, 7, 8].map(n => (<option key={n} value={`TAXI ${n}`}>🚖 GRUPO {n}</option>))}
                </optgroup>
                <optgroup label="Vans de la flota">
                  {vehiculosDisponibles.map(v => (<option key={v.id} value={v.nombre}>{v.nombre}</option>))}
                </optgroup>
                <option value="Sin movilidad">Sin movilidad</option>
              </select>
              <ChevronDown className="w-4 h-4 text-amber-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            </div>
            <div className="flex gap-2">
              <input type="number" min="0" step="1" inputMode="numeric" value={extra} onChange={e => setExtra(e.target.value)} placeholder="Monto extra (S/)" className="flex-1 min-w-0 h-10 px-3 text-xs font-black bg-[#111418] border border-[#2E3847] rounded-xl text-amber-400 placeholder-[#4A5A70] focus:outline-none focus:border-amber-500" aria-label="Monto extra" />
              <button type="button" onClick={guardarExtra} className="px-3 h-10 rounded-xl bg-amber-500 text-slate-950 text-xs font-black cursor-pointer">{extraGuardado ? '✓ Guardado' : 'Guardar extra'}</button>
            </div>
          </div>

          {fila(<Clock className="w-4 h-4" />, 'Hora de llegada', s.hora_estimada || s.horario)}
          {fila(<MapPin className="w-4 h-4" />, 'Dirección', (
            <>
              <span className="block">{s.direccion}{s.distrito ? ` (${s.distrito})` : ''}</span>
              {s.referencia && !s.referencia.startsWith('http') && <span className="block text-[#8A9BB0] font-medium">Ref: {s.referencia}</span>}
              <a href={maps} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 mt-1 text-[#00CED1]"><Navigation className="w-3 h-3" /> Abrir en Maps</a>
            </>
          ))}
          {fila(<Phone className="w-4 h-4" />, 'Contacto del cliente', (
            <>
              <span className="font-mono">{s.telefono}{s.telefono_secundario ? ` / ${s.telefono_secundario}` : ''}</span>
              {telLimpio && <a href={`tel:${telLimpio}`} className="block mt-1 text-[#00CED1]">Llamar</a>}
            </>
          ))}
          {fila(<Tag className="w-4 h-4" />, 'Servicio', (
            <>
              {items.length ? (
                <ul className="space-y-0.5">
                  {items.map((it, i) => (
                    <li key={i} className="flex justify-between gap-3"><span>{it.subcategoria_nombre}</span><span className="font-mono text-[#8A9BB0]">S/ {formatMontoSoles(it.precio)}</span></li>
                  ))}
                </ul>
              ) : s.servicio_detalle}
              <div className="mt-1.5 pt-1.5 border-t border-[#252D38] flex justify-between">
                <span className="text-[#8A9BB0] font-medium">{s.metodo_pago}{s.monto_extra ? ` · extra S/ ${formatMontoSoles(s.monto_extra)}` : ''}</span>
                <span className="text-emerald-400 font-mono font-black">S/ {formatMontoSoles(total)}</span>
              </div>
            </>
          ))}
          {s.comentarios && fila(<MessageSquare className="w-4 h-4" />, 'Observaciones', <span className="text-amber-300 font-medium whitespace-pre-wrap">{s.comentarios}</span>)}
          {descuentos.length > 0 && fila(<MinusCircle className="w-4 h-4" />, 'Nota: descuento al operario', (
            <ul className="space-y-0.5">
              {descuentos.map(d => (
                <li key={d.id} className="text-rose-300">
                  <span className="font-mono font-black">−{soles(d.monto)}</span> · {d.razon}{d.operario ? <span className="text-[#8A9BB0] font-medium"> ({d.operario.split(' ')[0]})</span> : null}
                </li>
              ))}
            </ul>
          ))}

          <div className="flex flex-wrap items-center gap-1.5">
            {etiquetas.map(et => (
              <span key={et.id} className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-bold text-[#F0F4F8]" style={{ borderColor: `${et.color}88`, background: `${et.color}22` }}>
                <i className="w-1.5 h-1.5 rounded-full" style={{ background: et.color }} />{et.nombre}
              </span>
            ))}
            <button type="button" onClick={() => onEtiquetar(s)} className="px-2.5 py-0.5 rounded-full border border-dashed border-[#2E3847] text-[10px] font-bold text-[#00CED1] cursor-pointer">+ Etiqueta</button>
          </div>

          {onTaxi && (
            <button
              type="button"
              onClick={() => onTaxi(s)}
              className="w-full py-2.5 rounded-xl bg-amber-950/40 border border-amber-800 text-amber-300 text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Car className="w-4 h-4" /> {taxi > 0 ? `Taxi: S/ ${formatMontoSoles(taxi)} · registrar otro` : 'Registrar taxi'}
            </button>
          )}

          {onDescuento && (
            <button
              type="button"
              onClick={() => onDescuento(s)}
              className="w-full py-2.5 rounded-xl bg-rose-950/40 border border-rose-800 text-rose-300 text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <MinusCircle className="w-4 h-4" /> {descuentos.length ? 'Aplicar otro descuento' : 'Descuento al operario (tardanza, daño…)'}
            </button>
          )}

          <div className="grid grid-cols-3 gap-2 pt-1">
            <button type="button" onClick={() => { onClose(); onEdit(s); }} className="py-2.5 rounded-xl bg-[#1E2530] border border-[#2E3847] text-[#F0F4F8] text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer"><Edit3 className="w-4 h-4" /> Editar</button>
            <button type="button" onClick={() => { onClose(); onShare(s); }} className="py-2.5 rounded-xl bg-[#00CED1] text-slate-950 text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer"><Share2 className="w-4 h-4" /> Compartir</button>
            <button type="button" onClick={() => { onClose(); onCancel(s.id, s.cliente_nombre); }} className="py-2.5 rounded-xl bg-rose-950/50 border border-rose-800 text-rose-300 text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer"><Trash2 className="w-4 h-4" /> Eliminar</button>
          </div>
        </div>
      </div>
    </div>
  );
};
