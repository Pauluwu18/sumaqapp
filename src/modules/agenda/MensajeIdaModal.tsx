import React, { useEffect, useMemo, useState } from 'react';
import { X, Copy, Check, Send, Car } from 'lucide-react';
import type { Operario, ServicioAgenda } from '../../types';
import { armarMensajeIda } from '../../utils/mensajeIda';

interface Props {
  fecha: string;
  servicios: ServicioAgenda[];
  operarios: Operario[];
  onClose: () => void;
}

/** Mensaje de IDA para el grupo de operarios: quién va con quién en cada taxi al primer servicio. */
export const MensajeIdaModal: React.FC<Props> = ({ fecha, servicios, operarios, onClose }) => {
  const generado = useMemo(() => armarMensajeIda(fecha, servicios, operarios), [fecha, servicios, operarios]);
  const [texto, setTexto] = useState(generado);
  const [copiado, setCopiado] = useState(false);
  useEffect(() => setTexto(generado), [generado]);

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
          <h3 className="text-sm font-black text-[#F0F4F8] flex items-center gap-2"><Car className="w-4 h-4 text-amber-400" />Mensaje de IDA en taxi</h3>
          <button onClick={onClose} className="p-1.5 rounded-lg bg-[#181D22] text-[#8A9BB0]" aria-label="Cerrar"><X className="w-4 h-4" /></button>
        </div>
        {generado ? (
          <>
            <p className="text-[11px] text-[#8A9BB0]">Servicios del 1er turno con taxi, agrupados por taxi y en orden de parada. Puedes corregir el texto antes de enviarlo.</p>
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
            No hay servicios del <b>1er turno</b> con movilidad <b>TAXI</b> este día.<br />
            Asigna el taxi (TAXI 1, TAXI 2…) en cada servicio y vuelve a abrir.
          </p>
        )}
      </div>
    </div>
  );
};
