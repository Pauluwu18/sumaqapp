import React, { useEffect, useMemo, useState } from 'react';
import { X, Copy, Check, Send, Car, Home, AlertTriangle } from 'lucide-react';
import type { Operario, ServicioAgenda } from '../../types';
import { armarMensajeIda, armarMensajeVuelta } from '../../utils/mensajeIda';
import { useEtiquetas } from '../../integrations/supabase-main/etiquetas';
import { crearParadasDe, operariosSinIda, operariosSinVuelta } from '../../utils/paradas';
import { claveOperario } from '../../utils/taxiServicio';

interface Props {
  fecha: string;
  servicios: ServicioAgenda[];
  operarios: Operario[];
  onClose: () => void;
  /** Abrir las etiquetas/paradas de un servicio (para completar las que faltan) */
  onEtiquetar?: (svc: ServicioAgenda) => void;
}

type Tipo = 'IDA' | 'VUELTA';

/** Mensajes de IDA y VUELTA para el grupo de operarios, armados con las etiquetas de paradas. */
export const MensajeIdaModal: React.FC<Props> = ({ fecha, servicios, operarios, onClose, onEtiquetar }) => {
  const { nombresDe, asignaciones, catalogo } = useEtiquetas();
  const paradasDe = useMemo(() => crearParadasDe(nombresDe), [asignaciones, catalogo]); // eslint-disable-line react-hooks/exhaustive-deps
  const [tipo, setTipo] = useState<Tipo>('IDA');

  const generado = useMemo(
    () => (tipo === 'IDA' ? armarMensajeIda(fecha, servicios, operarios, paradasDe) : armarMensajeVuelta(fecha, servicios, operarios, paradasDe)),
    [tipo, fecha, servicios, operarios, paradasDe]
  );
  const faltan = useMemo(() => (tipo === 'VUELTA' ? operariosSinVuelta(servicios, paradasDe) : operariosSinIda(servicios, paradasDe)), [tipo, servicios, paradasDe]);
  const [texto, setTexto] = useState(generado);
  const [copiado, setCopiado] = useState(false);
  useEffect(() => setTexto(generado), [generado]);

  const nombre = (id: string) => {
    const o = operarios.find(x => x.id === id);
    return o ? claveOperario(o.nombres || o.nombre_completo || '') : 'Operario';
  };

  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(texto);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = texto;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    setCopiado(true);
    setTimeout(() => setCopiado(false), 1800);
  };

  return (
    <div className="fixed inset-0 z-[70] bg-black/70 flex items-end sm:items-center justify-center p-0 sm:p-4" onClick={onClose}>
      <div className="w-full sm:max-w-md bg-[#111418] border border-[#2E3847] rounded-t-3xl sm:rounded-3xl p-4 space-y-3 max-h-[92vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-black text-[#F0F4F8] flex items-center gap-2">
            {tipo === 'IDA' ? <Car className="w-4 h-4 text-amber-400" /> : <Home className="w-4 h-4 text-[#B197FC]" />}
            Mensaje de {tipo === 'IDA' ? 'IDA' : 'VUELTA'} en taxi
          </h3>
          <button onClick={onClose} className="p-1.5 rounded-lg bg-[#181D22] text-[#8A9BB0]" aria-label="Cerrar"><X className="w-4 h-4" /></button>
        </div>

        <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#181D22] border border-[#2E3847]">
          {(['IDA', 'VUELTA'] as Tipo[]).map(t => (
            <button key={t} type="button" onClick={() => setTipo(t)} className={`py-2 rounded-lg text-xs font-black ${tipo === t ? 'bg-[#252D38] text-[#F0F4F8]' : 'text-[#8A9BB0]'}`}>
              {t === 'IDA' ? '🚕 Ida' : '🏠 Vuelta'}
            </button>
          ))}
        </div>

        {faltan.length > 0 && (
          <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 space-y-1.5">
            <p className="text-[11px] font-black text-amber-300 flex items-center gap-1.5"><AlertTriangle className="w-3.5 h-3.5" />Sin {tipo === 'IDA' ? 'ida' : 'vuelta'} asignada ({faltan.length})</p>
            <div className="flex flex-wrap gap-1.5">
              {faltan.map(f => (
                <button
                  key={f.operarioId}
                  type="button"
                  onClick={() => onEtiquetar?.(f.servicio)}
                  className="px-2.5 py-1.5 rounded-lg bg-[#181D22] border border-[#2E3847] text-[11px] font-bold text-[#F0F4F8] cursor-pointer"
                >
                  {nombre(f.operarioId)} · {f.servicio.distrito}
                </button>
              ))}
            </div>
          </div>
        )}

        {generado ? (
          <>
            <p className="text-[11px] text-[#8A9BB0]">
              {tipo === 'IDA'
                ? 'Primer servicio de cada operario, agrupado por su etiqueta 🚕 IDA TAXI (máx. 3), en orden de parada.'
                : 'Último servicio de cada operario, agrupado por su etiqueta 🏠 VUELTA (taxi de máx. 3 o solo).'}{' '}
              Puedes corregir el texto antes de enviarlo.
            </p>
            <textarea
              value={texto}
              onChange={e => setTexto(e.target.value)}
              rows={Math.min(18, texto.split('\n').length + 1)}
              className="w-full bg-[#181D22] border border-[#2E3847] rounded-xl p-3 text-sm text-[#F0F4F8] font-mono leading-relaxed focus:ring-1 focus:ring-[#00CED1] focus:outline-none"
            />
            <div className="flex gap-2">
              <button onClick={copiar} className="flex-1 py-2.5 rounded-xl bg-[#181D22] border border-[#2E3847] text-[#F0F4F8] text-xs font-black flex items-center justify-center gap-1.5">
                {copiado ? <><Check className="w-4 h-4 text-emerald-400" />Copiado</> : <><Copy className="w-4 h-4" />Copiar</>}
              </button>
              <a href={`https://wa.me/?text=${encodeURIComponent(texto)}`} target="_blank" rel="noopener noreferrer" className="flex-1 py-2.5 rounded-xl bg-emerald-600 text-white text-xs font-black flex items-center justify-center gap-1.5">
                <Send className="w-4 h-4" />Enviar por WhatsApp
              </a>
            </div>
          </>
        ) : (
          <p className="text-xs text-[#8A9BB0] py-6 text-center">
            {tipo === 'IDA' ? (
              <>Aún no hay etiquetas <b>🚕 IDA TAXI</b> este día.<br />Toca un operario de arriba para elegir su taxi de ida.</>
            ) : (
              <>Aún no hay etiquetas <b>🏠 VUELTA</b> este día.<br />Toca un operario de arriba para elegir si vuelve solo o en taxi.</>
            )}
          </p>
        )}
      </div>
    </div>
  );
};
