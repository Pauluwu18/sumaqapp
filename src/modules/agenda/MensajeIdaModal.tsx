import React, { useEffect, useMemo, useState } from 'react';
import { X, Copy, Check, Send, Car, Home, Wand2, ChevronDown, ChevronUp, Eraser } from 'lucide-react';
import type { Operario, ServicioAgenda } from '../../types';
import { armarMensajeIda, armarMensajeVuelta } from '../../utils/mensajeIda';
import { useEtiquetas, ponerParadaServicio, cambiarColorEtiqueta } from '../../integrations/supabase-main/etiquetas';
import { ordenarOperarios } from '../../integrations/supabase-operators/operators';
import {
  COLORES_GRUPO, MAX_POR_TAXI, SOLO, colorPorDefecto, crearParadasDe, nombreEtiquetaParada, idasDesactualizadas, primeroPorOperario, ultimoPorOperario,
  vueltasDesactualizadas, type TipoParada
} from '../../utils/paradas';
import { claveOperario } from '../../utils/taxiServicio';
import { ubicacionDeServicio } from '../../utils/sugerenciaOperarios';

// =========================================================================
// TAXIS DEL DÍA (ida y vuelta) en una sola pantalla:
//   1) Cada operario en una tarjeta: tocar "Solo", "Taxi 1", "Taxi 2"… (máx. 5 por grupo)
//   2) "Armar automático" junta a los que quedan cerca (sin pasar de 3 por taxi)
//   3) El mensaje para el grupo se arma solo: Copiar o Enviar por WhatsApp
// Se guarda con las mismas etiquetas de siempre (🚕 IDA TAXI 1, 🏠 VUELTA SOLO…).
// =========================================================================

interface Props {
  fecha: string;
  servicios: ServicioAgenda[];
  operarios: Operario[];
  onClose: () => void;
  /** (ya no se usa: todo se asigna aquí mismo) */
  onEtiquetar?: (svc: ServicioAgenda) => void;
}

/** Un servicio donde empieza (ida) o termina (vuelta) el día de uno o más operarios */
interface Tarjeta {
  servicio: ServicioAgenda;
  operarios: Operario[];
  personas: number;
  orden: number;
}

const KM_CERCA = 10; // para armar automático: juntar en el mismo taxi si quedan a menos de esto

const km = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => {
  const r = Math.PI / 180;
  const x = (b.lng - a.lng) * r * Math.cos(((a.lat + b.lat) / 2) * r);
  const y = (b.lat - a.lat) * r;
  return Math.sqrt(x * x + y * y) * 6371;
};

const horaCorta = (h?: string) => {
  const m = (h || '').toLowerCase().match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm)/);
  return m ? `${m[1]}${m[2] && m[2] !== '00' ? `:${m[2]}` : ''}${m[3]}` : '';
};

const numTaxi = (t: string) => Number(t.replace(/\D/g, '')) || 0;

