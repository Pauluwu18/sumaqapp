import React, { useState } from 'react';
import { X, Check, Plus, Trash2, Tag } from 'lucide-react';
import { Operario, ServicioAgenda } from '../../types';
import { ParadasPanel } from './ParadasPanel';
import {
  useEtiquetas, crearEtiqueta, eliminarEtiqueta, alternarEtiquetaServicio, COLORES_ETIQUETA, EMOJIS_SUGERIDOS
} from '../../integrations/supabase-main/etiquetas';

interface Props {
  /** Servicio al que se le ponen etiquetas. null = solo administrar el catálogo. */
  servicio: ServicioAgenda | null;
  /** Para mostrar las paradas de ida/vuelta del servicio */
  serviciosDelDia?: ServicioAgenda[];
  operarios?: Operario[];
  onClose: () => void;
}

/** Hoja inferior (celular) / ventana (PC) para etiquetar un servicio y crear etiquetas nuevas. */
export const EtiquetasSheet: React.FC<Props> = ({ servicio, serviciosDelDia, operarios, onClose }) => {
  const { catalogo, asignaciones } = useEtiquetas();
  const [creando, setCreando] = useState(catalogo.length === 0);
  const [nombre, setNombre] = useState('');
  const [color, setColor] = useState(COLORES_ETIQUETA[1]);
  const [error, setError] = useState('');

  const activas = servicio ? asignaciones[servicio.id] || [] : [];

  const crear = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setError('');
      const et = await crearEtiqueta(nombre, color);
      setNombre('');
      setCreando(false);
      if (servicio) await alternarEtiquetaServicio(servicio.id, et.id);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <div className="fixed inset-0 z-[72] flex items-end sm:items-center justify-center bg-black/70 p-0 sm:p-4 animate-in fade-in" onClick={onClose}>
      <div
        className="w-full sm:max-w-sm bg-[#181D22] border border-[#2E3847] rounded-t-3xl sm:rounded-2xl p-4 space-y-3 shadow-2xl max-h-[85vh] overflow-y-auto"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h4 className="text-sm font-black text-[#F0F4F8] flex items-center gap-1.5"><Tag className="w-4 h-4 text-[#00CED1]" />{servicio ? 'Etiquetar servicio' : 'Etiquetas'}</h4>
            {servicio && <p className="text-[11px] text-[#8A9BB0] truncate">{servicio.cliente_nombre} · {servicio.servicio_detalle}</p>}
          </div>
          <button type="button" onClick={onClose} className="text-[#8A9BB0] hover:text-[#F0F4F8] cursor-pointer p-1" aria-label="Cerrar"><X className="w-5 h-5" /></button>
        </div>

        {servicio && serviciosDelDia && operarios && (
          <ParadasPanel servicio={servicio} servicios={serviciosDelDia} operarios={operarios} />
        )}

        {!catalogo.length && !creando && <p className="text-xs text-[#8A9BB0]">Aún no hay etiquetas. Crea la primera.</p>}

        <ul className="space-y-1.5">
          {catalogo.map(et => {
            const marcada = activas.includes(et.id);
            return (
              <li key={et.id} className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={!servicio}
                  onClick={() => servicio && alternarEtiquetaServicio(servicio.id, et.id)}
                  className={`flex-1 min-w-0 flex items-center gap-2.5 px-3 py-2.5 rounded-xl border text-left transition ${marcada ? 'bg-[#252D38] border-[#00CED1]/60' : 'bg-[#13171C] border-[#252D38]'} ${servicio ? 'cursor-pointer hover:bg-[#1E2530]' : 'cursor-default'}`}
                >
                  <span className="w-3 h-3 rounded-full shrink-0" style={{ background: et.color }} />
                  <span className="flex-1 truncate text-xs font-bold text-[#F0F4F8]">{et.nombre}</span>
                  {marcada && <Check className="w-4 h-4 text-[#00CED1] shrink-0" />}
                </button>
                <button
                  type="button"
                  onClick={() => { if (window.confirm(`¿Eliminar la etiqueta "${et.nombre}"? Se quitará de todos los servicios.`)) eliminarEtiqueta(et.id); }}
                  className="p-2 rounded-lg text-[#8A9BB0] hover:text-rose-400 cursor-pointer"
                  aria-label={`Eliminar etiqueta ${et.nombre}`}
                  title="Eliminar etiqueta"
                ><Trash2 className="w-4 h-4" /></button>
              </li>
            );
          })}
        </ul>

        {creando ? (
          <form onSubmit={crear} className="space-y-2.5 p-3 rounded-xl bg-[#13171C] border border-[#252D38]">
            <input
              autoFocus
              value={nombre}
              onChange={e => setNombre(e.target.value)}
              maxLength={40}
              placeholder="Ej. 📌 Seguimiento"
              className="w-full px-3 py-2 rounded-xl bg-[#111418] border border-[#252D38] text-xs font-bold text-[#F0F4F8] placeholder-[#4A5A70] focus:outline-none focus:border-[#00CED1]"
            />
            <div className="flex flex-wrap gap-1">
              {EMOJIS_SUGERIDOS.map(em => (
                <button key={em} type="button" onClick={() => setNombre(n => (n.startsWith(em) ? n : `${em} ${n.replace(/^\p{Extended_Pictographic}\uFE0F?\s*/u, '')}`.trimEnd()))} className="w-8 h-8 rounded-lg bg-[#1E2530] border border-[#2E3847] text-base cursor-pointer hover:bg-[#252D38]" aria-label={`Agregar ${em} al inicio`}>{em}</button>
              ))}
            </div>
            <div className="flex flex-wrap gap-2">
              {COLORES_ETIQUETA.map(c => (
                <button key={c} type="button" onClick={() => setColor(c)} className={`w-6 h-6 rounded-full cursor-pointer ${color === c ? 'ring-2 ring-offset-2 ring-offset-[#13171C] ring-[#F0F4F8]' : ''}`} style={{ background: c }} aria-label={`Color ${c}`} />
              ))}
            </div>
            {error && <p className="text-[11px] font-bold text-rose-400">{error}</p>}
            <div className="flex gap-2">
              <button type="submit" className="flex-1 py-2 rounded-xl bg-[#00CED1] text-slate-950 text-xs font-black cursor-pointer">Crear etiqueta</button>
              {catalogo.length > 0 && <button type="button" onClick={() => { setCreando(false); setError(''); }} className="px-3 py-2 rounded-xl bg-[#1E2530] border border-[#2E3847] text-xs font-bold text-[#8A9BB0] cursor-pointer">Cancelar</button>}
            </div>
          </form>
        ) : (
          <button type="button" onClick={() => setCreando(true)} className="w-full py-2.5 rounded-xl bg-[#1E2530] border border-dashed border-[#2E3847] text-[#00CED1] text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer">
            <Plus className="w-4 h-4" /> Nueva etiqueta
          </button>
        )}

        <button type="button" onClick={onClose} className="w-full py-2 rounded-xl bg-[#00CED1]/15 border border-[#00CED1]/40 text-[#00CED1] text-xs font-black cursor-pointer">Listo</button>
      </div>
    </div>
  );
};
