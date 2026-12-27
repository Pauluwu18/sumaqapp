import React, { useCallback, useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import {
  CalendarCheck, Camera, CheckCircle2, ChevronLeft, ChevronRight, Clock, History, LogOut, MapPin, Navigation,
  QrCode, RefreshCw, Users, Wallet, Briefcase, AlertCircle, Truck
} from 'lucide-react';
import {
  ErrorSesion, FaltaCrearPin, FilaHistorial, METODOS_PAGO, MetodoPagoOp, ServicioOp, Sesion, Yo, crearPin, historial, login, logout,
  misServicios, registrar, terminarServicio, yo
} from './api';
import { normalizarTurno, ordenTurno } from '../utils/businessRules';

const CLAVE_SESION = 'sumaq_operario_sesion';
const CLAVE_QR = 'sumaq_operario_qr_pendiente';

/** Versión del APK instalado (la app nativa añade "SumaqOperarioApk/N" al User-Agent); 0 si se abre en el navegador */
const VERSION_APK = Number((navigator.userAgent.match(/SumaqOperarioApk\/(\d+)/) || [])[1] || 0);
interface InfoVersion { versionCode: number; versionName: string; apk: string; notas?: string }

const useActualizacion = () => {
  const [nueva, setNueva] = useState<InfoVersion | null>(null);
  const [buscando, setBuscando] = useState(false);
  const [sinNovedad, setSinNovedad] = useState(false);
  const buscar = useCallback(async () => {
    if (!VERSION_APK) return;
    setBuscando(true); setSinNovedad(false);
    try {
      const r = await fetch(`./version.json?t=${Date.now()}`, { cache: 'no-store' });
      const v: InfoVersion = await r.json();
      if (v.versionCode > VERSION_APK) setNueva(v); else { setNueva(null); setSinNovedad(true); }
    } catch { /* sin internet: se intenta luego */ }
    setBuscando(false);
  }, []);
  useEffect(() => {
    buscar();
    const vis = () => { if (document.visibilityState === 'visible') buscar(); };
    document.addEventListener('visibilitychange', vis);
    return () => document.removeEventListener('visibilitychange', vis);
  }, [buscar]);
  return { nueva, buscando, sinNovedad, buscar };
};

const hoyLima = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(new Date());
const sumarDias = (f: string, n: number) => {
  const d = new Date(f + 'T12:00:00'); d.setDate(d.getDate() + n);
  return new Intl.DateTimeFormat('en-CA').format(d);
};
const horaLima = (iso: string) =>
  new Date(iso).toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'America/Lima' });
const fechaBonita = (f: string) =>
  new Date(f + 'T12:00:00').toLocaleDateString('es-PE', { weekday: 'long', day: 'numeric', month: 'long' });
const soles = (n: number) => `S/ ${(Math.round(n * 100) / 100).toFixed(2).replace(/\.00$/, '')}`;

/** Del texto del QR saca el código (el QR contiene un enlace con ?qr=CODIGO) */
const leerCodigoQR = (texto: string): string => {
  const t = (texto || '').trim();
  try { const c = new URL(t).searchParams.get('qr'); if (c) return c; } catch { /* no es URL */ }
  return /^[0-9a-f]{16,64}$/i.test(t) ? t : '';
};

const urlMapa = (s: ServicioOp) => {
  if (s.link_maps) return s.link_maps;
  if (/^-?\d+(\.\d+)?,-?\d+(\.\d+)?$/.test(s.geo || '')) return `https://www.google.com/maps/search/?api=1&query=${s.geo}`;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${s.direccion}, ${s.distrito}, Lima`)}`;
};

const COLOR_ESTADO: Record<string, string> = {
  PENDIENTE: 'text-amber-300 bg-amber-950/50 border-amber-800',
  EN_CAMINO: 'text-sky-300 bg-sky-950/50 border-sky-800',
  COMPLETADO: 'text-emerald-300 bg-emerald-950/50 border-emerald-800'
};
const TEXTO_ESTADO: Record<string, string> = { PENDIENTE: 'Pendiente', EN_CAMINO: 'En camino', COMPLETADO: 'Terminado' };

