import React, { useCallback, useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Clock, Download, KeyRound, Printer, RefreshCw, Trash2, UserCheck, AlertCircle, Check } from 'lucide-react';
import { Operario, ServicioAgenda } from '../../types';
import { fetchServiciosPorFecha, getServiciosCacheadosPorFecha } from '../../integrations/supabase-main/services';
import { fetchMovimientos, getMovimientosCacheados, suscribirCaja, type MovimientoCaja } from '../../integrations/supabase-main/caja';
import { claveOperario, nombreOperario } from '../../utils/taxiServicio';
import { MOTIVO_TARDANZA, aDescuento, esDescuento, primerServicioDelOperario, soles } from '../../utils/descuentos';
import { DescuentoModal } from '../agenda/DescuentoModal';
import {
  Asistencia, AccesoOperario, URL_APP_OPERARIO, borrarAsistencia, guardarAcceso, resetearPin, guardarHoraLimite, horaLima, hoyLima,
  listarAccesos, listarAsistencias, marcarAsistencia, obtenerHoraLimite, obtenerTokenQR, rotarQR, urlDelQR
} from '../../integrations/supabase-main/asistencia';

const nombreDe = (p: Operario) => (p.nombre_completo || `${p.nombres} ${p.apellidos || ''}`).trim();

