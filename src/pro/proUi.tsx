import React from 'react';
import { Clock, Truck, CheckCircle2, XCircle, TrendingUp, TrendingDown, Minus } from 'lucide-react';
import { EstadoServicio, ServicioAgenda } from '../types';

// Estados reales de la base de datos con su etiqueta visible (color + ícono + texto)
export const ESTADOS: Record<EstadoServicio, { label: string; icon: React.ElementType; color: string }> = {
  PENDIENTE: { label: 'Pendiente', icon: Clock, color: 'var(--pro-warn)' },
  EN_CAMINO: { label: 'En camino', icon: Truck, color: 'var(--pro-accent)' },
  COMPLETADO: { label: 'Atendida', icon: CheckCircle2, color: 'var(--pro-good)' },
  CANCELADO: { label: 'Cancelada', icon: XCircle, color: 'var(--pro-bad)' }
};

export const EstadoBadge: React.FC<{ estado: EstadoServicio }> = ({ estado }) => {
  const e = ESTADOS[estado] || ESTADOS.PENDIENTE;
  const Icon = e.icon;
  return (
    <span
      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold border"
      style={{
        color: e.color,
        borderColor: `color-mix(in srgb, ${e.color} 40%, transparent)`,
        backgroundColor: `color-mix(in srgb, ${e.color} 12%, transparent)`
      }}
    >
      <Icon className="w-3.5 h-3.5" />
      {e.label}
    </span>
  );
};

export const montoServicio = (s: ServicioAgenda) => (Number(s.precio_final) || 0) + (Number(s.monto_extra) || 0);

export const soles = (n: number) =>
  `S/ ${n.toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export const SIN_INFO = 'Sin información suficiente';

// Variación vs periodo anterior: solo si hay base de comparación real
export const variacion = (actual: number, anterior: number): number | null => {
  if (!anterior) return null;
  return ((actual - anterior) / anterior) * 100;
};

export const Variacion: React.FC<{ valor: number | null; sufijo?: string; invertir?: boolean }> = ({ valor, sufijo = 'vs. periodo anterior', invertir }) => {
  if (valor === null || !isFinite(valor)) return <span className="text-[11px] text-[var(--pro-faint)]">Sin datos previos para comparar</span>;
  const sube = valor > 0.5;
  const baja = valor < -0.5;
  const bueno = invertir ? baja : sube;
  const malo = invertir ? sube : baja;
  const Icon = sube ? TrendingUp : baja ? TrendingDown : Minus;
  const color = bueno ? 'var(--pro-good)' : malo ? 'var(--pro-bad)' : 'var(--pro-muted)';
  return (
    <span className="inline-flex items-center gap-1 text-[11px] font-bold" style={{ color }}>
      <Icon className="w-3.5 h-3.5" />
      {valor > 0 ? '+' : ''}
      {valor.toFixed(0)}% <span className="font-medium text-[var(--pro-faint)]">{sufijo}</span>
    </span>
  );
};

export const StatCard: React.FC<{
  icon: React.ElementType;
  valor: React.ReactNode;
  label: string;
  pie?: React.ReactNode;
  tono?: string;
}> = ({ icon: Icon, valor, label, pie, tono = 'var(--pro-primary)' }) => (
  <div className="pro-card p-4 flex items-start gap-3.5 pro-fade-in">
    <div
      className="w-11 h-11 rounded-xl flex items-center justify-center shrink-0"
      style={{ backgroundColor: `color-mix(in srgb, ${tono} 16%, transparent)`, color: tono }}
    >
      <Icon className="w-5 h-5" />
    </div>
    <div className="min-w-0 space-y-0.5">
      <p className="text-2xl font-black text-[var(--pro-text)] leading-tight tabular-nums">{valor}</p>
      <p className="text-xs font-semibold text-[var(--pro-muted)]">{label}</p>
      {pie && <div className="pt-0.5">{pie}</div>}
    </div>
  </div>
);

// Barras horizontales de una sola serie (magnitud), con valor visible y tooltip nativo
export const BarList: React.FC<{
  filas: { etiqueta: string; valor: number; detalle?: string }[];
  formato?: (n: number) => string;
  vacio?: string;
}> = ({ filas, formato = n => String(n), vacio = SIN_INFO }) => {
  if (!filas.length) return <p className="text-xs text-[var(--pro-faint)] py-6 text-center">{vacio}</p>;
  const max = Math.max(...filas.map(f => f.valor), 1);
  return (
    <ul className="space-y-2.5">
      {filas.map(f => (
        <li key={f.etiqueta} className="group" title={`${f.etiqueta}: ${formato(f.valor)}${f.detalle ? ` · ${f.detalle}` : ''}`}>
          <div className="flex items-baseline justify-between gap-3 text-xs mb-1">
            <span className="font-semibold text-[var(--pro-text)] truncate">{f.etiqueta}</span>
            <span className="font-bold text-[var(--pro-text)] tabular-nums shrink-0">
              {formato(f.valor)}
              {f.detalle && <span className="ml-1.5 font-medium text-[var(--pro-faint)]">{f.detalle}</span>}
            </span>
          </div>
          <div className="h-2 rounded-full bg-[var(--pro-panel)] overflow-hidden">
            <div
              className="h-full rounded-full bg-[var(--pro-primary)] group-hover:bg-[var(--pro-accent)] transition-colors"
              style={{ width: `${Math.max(2, (f.valor / max) * 100)}%` }}
            />
          </div>
        </li>
      ))}
    </ul>
  );
};

export const SeccionPro: React.FC<{ titulo: string; subtitulo?: string; children: React.ReactNode; accion?: React.ReactNode; className?: string }> = ({
  titulo,
  subtitulo,
  children,
  accion,
  className = ''
}) => (
  <section className={`pro-card p-5 space-y-4 pro-fade-in ${className}`}>
    <div className="flex items-start justify-between gap-3">
      <div>
        <h3 className="text-sm font-black text-[var(--pro-text)]">{titulo}</h3>
        {subtitulo && <p className="text-[11px] text-[var(--pro-muted)] mt-0.5">{subtitulo}</p>}
      </div>
      {accion}
    </div>
    {children}
  </section>
);

// Fechas locales (Perú) — evita el desfase de toISOString después de las 7 p. m.
export const fechaLocal = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export const sumarDias = (iso: string, n: number) => {
  const d = new Date(iso + 'T12:00:00');
  d.setDate(d.getDate() + n);
  return fechaLocal(d);
};

export const diasEntre = (desde: string, hasta: string) =>
  Math.round((new Date(hasta + 'T12:00:00').getTime() - new Date(desde + 'T12:00:00').getTime()) / 86400000) + 1;

export const fechaCorta = (iso: string) =>
  new Date(iso + 'T12:00:00').toLocaleDateString('es-PE', { weekday: 'short', day: 'numeric', month: 'short' });