/* ------------------------------------------------------------------ Login */
const Login: React.FC<{ onOk: (s: Sesion) => void }> = ({ onOk }) => {
  const [dni, setDni] = useState('');
  const [pin, setPin] = useState('');
  const [pin2, setPin2] = useState('');
  const [creando, setCreando] = useState(false);
  const [error, setError] = useState('');
  const [cargando, setCargando] = useState(false);
  const enviar = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (creando && pin !== pin2) { setError('Los dos PIN no coinciden.'); return; }
    setCargando(true);
    try {
      onOk(creando ? await crearPin(dni, pin) : await login(dni, pin));
    } catch (err: any) {
      if (err instanceof FaltaCrearPin) { setCreando(true); setPin(''); setPin2(''); }
      else setError(err.message || 'No se pudo ingresar');
    }
    setCargando(false);
  };
  const cambiarModo = (crear: boolean) => { setCreando(crear); setPin(''); setPin2(''); setError(''); };
  const campo = 'w-full bg-[#0A0E11] border border-[#252D38] rounded-xl px-4 py-3 text-[#F0F4F8] text-base';
  return (
    <div className="min-h-screen bg-[#0A0E11] flex items-center justify-center p-5">
      <div className="w-full max-w-sm space-y-3">
        <form onSubmit={enviar} className="bg-[#111418] border border-[#252D38] rounded-3xl p-6 space-y-4">
          <img src="../logo-sumaq.png" alt="" className="h-14 mx-auto" onError={e => ((e.target as HTMLImageElement).style.display = 'none')} />
          <div className="text-center">
            <h1 className="text-xl font-black text-[#F0F4F8]">{creando ? 'Crea tu cuenta' : 'SUMAQ Operario'}</h1>
            <p className="text-xs text-[#8A9BB0]">{creando ? 'Solo la primera vez: con tu DNI eliges un PIN de 4 números' : 'Ingresa con tu DNI y tu PIN'}</p>
          </div>

          {creando && (
            <ol className="text-[11px] text-[#C9D4E0] bg-[#0A0E11] border border-[#252D38] rounded-xl p-3 space-y-1 list-decimal list-inside">
              <li>Escribe tu <b>DNI</b> (8 números).</li>
              <li>Inventa un <b>PIN de 4 números</b> fácil de recordar para ti.</li>
              <li>Repítelo y listo. No se lo pases a nadie.</li>
            </ol>
          )}

          <input value={dni} onChange={e => setDni(e.target.value.replace(/\D/g, '').slice(0, 8))} inputMode="numeric" placeholder="DNI (8 dígitos)" aria-label="DNI" className={campo} />
          <input value={pin} onChange={e => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))} inputMode="numeric" type="password" placeholder={creando ? 'Crea tu PIN (4 números)' : 'PIN (4 dígitos)'} aria-label="PIN" className={campo} />
          {creando && (
            <input value={pin2} onChange={e => setPin2(e.target.value.replace(/\D/g, '').slice(0, 4))} inputMode="numeric" type="password" placeholder="Repite tu PIN" aria-label="Repite tu PIN" className={campo} />
          )}
          {error && <p className="text-xs text-red-300 bg-red-950/40 border border-red-900 rounded-xl p-2.5">{error}</p>}
          <button disabled={cargando || dni.length !== 8 || pin.length !== 4 || (creando && pin2.length !== 4)}
            className="w-full py-3 rounded-xl bg-[#00CED1] text-slate-950 font-black disabled:opacity-40">
            {cargando ? (creando ? 'Creando…' : 'Ingresando…') : creando ? 'Crear mi cuenta e ingresar' : 'Ingresar'}
          </button>
          {!creando && <p className="text-[11px] text-[#8A9BB0] text-center">¿Olvidaste tu PIN? Pídele a tu administrador que lo reinicie.</p>}
        </form>

        {/* Cambio entre ingresar y crear cuenta */}
        {creando ? (
          <button type="button" onClick={() => cambiarModo(false)} className="w-full py-3 rounded-2xl bg-[#111418] border border-[#252D38] text-sm font-bold text-[#8A9BB0]">
            ¿Ya tienes cuenta? <span className="text-[#00CED1] font-black">Ingresa aquí</span>
          </button>
        ) : (
          <button type="button" onClick={() => cambiarModo(true)} className="w-full p-4 rounded-2xl bg-[#00CED1]/10 border border-[#00CED1]/40 text-left flex items-center gap-3">
            <span className="text-2xl">👷</span>
            <span className="flex-1">
              <span className="block text-sm font-black text-[#F0F4F8]">¿Eres operario? Crea tu cuenta</span>
              <span className="block text-[11px] text-[#8A9BB0]">Solo la primera vez: tu DNI y un PIN de 4 números</span>
            </span>
            <span className="text-[#00CED1] text-xl font-black">›</span>
          </button>
        )}
      </div>
    </div>
  );
};

