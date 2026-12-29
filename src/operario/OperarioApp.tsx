import React, { useCallback, useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import {
  CalendarCheck, Camera, CheckCircle2, ChevronLeft, ChevronRight, Clock, LogOut, MapPin, Navigation,
  QrCode, RefreshCw, Users, Wallet, Briefcase, AlertCircle, Truck, Trophy
} from 'lucide-react';
import { MisLogros } from './MisLogros';
import {
  ErrorSesion, FaltaCrearPin, FilaHistorial, METODOS_PAGO, MetodoPagoOp, ServicioOp, Sesion, Yo, crearPin, historial, login, logout,
  METODOS_PRINCIPALES, METODOS_OTROS, iniciarServicio, misServicios, registrar, subirFotoPago, terminarServicio, yo
} from './api';
import { Capacitor } from '@capacitor/core';
import { normalizarTurno, ordenTurno } from '../utils/businessRules';
import { enlaceComoLlegar } from '../utils/comoLlegar';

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

/* ------------------------------------------- Reportar servicio con su pago */
// Mismo flujo que el reporte de la app SPLASH: método obligatorio, extra opcional, foto del billete
// o comprobante, observación entre paréntesis y vista previa del mensaje para el grupo.
const INFO_METODO: Record<MetodoPagoOp, { icono?: string; emoji?: string; fondo: string; etiqueta?: string }> = {
  'Yape Andrea': { icono: './pagos/yape.png', fondo: 'bg-[#742284]', etiqueta: 'Yape de Andrea' },
  'Yape Shogui': { icono: './pagos/yape.png', fondo: 'bg-[#742284]', etiqueta: 'Yape de Shogui' },
  Yape: { icono: './pagos/yape.png', fondo: 'bg-[#742284]', etiqueta: 'Yape (otro)' },
  Plin: { icono: './pagos/plin.png', fondo: 'bg-[#00C2CB]' },
  Efectivo: { emoji: '💵', fondo: 'bg-emerald-600' },
  Transferencia: { emoji: '🏦', fondo: 'bg-slate-600' },
  Tarjeta: { emoji: '💳', fondo: 'bg-blue-600' },
  Link: { emoji: '🔗', fondo: 'bg-purple-600' }
};
const ORDINAL_TXT = ['Primer', 'Segundo', 'Tercer', 'Cuarto', 'Quinto', 'Sexto', 'Séptimo', 'Octavo'];
const nombreServicio = (nro: number) => (ORDINAL_TXT[nro - 1] ? `${ORDINAL_TXT[nro - 1]} servicio` : `Servicio ${nro}`);
const montoTxt = (n: number) => (Math.round(n * 100) / 100).toFixed(2).replace(/\.?0+$/, '');
const limpiarObs = (t: string) => t.replace(/[()[\]]/g, '').trim().slice(0, 200);

const etiquetaMetodo = (m: string) => INFO_METODO[m as MetodoPagoOp]?.etiqueta || m;
const horaCorta = (iso?: string | null) => (iso ? horaLima(iso) : '');

const textoReporte = (nro: number, operario: string, precio: number, extra: number, metodo: string, obs: string,
  espuma: { cantidad: number; precio: number; metodo: string } | null) => {
  const l = [nombreServicio(nro), `OPERARIO: ${operario}`, `MONTO DEL SERVICIO: ${montoTxt(precio)}`];
  if (extra > 0) l.push(`EXTRA: ${montoTxt(extra)}`, `TOTAL COBRADO: ${montoTxt(precio + extra)}`);
  l.push(`METODO: ${metodo ? etiquetaMetodo(metodo).toUpperCase() : 'ELIGE EL MÉTODO'}`);
  if (espuma) l.push(`ESPUMA: ${espuma.cantidad} x ${montoTxt(espuma.precio)} = ${montoTxt(espuma.cantidad * espuma.precio)} (${etiquetaMetodo(espuma.metodo)})`);
  if (obs) l.push(`(${obs})`);
  return l.join('\n');
};

/** Reduce la foto (máx. 1280 px) y le estampa el cobro, como en Caja */
const sellarFoto = (archivo: Blob, linea1: string, linea2: string, sub: string): Promise<Blob> =>
  new Promise(resolve => {
    const url = URL.createObjectURL(archivo);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      const k = Math.min(1, 1280 / Math.max(img.naturalWidth, img.naturalHeight));
      const w = Math.round(img.naturalWidth * k); const h = Math.round(img.naturalHeight * k);
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      const x = c.getContext('2d');
      if (!x) { resolve(archivo); return; }
      x.drawImage(img, 0, 0, w, h);
      const banda = Math.max(90, Math.round(h * 0.22));
      const g = x.createLinearGradient(0, h - banda - 20, 0, h);
      g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(0.3, 'rgba(0,0,0,0.7)'); g.addColorStop(1, 'rgba(0,0,0,0.9)');
      x.fillStyle = g; x.fillRect(0, h - banda - 20, w, banda + 20);
      const fs = Math.max(16, Math.round(w * 0.04)); const px = Math.round(w * 0.04); const pie = Math.round(h * 0.04);
      x.font = `bold ${fs}px sans-serif`; x.fillStyle = '#4ade80'; x.fillText(linea1, px, h - pie - Math.round(fs * 1.7));
      x.font = `600 ${Math.round(fs * 0.85)}px sans-serif`; x.fillStyle = '#ffffff'; x.fillText(linea2, px, h - pie - Math.round(fs * 0.6));
      x.font = `500 ${Math.round(fs * 0.65)}px sans-serif`; x.fillStyle = '#cbd5e1'; x.fillText(sub, px, h - pie + Math.round(fs * 0.4));
      c.toBlob(b => resolve(b || archivo), 'image/jpeg', 0.8);
    };
    img.onerror = () => { URL.revokeObjectURL(url); resolve(archivo); };
    img.src = url;
  });

