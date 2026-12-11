import React, { useEffect, useState } from 'react';

interface ProIntroProps {
  onTerminar: () => void;
}

/** Animación de bienvenida del Modo PRO. Se puede saltar con un clic o con Esc. */
export const ProIntro: React.FC<ProIntroProps> = ({ onTerminar }) => {
  const [saliendo, setSaliendo] = useState(false);

  useEffect(() => {
    const reducir = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const t1 = window.setTimeout(() => setSaliendo(true), reducir ? 600 : 2800);
    const t2 = window.setTimeout(onTerminar, reducir ? 900 : 3400);
    const tecla = (e: KeyboardEvent) => { if (e.key === 'Escape') onTerminar(); };
    window.addEventListener('keydown', tecla);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.removeEventListener('keydown', tecla);
    };
  }, [onTerminar]);

  return (
    <div
      className={`pro-intro ${saliendo ? 'pro-intro-salir' : ''}`}
      onClick={onTerminar}
      role="presentation"
    >
      <div className="pro-intro-glow" />
      <div className="pro-intro-centro">
        <img src="./logo-sumaq-intro.png" alt="SUMAQ" className="pro-intro-logo" />
        <div className="pro-intro-barra"><span /></div>
        <p className="pro-intro-texto">Modo PRO</p>
      </div>
    </div>
  );
};