/* --------------------------------------------------------------- Escáner */
const Escaner: React.FC<{ onCodigo: (c: string) => void; onCerrar: () => void }> = ({ onCodigo, onCerrar }) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [msg, setMsg] = useState('Apunta la cámara al código QR');
  const [error, setError] = useState('');

  useEffect(() => {
    let vivo = true;
    let stream: MediaStream | null = null;
    let raf = 0;
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
        if (!vivo) { stream.getTracks().forEach(t => t.stop()); return; }
        const v = videoRef.current!;
        v.srcObject = stream; await v.play();
        const tick = () => {
          if (!vivo) return;
          if (v.readyState >= 2 && v.videoWidth) {
            const w = Math.min(640, v.videoWidth); const h = Math.round(w * v.videoHeight / v.videoWidth);
            canvas.width = w; canvas.height = h; ctx.drawImage(v, 0, 0, w, h);
            const r = jsQR(ctx.getImageData(0, 0, w, h).data, w, h, { inversionAttempts: 'dontInvert' });
            if (r?.data) {
              const c = leerCodigoQR(r.data);
              if (c) { vivo = false; onCodigo(c); return; }
              setMsg('Ese QR no es de asistencia SUMAQ');
            }
          }
          raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
      } catch {
        setError('No se pudo abrir la cámara. Permite el acceso a la cámara en tu navegador, o usa "Tomar foto del QR".');
      }
    })();
    return () => { vivo = false; cancelAnimationFrame(raf); stream?.getTracks().forEach(t => t.stop()); };
  }, [onCodigo]);

  const deFoto = async (f?: File | null) => {
    if (!f) return;
    try {
      const bmp = await createImageBitmap(f);
      const esc = Math.min(1, 1200 / Math.max(bmp.width, bmp.height));
      const c = document.createElement('canvas'); c.width = Math.round(bmp.width * esc); c.height = Math.round(bmp.height * esc);
      const x = c.getContext('2d')!; x.drawImage(bmp, 0, 0, c.width, c.height);
      const r = jsQR(x.getImageData(0, 0, c.width, c.height).data, c.width, c.height);
      const code = r ? leerCodigoQR(r.data) : '';
      if (code) onCodigo(code); else setError('No se encontró un QR de asistencia en la foto. Intenta de nuevo más cerca.');
    } catch { setError('No se pudo leer la foto.'); }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black flex flex-col">
      <div className="flex-1 relative">
        <video ref={videoRef} playsInline muted className="absolute inset-0 w-full h-full object-cover" />
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
          <div className="w-60 h-60 rounded-3xl border-4 border-[#00CED1] shadow-[0_0_0_9999px_rgba(0,0,0,0.55)]" />
        </div>
      </div>
      <div className="bg-[#111418] p-4 space-y-3" style={{ paddingBottom: 'max(1rem, env(safe-area-inset-bottom))' }}>
        <p className={`text-sm text-center font-bold ${error ? 'text-red-300' : 'text-[#F0F4F8]'}`}>{error || msg}</p>
        <label className="block w-full py-3 rounded-xl bg-[#181D22] border border-[#2E3847] text-center text-sm font-bold text-[#F0F4F8]">
          <Camera className="inline w-4 h-4 mr-1.5 -mt-0.5" />Tomar foto del QR
          <input type="file" accept="image/*" capture="environment" className="hidden" onChange={e => deFoto(e.target.files?.[0])} />
        </label>
        <button onClick={onCerrar} className="w-full py-3 rounded-xl text-[#8A9BB0] text-sm font-bold">Cancelar</button>
      </div>
    </div>
  );
};

