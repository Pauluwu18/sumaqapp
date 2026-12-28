import React, { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';

// =========================================================================
// Aviso de versión nueva: cada pocos minutos (y al volver a la app) se mira /version.json.
// Si se publicó una versión nueva, sale una ventana emergente en medio de la pantalla con
// "Actualizar ahora": al tocarlo se limpia lo guardado y se recarga la agenda con la versión nueva.
// "Más tarde" la esconde unos minutos (por si se está escribiendo algo). Sirve en la PC y en la APK.
// =========================================================================

const CADA_MS = 3 * 60 * 1000;
// Si la persona toca "Más tarde", la ventana vuelve a salir pasado este tiempo
const POSPONER_MS = 10 * 60 * 1000;

const versionPublicada = async (): Promise<string | null> => {
  try {
    const r = await fetch(`./version.json?t=${Date.now()}`, { cache: 'no-store' });
    if (!r.ok) return null;
    const j = await r.json();
    return typeof j?.id === 'string' ? j.id : null;
  } catch {
    return null;
  }
};

export const actualizarAhora = async (id?: string) => {
  try {
    if ('serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map(r => r.unregister()));
    }
    if ('caches' in window) {
      const keys = await caches.keys();
      await Promise.all(keys.map(k => caches.delete(k)));
    }
  } catch { /* igual se recarga */ }
  window.location.replace(`${window.location.pathname}?v=${id || Date.now()}`);
};

export const AvisoActualizacion: React.FC = () => {
  const [nueva, setNueva] = useState<string | null>(null);
  const [pospuestoHasta, setPospuestoHasta] = useState(0);
  const [actualizando, setActualizando] = useState(false);
  const [, setReloj] = useState(0);

  useEffect(() => {
    if (import.meta.env.DEV) return;
    let vivo = true;
    const revisar = async () => {
      const id = await versionPublicada();
      if (vivo && id && id !== __BUILD_ID__) setNueva(id);
      // Vuelve a pintar para que la ventana reaparezca cuando se acaba el "Más tarde"
      if (vivo) setReloj(n => n + 1);
    };
    revisar();
    const t = window.setInterval(revisar, CADA_MS);
    const alVolver = () => { if (document.visibilityState === 'visible') revisar(); };
    document.addEventListener('visibilitychange', alVolver);
    window.addEventListener('focus', revisar);
    return () => {
      vivo = false;
      window.clearInterval(t);
      document.removeEventListener('visibilitychange', alVolver);
      window.removeEventListener('focus', revisar);
    };
  }, []);

  if (!nueva || Date.now() < pospuestoHasta) return null;

  const actualizar = () => {
    setActualizando(true);
    actualizarAhora(nueva);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="aviso-actualizacion-titulo"
      className="fixed inset-0 z-[300] flex items-center justify-center bg-black/75 backdrop-blur-sm p-5"
    >
      <div className="w-full max-w-[360px] rounded-3xl bg-[#181D22] border border-[#00CED1]/50 shadow-2xl shadow-black/70 p-6 text-center">
        <div className="mx-auto mb-4 w-14 h-14 rounded-2xl bg-[#00CED1]/15 border border-[#00CED1]/40 flex items-center justify-center">
          <RefreshCw className={`w-7 h-7 text-[#00CED1] ${actualizando ? 'animate-spin' : ''}`} />
        </div>
        <p id="aviso-actualizacion-titulo" className="text-lg font-black text-[#F0F4F8]">Hay una versión nueva de la agenda</p>
        <p className="mt-2 text-sm text-[#8A9BB0]">
          Toca <span className="font-bold text-[#F0F4F8]">Actualizar ahora</span> para recargar la agenda con los últimos cambios.
          Si estás escribiendo algo, guárdalo primero.
        </p>
        <button
          type="button"
          onClick={actualizar}
          disabled={actualizando}
          className="mt-5 w-full py-3 rounded-2xl bg-[#00CED1] text-slate-950 text-sm font-black flex items-center justify-center gap-2 cursor-pointer disabled:opacity-70"
        >
          <RefreshCw className={`w-4 h-4 ${actualizando ? 'animate-spin' : ''}`} />
          {actualizando ? 'Actualizando…' : 'Actualizar ahora'}
        </button>
        <button
          type="button"
          onClick={() => setPospuestoHasta(Date.now() + POSPONER_MS)}
          disabled={actualizando}
          className="mt-2 w-full py-2.5 rounded-2xl text-sm font-bold text-[#8A9BB0] hover:text-[#F0F4F8] cursor-pointer"
        >
          Más tarde
        </button>
      </div>
    </div>
  );
};
