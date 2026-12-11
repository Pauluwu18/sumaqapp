import { useEffect, useState } from 'react';

export const MEDIA_ESCRITORIO = '(min-width: 1024px)';

export const useMediaQuery = (query: string): boolean => {
  const [coincide, setCoincide] = useState(() => typeof window !== 'undefined' && window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const cambio = () => setCoincide(mq.matches);
    cambio();
    mq.addEventListener('change', cambio);
    return () => mq.removeEventListener('change', cambio);
  }, [query]);
  return coincide;
};

// Escritorio = pantalla de 1024 px o más. El celular nunca entra aquí.
export const useEsEscritorio = () => useMediaQuery(MEDIA_ESCRITORIO);