/* ------------------------------------------------------------ Asistencia */
const PantallaAsistencia: React.FC<{ sesion: Sesion; info: Yo | null; recargar: () => void; alSalir: () => void }> =
({ sesion, info, recargar, alSalir }) => {
  const [escaneando, setEscaneando] = useState(false);
  const [estado, setEstado] = useState<{ tipo: 'ok' | 'ya' | 'error'; texto: string } | null>(null);
  const [enviando, setEnviando] = useState(false);

  const enviar = useCallback(async (codigo: string) => {
    setEscaneando(false); setEnviando(true); setEstado(null);
    try {
      const r = await registrar(sesion.token, codigo);
      setEstado(r.estado === 'OK'
        ? { tipo: 'ok', texto: `¡Asistencia registrada a las ${horaLima(r.hora)}! ${r.tardanza ? '(Tardanza)' : '¡Puntual!'}` }
        : { tipo: 'ya', texto: `Ya habías registrado tu asistencia hoy a las ${horaLima(r.hora)}.` });
      try { navigator.vibrate?.(200); } catch { /* sin vibración */ }
      recargar();
    } catch (e: any) {
      if (e instanceof ErrorSesion) { alSalir(); return; }
      setEstado({ tipo: 'error', texto: e.message || 'No se pudo registrar' });
    }
    setEnviando(false);
  }, [sesion.token, recargar, alSalir]);

  // QR que llegó por el enlace (cámara normal del celular)
  useEffect(() => {
    const c = sessionStorage.getItem(CLAVE_QR);
    if (c) { sessionStorage.removeItem(CLAVE_QR); enviar(c); }
  }, [enviar]);

  const a = info?.asistencia;
  return (
    <div className="space-y-4">
      <div className={`rounded-3xl border p-6 text-center space-y-2 ${a ? (a.tardanza ? 'bg-amber-950/30 border-amber-800' : 'bg-emerald-950/30 border-emerald-800') : 'bg-[#111418] border-[#252D38]'}`}>
        {a ? (
          <>
            <CheckCircle2 className={`w-14 h-14 mx-auto ${a.tardanza ? 'text-amber-400' : 'text-emerald-400'}`} />
            <p className="text-lg font-black text-[#F0F4F8]">Asistencia registrada</p>
            <p className="text-sm text-[#8A9BB0]">Hoy a las <b className="text-[#F0F4F8]">{horaLima(a.hora)}</b> · {a.tardanza ? 'Tardanza' : 'Puntual'}</p>
          </>
        ) : (
          <>
            <QrCode className="w-14 h-14 mx-auto text-[#00CED1]" />
            <p className="text-lg font-black text-[#F0F4F8]">Aún no registras tu llegada</p>
            <p className="text-sm text-[#8A9BB0]">Escanea el QR de la base para marcar tu asistencia.</p>
          </>
        )}
      </div>
      {!a && (
        <button onClick={() => setEscaneando(true)} disabled={enviando}
          className="w-full py-4 rounded-2xl bg-[#00CED1] text-slate-950 font-black text-base flex items-center justify-center gap-2 disabled:opacity-50">
          <QrCode className="w-5 h-5" />{enviando ? 'Registrando…' : 'Escanear QR'}
        </button>
      )}
      {estado && (
        <div className={`p-3 rounded-xl text-sm font-bold border ${estado.tipo === 'error' ? 'bg-red-950/40 border-red-900 text-red-300' : estado.tipo === 'ok' ? 'bg-emerald-950/40 border-emerald-900 text-emerald-300' : 'bg-sky-950/40 border-sky-900 text-sky-300'}`}>{estado.texto}</div>
      )}
      {escaneando && <Escaner onCodigo={enviar} onCerrar={() => setEscaneando(false)} />}
    </div>
  );
};

/* ------------------------------------------- Terminar servicio con su pago */
const ICONO_METODO: Record<MetodoPagoOp, string> = { Efectivo: '💵', Yape: '📱', Plin: '📲', Transferencia: '🏦' };

