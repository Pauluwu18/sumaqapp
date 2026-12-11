import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Home, CalendarDays, Users, Tags, BarChart3, LineChart, Settings, RefreshCw, Moon, Sun,
  Sparkles, KeyRound, LogOut, Plus, ArrowLeft
} from 'lucide-react';
import './pro.css';
import { ServicioAgenda } from '../types';
import { ProAgendasView } from './ProAgendasView';
import { ProFinanzasView } from './ProFinanzasView';
import { ProInicioView } from './ProInicioView';
import { PeopleView } from '../modules/people/PeopleView';
import { ServicesCatalogView } from '../modules/catalog/ServicesCatalogView';
import { CajaView } from '../modules/caja/CajaView';
import { SettingsView } from '../modules/settings/SettingsView';
import { CreateServiceView } from '../modules/services/CreateServiceView';
import { ProIntro } from './ProIntro';
import type { BorradorAgenda } from '../utils/agendaRapida';
import { ChangePasswordModal } from '../components/ui/ChangePasswordModal';

export type ProTab = 'inicio' | 'agendas' | 'clientes' | 'servicios' | 'reportes' | 'finanzas' | 'configuracion' | 'crear';

interface ProShellProps {
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  onDisableProMode: () => void;
  onLogout: () => void;
  username: string;
  role: string;
  refreshKey: number;
  onRefresh: () => void;
  onEditService: (s: ServicioAgenda) => void;
  onShareService: (s: ServicioAgenda) => void;
  onCreateSuccess: (saved: ServicioAgenda, compartir: boolean) => void;
  onNotify: (msg: string) => void;
}

const MENU: { id: ProTab; label: string; icon: React.ElementType; titulo: string; descripcion: string }[] = [
  { id: 'inicio', label: 'Inicio', icon: Home, titulo: 'Inicio', descripcion: 'Resumen general de tu negocio' },
  { id: 'agendas', label: 'Agendas', icon: CalendarDays, titulo: 'Agendas de Servicios', descripcion: 'Organiza y despacha los servicios de limpieza de tus clientes' },
  { id: 'clientes', label: 'Clientes', icon: Users, titulo: 'Clientes y Colaboradores', descripcion: 'Directorio de clientes, operarios y flota' },
  { id: 'servicios', label: 'Servicios', icon: Tags, titulo: 'Catálogo de Servicios', descripcion: 'Servicios y precios disponibles' },
  { id: 'reportes', label: 'Reportes', icon: BarChart3, titulo: 'Reportes de caja', descripcion: 'Entradas y salidas de dinero con foto del billete' },
  { id: 'finanzas', label: 'Finanzas', icon: LineChart, titulo: 'Finanzas', descripcion: 'Ingresos, gastos y rendimiento calculados con datos reales' },
  { id: 'configuracion', label: 'Configuración', icon: Settings, titulo: 'Configuración', descripcion: 'Sincronización y ajustes del sistema' }
];