const aBase64 = (blob: Blob): Promise<string> => new Promise((ok, mal) => {
  const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1] || ''); r.onerror = () => mal(r.error); r.readAsDataURL(blob);
});

/** Comparte el reporte (texto + foto) por WhatsApp: menú nativo en el APK, Web Share en el navegador, o solo texto */
const compartirReporte = async (texto: string, foto: Blob | null) => {
  try {
    if (Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('Share')) {
      const { Share } = await import('@capacitor/share');
      if (foto && Capacitor.isPluginAvailable('Filesystem')) {
        const { Filesystem, Directory } = await import('@capacitor/filesystem');
        const f = await Filesystem.writeFile({ path: `reporte_${Date.now()}.jpg`, data: await aBase64(foto), directory: Directory.Cache });
        await Share.share({ text: texto, files: [f.uri], dialogTitle: 'Enviar al grupo SUMAQ | TRABAJO' });
      } else {
        await Share.share({ text: texto, dialogTitle: 'Enviar al grupo SUMAQ | TRABAJO' });
      }
      return;
    }
    if (foto && navigator.canShare) {
      const file = new File([foto], `reporte_${Date.now()}.jpg`, { type: 'image/jpeg' });
      if (navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], text: texto }); return; }
    }
  } catch (e: any) {
    if (/cancel|abort/i.test(String(e?.name || e?.message || e))) return;
  }
  window.open(`https://wa.me/?text=${encodeURIComponent(texto)}`, '_blank');
};

const BotonMetodo: React.FC<{ m: MetodoPagoOp; activo: boolean; grande?: boolean; onClick: () => void }> = ({ m, activo, grande, onClick }) => {
  const info = INFO_METODO[m];
  return (
    <button onClick={onClick} aria-pressed={activo}
      className={`${grande ? 'p-3' : 'p-2.5'} rounded-xl border-2 flex items-center gap-2.5 text-left ${activo ? 'border-emerald-400 bg-emerald-950/40' : 'border-[#2E3847] bg-[#181D22]'}`}>
      <span className={`${grande ? 'w-10 h-10' : 'w-9 h-9'} rounded-lg ${info.fondo} flex items-center justify-center overflow-hidden shrink-0`}>
        {info.icono ? <img src={info.icono} alt="" className="w-full h-full object-cover" /> : <span className="text-lg">{info.emoji}</span>}
      </span>
      <span className={`${grande ? 'text-base' : 'text-sm'} font-black text-[#F0F4F8]`}>{info.etiqueta || m}</span>
      {activo && <CheckCircle2 className="w-4 h-4 text-emerald-400 ml-auto" />}
    </button>
  );
};