const TerminarServicio: React.FC<{
  sesion: Sesion; servicio: ServicioOp; nro: number; cobrar: number;
  onHecho: (metodo: MetodoPagoOp) => void; alSalir: () => void;
}> = ({ sesion, servicio, nro, cobrar, onHecho, alSalir }) => {
  const terminado = servicio.estado === 'COMPLETADO';
  const sugerido = (METODOS_PAGO as readonly string[]).includes(servicio.metodo_pago) ? servicio.metodo_pago as MetodoPagoOp : null;
  const [abierto, setAbierto] = useState(false);
  const [metodo, setMetodo] = useState<MetodoPagoOp | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState('');
  const [aviso, setAviso] = useState('');

  const abrir = () => { setAbierto(true); setMetodo(terminado ? sugerido : null); setError(''); setAviso(''); };
  const confirmar = async () => {
    if (!metodo) return;
    setEnviando(true); setError('');
    try {
      const r = await terminarServicio(sesion.token, servicio.id, metodo, nro);
      setAbierto(false);
      setAviso(r.monto > 0
        ? `✅ Listo: ${soles(r.monto)} por ${metodo} ya está en la caja de SUMAQ.`
        : '✅ Listo: servicio terminado.');
      try { navigator.vibrate?.(150); } catch { /* sin vibración */ }
      onHecho(metodo);
    } catch (e: any) {
      if (e instanceof ErrorSesion) { alSalir(); return; }
      setError(e.message || 'No se pudo guardar. Revisa tu internet e intenta de nuevo.');
    }
    setEnviando(false);
  };

  return (
    <div className="space-y-2">
      {terminado && !abierto && (
        <div className="rounded-xl bg-emerald-950/40 border border-emerald-800 p-3 flex items-center justify-between gap-2">
          <p className="text-sm font-black text-emerald-300 flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4 shrink-0" />Terminado · pagó con {servicio.metodo_pago || '—'}
          </p>
          <button onClick={abrir} className="text-[11px] font-bold text-[#8A9BB0] underline shrink-0">Cambiar</button>
        </div>
      )}
      {!terminado && !abierto && (
        <button onClick={abrir}
          className="w-full py-3 rounded-xl bg-emerald-500 text-slate-950 text-sm font-black flex items-center justify-center gap-2">
          <CheckCircle2 className="w-4 h-4" />Terminé el servicio
        </button>
      )}
      {abierto && (
        <div className="rounded-xl border border-emerald-800 bg-[#0A0E11] p-3 space-y-3">
          <p className="text-sm font-black text-[#F0F4F8]">¿Cómo pagó el cliente?{cobrar > 0 && <span className="text-emerald-300"> {soles(cobrar)}</span>}</p>
          <div className="grid grid-cols-2 gap-2">
            {METODOS_PAGO.map(m => (
              <button key={m} onClick={() => setMetodo(m)} aria-pressed={metodo === m}
                className={`py-3 rounded-xl border text-sm font-black ${metodo === m ? 'bg-emerald-500 border-emerald-400 text-slate-950' : 'bg-[#181D22] border-[#2E3847] text-[#F0F4F8]'}`}>
                <span className="mr-1">{ICONO_METODO[m]}</span>{m}
              </button>
            ))}
          </div>
          {error && <p className="text-xs text-red-300 bg-red-950/40 border border-red-900 rounded-xl p-2.5">{error}</p>}
          <button onClick={confirmar} disabled={!metodo || enviando}
            className="w-full py-3 rounded-xl bg-emerald-500 text-slate-950 text-sm font-black disabled:opacity-40">
            {enviando ? 'Guardando…' : metodo ? `Confirmar: ${cobrar > 0 ? `${soles(cobrar)} por ` : ''}${metodo}` : 'Elige cómo pagó'}
          </button>
          <button onClick={() => setAbierto(false)} disabled={enviando} className="w-full py-1.5 text-xs font-bold text-[#8A9BB0]">Cancelar</button>
        </div>
      )}
      {aviso && <p className="text-xs font-bold text-emerald-300 bg-emerald-950/40 border border-emerald-900 rounded-xl p-2.5">{aviso}</p>}
    </div>
  );
};

