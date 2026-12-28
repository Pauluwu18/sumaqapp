import React, { useEffect, useState } from 'react';
import { MinusCircle, Plus, Trash2, Check, Clock } from 'lucide-react';
import { EVENTO_CONFIG } from '../../integrations/supabase-main/config';
import { MOTIVO_TARDANZA, guardarReglasDescuento, leerReglasDescuento, type ReglasDescuento } from '../../utils/descuentos';

/**
 * Ajustes › Descuentos y tardanzas: cuánto se descuenta por cada razón y, para la tardanza,
 * por minutos tarde. Se comparte entre celular y PC. Los descuentos se aplican desde el servicio
 * (Agenda › tarjeta › Descuento) o desde Asistencia, y salen en Sueldos y en el Excel semanal.
 */
export const ReglasDescuentoPanel: React.FC = () => {
  const [reglas, setReglas] = useState<ReglasDescuento>(leerReglasDescuento);
  const [guardado, setGuardado] = useState(false);
  const [nuevoMotivo, setNuevoMotivo] = useState('');

  // Si otro dispositivo cambia las reglas, se actualizan aquí
  useEffect(() => {
    const alCambiar = () => setReglas(leerReglasDescuento());
    window.addEventListener(EVENTO_CONFIG, alCambiar);
    return () => window.removeEventListener(EVENTO_CONFIG, alCambiar);
  }, []);

  const guardar = (r: ReglasDescuento) => {
    setReglas(r);
    guardarReglasDescuento(r);
    setGuardado(true);
    setTimeout(() => setGuardado(false), 1500);
  };

  const cambiarMonto = (id: string, v: string) =>
    setReglas(r => ({ ...r, motivos: r.motivos.map(m => (m.id === id ? { ...m, monto: Math.max(0, Number(v) || 0) } : m)) }));
  const quitarMotivo = (id: string) => guardar({ ...reglas, motivos: reglas.motivos.filter(m => m.id !== id) });
  const agregarMotivo = () => {
    const nombre = nuevoMotivo.trim();
    if (!nombre || reglas.motivos.some(m => m.nombre.toLowerCase() === nombre.toLowerCase())) return;
    guardar({ ...reglas, motivos: [...reglas.motivos, { id: `m${Date.now()}`, nombre, monto: 0 }] });
    setNuevoMotivo('');
  };

  const cambiarTramo = (i: number, campo: 'desdeMin' | 'monto', v: string) =>
    setReglas(r => ({ ...r, tardanza: r.tardanza.map((t, k) => (k === i ? { ...t, [campo]: Math.max(0, Number(v) || 0) } : t)) }));
  const quitarTramo = (i: number) => guardar({ ...reglas, tardanza: reglas.tardanza.filter((_, k) => k !== i) });
  const agregarTramo = () => {
    const ultimo = reglas.tardanza[reglas.tardanza.length - 1];
    guardar({ ...reglas, tardanza: [...reglas.tardanza, { desdeMin: ultimo ? ultimo.desdeMin + 15 : 1, monto: 0 }] });
  };

  const campo = 'w-20 h-9 px-2 text-xs font-black text-right bg-[#0A0E11] border border-[#2E3847] rounded-lg text-[#F0F4F8] focus:border-[#00CED1] focus:outline-none';

  return (
    <div className="bg-[#181D22] p-4 rounded-2xl border border-[#252D38] space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <MinusCircle className="w-4 h-4 text-rose-400" />
          <h3 className="font-extrabold text-xs text-[#F0F4F8]">Descuentos y tardanzas</h3>
        </div>
        {guardado && <span className="text-[10px] font-bold text-emerald-400 flex items-center gap-1"><Check className="w-3 h-3" />Guardado</span>}
      </div>
      <p className="text-[11px] text-[#8A9BB0] leading-relaxed">
        Monto que se propone al aplicar un descuento desde el servicio o desde Asistencia. Siempre se puede cambiar antes de guardarlo. En 0 se escribe cada vez.
      </p>

      {/* Tardanza por minutos */}
      <div className="rounded-xl bg-[#111418] border border-[#252D38] p-3 space-y-2">
        <p className="text-[11px] font-black text-amber-300 flex items-center gap-1.5"><Clock className="w-3.5 h-3.5" />Tardanza según minutos tarde</p>
        <p className="text-[10px] text-[#8A9BB0]">Los minutos se cuentan desde la hora límite de Asistencia (Personas › Asistencia).</p>
        {reglas.tardanza.length === 0 && (
          <p className="text-[11px] text-[#5A6D82]">Sin tramos: se usa el monto fijo de «Tardanza» de abajo.</p>
        )}
        {reglas.tardanza.map((t, i) => (
          <div key={i} className="flex items-center gap-2 text-[11px] text-[#8A9BB0]">
            <span>Desde</span>
            <input type="number" min="0" inputMode="numeric" value={t.desdeMin} onChange={e => cambiarTramo(i, 'desdeMin', e.target.value)} onBlur={() => guardar(reglas)} className={campo} aria-label="Minutos tarde" />
            <span>min →</span>
            <span className="font-bold">S/</span>
            <input type="number" min="0" step="0.5" inputMode="decimal" value={t.monto || ''} placeholder="0" onChange={e => cambiarTramo(i, 'monto', e.target.value)} onBlur={() => guardar(reglas)} className={campo} aria-label="Monto" />
            <button type="button" onClick={() => quitarTramo(i)} className="p-1.5 text-red-400 cursor-pointer" aria-label="Quitar tramo"><Trash2 className="w-3.5 h-3.5" /></button>
          </div>
        ))}
        <button type="button" onClick={agregarTramo} className="text-[11px] font-bold text-[#00CED1] flex items-center gap-1 cursor-pointer"><Plus className="w-3.5 h-3.5" />Agregar tramo</button>
      </div>

      {/* Razones con monto fijo */}
      <div className="space-y-1.5">
        {reglas.motivos.map(m => (
          <div key={m.id} className="flex items-center gap-2 px-3 py-2 rounded-xl bg-[#111418] border border-[#252D38]">
            <span className="flex-1 min-w-0 text-xs font-bold text-[#F0F4F8] truncate">{m.nombre}</span>
            <span className="text-[11px] font-bold text-[#8A9BB0]">S/</span>
            <input type="number" min="0" step="0.5" inputMode="decimal" value={m.monto || ''} placeholder="0" onChange={e => cambiarMonto(m.id, e.target.value)} onBlur={() => guardar(reglas)} className={campo} aria-label={`Monto por ${m.nombre}`} />
            {m.id !== MOTIVO_TARDANZA ? (
              <button type="button" onClick={() => quitarMotivo(m.id)} className="p-1.5 text-red-400 cursor-pointer" aria-label={`Quitar ${m.nombre}`}><Trash2 className="w-3.5 h-3.5" /></button>
            ) : <span className="w-6" />}
          </div>
        ))}
        <div className="flex gap-2">
          <input type="text" value={nuevoMotivo} onChange={e => setNuevoMotivo(e.target.value)} onKeyDown={e => e.key === 'Enter' && agregarMotivo()} placeholder="Otra razón (ej. Sin fotos del antes)" className="flex-1 min-w-0 h-9 px-3 text-xs font-bold bg-[#111418] border border-[#2E3847] rounded-lg text-[#F0F4F8] placeholder-[#4A5A70] focus:border-[#00CED1] focus:outline-none" />
          <button type="button" onClick={agregarMotivo} className="px-3 h-9 rounded-lg bg-[#00CED1] text-slate-950 text-xs font-black flex items-center gap-1 cursor-pointer"><Plus className="w-3.5 h-3.5" />Agregar</button>
        </div>
      </div>
    </div>
  );
};
