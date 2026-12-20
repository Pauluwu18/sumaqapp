import React, { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';

// =========================================================================
// Aviso de versión nueva: cada pocos minutos (y al volver a la app) se mira /version.json.
// Si se publicó una versión nueva, aparece "Actualizar" abajo; al tocarlo se limpia lo guardado
// y se abre la versión nueva. Así no hace falta recargar a mano en la PC ni en el celular.
// =========================================================================

const CADA_MS = 3 * 60 * 1000;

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

  useEffect(() => {
    if (import.meta.env.DEV) return;
    let vivo = true;
    const revisar = async () => {
      const id = await versionPublicada();
      if (vivo && id && id !== __BUILD_ID__) setNueva(id);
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

  if (!nueva) return null;
  return (
    <div className="fixed left-1/2 -translate-x-1/2 bottom-24 z-[200] w-[min(92vw,380px)] p-3 rounded-2xl bg-[#181D22] border border-[#00CED1]/60 shadow-2xl shadow-black/60 flex items-center gap-3">
      <div className="flex-1 min-w-0">
        <p className="text-xs font-black text-[#F0F4F8]">Hay una versión nueva de la app</p>
        <p className="text-[11px] text-[#8A9BB0]">Guarda lo que estés escribiendo y toca Actualizar.</p>
      </div>
      <button
        type="button"
        onClick={() => actualizarAhora(nueva)}
        className="shrink-0 px-3 py-2 rounded-xl bg-[#00CED1] text-slate-950 text-xs font-black flex items-center gap-1.5 cursor-pointer"
      >
        <RefreshCw className="w-4 h-4" /> Actualizar
      </button>
    </div>
  );
};