export const MensajeIdaModal: React.FC<Props> = ({ fecha, servicios, operarios, onClose }) => {
  const { nombresDe, asignaciones, catalogo } = useEtiquetas();
  const paradasDe = useMemo(() => crearParadasDe(nombresDe), [asignaciones, catalogo]); // eslint-disable-line react-hooks/exhaustive-deps
  const [tipo, setTipo] = useState<TipoParada>('IDA');
  const [ocupado, setOcupado] = useState('');
  const [verMensaje, setVerMensaje] = useState(false);
  const [copiado, setCopiado] = useState(false);
  // Elección hecha aquí, para verla al instante mientras se guarda
  const [local, setLocal] = useState<Record<string, string | null>>({});
  useEffect(() => setLocal({}), [tipo, fecha, asignaciones]);

  const delDia = useMemo(() => servicios.filter(s => s.fecha === fecha && s.estado !== 'CANCELADO'), [servicios, fecha]);
  const grupoDe = (id: string): string | undefined => (id in local ? local[id] || undefined : tipo === 'IDA' ? paradasDe(id).ida : paradasDe(id).vuelta);

  // Tarjetas: primer servicio (ida) o último (vuelta) de cada operario, ordenadas por N° de operario
  const tarjetas = useMemo<Tarjeta[]>(() => {
    const mapa = tipo === 'IDA' ? primeroPorOperario(delDia) : ultimoPorOperario(delDia);
    const orden = ordenarOperarios(operarios);
    const porServicio = new Map<string, Tarjeta>();
    for (const [opId, s] of mapa) {
      const op = operarios.find(o => o.id === opId);
      if (!op) continue;
      const pos = orden.findIndex(o => o.id === opId);
      const t = porServicio.get(s.id) || { servicio: s, operarios: [], personas: 0, orden: pos };
      t.operarios.push(op);
      t.personas = t.operarios.length;
      t.orden = Math.min(t.orden, pos);
      porServicio.set(s.id, t);
    }
    return [...porServicio.values()].sort((a, b) => a.orden - b.orden);
  }, [tipo, delDia, operarios]);

  // Personas por taxi (con lo elegido aquí)
  const ocupacion = useMemo(() => {
    const m = new Map<string, number>();
    for (const t of tarjetas) {
      const g = grupoDe(t.servicio.id);
      if (g && g !== SOLO) m.set(g, (m.get(g) || 0) + t.personas);
    }
    return m;
  }, [tarjetas, local, paradasDe, tipo]); // eslint-disable-line react-hooks/exhaustive-deps

  const taxis = useMemo(() => {
    const usados = [...ocupacion.keys()].sort((a, b) => numTaxi(a) - numTaxi(b));
    const max = usados.reduce((m, t) => Math.max(m, numTaxi(t)), 0);
    return [...usados, `TAXI ${max + 1}`];
  }, [ocupacion]);

  // Color de cada grupo (el de su etiqueta; se cambia tocando el punto de color del grupo)
  const [paleta, setPaleta] = useState<string | null>(null);
  const etiquetaDe = (grupo: string) => catalogo.find(e => e.nombre.toLowerCase() === nombreEtiquetaParada(tipo, grupo).toLowerCase());
  const colorDe = (grupo: string) => etiquetaDe(grupo)?.color || colorPorDefecto(grupo);
  const elegirColor = async (grupo: string, color: string) => {
    setPaleta(null);
    const et = etiquetaDe(grupo);
    if (et) await cambiarColorEtiqueta(et.id, color);
  };

  const nombre = (o: Operario) => claveOperario(o.nombres || o.nombre_completo || '');
  const sinElegir = tarjetas.filter(t => !grupoDe(t.servicio.id));

  const guardar = async (cambios: { id: string; grupo: string | null }[]) => {
    setLocal(l => ({ ...l, ...Object.fromEntries(cambios.map(c => [c.id, c.grupo])) }));
    setOcupado('Guardando…');
    try {
      for (const c of cambios) await ponerParadaServicio(c.id, tipo, c.grupo);
      // Si cambió quién es el primero/último del día, se quita la etiqueta vieja que quedó
      const viejos = tipo === 'IDA' ? idasDesactualizadas(delDia, paradasDe) : vueltasDesactualizadas(delDia, paradasDe);
      for (const v of viejos) if (!cambios.some(c => c.id === v.id)) await ponerParadaServicio(v.id, tipo, null);
      setOcupado('');
    } catch {
      setOcupado('No se pudo guardar. Revisa tu conexión.');
    }
  };

  const elegir = (t: Tarjeta, grupo: string) => guardar([{ id: t.servicio.id, grupo: grupoDe(t.servicio.id) === grupo ? null : grupo }]);

  /** Junta en taxis (de máx. 5) a los que aún no tienen taxi, empezando por los que quedan más cerca. */
  const armarAutomatico = () => {
    const pendientes = sinElegir
      .map(t => ({ t, pos: ubicacionDeServicio(t.servicio) }))
      .filter(x => x.t.personas <= MAX_POR_TAXI);
    if (!pendientes.length) return;
    let siguiente = taxis.reduce((m, x) => Math.max(m, numTaxi(x)), 0);
    if (ocupacion.size === 0) siguiente = 0;
    const cambios: { id: string; grupo: string | null }[] = [];
    while (pendientes.length) {
      const base = pendientes.shift()!;
      const grupo = [base];
      let gente = base.t.personas;
      for (;;) {
        let mejor = -1;
        let dist = Infinity;
        pendientes.forEach((p, k) => {
          if (gente + p.t.personas > MAX_POR_TAXI) return;
          const d = Math.min(...grupo.map(g => (g.pos && p.pos ? km(g.pos, p.pos) : g.t.servicio.distrito === p.t.servicio.distrito ? 0 : Infinity)));
          if (d < dist) { dist = d; mejor = k; }
        });
        if (mejor === -1 || dist > KM_CERCA) break;
        const [p] = pendientes.splice(mejor, 1);
        grupo.push(p);
        gente += p.t.personas;
      }
      siguiente += 1;
      for (const g of grupo) cambios.push({ id: g.t.servicio.id, grupo: `TAXI ${siguiente}` });
    }
    guardar(cambios);
  };

  const borrarTodo = () => {
    const cambios = tarjetas.filter(t => grupoDe(t.servicio.id)).map(t => ({ id: t.servicio.id, grupo: null }));
    if (cambios.length && confirm(`¿Quitar todos los taxis de ${tipo === 'IDA' ? 'ida' : 'vuelta'} de este día?`)) guardar(cambios);
  };

  // Mensaje para el grupo (con lo elegido aquí ya aplicado)
  const paradasConLocal = useMemo(
    () => (id: string) => {
      const p = paradasDe(id);
      if (!(id in local)) return p;
      return tipo === 'IDA' ? { ...p, ida: local[id] || undefined } : { ...p, vuelta: local[id] || undefined };
    },
    [paradasDe, local, tipo]
  );
  const mensaje = useMemo(
    () => (tipo === 'IDA' ? armarMensajeIda(fecha, delDia, operarios, paradasConLocal) : armarMensajeVuelta(fecha, delDia, operarios, paradasConLocal)),
    [tipo, fecha, delDia, operarios, paradasConLocal]
  );
  const [texto, setTexto] = useState(mensaje);
  useEffect(() => setTexto(mensaje), [mensaje]);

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

  const colorTipo = tipo === 'IDA' ? 'text-amber-400' : 'text-[#B197FC]';

  return (
    <div className="fixed inset-0 z-[70] bg-black/70 flex items-end sm:items-center justify-center p-0 sm:p-4" onClick={onClose}>
      <div className="w-full sm:max-w-md bg-[#111418] border border-[#2E3847] rounded-t-3xl sm:rounded-3xl p-4 space-y-3 max-h-[92vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-black text-[#F0F4F8] flex items-center gap-2">
            <Car className="w-4 h-4 text-amber-400" /> Taxis del día
          </h3>
          <button onClick={onClose} className="p-1.5 rounded-lg bg-[#181D22] text-[#8A9BB0]" aria-label="Cerrar"><X className="w-4 h-4" /></button>
        </div>

        <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#181D22] border border-[#2E3847]">
          {(['IDA', 'VUELTA'] as TipoParada[]).map(t => (
            <button key={t} type="button" onClick={() => setTipo(t)} className={`py-2 rounded-lg text-xs font-black flex items-center justify-center gap-1.5 ${tipo === t ? 'bg-[#252D38] text-[#F0F4F8]' : 'text-[#8A9BB0]'}`}>
              {t === 'IDA' ? <><Car className="w-3.5 h-3.5 text-amber-400" />Ida (1er servicio)</> : <><Home className="w-3.5 h-3.5 text-[#B197FC]" />Vuelta (último)</>}
            </button>
          ))}
        </div>

        {tarjetas.length === 0 ? (
          <p className="text-xs text-[#8A9BB0] py-8 text-center">No hay servicios con operario asignado este día.</p>
        ) : (
          <>
            {/* Paso 1 */}
            <div className="flex items-center justify-between gap-2">
              <p className="text-[11px] text-[#8A9BB0]">
                <b className="text-[#F0F4F8]">1.</b> Toca cómo {tipo === 'IDA' ? 'va' : 'vuelve'} cada uno · máx. {MAX_POR_TAXI} por grupo
                {sinElegir.length > 0 && <b className="text-amber-300"> · faltan {sinElegir.length}</b>}
              </p>
              <div className="flex gap-1 shrink-0">
                {sinElegir.length > 0 && (
                  <button type="button" disabled={!!ocupado && ocupado === 'Guardando…'} onClick={armarAutomatico} className="px-2.5 py-1.5 rounded-lg bg-[#00CED1]/15 border border-[#00CED1]/40 text-[#00CED1] text-[11px] font-black flex items-center gap-1 cursor-pointer" title="Junta en taxis a los que quedan cerca">
                    <Wand2 className="w-3.5 h-3.5" /> Automático
                  </button>
                )}
                {sinElegir.length < tarjetas.length && (
                  <button type="button" onClick={borrarTodo} className="p-1.5 rounded-lg bg-[#181D22] border border-[#2E3847] text-[#8A9BB0] cursor-pointer" title="Quitar todos" aria-label="Quitar todos los taxis">
                    <Eraser className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            {/* Los que van juntos quedan agrupados: Taxi 1, Taxi 2…, Solos y al final los que faltan */}
            <div className="space-y-3">
              {[
                ...[...ocupacion.keys()].sort((a, b) => numTaxi(a) - numTaxi(b)).map(tx => ({
                  clave: tx, grupo: tx, titulo: `🚖 ${tx.replace('TAXI', 'Grupo')} · ${ocupacion.get(tx)}/${MAX_POR_TAXI} personas`, lista: tarjetas.filter(t => grupoDe(t.servicio.id) === tx), color: colorTipo
                })),
                // Cada uno que va solo es su propia parada (no se juntan)
                ...tarjetas.filter(t => grupoDe(t.servicio.id) === SOLO).map(t => ({
                  clave: `${SOLO}-${t.servicio.id}`, grupo: SOLO, titulo: `🚶🏻 Solo (taxi de 1) · ${t.operarios.map(nombre).join(' y ')}`, lista: [t], color: 'text-[#8A9BB0]'
                })),
                { clave: '', grupo: '', titulo: `Sin taxi todavía (${sinElegir.length})`, lista: sinElegir, color: 'text-amber-300' }
              ].filter(g => g.lista.length).map(g => (
                <div key={g.clave || 'sin'} className="space-y-1.5">
                  <div className="flex items-center gap-2">
                    {g.grupo && (
                      <button
                        type="button"
                        onClick={() => setPaleta(p => (p === g.grupo ? null : g.grupo))}
                        className="w-4 h-4 rounded-full shrink-0 ring-2 ring-[#2E3847] cursor-pointer"
                        style={{ background: colorDe(g.grupo) }}
                        title="Cambiar el color del grupo"
                        aria-label={`Color de ${g.titulo}`}
                      />
                    )}
                    <p className={`text-[11px] font-black ${g.color}`} style={g.grupo ? { color: colorDe(g.grupo) } : undefined}>{g.titulo}</p>
                  </div>
                  {g.grupo && paleta === g.grupo && (
                    <div className="flex flex-wrap gap-1.5 p-2 rounded-xl bg-[#181D22] border border-[#2E3847]">
                      {[...COLORES_GRUPO, '#9CA3AF', '#FACC15', '#E06BF5', '#8D6E4C'].map(c => (
                        <button key={c} type="button" onClick={() => elegirColor(g.grupo, c)} className={`w-6 h-6 rounded-full cursor-pointer ${colorDe(g.grupo).toUpperCase() === c.toUpperCase() ? 'ring-2 ring-offset-2 ring-offset-[#181D22] ring-[#F0F4F8]' : ''}`} style={{ background: c }} aria-label={`Color ${c}`} />
                      ))}
                    </div>
                  )}
                  {g.lista.map(t => {
                const elegido = grupoDe(t.servicio.id);
                return (
                  <div key={t.servicio.id} className={`p-2.5 rounded-xl border ${elegido ? 'bg-[#13171C] border-[#252D38]' : 'bg-amber-500/5 border-amber-500/30'}`}>
                    <p className="text-xs font-black text-[#F0F4F8] truncate">
                      {t.operarios.map(o => `${o.numero ? `${o.numero}. ` : ''}${nombre(o)}`).join(' y ')}
                      <span className="font-bold text-[#8A9BB0]"> · {t.servicio.distrito}{horaCorta(t.servicio.hora_estimada) ? ` · ${horaCorta(t.servicio.hora_estimada)}` : ''}</span>
                    </p>
                    <div className="flex flex-wrap gap-1.5 mt-2">
                      <button
                        type="button"
                        onClick={() => elegir(t, SOLO)}
                        className={`px-3 py-2 rounded-lg border text-xs font-black cursor-pointer ${elegido === SOLO ? 'text-slate-950' : 'bg-[#181D22] border-[#2E3847] text-[#C9D4E0]'}`}
                        style={elegido === SOLO ? { background: colorDe(SOLO), borderColor: colorDe(SOLO) } : undefined}
                      >
                        🚶🏻 Solo
                      </button>
                      {taxis.map(tx => {
                        const activo = elegido === tx;
                        const gente = (ocupacion.get(tx) || 0) - (activo ? t.personas : 0);
                        const lleno = !activo && gente + t.personas > MAX_POR_TAXI;
                        const nuevo = !ocupacion.has(tx);
                        return (
                          <button
                            key={tx}
                            type="button"
                            disabled={lleno}
                            onClick={() => elegir(t, tx)}
                            style={activo ? { background: colorDe(tx), borderColor: colorDe(tx) } : !lleno && !nuevo ? { borderColor: `${colorDe(tx)}88`, color: colorDe(tx) } : undefined}
                            className={`px-3 py-2 rounded-lg border text-xs font-black flex items-center gap-1 ${
                              activo
                                ? 'text-slate-950 cursor-pointer'
                                : lleno
                                  ? 'bg-[#13171C] border-[#252D38] text-[#4A5A70] cursor-not-allowed'
                                  : nuevo
                                    ? 'bg-[#181D22] border-dashed border-[#2E3847] text-[#8A9BB0] cursor-pointer'
                                    : 'bg-[#181D22] border-[#2E3847] text-[#C9D4E0] cursor-pointer'
                            }`}
                          >
                            {activo && <Check className="w-3.5 h-3.5" />}
                            🚖 {nuevo ? `+ ${tx.replace('TAXI', 'Grupo')}` : tx.replace('TAXI', 'Grupo')}
                            {!nuevo && <span className="text-[10px] opacity-70">{gente + (activo ? t.personas : 0)}/{MAX_POR_TAXI}</span>}
                            {lleno && <span className="text-[10px]">lleno</span>}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
                </div>
              ))}
            </div>

            {ocupado && <p className={`text-[11px] font-bold ${ocupado === 'Guardando…' ? 'text-[#8A9BB0]' : 'text-rose-400'}`}>{ocupado}</p>}

            {/* Paso 3: mensaje */}
            {mensaje && (
              <div className="space-y-2">
                <p className="text-[11px] text-[#8A9BB0]"><b className="text-[#F0F4F8]">2.</b> Manda el mensaje al grupo:</p>
                <div className="flex gap-2">
                  <button onClick={copiar} className="flex-1 py-2.5 rounded-xl bg-[#181D22] border border-[#2E3847] text-[#F0F4F8] text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer">
                    {copiado ? <><Check className="w-4 h-4 text-emerald-400" />Copiado</> : <><Copy className="w-4 h-4" />Copiar</>}
                  </button>
                  <a href={`https://wa.me/?text=${encodeURIComponent(texto)}`} target="_blank" rel="noopener noreferrer" className="flex-1 py-2.5 rounded-xl bg-emerald-600 text-white text-xs font-black flex items-center justify-center gap-1.5">
                    <Send className="w-4 h-4" />WhatsApp
                  </a>
                </div>
                <button type="button" onClick={() => setVerMensaje(v => !v)} className="w-full text-[11px] font-bold text-[#8A9BB0] flex items-center justify-center gap-1 cursor-pointer">
                  {verMensaje ? <><ChevronUp className="w-3.5 h-3.5" />Ocultar mensaje</> : <><ChevronDown className="w-3.5 h-3.5" />Ver o corregir el mensaje</>}
                </button>
                {verMensaje && (
                  <textarea
                    value={texto}
                    onChange={e => setTexto(e.target.value)}
                    rows={Math.min(18, texto.split('\n').length + 1)}
                    className="w-full bg-[#181D22] border border-[#2E3847] rounded-xl p-3 text-sm text-[#F0F4F8] font-mono leading-relaxed focus:ring-1 focus:ring-[#00CED1] focus:outline-none"
                  />
                )}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};
