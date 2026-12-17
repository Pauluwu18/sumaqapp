import { useEffect, useRef } from 'react';

// =========================================================================
// BOTÓN ATRÁS (Android / navegador)
// La app cambia de pantalla sin cambiar de página, así que el "atrás" del teléfono
// la cerraba. Aquí cada pantalla o ventana abierta deja una entrada en el historial:
// al presionar atrás se cierra la de arriba (y desde otra pestaña se vuelve al inicio).
// En el inicio, el primer "atrás" avisa y solo el segundo (antes de 2 s) sale de la app.
// No necesita un APK nuevo: el APK sale de la app solo cuando ya no hay historial.
// =========================================================================

export const EVENTO_AVISO_ATRAS = 'sumaq-aviso';

type Entrada = { id: number; cerrar: () => void; cerrada: boolean };
const pila: Entrada[] = [];
let siguienteId = 1;
let iniciado = false;
let guardiaPuesta = false;
let timerGuardia = 0;

const ponerGuardia = () => {
  if (guardiaPuesta) return;
  history.pushState({ sumaq: 'inicio' }, '');
  guardiaPuesta = true;
};

const iniciar = () => {
  if (iniciado || typeof window === 'undefined') return;
  iniciado = true;
  ponerGuardia();
  window.addEventListener('popstate', () => {
    const arriba = pila.pop();
    if (arriba) {
      // Una ventana que ya se cerró por otro lado: se salta este paso y se sigue retrocediendo
      if (arriba.cerrada) history.back();
      else arriba.cerrar();
      return;
    }
    // En el inicio: se gastó la guardia. Si vuelven a presionar atrás en 2 s, Android cierra la app.
    guardiaPuesta = false;
    window.dispatchEvent(new CustomEvent(EVENTO_AVISO_ATRAS, { detail: 'Presiona atrás otra vez para salir' }));
    window.clearTimeout(timerGuardia);
    timerGuardia = window.setTimeout(ponerGuardia, 2000);
  });
};

/**
 * Mientras `abierto` sea verdadero, el botón atrás ejecuta `cerrar` en vez de salir.
 * Si se cierra por otro lado (botón X, guardar…), se quita su entrada del historial.
 */
export const useAtras = (abierto: boolean, cerrar: () => void) => {
  const cerrarRef = useRef(cerrar);
  cerrarRef.current = cerrar;
  useEffect(() => {
    iniciar();
    if (!abierto) return;
    window.clearTimeout(timerGuardia);
    ponerGuardia();
    const entrada: Entrada = { id: siguienteId++, cerrar: () => cerrarRef.current(), cerrada: false };
    pila.push(entrada);
    history.pushState({ sumaq: entrada.id }, '');
    return () => {
      // Se cerró sin usar "atrás" (X, guardar…): su paso queda marcado y el próximo "atrás" lo salta
      entrada.cerrada = true;
    };
  }, [abierto]);
};