export const ProShell: React.FC<ProShellProps> = ({
  theme, onToggleTheme, onDisableProMode, onLogout, username, role,
  refreshKey, onRefresh, onEditService, onShareService, onCreateSuccess, onNotify
}) => {
  const [tab, setTab] = useState<ProTab>('inicio');
  const [menuAbierto, setMenuAbierto] = useState(false);
  const [modalPass, setModalPass] = useState(false);
  const [intro, setIntro] = useState(true);
  const [borrador, setBorrador] = useState<BorradorAgenda | null>(null);
  const terminarIntro = useCallback(() => setIntro(false), []);
  const menuRef = useRef<HTMLDivElement>(null);
  const oscuro = theme === 'dark';

  useEffect(() => {
    if (!menuAbierto) return;
    const fuera = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuAbierto(false);
    };
    document.addEventListener('mousedown', fuera);
    return () => document.removeEventListener('mousedown', fuera);
  }, [menuAbierto]);

  const actual = MENU.find(m => m.id === tab);
  const crear = tab === 'crear';
  const titulo = crear ? 'Nueva Agenda' : actual?.titulo || '';
  const descripcion = crear ? 'Registra un nuevo servicio para tu cliente' : actual?.descripcion || '';
  const irANueva = () => { setBorrador(null); setTab('crear'); };

  return (
    <div className={`pro-root ${oscuro ? 'pro-dark' : 'pro-light'} min-h-screen flex`}>
      {intro && <ProIntro onTerminar={terminarIntro} />}
      {/* Menú lateral */}
      <aside className="w-64 shrink-0 sticky top-0 h-screen flex flex-col p-4 gap-5 border-r border-[var(--pro-border)] bg-[var(--pro-panel)]">
        <div className="flex flex-col items-center gap-2 pt-1">
          <div className="w-full rounded-2xl bg-white p-2.5 flex items-center justify-center shadow-md">
            <img src="./logo-sumaq.png" alt="SUMAQ" className="h-12 w-auto object-contain" />
          </div>
          <p className="text-[11px] font-semibold text-[var(--pro-muted)]">Agenda y Despacho</p>
        </div>

        <nav className="flex-1 space-y-1.5" aria-label="Navegación principal">
          {MENU.map(m => {
            const Icon = m.icon;
            const activo = tab === m.id || (crear && m.id === 'agendas');
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => setTab(m.id)}
                aria-current={activo ? 'page' : undefined}
                className="pro-nav-item w-full flex items-center gap-3 px-3.5 py-2.5 text-sm font-semibold text-left cursor-pointer"
              >
                <Icon className="w-[18px] h-[18px]" />
                {m.label}
              </button>
            );
          })}
        </nav>

        <div className="pro-card p-3.5 text-center space-y-2">
          <Sparkles className="w-6 h-6 mx-auto text-[var(--pro-accent)]" />
          <p className="text-xs font-bold text-[var(--pro-text)]">Modo PRO activo</p>
          <button type="button" onClick={onDisableProMode} className="text-[11px] font-bold text-[var(--pro-accent)] hover:underline cursor-pointer">
            Volver al diseño original
          </button>
        </div>
      </aside>

      {/* Contenido */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-30 flex items-center justify-between gap-4 px-7 py-4 border-b border-[var(--pro-border)] bg-[var(--pro-bg)]/90 backdrop-blur-md">
          <div className="flex items-center gap-3 min-w-0">
            {crear && (
              <button type="button" onClick={() => setTab('agendas')} className="pro-btn-ghost w-10 h-10 flex items-center justify-center cursor-pointer" aria-label="Volver a Agendas">
                <ArrowLeft className="w-4 h-4" />
              </button>
            )}
            <div className="min-w-0">
              <h1 className="text-xl font-black text-[var(--pro-text)] truncate">{titulo}</h1>
              <p className="text-xs text-[var(--pro-muted)] truncate">{descripcion}</p>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {tab === 'agendas' && (
              <button type="button" onClick={irANueva} className="pro-btn-primary hidden 2xl:flex items-center gap-2 px-4 py-2 text-sm cursor-pointer">
                <Plus className="w-4 h-4 stroke-[3]" /> Nueva Agenda
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                onRefresh();
                onNotify('🔄 Datos sincronizados');
              }}
              className="pro-btn-ghost w-10 h-10 flex items-center justify-center cursor-pointer"
              title="Actualizar datos"
              aria-label="Actualizar datos"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
            <button type="button" onClick={() => setTab('configuracion')} className="pro-btn-ghost flex items-center gap-2 px-3.5 h-10 text-xs font-extrabold cursor-pointer" title="Estado de sincronización">
              <span className="w-2 h-2 rounded-full bg-[var(--pro-good)] animate-pulse" /> EN VIVO
            </button>

            {/* Perfil: mismas opciones y orden que el menú original, más Modo PRO */}
            <div className="relative" ref={menuRef}>
              <button
                type="button"
                onClick={() => setMenuAbierto(!menuAbierto)}
                className="w-10 h-10 rounded-full flex items-center justify-center text-white font-black text-base cursor-pointer shadow-md"
                style={{ background: 'linear-gradient(135deg, var(--pro-navy), var(--pro-primary))' }}
                aria-label="Menú de usuario"
                aria-expanded={menuAbierto}
              >
                S
              </button>
              {menuAbierto && (
                <div className="absolute right-0 top-12 z-50 w-64 pro-panel p-4 space-y-3 text-xs shadow-2xl pro-fade-in">
                  <div className="border-b border-[var(--pro-border)] pb-2.5">
                    <h4 className="font-extrabold text-[var(--pro-text)] text-sm uppercase">{username}</h4>
                    <p className="text-[11px] text-[var(--pro-muted)]">{role}</p>
                  </div>

                  <div className="flex items-center justify-between py-1">
                    <div className="flex items-center gap-2 font-bold text-[var(--pro-text)]">
                      {oscuro ? <Moon className="w-4 h-4 text-[var(--pro-accent)]" /> : <Sun className="w-4 h-4 text-amber-500" />}
                      <span>Modo oscuro</span>
                    </div>
                    <button type="button" onClick={onToggleTheme} className={`w-11 h-6 flex items-center rounded-full p-1 cursor-pointer transition-colors ${oscuro ? 'bg-[var(--pro-primary)]' : 'bg-[#9db4d2]'}`} aria-label="Alternar modo oscuro y claro" aria-pressed={oscuro}>
                      <div className={`bg-white w-4 h-4 rounded-full shadow-md transform transition-transform ${oscuro ? 'translate-x-5' : 'translate-x-0'}`} />
                    </button>
                  </div>

                  <div className="flex items-center justify-between py-1">
                    <div className="flex items-center gap-2 font-bold text-[var(--pro-text)]">
                      <Sparkles className="w-4 h-4 text-[var(--pro-primary)]" />
                      <span className="flex flex-col leading-tight">
                        <span>Modo PRO</span>
                        <span className="text-[9px] font-semibold text-[var(--pro-muted)]">Activado · escritorio</span>
                      </span>
                    </div>
                    <button type="button" onClick={onDisableProMode} className="w-11 h-6 flex items-center rounded-full p-1 cursor-pointer bg-[var(--pro-primary)]" aria-label="Desactivar Modo PRO" aria-pressed={true}>
                      <div className="bg-white w-4 h-4 rounded-full shadow-md transform translate-x-5" />
                    </button>
                  </div>

                  <button type="button" onClick={() => { setMenuAbierto(false); setModalPass(true); }} className="w-full flex items-center gap-2.5 py-1.5 font-bold text-left text-[var(--pro-text)] hover:text-[var(--pro-accent)] cursor-pointer">
                    <KeyRound className="w-4 h-4 text-[var(--pro-muted)]" /> Cambiar contraseña
                  </button>

                  <div className="border-t border-[var(--pro-border)] pt-2">
                    <button type="button" onClick={() => { setMenuAbierto(false); onLogout(); }} className="w-full flex items-center gap-2.5 py-1 font-bold text-left text-[var(--pro-bad)] cursor-pointer">
                      <LogOut className="w-4 h-4" /> Cerrar sesión
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        <main className="flex-1 p-7 w-full max-w-[1600px] mx-auto">
          {tab === 'inicio' && <ProInicioView refreshKey={refreshKey} onIr={setTab} onNewService={irANueva} />}
          {tab === 'agendas' && (
            <ProAgendasView rol={role} refreshKey={refreshKey} onNewService={irANueva} onAgendaRapida={b => { setBorrador(b); setTab('crear'); }} onEditService={onEditService} onShareService={onShareService} onNotify={onNotify} />
          )}
          {tab === 'finanzas' && <ProFinanzasView />}

          {/* Módulos del diseño original reutilizados tal cual, recoloreados con la paleta PRO */}
          {tab === 'clientes' && <div className="pro-reuse max-w-5xl"><PeopleView subtabInicial="clientes" /></div>}
          {tab === 'servicios' && <div className="pro-reuse max-w-5xl"><ServicesCatalogView /></div>}
          {tab === 'reportes' && <div className="pro-reuse"><CajaView usuario={username} onNotify={onNotify} /></div>}
          {tab === 'configuracion' && <div className="pro-reuse max-w-3xl"><SettingsView gestionarPerfiles={username === 'ADMIN' ? { actor: username } : null} /></div>}
          {tab === 'crear' && (
            <div className="pro-reuse max-w-4xl mx-auto">
              <CreateServiceView
                borrador={borrador}
                onSuccess={(saved, compartir) => {
                  setTab('agendas');
                  onCreateSuccess(saved, compartir);
                }}
                onCancel={() => setTab('agendas')}
              />
            </div>
          )}
        </main>
      </div>

      {modalPass && <ChangePasswordModal username={username} onClose={() => setModalPass(false)} />}
    </div>
  );
};