export const AsistenciaView: React.FC<{ personas: Operario[] }> = ({ personas }) => {
  const [qrImg, setQrImg] = useState('');
  const [qrUrl, setQrUrl] = useState('');
  const [fecha, setFecha] = useState(hoyLima());
  const [asistencias, setAsistencias] = useState<Asistencia[]>([]);
  const [accesos, setAccesos] = useState<AccesoOperario[]>([]);
  const [horaLimite, setHoraLimite] = useState('07:45');
  const [error, setError] = useState('');
  const [aviso, setAviso] = useState('');
  const [editAcceso, setEditAcceso] = useState<string | null>(null);
  const [dniIn, setDniIn] = useState('');
  const [pinIn, setPinIn] = useState('');
  // Para aplicar el descuento por tardanza al primer servicio del día del operario
  const [serviciosDia, setServiciosDia] = useState<ServicioAgenda[]>(() => getServiciosCacheadosPorFecha(hoyLima()));
  const [movsDia, setMovsDia] = useState<MovimientoCaja[]>(() => getMovimientosCacheados(hoyLima()));
  const [descontar, setDescontar] = useState<Operario | null>(null);

  const activos = personas.filter(p => p.estado === 'ACTIVO');

  const cargarQR = useCallback(async () => {
    const url = urlDelQR(await obtenerTokenQR());
    setQrUrl(url);
    setQrImg(await QRCode.toDataURL(url, { width: 640, margin: 2, errorCorrectionLevel: 'M' }));
  }, []);

  const cargar = useCallback(async () => {
    try {
      setError('');
      const [, ac, lim] = await Promise.all([cargarQR(), listarAccesos(), obtenerHoraLimite()]);
      setAccesos(ac); setHoraLimite(lim);
    } catch (e: any) { setError(e.message || 'No se pudo cargar'); }
  }, [cargarQR]);

  const cargarDia = useCallback(async () => {
    try { setAsistencias(await listarAsistencias(fecha, fecha)); }
    catch (e: any) { setError(e.message || 'No se pudo cargar'); }
  }, [fecha]);

  useEffect(() => { cargar(); }, [cargar]);
  useEffect(() => {
    let vivo = true;
    setServiciosDia(getServiciosCacheadosPorFecha(fecha));
    setMovsDia(getMovimientosCacheados(fecha));
    fetchServiciosPorFecha(fecha).then(l => vivo && setServiciosDia(l)).catch(() => {});
    const cargarMovs = () => fetchMovimientos(fecha).then(l => vivo && setMovsDia(l)).catch(() => {});
    cargarMovs();
    const quitar = suscribirCaja(cargarMovs);
    return () => { vivo = false; quitar(); };
  }, [fecha]);
  const descuentosDe = (p: Operario) =>
    movsDia.filter(m => esDescuento(m) && claveOperario(m.operario) === claveOperario(nombreOperario(p))).map(aDescuento);
  useEffect(() => {
    cargarDia();
    const t = setInterval(cargarDia, 15000);
    return () => clearInterval(t);
  }, [cargarDia]);

  const ok = (m: string) => { setAviso(m); setTimeout(() => setAviso(''), 2500); };
  const tryDo = async (fn: () => Promise<unknown>, msg?: string) => {
    try { setError(''); await fn(); if (msg) ok(msg); } catch (e: any) { setError(e.message || 'Error'); }
  };

  const descargarQR = () => {
    const a = document.createElement('a');
    a.href = qrImg; a.download = 'QR-asistencia-SUMAQ.png'; a.click();
  };
  const imprimirQR = () => {
    const w = window.open('', '_blank');
    if (!w) return;
    w.document.write(`<html><body style="font-family:sans-serif;text-align:center;padding:30px"><h1>SUMAQ · Asistencia</h1><p style="font-size:20px">Escanea para registrar tu llegada</p><img src="${qrImg}" style="width:420px"><p style="color:#555">Abre la cámara de tu celular o la app SUMAQ Operario</p></body></html>`);
    w.document.close(); w.focus(); setTimeout(() => w.print(), 300);
  };

  const guardarAccesoOp = async (p: Operario) => {
    await tryDo(async () => {
      await guardarAcceso(p.id, dniIn.trim(), pinIn.trim(), true);
      setAccesos(await listarAccesos()); setEditAcceso(null); setPinIn('');
    }, 'Acceso guardado');
  };

  const marcarManual = async (p: Operario) => {
    const h = window.prompt(`Hora de llegada de ${nombreDe(p)} (HH:MM, 24 horas)`, '07:30');
    if (!h) return;
    await tryDo(async () => { await marcarAsistencia(p.id, nombreDe(p), fecha, h.trim()); await cargarDia(); }, 'Asistencia marcada');
  };

  const porOperario = new Map(asistencias.map(a => [a.operario_id, a]));
  const llegaron = activos.filter(p => porOperario.has(p.id)).length;

  return (
    <div className="space-y-3.5">
      {error && (
        <div className="p-3 rounded-xl bg-red-950/40 border border-red-900 text-red-300 text-xs flex gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" /><span>{error}</span>
        </div>
      )}
      {aviso && (
        <div className="p-2.5 rounded-xl bg-emerald-950/40 border border-emerald-900 text-emerald-300 text-xs flex gap-2">
          <Check className="w-4 h-4 shrink-0" /><span>{aviso}</span>
        </div>
      )}

      {/* QR */}
      <div className="rounded-2xl border border-[#252D38] bg-[#111418] p-4 space-y-3">
        <h3 className="text-sm font-black text-[#F0F4F8]">QR de asistencia</h3>
        <p className="text-[11px] text-[#8A9BB0]">Imprímelo y pégalo en la base. El operario lo escanea con su app y queda registrada su llegada.</p>
        {qrImg && <img src={qrImg} alt="QR de asistencia" className="w-48 h-48 mx-auto rounded-xl bg-white p-2" />}
        <div className="flex gap-2 flex-wrap justify-center">
          <button onClick={descargarQR} className="px-3 py-2 rounded-xl bg-[#181D22] border border-[#2E3847] text-xs font-bold text-[#F0F4F8] flex items-center gap-1.5"><Download className="w-3.5 h-3.5" />Descargar</button>
          <button onClick={imprimirQR} className="px-3 py-2 rounded-xl bg-[#181D22] border border-[#2E3847] text-xs font-bold text-[#F0F4F8] flex items-center gap-1.5"><Printer className="w-3.5 h-3.5" />Imprimir</button>
          <button
            onClick={() => { if (window.confirm('Se invalida el QR anterior y deberás imprimir el nuevo. ¿Continuar?')) tryDo(async () => { await rotarQR(); await cargarQR(); }, 'QR reemplazado'); }}
            className="px-3 py-2 rounded-xl bg-[#181D22] border border-[#2E3847] text-xs font-bold text-amber-300 flex items-center gap-1.5"><RefreshCw className="w-3.5 h-3.5" />Reemplazar</button>
        </div>
        <p className="text-[10px] text-[#8A9BB0] break-all text-center">App del operario: {URL_APP_OPERARIO}</p>
        <p className="hidden">{qrUrl}</p>
        <div className="flex items-center gap-2 justify-center text-xs text-[#8A9BB0]">
          <Clock className="w-3.5 h-3.5" /> Tardanza desde las
          <input type="time" value={horaLimite} onChange={e => setHoraLimite(e.target.value)}
            onBlur={() => tryDo(() => guardarHoraLimite(horaLimite), 'Hora límite guardada')}
            className="bg-[#0A0E11] border border-[#252D38] rounded-lg px-2 py-1 text-[#F0F4F8]" />
        </div>
      </div>

      {/* Llegadas */}
      <div className="rounded-2xl border border-[#252D38] bg-[#111418] p-4 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-black text-[#F0F4F8] flex items-center gap-1.5"><UserCheck className="w-4 h-4 text-sky-400" />Llegadas ({llegaron}/{activos.length})</h3>
          <input type="date" value={fecha} onChange={e => setFecha(e.target.value)}
            className="bg-[#0A0E11] border border-[#252D38] rounded-lg px-2 py-1 text-xs text-[#F0F4F8]" />
        </div>
        {activos.map(p => {
          const a = porOperario.get(p.id);
          return (
            <div key={p.id} className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-[#181D22] border border-[#252D38]">
              <div className="min-w-0">
                <p className="text-sm font-bold text-[#F0F4F8] truncate">{nombreDe(p)}</p>
                {a ? (
                  <p className={`text-[11px] font-bold ${a.tardanza ? 'text-amber-400' : 'text-emerald-400'}`}>
                    {horaLima(a.hora)} · {a.tardanza ? 'Tardanza' : 'Puntual'} · {a.origen === 'QR' ? 'QR' : 'Manual'}
                  </p>
                ) : <p className="text-[11px] text-[#8A9BB0]">Sin registrar</p>}
                {descuentosDe(p).map(d => (
                  <p key={d.id} className="text-[11px] font-bold text-rose-400">Descuento −{soles(d.monto)} · {d.razon}</p>
                ))}
              </div>
              <div className="flex gap-1.5 shrink-0">
                {a?.tardanza && (
                  <button onClick={() => setDescontar(p)} className="px-2.5 py-1.5 rounded-lg bg-rose-950/50 border border-rose-800 text-[11px] font-bold text-rose-300">
                    {descuentosDe(p).length ? 'Otro desc.' : 'Descontar'}
                  </button>
                )}
                <button onClick={() => marcarManual(p)} className="px-2.5 py-1.5 rounded-lg bg-[#0A0E11] border border-[#2E3847] text-[11px] font-bold text-sky-300">{a ? 'Corregir' : 'Marcar'}</button>
                {a && (
                  <button onClick={() => window.confirm('¿Quitar esta asistencia?') && tryDo(async () => { await borrarAsistencia(a.id); await cargarDia(); })}
                    className="p-1.5 rounded-lg bg-[#0A0E11] border border-[#2E3847] text-red-400" aria-label="Quitar"><Trash2 className="w-3.5 h-3.5" /></button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {descontar && (() => {
        const servicio = primerServicioDelOperario(descontar.id, serviciosDia);
        return (
          <DescuentoModal
            servicio={servicio}
            serviciosDelDia={serviciosDia}
            operarios={personas}
            fecha={fecha}
            operarioInicial={descontar.id}
            motivoInicial={MOTIVO_TARDANZA}
            yaAplicados={descuentosDe(descontar)}
            onClose={() => setDescontar(null)}
            onGuardado={mov => {
              setDescontar(null);
              setMovsDia(l => [...l.filter(m => m.id !== mov.id), mov]);
              ok('Descuento guardado en Caja');
            }}
          />
        );
      })()}

      {/* Accesos */}
      <div className="rounded-2xl border border-[#252D38] bg-[#111418] p-4 space-y-2.5">
        <h3 className="text-sm font-black text-[#F0F4F8] flex items-center gap-1.5"><KeyRound className="w-4 h-4 text-amber-400" />Accesos a la app del operario</h3>
        <p className="text-[11px] text-[#8A9BB0]">Registra el DNI de cada operario. En su primer ingreso, él mismo crea su PIN de 4 números (o puedes ponérselo tú).</p>
        {activos.map(p => {
          const ac = accesos.find(x => x.operario_id === p.id);
          const abierto = editAcceso === p.id;
          return (
            <div key={p.id} className="p-2.5 rounded-xl bg-[#181D22] border border-[#252D38] space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-sm font-bold text-[#F0F4F8] truncate">{nombreDe(p)}</p>
                  <p className={`text-[11px] ${ac ? 'text-emerald-400' : 'text-[#8A9BB0]'}`}>{ac ? `DNI ${ac.dni} · ${ac.tiene_pin ? 'Acceso activo' : 'Esperando que cree su PIN'}` : 'Sin acceso'}</p>
                </div>
                <button onClick={() => { setEditAcceso(abierto ? null : p.id); setDniIn(ac?.dni || p.dni || ''); setPinIn(''); }}
                  className="px-2.5 py-1.5 rounded-lg bg-[#0A0E11] border border-[#2E3847] text-[11px] font-bold text-amber-300">{ac ? 'Cambiar' : 'Crear'}</button>
              </div>
              {abierto && (
                <div className="flex gap-2 flex-wrap">
                  <input value={dniIn} onChange={e => setDniIn(e.target.value.replace(/\D/g, '').slice(0, 8))} inputMode="numeric" placeholder="DNI (8 dígitos)"
                    className="flex-1 min-w-[120px] bg-[#0A0E11] border border-[#252D38] rounded-lg px-2 py-2 text-xs text-[#F0F4F8]" />
                  <input value={pinIn} onChange={e => setPinIn(e.target.value.replace(/\D/g, '').slice(0, 4))} inputMode="numeric" placeholder="PIN (opcional)"
                    className="flex-1 min-w-[120px] bg-[#0A0E11] border border-[#252D38] rounded-lg px-2 py-2 text-xs text-[#F0F4F8]" />
                  <button onClick={() => guardarAccesoOp(p)} disabled={dniIn.length !== 8} className="px-3 py-2 rounded-lg bg-amber-500 text-slate-950 text-xs font-black disabled:opacity-40">Guardar</button>
                  {ac?.tiene_pin && (
                    <button onClick={() => window.confirm('Se borra su PIN y creará uno nuevo al entrar. ¿Continuar?') && tryDo(async () => { await resetearPin(p.id); setAccesos(await listarAccesos()); setEditAcceso(null); }, 'PIN restablecido')}
                      className="px-3 py-2 rounded-lg bg-[#0A0E11] border border-[#2E3847] text-amber-300 text-xs font-bold">Restablecer PIN</button>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