/* ---------------------------------------------------------- Mis servicios */
const MisServicios: React.FC<{ sesion: Sesion; alSalir: () => void }> = ({ sesion, alSalir }) => {
  const [fecha, setFecha] = useState(hoyLima());
  const [lista, setLista] = useState<ServicioOp[] | null>(null);
  const [error, setError] = useState('');

  const cargar = useCallback(async () => {
    try {
      setError('');
      // Ordenados por turno (1er, 2do…): así el número coincide con el "Primer/Segundo servicio" de Caja
      const filas = await misServicios(sesion.token, fecha);
      setLista([...filas].sort((a, b) => ordenTurno(normalizarTurno(a.horario, a.hora_estimada)) - ordenTurno(normalizarTurno(b.horario, b.hora_estimada))));
    }
    catch (e: any) { if (e instanceof ErrorSesion) alSalir(); else setError(e.message || 'No se pudo cargar'); }
  }, [sesion.token, fecha, alSalir]);

  useEffect(() => {
    setLista(null); cargar();
    const t = setInterval(cargar, 30000);
    const vis = () => { if (document.visibilityState === 'visible') cargar(); };
    document.addEventListener('visibilitychange', vis);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', vis); };
  }, [cargar]);

  const esHoy = fecha === hoyLima();
  // Se puede terminar (o corregir el pago) solo hoy o ayer, igual que en el servidor
  const sePuedeTerminar = esHoy || fecha === sumarDias(hoyLima(), -1);
  const marcarTerminado = (id: string, metodo: MetodoPagoOp) =>
    setLista(l => l?.map(x => x.id === id ? { ...x, estado: 'COMPLETADO', metodo_pago: metodo } : x) || l);
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between bg-[#111418] border border-[#252D38] rounded-2xl p-2">
        <button onClick={() => setFecha(sumarDias(fecha, -1))} className="p-2.5 text-[#8A9BB0]" aria-label="Día anterior"><ChevronLeft className="w-5 h-5" /></button>
        <div className="text-center">
          <p className="text-sm font-black text-[#F0F4F8] first-letter:uppercase">{esHoy ? 'Hoy' : fechaBonita(fecha)}</p>
          {esHoy && <p className="text-[11px] text-[#8A9BB0] first-letter:uppercase">{fechaBonita(fecha)}</p>}
        </div>
        <button onClick={() => setFecha(sumarDias(fecha, 1))} className="p-2.5 text-[#8A9BB0]" aria-label="Día siguiente"><ChevronRight className="w-5 h-5" /></button>
      </div>
      {error && <p className="text-xs text-red-300 bg-red-950/40 border border-red-900 rounded-xl p-2.5 flex gap-2"><AlertCircle className="w-4 h-4 shrink-0" />{error}</p>}
      {lista === null && !error && <p className="text-center text-sm text-[#8A9BB0] py-8">Cargando…</p>}
      {lista && lista.length === 0 && (
        <div className="text-center py-10 text-[#8A9BB0] space-y-2">
          <Briefcase className="w-10 h-10 mx-auto opacity-50" />
          <p className="text-sm font-bold">No tienes servicios asignados {esHoy ? 'hoy' : 'este día'}</p>
          <p className="text-xs">Cuando te asignen uno aparecerá aquí automáticamente.</p>
        </div>
      )}
      {lista?.map((s, i) => {
        const cobrar = (Number(s.precio_final) || 0) + (Number(s.monto_extra) || 0);
        return (
          <div key={s.id} className="bg-[#111418] border border-[#252D38] rounded-2xl p-4 space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[11px] font-black text-[#00CED1]">#{i + 1} · {s.horario}</p>
                <p className="text-base font-black text-[#F0F4F8] flex items-center gap-1.5"><Clock className="w-4 h-4 text-[#8A9BB0]" />{s.hora_estimada || 'Hora por confirmar'}</p>
              </div>
              <span className={`text-[10px] font-black px-2 py-1 rounded-lg border ${COLOR_ESTADO[s.estado] || 'text-slate-300 border-slate-700'}`}>{TEXTO_ESTADO[s.estado] || s.estado}</span>
            </div>
            <div className="text-sm text-[#F0F4F8] font-bold">{s.cliente_nombre}</div>
            <div className="rounded-xl bg-[#181D22] p-3 text-sm text-[#F0F4F8]">
              <p className="font-bold">{s.servicio_detalle}</p>
            </div>
            <div className="text-sm text-[#C9D4E0] space-y-1">
              <p className="flex gap-1.5"><MapPin className="w-4 h-4 text-red-400 shrink-0 mt-0.5" /><span><b>{s.distrito}</b> — {s.direccion}</span></p>
              {s.referencia && <p className="text-xs text-[#8A9BB0] pl-5">Ref.: {s.referencia}</p>}
            </div>
            <a href={urlMapa(s)} target="_blank" rel="noopener noreferrer"
              className="w-full py-2.5 rounded-xl bg-sky-600 text-white text-sm font-black flex items-center justify-center gap-2"><Navigation className="w-4 h-4" />Cómo llegar</a>
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="rounded-xl bg-[#181D22] p-2.5"><p className="text-[#8A9BB0] flex items-center gap-1"><Wallet className="w-3.5 h-3.5" />A cobrar</p><p className="text-sm font-black text-emerald-300">{soles(cobrar)}</p><p className="text-[#8A9BB0]">{s.metodo_pago}</p></div>
              <div className="rounded-xl bg-[#181D22] p-2.5"><p className="text-[#8A9BB0] flex items-center gap-1"><Truck className="w-3.5 h-3.5" />Movilidad</p><p className="text-sm font-black text-[#F0F4F8]">{s.van || (s.es_taxi ? 'Taxi' : '—')}</p></div>
            </div>
            {s.companeros?.length > 0 && <p className="text-xs text-[#8A9BB0] flex gap-1.5"><Users className="w-4 h-4 shrink-0" />Con: {s.companeros.join(', ')}</p>}
            {s.comentarios && <p className="text-xs text-amber-200 bg-amber-950/30 border border-amber-900/60 rounded-xl p-2.5">📝 {s.comentarios}</p>}
            {sePuedeTerminar && (
              <TerminarServicio sesion={sesion} servicio={s} nro={i + 1} cobrar={cobrar}
                onHecho={m => marcarTerminado(s.id, m)} alSalir={alSalir} />
            )}
          </div>
        );
      })}
      <button onClick={cargar} className="w-full py-2.5 text-xs text-[#8A9BB0] font-bold flex items-center justify-center gap-1.5"><RefreshCw className="w-3.5 h-3.5" />Actualizar</button>
    </div>
  );
};