const TerminarServicio: React.FC<{
  sesion: Sesion; servicio: ServicioOp; nro: number;
  onHecho: (metodo: MetodoPagoOp, extra: number) => void; alSalir: () => void;
}> = ({ sesion, servicio, nro, onHecho, alSalir }) => {
  const terminado = servicio.estado === 'COMPLETADO';
  const precio = Number(servicio.precio_final) || 0;
  const operario = (sesion.nombre || '').split(' ')[0];
  const [abierto, setAbierto] = useState(false);
  const [metodo, setMetodo] = useState<MetodoPagoOp | null>(null);
  const [extraTxt, setExtraTxt] = useState('');
  const [obs, setObs] = useState('');
  const [foto, setFoto] = useState<File | null>(null);
  const [vistaFoto, setVistaFoto] = useState('');
  const [avisoSinFoto, setAvisoSinFoto] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState('');
  const [enviado, setEnviado] = useState<{ texto: string; foto: Blob | null; monto: number; metodo: string; espuma: number } | null>(null);
  const [verOtros, setVerOtros] = useState(false);
  const [hayEspuma, setHayEspuma] = useState(false);
  const [espCant, setEspCant] = useState(1);
  const [espPrecioTxt, setEspPrecioTxt] = useState('15');
  const [espMetodo, setEspMetodo] = useState<MetodoPagoOp | null>(null);
  const [iniciado, setIniciado] = useState<string | null>(servicio.iniciado_at || null);
  const [iniciando, setIniciando] = useState(false);
  useEffect(() => { if (servicio.iniciado_at) setIniciado(servicio.iniciado_at); }, [servicio.iniciado_at]);

  useEffect(() => () => { if (vistaFoto) URL.revokeObjectURL(vistaFoto); }, [vistaFoto]);
  // Con la ventana abierta, la lista de atrás no se mueve
  useEffect(() => {
    if (!abierto) return;
    const antes = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = antes; };
  }, [abierto]);

  const extra = Math.max(0, Math.round((Number(extraTxt.replace(',', '.')) || 0) * 100) / 100);
  const espPrecio = Math.round((Number(espPrecioTxt.replace(',', '.')) || 0) * 100) / 100;
  const espuma = hayEspuma && espCant > 0 && espPrecio > 0 ? { cantidad: espCant, precio: espPrecio, metodo: (espMetodo || metodo || 'Efectivo') as MetodoPagoOp } : null;
  const texto = textoReporte(nro, operario, precio, extra, metodo || '', limpiarObs(obs), espuma);

  const iniciar = async () => {
    setIniciando(true); setError('');
    try { setIniciado((await iniciarServicio(sesion.token, servicio.id)).iniciado_at); }
    catch (e: any) { if (e instanceof ErrorSesion) { alSalir(); return; } setError(e.message || 'No se pudo guardar la hora de inicio.'); }
    setIniciando(false);
  };

  const abrir = () => {
    setAbierto(true); setError(''); setEnviado(null); setAvisoSinFoto(false);
    setMetodo(terminado && (METODOS_PAGO as readonly string[]).includes(servicio.metodo_pago) ? servicio.metodo_pago as MetodoPagoOp : null);
    setExtraTxt(Number(servicio.monto_extra) > 0 ? String(servicio.monto_extra) : '');
    setObs(''); setFoto(null); setVistaFoto('');
    const e = servicio.espuma;
    const metodoPrevio = e && (METODOS_PAGO as readonly string[]).includes(e.metodo) ? e.metodo as MetodoPagoOp : null;
    setHayEspuma(Boolean(e && e.cantidad > 0)); setEspCant(e?.cantidad || 1);
    setEspPrecioTxt(e?.precio ? String(e.precio) : '15'); setEspMetodo(metodoPrevio);
    setVerOtros(terminado && (METODOS_OTROS as readonly string[]).includes(servicio.metodo_pago));
  };
  const elegirFoto = (f?: File | null) => {
    if (!f) return;
    setFoto(f); setVistaFoto(URL.createObjectURL(f)); setAvisoSinFoto(false);
  };

  const enviar = async () => {
    if (!metodo) { setError('Elige cómo pagó el cliente. Efectivo solo si recibiste el dinero en la mano.'); return; }
    if (hayEspuma && (!espuma || espCant > 20)) { setError('Revisa la venta de espuma: cantidad y precio.'); return; }
    if (!foto && !avisoSinFoto) { setAvisoSinFoto(true); return; }
    setEnviando(true); setError('');
    try {
      const ahora = new Date();
      const hora = ahora.toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Lima' });
      const sellada = foto
        ? await sellarFoto(foto, `ENTRADA: S/ ${montoTxt(precio + extra)}`, `${nombreServicio(nro)} - ${etiquetaMetodo(metodo)}`, `Operario: ${operario} | ${servicio.fecha} ${hora}`)
        : null;
      const fotoUrl = sellada ? await subirFotoPago(sellada, servicio.fecha, servicio.id) : '';
      const r = await terminarServicio(sesion.token, servicio.id, { metodo, nro, extra: extraTxt.trim() === '' ? null : extra, fotoUrl, observacion: limpiarObs(obs), espuma });
      setAbierto(false);
      setEnviado({ texto, foto: sellada, monto: r.monto, metodo: etiquetaMetodo(metodo), espuma: Number(r.espuma) || 0 });
      try { navigator.vibrate?.(150); } catch { /* sin vibración */ }
      onHecho(metodo, Number(r.extra) || 0);
      // Como en SPLASH: al finalizar se abre WhatsApp con el reporte y la foto para mandarlo al grupo
      compartirReporte(texto, sellada);
    } catch (e: any) {
      if (e instanceof ErrorSesion) { alSalir(); return; }
      setError(e.message || 'No se pudo enviar. Revisa tu internet e intenta de nuevo.');
    }
    setEnviando(false);
  };

  const campo = 'w-full bg-[#181D22] border border-[#2E3847] rounded-xl px-3 py-2.5 text-[#F0F4F8] text-base';
  return (
    <div className="space-y-2">
      {terminado && !abierto && (
        <div className="rounded-xl bg-emerald-950/40 border border-emerald-800 p-3 flex items-center justify-between gap-2">
          <p className="text-sm font-black text-emerald-300 flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4 shrink-0" />Finalizado{servicio.finalizado_at ? ` ${horaCorta(servicio.finalizado_at)}` : ''} · {etiquetaMetodo(servicio.metodo_pago) || '—'}
          </p>
          <button onClick={abrir} className="text-[11px] font-bold text-[#8A9BB0] underline shrink-0">Corregir</button>
        </div>
      )}
      {!terminado && !abierto && (
        <div className="space-y-2">
          {iniciado ? (
            <p className="text-xs font-bold text-sky-300 bg-sky-950/40 border border-sky-900 rounded-xl p-2.5">▶ Empezaste a las {horaCorta(iniciado)}</p>
          ) : (
            <button onClick={iniciar} disabled={iniciando}
              className="w-full py-3 rounded-xl bg-sky-600 text-white text-sm font-black disabled:opacity-50">{iniciando ? 'Guardando…' : '▶ Iniciar servicio'}</button>
          )}
          <button onClick={abrir}
            className="w-full py-3 rounded-xl bg-emerald-500 text-slate-950 text-sm font-black flex items-center justify-center gap-2">
            <CheckCircle2 className="w-4 h-4" />Reportar y finalizar servicio
          </button>
          {error && <p className="text-xs text-red-300 bg-red-950/40 border border-red-900 rounded-xl p-2.5">{error}</p>}
        </div>
      )}
      {abierto && (
        // Ventana flotante: se abre encima de la lista y se cierra con Cancelar, la X o tocando afuera
        <div className="fixed inset-0 z-50 bg-black/75 flex items-end sm:items-center justify-center"
          role="dialog" aria-modal="true" aria-label="Reportar y finalizar servicio"
          onClick={e => { if (e.target === e.currentTarget && !enviando) setAbierto(false); }}>
        <div className="w-full max-w-md max-h-[92vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl border border-[#2E3847] bg-[#0A0E11] p-4 space-y-4"
          style={{ paddingBottom: 'max(1rem, env(safe-area-inset-bottom))' }}>
          <div className="relative pr-10">
            <button onClick={() => setAbierto(false)} disabled={enviando} aria-label="Cerrar"
              className="absolute right-0 top-0 w-9 h-9 rounded-xl bg-[#181D22] border border-[#2E3847] text-[#8A9BB0] text-lg font-black">×</button>
            <p className="text-[10px] font-black tracking-[0.2em] text-[#00CED1]">REPORTE DE SERVICIO</p>
            <p className="text-base font-black text-[#F0F4F8]">{nombreServicio(nro)} · {operario}</p>
            <p className="text-xs text-[#8A9BB0]">{servicio.cliente_nombre} · {servicio.distrito}</p>
            {iniciado && <p className="text-[11px] text-[#8A9BB0]">Empezaste a las {horaCorta(iniciado)}</p>}
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <p className="text-xs font-bold text-[#C9D4E0] mb-1">Monto del servicio</p>
              <div className={`${campo} font-black`}>S/ {montoTxt(precio)}</div>
            </div>
            <div>
              <p className="text-xs font-bold text-[#C9D4E0] mb-1">Extra cobrado <span className="font-normal text-[#8A9BB0]">opcional</span></p>
              <input value={extraTxt} onChange={e => setExtraTxt(e.target.value.replace(/[^\d.,]/g, '').slice(0, 7))}
                inputMode="decimal" placeholder="S/ 0" aria-label="Extra cobrado" className={campo} />
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-sm font-black text-[#F0F4F8]">Método de pago <span className="text-red-400">(obligatorio)</span></p>
            <p className="text-[11px] text-[#8A9BB0]">Elige <b className="text-[#F0F4F8]">Efectivo</b> solo si el dinero lo recibiste en la mano.</p>
            <div className="grid grid-cols-1 gap-2">
              {METODOS_PRINCIPALES.map(m => <BotonMetodo key={m} m={m} activo={metodo === m} grande onClick={() => { setMetodo(m); setError(''); }} />)}
            </div>
            <button onClick={() => setVerOtros(v => !v)} className="text-xs font-bold text-[#8A9BB0] underline">{verOtros ? 'Ocultar otros métodos' : 'Otros métodos (Plin, transferencia, tarjeta, link)'}</button>
            {verOtros && (
              <div className="grid grid-cols-2 gap-2">
                {METODOS_OTROS.map(m => <BotonMetodo key={m} m={m} activo={metodo === m} onClick={() => { setMetodo(m); setError(''); }} />)}
              </div>
            )}
          </div>

          <div className="space-y-2">
            <p className="text-sm font-black text-[#F0F4F8]">¿Vendiste espuma en este servicio?</p>
            <div className="grid grid-cols-2 gap-2">
              {[false, true].map(v => (
                <button key={String(v)} onClick={() => setHayEspuma(v)} aria-pressed={hayEspuma === v}
                  className={`py-2.5 rounded-xl border-2 text-sm font-black ${hayEspuma === v ? 'border-emerald-400 bg-emerald-950/40 text-[#F0F4F8]' : 'border-[#2E3847] bg-[#181D22] text-[#C9D4E0]'}`}>
                  {v ? '🧴 Sí, vendí' : 'No'}
                </button>
              ))}
            </div>
            {hayEspuma && (
              <div className="rounded-xl bg-[#181D22] border border-[#2E3847] p-3 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-bold text-[#C9D4E0]">Cantidad</span>
                  <div className="flex items-center gap-3">
                    <button onClick={() => setEspCant(c => Math.max(1, c - 1))} aria-label="Menos" className="w-9 h-9 rounded-lg bg-[#0A0E11] border border-[#2E3847] text-lg font-black">−</button>
                    <span className="w-6 text-center text-lg font-black">{espCant}</span>
                    <button onClick={() => setEspCant(c => Math.min(20, c + 1))} aria-label="Más" className="w-9 h-9 rounded-lg bg-[#0A0E11] border border-[#2E3847] text-lg font-black">+</button>
                  </div>
                </div>
                <div className="space-y-1.5">
                  <span className="text-sm font-bold text-[#C9D4E0]">Precio por unidad</span>
                  <div className="flex gap-2">
                    {['15', '20'].map(v => (
                      <button key={v} onClick={() => setEspPrecioTxt(v)}
                        className={`px-3 py-2 rounded-lg border text-sm font-black ${espPrecioTxt === v ? 'border-emerald-400 bg-emerald-950/40' : 'border-[#2E3847] bg-[#0A0E11]'}`}>S/ {v}</button>
                    ))}
                    <input value={espPrecioTxt} onChange={e => setEspPrecioTxt(e.target.value.replace(/[^\d.,]/g, '').slice(0, 6))}
                      inputMode="decimal" aria-label="Precio de la espuma" className="flex-1 min-w-0 bg-[#0A0E11] border border-[#2E3847] rounded-lg px-2 text-[#F0F4F8]" />
                  </div>
                </div>
                <div className="space-y-1.5">
                  <span className="text-sm font-bold text-[#C9D4E0]">¿Cómo te pagaron la espuma?</span>
                  <div className="grid grid-cols-3 gap-1.5">
                    {METODOS_PRINCIPALES.map(m => {
                      const activo = (espMetodo || metodo) === m;
                      return (
                        <button key={m} onClick={() => setEspMetodo(m)}
                          className={`py-2 rounded-lg border text-[11px] font-black ${activo ? 'border-emerald-400 bg-emerald-950/40' : 'border-[#2E3847] bg-[#0A0E11]'}`}>{etiquetaMetodo(m)}</button>
                      );
                    })}
                  </div>
                </div>
                <p className="text-xs text-emerald-300 font-bold">Total espuma: S/ {montoTxt(espCant * espPrecio)}. Entra a la caja como venta de espumadoras.</p>
              </div>
            )}
          </div>

          <div className="space-y-2">
            <p className="text-sm font-black text-[#F0F4F8]">Foto del billete o comprobante</p>
            <div className="grid grid-cols-2 gap-2">
              <label className="py-2.5 rounded-xl bg-[#181D22] border border-[#2E3847] text-center text-sm font-bold text-[#F0F4F8]">
                📷 Abrir cámara
                <input type="file" accept="image/*" capture="environment" className="hidden" onChange={e => elegirFoto(e.target.files?.[0])} />
              </label>
              <label className="py-2.5 rounded-xl bg-[#181D22] border border-[#2E3847] text-center text-sm font-bold text-[#F0F4F8]">
                📁 Subir foto
                <input type="file" accept="image/*" className="hidden" onChange={e => elegirFoto(e.target.files?.[0])} />
              </label>
            </div>
            {vistaFoto && (
              <div className="relative">
                <img src={vistaFoto} alt="Foto del pago" className="w-full max-h-56 object-contain rounded-xl bg-black" />
                <button onClick={() => { setFoto(null); setVistaFoto(''); }} className="absolute top-2 right-2 px-2 py-1 rounded-lg bg-black/70 text-xs font-bold text-white">Quitar</button>
              </div>
            )}
          </div>

          <div className="space-y-1">
            <p className="text-sm font-black text-[#F0F4F8]">Observación <span className="font-normal text-[#8A9BB0]">opcional</span></p>
            <input value={obs} onChange={e => setObs(e.target.value.slice(0, 200))} placeholder="Ej: se dio vuelto en yape" aria-label="Observación" className={campo} />
            <p className="text-[11px] text-[#8A9BB0]">Se coloca entre paréntesis al final.</p>
          </div>

          <div className="space-y-1">
            <p className="text-sm font-black text-[#F0F4F8]">Vista previa del mensaje</p>
            <pre className="whitespace-pre-wrap font-sans text-sm text-[#C9D4E0] bg-[#181D22] border border-[#2E3847] rounded-xl p-3">{texto}</pre>
          </div>

          <p className="text-[11px] text-[#8A9BB0]">Al finalizar se abre WhatsApp con el reporte y la foto: elige el grupo <b className="text-[#F0F4F8]">SUMAQ | TRABAJO</b> y envíalo.</p>
          {avisoSinFoto && !foto && (
            <p className="text-xs font-bold text-amber-200 bg-amber-950/40 border border-amber-800 rounded-xl p-2.5">⚠️ No pusiste foto del billete o comprobante. Toca Finalizar servicio otra vez para enviarlo sin foto.</p>
          )}
          {error && <p className="text-xs text-red-300 bg-red-950/40 border border-red-900 rounded-xl p-2.5">{error}</p>}
          <button onClick={enviar} disabled={enviando}
            className="w-full py-3.5 rounded-xl bg-[#00CED1] text-slate-950 text-base font-black disabled:opacity-50">
            {enviando ? 'Enviando…' : '✅ Finalizar servicio'}
          </button>
          <button onClick={() => setAbierto(false)} disabled={enviando} className="w-full py-1.5 text-xs font-bold text-[#8A9BB0]">Cancelar</button>
        </div>
        </div>
      )}
      {enviado && (
        <div className="rounded-xl bg-emerald-950/40 border border-emerald-900 p-3 space-y-2">
          <p className="text-xs font-bold text-emerald-300">
            {enviado.monto > 0 ? `✅ Listo: S/ ${montoTxt(enviado.monto)} por ${enviado.metodo} ya está en la caja de SUMAQ.` : '✅ Listo: servicio finalizado.'}
            {enviado.espuma > 0 ? ` La espuma (S/ ${montoTxt(enviado.espuma)}) también.` : ''}
          </p>
          <button onClick={() => compartirReporte(enviado.texto, enviado.foto)}
            className="w-full py-2.5 rounded-xl bg-[#25D366] text-slate-950 text-sm font-black">📤 Volver a enviar al grupo SUMAQ | TRABAJO</button>
        </div>
      )}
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
  const marcarTerminado = (id: string, metodo: MetodoPagoOp, extra: number) =>
    setLista(l => l?.map(x => x.id === id ? { ...x, estado: 'COMPLETADO', metodo_pago: metodo, monto_extra: extra, finalizado_at: x.finalizado_at || new Date().toISOString() } : x) || l);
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
          <p className="text-xs">Cuando te asignen uno aparecerá aquí, con sus botones <b>Iniciar</b> y <b>Reportar y finalizar servicio</b>.</p>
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
            {(() => {
              const destino = enlaceComoLlegar(s);
              return destino.aproximada ? (
                <div className="space-y-1.5">
                  <a href={destino.url} target="_blank" rel="noopener noreferrer"
                    className="w-full py-2.5 rounded-xl bg-amber-600 text-white text-sm font-black flex items-center justify-center gap-2"><Navigation className="w-4 h-4" />Buscar la dirección</a>
                  <p className="text-[11px] text-amber-200 bg-amber-950/30 border border-amber-900/60 rounded-xl p-2">
                    ⚠️ Este servicio no tiene link de ubicación. Maps busca la dirección escrita y puede dejarte a la vuelta: fíjate en el número y la referencia, y si no lo encuentras avisa a la oficina.
                  </p>
                </div>
              ) : (
                <a href={destino.url} target="_blank" rel="noopener noreferrer"
                  className="w-full py-2.5 rounded-xl bg-sky-600 text-white text-sm font-black flex items-center justify-center gap-2"><Navigation className="w-4 h-4" />Cómo llegar</a>
              );
            })()}
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="rounded-xl bg-[#181D22] p-2.5"><p className="text-[#8A9BB0] flex items-center gap-1"><Wallet className="w-3.5 h-3.5" />A cobrar</p><p className="text-sm font-black text-emerald-300">{soles(cobrar)}</p><p className="text-[#8A9BB0]">{s.metodo_pago}</p></div>
              <div className="rounded-xl bg-[#181D22] p-2.5"><p className="text-[#8A9BB0] flex items-center gap-1"><Truck className="w-3.5 h-3.5" />Movilidad</p><p className="text-sm font-black text-[#F0F4F8]">{s.van || (s.es_taxi ? 'Taxi' : '—')}</p></div>
            </div>
            {s.companeros?.length > 0 && <p className="text-xs text-[#8A9BB0] flex gap-1.5"><Users className="w-4 h-4 shrink-0" />Con: {s.companeros.join(', ')}</p>}
            {s.comentarios && <p className="text-xs text-amber-200 bg-amber-950/30 border border-amber-900/60 rounded-xl p-2.5">📝 {s.comentarios}</p>}
            {sePuedeTerminar && (
              <TerminarServicio sesion={sesion} servicio={s} nro={i + 1}
                onHecho={(m, extra) => marcarTerminado(s.id, m, extra)} alSalir={alSalir} />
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
  type Pantalla = 'menu' | 'asistencia' | 'servicios' | 'logros' | 'historial';
  // Inicio como en la app SPLASH: un menú de tarjetas. Si llegó con el QR de la base, va directo a la asistencia.
  const [tab, setTab] = useState<Pantalla>(() => (new URLSearchParams(location.search).get('qr') ? 'asistencia' : 'menu'));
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

  if (!sesion) return <Login onOk={s => { localStorage.setItem(CLAVE_SESION, JSON.stringify(s)); setSesion(s); setTab(sessionStorage.getItem(CLAVE_QR) ? 'asistencia' : 'menu'); }} />;

  const a = info?.asistencia;
  const OPCIONES: { id: Exclude<Pantalla, 'menu'>; titulo: string; texto: string; Icon: React.FC<{ className?: string }> }[] = [
    { id: 'servicios', titulo: 'Mis servicios', texto: 'Tus servicios del día: inícialos y finalízalos con el pago, la espuma y la foto del dinero.', Icon: Wallet },
    { id: 'logros', titulo: 'Mis logros', texto: 'Tus servicios y puntos de la semana, con la hora de cada uno y si hubo descuentos.', Icon: Trophy },
    { id: 'asistencia', titulo: 'Escanear QR', texto: a ? `Asistencia de hoy registrada a las ${horaLima(a.hora)}.` : 'Escanea el QR físico de la base para tu asistencia.', Icon: QrCode },
    { id: 'historial', titulo: 'Mis asistencias', texto: 'Consulta tus fechas y horas de llegada registradas.', Icon: CalendarCheck }
  ];
  const TITULOS: Record<Exclude<Pantalla, 'menu'>, string> = { servicios: 'Mis servicios', logros: 'Mis logros', asistencia: 'Escanear QR', historial: 'Mis asistencias' };
  const tarjeta = 'w-full p-5 rounded-3xl bg-[#111418] border border-[#252D38] text-left space-y-2 active:scale-[0.99] transition';

  return (
    <div className="min-h-screen bg-[#0A0E11] text-[#F0F4F8] flex flex-col">
      <header className="px-4 pt-4 pb-3 border-b border-[#252D38]" style={{ paddingTop: 'max(1rem, env(safe-area-inset-top))' }}>
        <p className="text-[10px] font-black tracking-[0.25em] text-[#00CED1]">SUMAQ OPERARIO</p>
        <div className="flex items-center justify-between gap-2">
          <p className="text-xl font-black">Hola, {(info?.nombre || sesion.nombre || '').split(' ')[0]}</p>
          <button onClick={salir} className="px-3 py-2 rounded-xl bg-[#181D22] border border-[#2E3847] text-[#8A9BB0] text-xs font-bold flex items-center gap-1.5" aria-label="Cerrar sesión"><LogOut className="w-4 h-4" />Cerrar sesión</button>
        </div>
      </header>
      {act.nueva && (
        <div className="mx-4 mt-3 p-3 rounded-2xl bg-amber-950/50 border border-amber-700 flex items-center justify-between gap-3 max-w-md md:mx-auto">
          <div className="min-w-0">
            <p className="text-sm font-black text-amber-200">🔔 Nueva versión {act.nueva.versionName}</p>
            <p className="text-[11px] text-amber-200/80">{act.nueva.notas || 'Descárgala e instálala para actualizar la app.'}</p>
          </div>
          <button onClick={() => { window.location.href = act.nueva!.apk; }} className="shrink-0 px-3 py-2 rounded-xl bg-amber-500 text-slate-950 text-xs font-black">Actualizar</button>
        </div>
      )}
      <main className="flex-1 p-4 pb-10 max-w-md w-full mx-auto">
        {tab === 'menu' ? (
          <div className="space-y-3">
            <p className="text-sm text-[#8A9BB0]">Elige una opción para continuar.</p>
            {OPCIONES.map(({ id, titulo, texto, Icon }) => (
              <button key={id} onClick={() => setTab(id)} className={tarjeta}>
                <Icon className="w-8 h-8 text-[#00CED1]" />
                <p className="text-lg font-black text-[#F0F4F8]">{titulo}</p>
                <p className="text-sm text-[#8A9BB0]">{texto}</p>
              </button>
            ))}
            <button onClick={() => { if (act.nueva) window.location.href = act.nueva.apk; else if (VERSION_APK) act.buscar(); else window.location.reload(); }}
              disabled={act.buscando} className={tarjeta}>
              <RefreshCw className={`w-8 h-8 text-[#00CED1] ${act.buscando ? 'animate-spin' : ''}`} />
              <p className="text-lg font-black text-[#F0F4F8]">Actualizar app</p>
              <p className="text-sm text-[#8A9BB0]">
                {!VERSION_APK ? 'Toca para cargar la última versión.'
                  : act.nueva ? `Nueva versión ${act.nueva.versionName} disponible: toca para descargarla.`
                  : act.buscando ? 'Buscando…'
                  : `Versión ${VERSION_APK} en vivo${act.sinNovedad ? ' · estás al día ✓' : ''}`}
              </p>
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            <button onClick={() => setTab('menu')} className="px-4 py-2.5 rounded-xl bg-[#111418] border border-[#2E3847] text-sm font-black text-[#00CED1] flex items-center gap-1.5">
              <ChevronLeft className="w-4 h-4" />Volver al menú
            </button>
            <p className="text-lg font-black">{TITULOS[tab]}</p>
            {tab === 'asistencia' && <PantallaAsistencia sesion={sesion} info={info} recargar={recargar} alSalir={expirada} />}
            {tab === 'servicios' && <MisServicios sesion={sesion} alSalir={expirada} />}
            {tab === 'logros' && <MisLogros sesion={sesion} alSalir={expirada} />}
            {tab === 'historial' && <Historial sesion={sesion} alSalir={expirada} />}
          </div>
        )}
      </main>
    </div>
  );
};
