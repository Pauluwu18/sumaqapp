import React, { useEffect, useState } from 'react';
import { CalendarDays, Users, Tags, BarChart3, LineChart, Plus, Clock } from 'lucide-react';
import { ServicioAgenda } from '../types';
import { fetchServiciosEnRango } from '../integrations/supabase-main/services';
import { fetchMovimientos, calcularTotales } from '../integrations/supabase-main/caja';
import { EstadoBadge, StatCard, SeccionPro, montoServicio, soles, fechaLocal, fechaCorta } from './proUi';
import type { ProTab } from './ProShell';

interface Props {
  refreshKey: number;
  onIr: (t: ProTab) => void;
  onNewService: () => void;
}

const ACCESOS: { id: ProTab; label: string; icon: React.ElementType }[] = [
  { id: 'agendas', label: 'Agendas', icon: CalendarDays },
  { id: 'clientes', label: 'Clientes', icon: Users },
  { id: 'servicios', label: 'Servicios', icon: Tags },
  { id: 'reportes', label: 'Caja', icon: BarChart3 },
  { id: 'finanzas', label: 'Finanzas', icon: LineChart }
];

export const ProInicioView: React.FC<Props> = ({ refreshKey, onIr, onNewService }) => {
  const hoy = fechaLocal();
  const [servicios, setServicios] = useState<ServicioAgenda[] | null>(null);
  const [saldo, setSaldo] = useState<number | null>(null);

  useEffect(() => {
    let vivo = true;
    fetchServiciosEnRango(hoy, hoy).then(l => vivo && setServicios(l));
    fetchMovimientos(hoy).then(m => vivo && setSaldo(m.length ? calcularTotales(m).saldo : null));
    return () => {
      vivo = false;
    };
  }, [refreshKey, hoy]);

  const activos = (servicios || []).filter(s => s.estado !== 'CANCELADO');
  const porAtender = activos.filter(s => s.estado !== 'COMPLETADO');
  const ingresoHoy = activos.reduce((a, s) => a + montoServicio(s), 0);

  return (
    <div className="space-y-5">
      <div className="rounded-3xl p-7 pro-fade-in text-white" style={{ background: 'linear-gradient(120deg, var(--pro-navy) 0%, var(--pro-primary-strong) 50%, var(--pro-primary) 100%)' }}>
        <p className="text-xs font-black tracking-[0.2em] text-white/70">{fechaCorta(hoy).toUpperCase()}</p>
        <h2 className="text-3xl font-black mt-1">Bienvenido a SUMAQ</h2>
        <p className="text-sm text-white/80 mt-1">Limpieza que transforma. Este es el estado de tu operación hoy.</p>
        <button type="button" onClick={onNewService} className="mt-4 inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-white text-[var(--pro-navy)] text-sm font-black hover:brightness-95 cursor-pointer">
          <Plus className="w-4 h-4 stroke-[3]" /> Nueva Agenda
        </button>
      </div>

      <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
        <StatCard icon={CalendarDays} valor={servicios ? activos.length : '…'} label="Agendas de hoy" />
        <StatCard icon={Clock} tono="var(--pro-warn)" valor={servicios ? porAtender.length : '…'} label="Por atender" />
        <StatCard icon={LineChart} tono="var(--pro-good)" valor={servicios ? soles(ingresoHoy) : '…'} label="Ingreso registrado hoy" />
        <StatCard
          icon={BarChart3}
          tono="var(--pro-accent)"
          valor={saldo === null ? 'Sin movimientos' : soles(saldo)}
          label="Saldo de caja de hoy"
        />
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
        <SeccionPro titulo="Próximas agendas de hoy" subtitulo="Pendientes por orden de turno" className="xl:col-span-2" accion={<button type="button" onClick={() => onIr('agendas')} className="text-xs font-bold text-[var(--pro-accent)] hover:underline cursor-pointer">Ver todas</button>}>
          {!servicios ? (
            <p className="text-xs text-[var(--pro-muted)]">Cargando…</p>
          ) : !porAtender.length ? (
            <p className="text-xs text-[var(--pro-faint)] py-6 text-center">No hay agendas pendientes para hoy.</p>
          ) : (
            <ul className="divide-y divide-[var(--pro-border)]">
              {porAtender.slice(0, 6).map(s => (
                <li key={s.id} className="flex items-center justify-between gap-4 py-2.5">
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-[var(--pro-text)] truncate">{s.cliente_nombre}</p>
                    <p className="text-[11px] text-[var(--pro-muted)] truncate">
                      {s.horario}{s.hora_estimada ? ` · ${s.hora_estimada}` : ''} · {s.distrito || '—'} · {s.servicio_detalle}
                    </p>
                  </div>
                  <EstadoBadge estado={s.estado} />
                </li>
              ))}
            </ul>
          )}
        </SeccionPro>

        <SeccionPro titulo="Accesos rápidos">
          <div className="grid grid-cols-2 gap-2.5">
            {ACCESOS.map(a => {
              const Icon = a.icon;
              return (
                <button key={a.id} type="button" onClick={() => onIr(a.id)} className="pro-btn-ghost flex flex-col items-center gap-2 py-4 text-xs font-bold cursor-pointer">
                  <Icon className="w-5 h-5 text-[var(--pro-primary)]" />
                  {a.label}
                </button>
              );
            })}
          </div>
        </SeccionPro>
      </div>
    </div>
  );
};
