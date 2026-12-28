import React, { useCallback, useEffect, useState } from 'react';
import { Award, ChevronLeft, ChevronRight, Clock, Play, RefreshCw, Star, TrendingUp } from 'lucide-react';
import { DatosLogros, DescuentoLogro, ErrorSesion, Sesion, ServicioLogro, misLogros } from './api';
import { leerMetaConcepto, limpiarConcepto } from '../integrations/supabase-main/cajaCategorias';
import { puntosPorPrecio } from '../utils/puntos';
import { normalizarTurno, ordenTurno } from '../utils/businessRules';

// =========================================================================
// MIS LOGROS: lo que el operario hizo en la semana (lunes a domingo).
// * Puntos: los mismos de "Puntos y sueldos de la semana" en Caja: los puestos a mano
//   en la agenda o por el precio (1 hasta S/ 199, 2 desde S/ 200…); solo servicios
//   terminados y para el operario asignado.
// * Descuentos: salidas de Caja con casilla DESCUENTO y el número de servicio del día.
// * Horas: inicio = cuando tocó "Iniciar servicio"; fin = cuando quedó terminado
//   (al tocar "Finalizar servicio", o cuando la oficina lo marca terminado).
// =========================================================================

const hoyLima = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(new Date());
const sumarDias = (f: string, n: number) => {
  const d = new Date(f + 'T12:00:00'); d.setDate(d.getDate() + n);
  return new Intl.DateTimeFormat('en-CA').format(d);
};
const lunesDe = (f: string) => sumarDias(f, -((new Date(f + 'T12:00:00').getDay() + 6) % 7));
const horaLima = (iso: string) =>
  new Date(iso).toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'America/Lima' });
/** "15:40" → "03:40 p. m." (mismo formato que horaLima) */
const hora12 = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  if (Number.isNaN(h)) return hhmm;
  const d = new Date(2000, 0, 1, h, m || 0);
  return d.toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit', hour12: true });
};
const diaCorto = (f: string) => new Date(f + 'T12:00:00').toLocaleDateString('es-PE', { weekday: 'long', day: 'numeric' });
const fechaCorta = (f: string) => new Date(f + 'T12:00:00').toLocaleDateString('es-PE', { day: 'numeric', month: 'short' });
const soles = (n: number) => `S/ ${(Math.round(n * 100) / 100).toFixed(2).replace(/\.00$/, '')}`;
const pts = (n: number) => `${Math.round(n * 100) / 100} ${n === 1 ? 'punto' : 'puntos'}`;
const ORDINAL = ['1er', '2do', '3er', '4to', '5to', '6to', '7mo', '8vo'];
const nroTxt = (n: number) => `${ORDINAL[n - 1] || `${n}°`} servicio`;

/** Razón del descuento como la muestra Caja: "Tardanza · 22 min tarde" */
const razon = (concepto: string) => {
  let t = limpiarConcepto(concepto).replace(/\s*·\s*\d+°\s*servicio\b.*$/i, '').trim();
  t = t.replace(/^descuento(\s+por)?(\s+|$)/i, '').trim();
  return t ? t.charAt(0).toUpperCase() + t.slice(1) : 'Sin razón anotada';
};

const puntosDe = (s: ServicioLogro) => {
  const manual = s.puntos_manual === null || s.puntos_manual === '' ? NaN : Number(s.puntos_manual);
  return !Number.isNaN(manual) && manual >= 0 ? manual : puntosPorPrecio(Number(s.precio_final) || 0);
};

