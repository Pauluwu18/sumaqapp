import type { RealtimeChannel, SupabaseClient } from '@supabase/supabase-js';

// =========================================================================
// UN CANAL DE TIEMPO REAL COMPARTIDO POR NOMBRE
// supabase.channel('x') devuelve el MISMO canal si ya existe: un segundo componente que se
// suscribía con el mismo nombre no recibía nada (no se pueden agregar escuchas después de
// subscribe), y al cerrarse cualquiera de los dos se borraba el canal de todos.
// Aquí hay un solo canal por nombre y se avisa a todos los que escuchan; se cierra con el último.
// =========================================================================

type Hub = { canal: RealtimeChannel; oyentes: Set<() => void> };
const hubs = new Map<string, Hub>();

export const escucharCanal = (
  supa: SupabaseClient,
  nombre: string,
  configurar: (canal: RealtimeChannel, emitir: () => void) => RealtimeChannel,
  oyente: () => void
): (() => void) => {
  let hub = hubs.get(nombre);
  if (!hub) {
    const oyentes = new Set<() => void>();
    const emitir = () => oyentes.forEach(f => { try { f(); } catch { /* nada */ } });
    const canal = configurar(supa.channel(nombre), emitir).subscribe();
    hub = { canal, oyentes };
    hubs.set(nombre, hub);
  }
  const h = hub;
  h.oyentes.add(oyente);
  return () => {
    h.oyentes.delete(oyente);
    if (h.oyentes.size === 0 && hubs.get(nombre) === h) {
      hubs.delete(nombre);
      try { supa.removeChannel(h.canal); } catch { /* nada */ }
    }
  };
};
