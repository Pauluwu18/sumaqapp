import React from 'react';

/** Mini gráfico de tendencia (línea) sin ejes, para las tarjetas. */
export const Sparkline: React.FC<{ datos: number[]; color: string }> = ({ datos, color }) => {
  if (datos.length < 2 || datos.every(v => v === 0)) return <div className="h-9 w-24 opacity-0" aria-hidden />;
  const w = 96;
  const h = 36;
  const max = Math.max(...datos);
  const min = Math.min(...datos, 0);
  const span = max - min || 1;
  const pts = datos.map((v, i) => `${(i / (datos.length - 1)) * w},${h - 3 - ((v - min) / span) * (h - 6)}`).join(' ');
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} className="shrink-0" aria-hidden>
      <polyline points={pts} fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
};

export interface Porcion {
  clave: string;
  valor: number;
  color: string;
}

/** Gráfico circular (donut) seleccionable. */
export const Donut: React.FC<{ porciones: Porcion[]; seleccion: string | null; onSeleccion: (k: string | null) => void; centro: React.ReactNode }> = ({
  porciones,
  seleccion,
  onSeleccion,
  centro
}) => {
  const total = porciones.reduce((a, p) => a + p.valor, 0);
  const r = 52;
  const c = 2 * Math.PI * r;
  let acum = 0;
  return (
    <div className="relative w-36 h-36 shrink-0">
      <svg viewBox="0 0 140 140" className="w-full h-full -rotate-90">
        <circle cx="70" cy="70" r={r} fill="none" stroke="var(--pro-panel)" strokeWidth={18} />
        <circle cx="70" cy="70" r={40} fill="rgba(255,255,255,0.035)" stroke="rgba(255,255,255,0.1)" strokeWidth={1} />
        {total > 0 &&
          porciones.map(p => {
            const largo = (p.valor / total) * c;
            const el = (
              <circle
                key={p.clave}
                cx="70"
                cy="70"
                r={r}
                fill="none"
                stroke={p.color}
                strokeWidth={seleccion === p.clave ? 22 : 18}
                strokeDasharray={`${Math.max(largo - 2, 0)} ${c}`}
                strokeDashoffset={-acum}
                className="cursor-pointer transition-all"
                style={{ filter: `drop-shadow(0 0 4px ${p.color}88)` }}
                opacity={seleccion && seleccion !== p.clave ? 0.35 : 1}
                onClick={() => onSeleccion(seleccion === p.clave ? null : p.clave)}
              >
                <title>{p.clave}</title>
              </circle>
            );
            acum += largo;
            return el;
          })}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none">{centro}</div>
    </div>
  );
};