const minutosEntre = (a: string, b: string) => Math.round((new Date(b).getTime() - new Date(a).getTime()) / 60000);
const duracionTxt = (min: number) => (min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')} min`);

// ---------------------------------------------------------- mensajes que animan
const elegir = (lista: string[], semilla: string) => {
  let h = 0; for (const c of semilla) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return lista[h % lista.length];
};
const mensajeSemana = (puntos: number, terminados: number, esActual: boolean, semilla: string) => {
  if (!terminados) return esActual
    ? elegir(['Una semana nueva para lucirte. ¡Vamos con todo!', 'Cada servicio suma. ¡Arranquemos fuerte!', 'Esta semana es tuya. ¡A darle!'], semilla)
    : 'Esta semana no tuviste servicios terminados.';
  if (puntos < 5) return elegir(['¡Buen comienzo! Cada servicio cuenta.', 'Vas sumando. ¡Sigue así!', 'Paso a paso se llega lejos. ¡Bien hecho!'], semilla);
  if (puntos < 10) return elegir(['¡Vas muy bien! Tus clientes lo notan.', '¡Gran ritmo! Sigue sumando puntos.', '¡Buen trabajo! Tu esfuerzo se ve.'], semilla);
  if (puntos < 15) return elegir(['¡Semana fuerte! Eres parte clave de SUMAQ.', '¡Imparable! Qué buena semana llevas.', '¡Excelente! Así se hace.'], semilla);
  return elegir(['¡Semana de campeón! Gracias por tu esfuerzo.', '¡Increíble semana! Eres un ejemplo para el equipo.', '¡Wow! Tus números hablan por ti.'], semilla);
};
const mensajeDia = (puntos: number, semilla: string) =>
  puntos >= 4 ? elegir(['¡Día espectacular!', '¡Qué jornada!', '¡Brillaste hoy!'], semilla)
    : elegir(['¡Buen trabajo!', '¡Así se hace!', '¡Bien hecho!', '¡Día productivo!'], semilla);

// ---------------------------------------------------------- armado de la semana
interface ServicioDia { s: ServicioLogro; nro: number; puntos: number; cuenta: boolean; descuentos: DescuentoLogro[] }
interface Dia {
  fecha: string; servicios: ServicioDia[]; puntos: number; terminados: number;
  descuentosDia: DescuentoLogro[]; totalDescuentos: number; asistencia?: { hora: string; tardanza: boolean };
}

const armarSemana = (datos: DatosLogros, lunes: string): Dia[] =>
  Array.from({ length: 7 }, (_, i) => {
    const fecha = sumarDias(lunes, i);
    const suyos = datos.servicios
      .filter(s => s.fecha === fecha)
      .sort((a, b) =>
        ordenTurno(normalizarTurno(a.horario, a.hora_estimada)) - ordenTurno(normalizarTurno(b.horario, b.hora_estimada))
        || (Number(a.orden) || 0) - (Number(b.orden) || 0));
    const delDia = datos.descuentos.filter(d => d.fecha === fecha);
    const usados = new Set<DescuentoLogro>();
    const servicios: ServicioDia[] = suyos.map((s, j) => {
      const nro = j + 1;
      const descuentos = delDia.filter(d => leerMetaConcepto(d.concepto).nro === nro);
      descuentos.forEach(d => usados.add(d));
      const cuenta = s.estado === 'COMPLETADO' && s.principal;
      return { s, nro, puntos: puntosDe(s), cuenta, descuentos };
    });
    const a = datos.asistencias.find(x => x.fecha === fecha);
    return {
      fecha,
      servicios,
      puntos: Math.round(servicios.reduce((t, x) => t + (x.cuenta ? x.puntos : 0), 0) * 100) / 100,
      terminados: servicios.filter(x => x.s.estado === 'COMPLETADO').length,
      descuentosDia: delDia.filter(d => !usados.has(d)),
      totalDescuentos: delDia.reduce((t, d) => t + (Number(d.monto) || 0), 0),
      asistencia: a ? { hora: a.hora, tardanza: a.tardanza } : undefined
    };
  });

// ---------------------------------------------------------------- pantalla
export const MisLogros: React.FC<{ sesion: Sesion; alSalir: () => void }> = ({ sesion, alSalir }) => {
  const lunesActual = lunesDe(hoyLima());
  const [lunes, setLunes] = useState(lunesActual);
  const [datos, setDatos] = useState<DatosLogros | null>(null);
  const [error, setError] = useState('');
  const [cargando, setCargando] = useState(false);

  const cargar = useCallback(async () => {
    setCargando(true); setError('');
    try { setDatos(await misLogros(sesion.token, lunes, sumarDias(lunes, 6))); }
    catch (e: any) { if (e instanceof ErrorSesion) { alSalir(); return; } setError(e.message || 'No se pudo cargar'); }
    setCargando(false);
  }, [sesion.token, lunes, alSalir]);

  useEffect(() => { setDatos(null); cargar(); }, [cargar]);

  const hoy = hoyLima();
  const esActual = lunes === lunesActual;
  const dias = datos ? armarSemana(datos, lunes) : [];
  const puntosSemana = Math.round(dias.reduce((t, d) => t + d.puntos, 0) * 100) / 100;
  const terminados = dias.reduce((t, d) => t + d.terminados, 0);
  const descuentosSemana = dias.reduce((t, d) => t + d.totalDescuentos, 0);
  const asignados = dias.reduce((t, d) => t + d.servicios.length, 0);

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between bg-[#111418] border border-[#252D38] rounded-2xl p-2">
        <button onClick={() => setLunes(sumarDias(lunes, -7))} className="p-2.5 text-[#8A9BB0]" aria-label="Semana anterior"><ChevronLeft className="w-5 h-5" /></button>
        <div className="text-center">
          <p className="text-sm font-black text-[#F0F4F8]">{esActual ? 'Esta semana' : lunes === sumarDias(lunesActual, -7) ? 'Semana pasada' : 'Semana'}</p>
          <p className="text-[11px] text-[#8A9BB0]">{fechaCorta(lunes)} – {fechaCorta(sumarDias(lunes, 6))}</p>
        </div>
        <button onClick={() => setLunes(sumarDias(lunes, 7))} disabled={esActual} className="p-2.5 text-[#8A9BB0] disabled:opacity-20" aria-label="Semana siguiente"><ChevronRight className="w-5 h-5" /></button>
      </div>

      {error && <p className="text-xs text-red-300 bg-red-950/40 border border-red-900 rounded-xl p-2.5">{error}</p>}
      {!datos && !error && <p className="text-center text-sm text-[#8A9BB0] py-8">Cargando…</p>}

      {datos && (
        <>
          <div className="rounded-3xl p-5 bg-gradient-to-br from-[#00CED1]/25 to-[#111418] border border-[#00CED1]/40 space-y-3">
            <div className="flex items-center gap-2">
              <Award className="w-6 h-6 text-amber-300" />
              <p className="text-sm font-bold text-[#C9D4E0]">{mensajeSemana(puntosSemana, terminados, esActual, lunes + sesion.operario_id)}</p>
            </div>
            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="rounded-2xl bg-black/25 p-2.5">
                <p className="text-3xl font-black text-[#F0F4F8]">{puntosSemana}</p>
                <p className="text-[11px] text-[#8A9BB0]">puntos</p>
              </div>
              <div className="rounded-2xl bg-black/25 p-2.5">
                <p className="text-3xl font-black text-[#F0F4F8]">{terminados}</p>
                <p className="text-[11px] text-[#8A9BB0]">{terminados === 1 ? 'servicio' : 'servicios'}</p>
              </div>
              <div className="rounded-2xl bg-black/25 p-2.5">
                <p className={`text-xl font-black pt-1.5 ${descuentosSemana > 0 ? 'text-red-300' : 'text-emerald-300'}`}>{descuentosSemana > 0 ? `-${soles(descuentosSemana)}` : '0'}</p>
                <p className="text-[11px] text-[#8A9BB0] pt-1">descuentos</p>
              </div>
            </div>
            {terminados > 0 && descuentosSemana === 0 && (
              <p className="text-xs font-bold text-emerald-300 flex items-center gap-1.5"><Star className="w-4 h-4" />Cero descuentos esta semana. ¡Impecable!</p>
            )}
            {asignados > terminados && esActual && (
              <p className="text-xs text-[#8A9BB0] flex items-center gap-1.5"><TrendingUp className="w-4 h-4" />Te quedan {asignados - terminados} {asignados - terminados === 1 ? 'servicio' : 'servicios'} por terminar esta semana.</p>
            )}
          </div>

          {dias.filter(d => d.servicios.length || d.descuentosDia.length || d.fecha === hoy).map(d => (
            <div key={d.fecha} className="bg-[#111418] border border-[#252D38] rounded-2xl p-4 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-base font-black text-[#F0F4F8] first-letter:uppercase">{d.fecha === hoy ? 'Hoy' : diaCorto(d.fecha)}</p>
                  <p className="text-xs text-[#8A9BB0]">
                    {d.puntos > 0 ? mensajeDia(d.puntos, d.fecha + sesion.operario_id)
                      : d.servicios.length ? (d.fecha >= hoy ? 'Tus servicios te esperan. ¡Éxitos!' : 'Sin servicios terminados')
                      : 'Aún no tienes servicios hoy'}
                    {d.asistencia && ` · Llegaste ${horaLima(d.asistencia.hora)}${d.asistencia.tardanza ? ' (tardanza)' : ' (puntual)'}`}
                  </p>
                </div>
                <div className="text-right shrink-0">
                  <p className="text-xl font-black text-[#00CED1]">{d.puntos}</p>
                  <p className="text-[10px] text-[#8A9BB0]">{d.puntos === 1 ? 'punto' : 'puntos'}</p>
                </div>
              </div>

              {d.servicios.map(({ s, nro, puntos, cuenta, descuentos }) => {
                const fin = s.fin ? horaLima(s.fin) : s.estado === 'COMPLETADO' && s.hora_caja ? hora12(s.hora_caja) : '';
                const dur = s.inicio && s.fin ? minutosEntre(s.inicio, s.fin) : null;
                return (
                  <div key={s.id} className="rounded-xl bg-[#181D22] border border-[#2E3847] p-3 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-[11px] font-black text-[#00CED1]">{nroTxt(nro)} · {s.distrito}</p>
                        <p className="text-sm font-bold text-[#F0F4F8] truncate">{s.servicio_detalle}</p>
                      </div>
                      {cuenta ? (
                        <span className="shrink-0 text-xs font-black px-2 py-1 rounded-lg bg-[#00CED1]/15 text-[#00CED1]">+{pts(puntos)}</span>
                      ) : s.estado === 'COMPLETADO' ? (
                        <span className="shrink-0 text-[10px] font-bold px-2 py-1 rounded-lg bg-slate-800 text-slate-300">Apoyo</span>
                      ) : (
                        <span className="shrink-0 text-[10px] font-bold px-2 py-1 rounded-lg bg-amber-950/50 text-amber-300">Pendiente · {pts(puntos)}</span>
                      )}
                    </div>
                    <div className="grid grid-cols-2 gap-2 text-xs">
                      <div><p className="text-[#8A9BB0] flex items-center gap-1"><Play className="w-3 h-3" />Inicio</p><p className="font-black text-[#F0F4F8]">{s.inicio ? horaLima(s.inicio) : 'No marcado'}</p></div>
                      <div><p className="text-[#8A9BB0] flex items-center gap-1"><Clock className="w-3 h-3" />Fin</p><p className="font-black text-[#F0F4F8]">{fin || (s.estado === 'COMPLETADO' ? 'Sin hora' : '—')}{dur !== null && dur > 0 && <span className="font-normal text-[#8A9BB0]"> · {duracionTxt(dur)}</span>}</p></div>
                    </div>
                    {descuentos.length > 0 ? descuentos.map((x, k) => (
                      <p key={k} className="text-xs font-bold text-red-300 bg-red-950/40 border border-red-900 rounded-lg p-2">Descuento -{soles(Number(x.monto) || 0)} · {razon(x.concepto)}</p>
                    )) : s.estado === 'COMPLETADO' && (
                      <p className="text-[11px] text-emerald-300/80">Sin descuentos ✓</p>
                    )}
                    {!cuenta && s.estado === 'COMPLETADO' && <p className="text-[11px] text-[#8A9BB0]">Los puntos de este servicio van a tu compañero asignado.</p>}
                  </div>
                );
              })}

              {d.descuentosDia.map((x, k) => (
                <p key={k} className="text-xs font-bold text-red-300 bg-red-950/40 border border-red-900 rounded-lg p-2">Descuento del día -{soles(Number(x.monto) || 0)} · {razon(x.concepto)}</p>
              ))}
            </div>
          ))}

          {asignados === 0 && (
            <p className="text-center text-sm text-[#8A9BB0] py-4">{esActual ? 'Cuando termines tus servicios, aquí verás tus puntos.' : 'No tuviste servicios esta semana.'}</p>
          )}
          <p className="text-[11px] text-[#8A9BB0] text-center">Los puntos cuentan cuando el servicio queda terminado. Si algo no cuadra, avisa a la oficina.</p>
        </>
      )}
      <button onClick={cargar} disabled={cargando} className="w-full py-2.5 text-xs text-[#8A9BB0] font-bold flex items-center justify-center gap-1.5"><RefreshCw className={`w-3.5 h-3.5 ${cargando ? 'animate-spin' : ''}`} />Actualizar</button>
    </div>
  );
};