/* -------------------------------------------------------------- Historial */
const Historial: React.FC<{ sesion: Sesion; alSalir: () => void }> = ({ sesion, alSalir }) => {
  const [filas, setFilas] = useState<FilaHistorial[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    historial(sesion.token).then(setFilas).catch(e => { if (e instanceof ErrorSesion) alSalir(); else setError(e.message); });
  }, [sesion.token, alSalir]);
  const tardes = filas?.filter(f => f.tardanza).length || 0;
  return (
    <div className="space-y-2">
      {error && <p className="text-xs text-red-300">{error}</p>}
      {filas && <p className="text-xs text-[#8A9BB0]">Últimos 60 días · {filas.length} asistencias · {tardes} tardanzas</p>}
      {filas?.length === 0 && <p className="text-center text-sm text-[#8A9BB0] py-8">Aún no tienes asistencias.</p>}
      {filas?.map(f => (
        <div key={f.fecha} className="flex items-center justify-between bg-[#111418] border border-[#252D38] rounded-xl px-3.5 py-3">
          <span className="text-sm text-[#F0F4F8] capitalize">{fechaBonita(f.fecha)}</span>
          <span className={`text-xs font-black ${f.tardanza ? 'text-amber-400' : 'text-emerald-400'}`}>{horaLima(f.hora)} · {f.tardanza ? 'Tardanza' : 'Puntual'}</span>
        </div>
      ))}
    </div>
  );
};

