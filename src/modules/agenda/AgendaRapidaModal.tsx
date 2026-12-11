import React, { useMemo, useState } from 'react';
import { X, Zap, ClipboardPaste, Copy, Check, ArrowRight, Send } from 'lucide-react';
import { MetodoPago } from '../../types';
import { DISTRITOS_LIMA } from '../../integrations/supabase-main/services';
import { BorradorAgenda, interpretarAgendaRapida, PLANTILLA_DATOS_CLIENTE } from '../../utils/agendaRapida';

interface Props {
  onClose: () => void;
  onContinuar: (b: BorradorAgenda) => void;
}

const METODOS: MetodoPago[] = ['Yape / Plin', 'Efectivo', 'Transferencia', 'Tarjeta'];
const campo = 'w-full px-3 py-2 rounded-xl bg-[#111418] border border-[#2E3847] text-xs font-bold text-[#F0F4F8] placeholder-[#4A5A70] focus:outline-none focus:border-[#00CED1]';

/** Agenda rápida: pega lo que rellenó el cliente y se pasa directo al formulario de agendar con los datos puestos. */
export const AgendaRapidaModal: React.FC<Props> = ({ onClose, onContinuar }) => {
  const [texto, setTexto] = useState('');
  const [edicion, setEdicion] = useState<Partial<BorradorAgenda>>({});
  const [copiado, setCopiado] = useState(false);

  const leido = useMemo(() => interpretarAgendaRapida(texto), [texto]);
  const b: BorradorAgenda = { ...leido, ...Object.fromEntries(Object.entries(edicion).filter(([, v]) => v !== undefined)) } as BorradorAgenda;
  const set = (k: keyof BorradorAgenda, v: string) => setEdicion(e => ({ ...e, [k]: v }));
  const hayTexto = texto.trim().length > 0;
  const telOk = /^9\d{8}$/.test(b.telefono);
  const puede = hayTexto && b.nombre.trim() && telOk && b.direccion.trim();

  const pegar = async () => {
    try {
      setTexto(await navigator.clipboard.readText());
      setEdicion({});
    } catch {
      /* el navegador pidió permiso y se negó: se puede pegar a mano */
    }
  };
  const copiarPlantilla = async () => {
    try {
      await navigator.clipboard.writeText(PLANTILLA_DATOS_CLIENTE);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 1800);
    } catch {
      /* sin permiso */
    }
  };
  const enviarWhatsApp = () => window.open(`https://wa.me/?text=${encodeURIComponent(PLANTILLA_DATOS_CLIENTE)}`, '_blank');

  const aviso = (ok: boolean) => (ok ? 'border-[#2E3847]' : 'border-amber-600');

  return (
    <div className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center bg-black/75 p-0 sm:p-4 animate-in fade-in" onClick={onClose}>
      <div className="w-full sm:max-w-md bg-[#181D22] border border-[#2E3847] rounded-t-3xl sm:rounded-2xl shadow-2xl max-h-[92vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
        <div className="sticky top-0 bg-[#181D22] border-b border-[#252D38] px-4 py-3 flex items-center justify-between z-10">
          <h4 className="text-sm font-black text-[#F0F4F8] flex items-center gap-1.5"><Zap className="w-4 h-4 text-[#00CED1]" /> Agenda rápida</h4>
          <button type="button" onClick={onClose} className="text-[#8A9BB0] hover:text-[#F0F4F8] p-1 cursor-pointer" aria-label="Cerrar"><X className="w-5 h-5" /></button>
        </div>

        <div className="p-4 space-y-4">
          {/* Paso 1: pedir los datos */}
          <div className="rounded-2xl bg-[#13171C] border border-[#252D38] p-3 space-y-2">
            <p className="text-[11px] text-[#8A9BB0]">1. Envía al cliente la plantilla para que la rellene:</p>
            <div className="flex gap-2">
              <button type="button" onClick={copiarPlantilla} className="flex-1 py-2 rounded-xl bg-[#1E2530] border border-[#2E3847] text-[#F0F4F8] text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer">
                {copiado ? <><Check className="w-4 h-4 text-emerald-400" /> Copiada</> : <><Copy className="w-4 h-4" /> Copiar plantilla</>}
              </button>
              <button type="button" onClick={enviarWhatsApp} className="flex-1 py-2 rounded-xl bg-emerald-600 text-slate-950 text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer"><Send className="w-4 h-4" /> WhatsApp</button>
            </div>
          </div>

          {/* Paso 2: pegar lo recibido */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <p className="text-[11px] text-[#8A9BB0]">2. Pega aquí lo que respondió:</p>
              <button type="button" onClick={pegar} className="text-[11px] font-bold text-[#00CED1] flex items-center gap-1 cursor-pointer"><ClipboardPaste className="w-3.5 h-3.5" /> Pegar</button>
            </div>
            <textarea
              value={texto}
              onChange={e => { setTexto(e.target.value); setEdicion({}); }}
              rows={6}
              placeholder={'👤 Nombre completo: …\n📞 Número de celular: …\n📍 Dirección exacta: …\n💰 Método de pago: …\n📌 Ubicación / referencia: …'}
              className={`${campo} font-mono !text-[11px] leading-relaxed resize-none`}
            />
          </div>

          {/* Paso 3: revisar */}
          {hayTexto && (
            <div className="rounded-2xl bg-[#13171C] border border-[#252D38] p-3 space-y-2.5">
              <p className="text-[11px] text-[#8A9BB0]">3. Revisa lo que se entendió (puedes corregir):</p>
              <input className={`${campo} ${aviso(!!b.nombre.trim())}`} placeholder="Nombre completo" value={b.nombre} onChange={e => set('nombre', e.target.value)} />
              <input className={`${campo} ${aviso(telOk)}`} placeholder="Celular (9 dígitos)" inputMode="numeric" value={b.telefono} onChange={e => set('telefono', e.target.value.replace(/\D/g, '').slice(0, 9))} />
              <input className={`${campo} ${aviso(!!b.direccion.trim())}`} placeholder="Dirección exacta" value={b.direccion} onChange={e => set('direccion', e.target.value)} />
              <div className="grid grid-cols-2 gap-2">
                <select className={`${campo} ${aviso(!!b.distrito)}`} value={b.distrito} onChange={e => set('distrito', e.target.value)} aria-label="Distrito">
                  <option value="">Distrito…</option>
                  {DISTRITOS_LIMA.map(d => (<option key={d} value={d}>{d}</option>))}
                </select>
                <select className={campo} value={b.metodoPago} onChange={e => set('metodoPago', e.target.value)} aria-label="Método de pago">
                  <option value="">Método de pago…</option>
                  {METODOS.map(m => (<option key={m} value={m}>{m}</option>))}
                </select>
              </div>
              <input className={campo} placeholder="Referencia (opcional)" value={b.referencia} onChange={e => set('referencia', e.target.value)} />
              {b.linkMaps && <p className="text-[10px] text-[#00CED1] truncate">📍 Enlace de ubicación detectado: {b.linkMaps}</p>}
              {!telOk && b.telefono && <p className="text-[11px] font-bold text-amber-400">El celular debe tener 9 dígitos y empezar con 9.</p>}
            </div>
          )}

          <button
            type="button"
            disabled={!puede}
            onClick={() => onContinuar(b)}
            className="w-full py-3 rounded-xl bg-[#00CED1] disabled:opacity-40 text-slate-950 text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer"
          >
            Continuar a agendar <ArrowRight className="w-4 h-4" />
          </button>
          <p className="text-[10px] text-[#8A9BB0] text-center -mt-2">Después eliges el servicio, la fecha y la hora, y guardas.</p>
        </div>
      </div>
    </div>
  );
};