/* -------------------------------------------------------------------- App */
export const OperarioApp: React.FC = () => {
  const [sesion, setSesion] = useState<Sesion | null>(() => {
    try { return JSON.parse(localStorage.getItem(CLAVE_SESION) || 'null'); } catch { return null; }
  });
  const [tab, setTab] = useState<'asistencia' | 'servicios' | 'historial'>('asistencia');
  const [info, setInfo] = useState<Yo | null>(null);
  const act = useActualizacion();

  // Si abrieron el enlace del QR con la cámara normal: guardar el código y limpiar la URL
  useEffect(() => {
    const p = new URLSearchParams(location.search);
    const c = p.get('qr');
    if (c) {
      sessionStorage.setItem(CLAVE_QR, c);
      history.replaceState(null, '', location.pathname);
    }
    if (p.get('v') === 'servicios') setTab('servicios');
  }, []);

  const salir = useCallback(() => {
    if (sesion) logout(sesion.token);
    localStorage.removeItem(CLAVE_SESION); setSesion(null); setInfo(null);
  }, [sesion]);
  const expirada = useCallback(() => { localStorage.removeItem(CLAVE_SESION); setSesion(null); setInfo(null); }, []);

  const recargar = useCallback(() => {
    if (sesion) yo(sesion.token).then(setInfo).catch(e => { if (e instanceof ErrorSesion) expirada(); });
  }, [sesion, expirada]);
  useEffect(() => { recargar(); }, [recargar]);

  if (!sesion) return <Login onOk={s => { localStorage.setItem(CLAVE_SESION, JSON.stringify(s)); setSesion(s); setTab('asistencia'); }} />;

  const TABS = [
    { id: 'asistencia', label: 'Asistencia', Icon: QrCode },
    { id: 'servicios', label: 'Mis servicios', Icon: CalendarCheck },
    { id: 'historial', label: 'Historial', Icon: History }
  ] as const;

  return (
    <div className="min-h-screen bg-[#0A0E11] text-[#F0F4F8] flex flex-col">
      <header className="px-4 pt-4 pb-3 flex items-center justify-between border-b border-[#252D38]" style={{ paddingTop: 'max(1rem, env(safe-area-inset-top))' }}>
        <div>
          <p className="text-[11px] text-[#8A9BB0]">SUMAQ Operario</p>
          <p className="text-base font-black">Hola, {(info?.nombre || sesion.nombre || '').split(' ')[0]}</p>
        </div>
        <button onClick={salir} className="p-2.5 rounded-xl bg-[#181D22] border border-[#2E3847] text-[#8A9BB0]" aria-label="Cerrar sesión"><LogOut className="w-4 h-4" /></button>
      </header>
      {act.nueva && (
        <div className="mx-4 mt-3 p-3 rounded-2xl bg-sky-950/60 border border-sky-700 flex items-center justify-between gap-3 max-w-md md:mx-auto">
          <div className="min-w-0">
            <p className="text-sm font-black text-sky-200">Nueva versión {act.nueva.versionName}</p>
            <p className="text-[11px] text-sky-300/80">{act.nueva.notas || 'Descárgala e instálala para actualizar la app.'}</p>
          </div>
          <button onClick={() => { window.location.href = act.nueva!.apk; }} className="shrink-0 px-3 py-2 rounded-xl bg-sky-500 text-slate-950 text-xs font-black">Actualizar</button>
        </div>
      )}
      <main className="flex-1 p-4 pb-28 max-w-md w-full mx-auto">
        {tab === 'asistencia' && <PantallaAsistencia sesion={sesion} info={info} recargar={recargar} alSalir={expirada} />}
        {tab === 'servicios' && <MisServicios sesion={sesion} alSalir={expirada} />}
        {tab === 'historial' && <Historial sesion={sesion} alSalir={expirada} />}
        <div className="mt-8 text-center text-[11px] text-[#8A9BB0] space-y-1.5">
          <p>{VERSION_APK ? `SUMAQ Operario · versión ${VERSION_APK}` : 'SUMAQ Operario'}</p>
          {VERSION_APK > 0 && (
            <button onClick={act.buscar} disabled={act.buscando} className="font-bold text-sky-400 disabled:opacity-50">
              {act.buscando ? 'Buscando…' : act.sinNovedad ? 'Estás al día ✓' : 'Buscar actualización'}
            </button>
          )}
        </div>
      </main>
      <nav className="fixed bottom-0 inset-x-0 bg-[#111418] border-t border-[#252D38] flex" style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}>
        {TABS.map(({ id, label, Icon }) => (
          <button key={id} onClick={() => setTab(id)}
            className={`flex-1 py-3 flex flex-col items-center gap-1 text-[11px] font-bold ${tab === id ? 'text-[#00CED1]' : 'text-[#8A9BB0]'}`}>
            <Icon className="w-5 h-5" />{label}
          </button>
        ))}
      </nav>
    </div>
  );
};
