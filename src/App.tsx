import { useAtras } from './utils/atras';
import React, { useState, useEffect } from 'react';
import { Header } from './components/ui/Header';
import { BottomNav, NavigationTab } from './components/ui/BottomNav';
import { AgendaView } from './modules/agenda/AgendaView';
import { CreateServiceView } from './modules/services/CreateServiceView';
import type { BorradorAgenda } from './utils/agendaRapida';
import { PeopleView } from './modules/people/PeopleView';
import { ServicesCatalogView } from './modules/catalog/ServicesCatalogView';
import { SettingsView } from './modules/settings/SettingsView';
import { CajaView } from './modules/caja/CajaView';
import { WhatsAppSummary } from './modules/services/WhatsAppSummary';
import { EditServiceModal } from './modules/services/EditServiceModal';
import { ParadasSheet } from './modules/agenda/ParadasPanel';
import { paradasPendientes } from './utils/paradas';
import { getServiciosCacheadosPorFecha } from './integrations/supabase-main/services';
import { revalidarSesion } from './integrations/supabase-main/perfiles';
import { LoginView } from './modules/auth/LoginView';
import { ServicioAgenda, TurnoLibre } from './types';
import { ProShell } from './pro/ProShell';
import { leerModoPro, guardarModoPro } from './pro/proMode';
import { useEsEscritorio } from './utils/useMediaQuery';
import { sincronizarConfig } from './integrations/supabase-main/config';
import { useDescuentosAutomaticos } from './utils/descuentosAuto';

export default function App() {
  const [activeTab, setActiveTab] = useState<NavigationTab>('agenda');
  const [borrador, setBorrador] = useState<BorradorAgenda | null>(null); // datos de Agenda rápida
  const [turnoLibre, setTurnoLibre] = useState<TurnoLibre | null>(null); // turno vacío tocado en el tablero
  const [sharingService, setSharingService] = useState<ServicioAgenda | null>(null);
  const [editingService, setEditingService] = useState<ServicioAgenda | null>(null);
  // Después de agendar: elegir taxi de IDA (1er turno) y cómo vuelve (último servicio del operario)
  const [paradas, setParadas] = useState<{ servicio: ServicioAgenda; compartir: boolean } | null>(null);
  const [toast, setToast] = useState<string>('');
  const [refreshKey, setRefreshKey] = useState<number>(0);

  // Estado de Tema: 'dark' u 'light'
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    try {
      const saved = localStorage.getItem('sumaq_theme');
      return (saved === 'light' || saved === 'dark') ? saved : 'dark';
    } catch {
      return 'dark';
    }
  });

  // Estado de Autenticación
  const [currentUser, setCurrentUser] = useState<{ username: string; role: string } | null>(() => {
    try {
      const saved = localStorage.getItem('sumaq_auth_user');
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });

  // Modo PRO: preferencia guardada por usuario; solo se aplica en escritorio y a administradores
  const esEscritorio = useEsEscritorio();
  const [proMode, setProMode] = useState<boolean>(() => leerModoPro(currentUser?.username));
  const puedeUsarPro = currentUser?.role === 'Administrador';
  // Permisos por rol: Ventas solo ve Agenda y Servicios (y puede agendar); Administrador ve todo.
  // Solo el usuario ADMIN integrado gestiona perfiles.
  const esVentas = currentUser?.role === 'Ventas';
  const esSuperAdmin = currentUser?.username === 'ADMIN';
  const ocultarTabs: NavigationTab[] = esVentas ? ['personas', 'caja', 'ajustes'] : [];
  const puedeVer = (t: NavigationTab) => !ocultarTabs.includes(t);
  const proActivo = Boolean(currentUser) && proMode && esEscritorio && puedeUsarPro;

  useEffect(() => {
    if (activeTab !== 'crear') { setBorrador(null); setTurnoLibre(null); }
  }, [activeTab]);

  useEffect(() => {
    if (ocultarTabs.includes(activeTab)) setActiveTab('agenda');
  }, [activeTab, esVentas]); // eslint-disable-line react-hooks/exhaustive-deps

  // Sesiones de perfiles creados por el admin: si lo desactivaron/eliminaron o cambió su rol, se aplica al instante
  useEffect(() => {
    const u = currentUser?.username;
    if (!u || u === 'ADMIN') return;
    revalidarSesion(u).then(r => {
      if (r === 'invalido') {
        localStorage.removeItem('sumaq_auth_user');
        setCurrentUser(null);
      } else if (r && r.rol !== currentUser?.role) {
        const actualizado = { username: u, role: r.rol };
        localStorage.setItem('sumaq_auth_user', JSON.stringify(actualizado));
        setCurrentUser(actualizado);
      }
    });
  }, [currentUser?.username]); // eslint-disable-line react-hooks/exhaustive-deps

  // Descuento automático por tardanza (Personas › Logística): se revisa mientras la app esté abierta
  useDescuentosAutomaticos(Boolean(currentUser));

  // Catálogo con puntos y pago por punto compartidos entre celular y PC
  useEffect(() => {
    if (!currentUser) return;
    void sincronizarConfig();
    const alVolver = () => document.visibilityState === 'visible' && void sincronizarConfig();
    document.addEventListener('visibilitychange', alVolver);
    return () => document.removeEventListener('visibilitychange', alVolver);
  }, [currentUser?.username]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    setProMode(leerModoPro(currentUser?.username));
  }, [currentUser?.username]);

  const handleToggleProMode = () => {
    if (!currentUser) return;
    const nuevo = !proMode;
    setProMode(nuevo);
    guardarModoPro(currentUser.username, nuevo);
    showNotification(nuevo ? '✨ Modo PRO activado' : 'Diseño original restaurado');
  };

  // Sincronizar clase en HTML para modo claro / oscuro
  useEffect(() => {
    try {
      localStorage.setItem('sumaq_theme', theme);
      if (theme === 'light') {
        document.documentElement.classList.add('light');
        document.documentElement.classList.remove('dark');
      } else {
        document.documentElement.classList.add('dark');
        document.documentElement.classList.remove('light');
      }
    } catch (_) {}
  }, [theme]);

  const handleToggleTheme = () => {
    setTheme(prev => (prev === 'dark' ? 'light' : 'dark'));
  };

  const handleLogout = () => {
    localStorage.removeItem('sumaq_auth_user');
    setCurrentUser(null);
    showNotification('👋 Sesión cerrada correctamente');
  };

  const showNotification = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(''), 3000);
  };

  const handleCreateSuccess = (savedService: ServicioAgenda, compartirDirecto: boolean) => {
    setActiveTab('agenda');
    setRefreshKey(prev => prev + 1);

    const pend = paradasPendientes(savedService, getServiciosCacheadosPorFecha(savedService.fecha));
    if (pend.ida || pend.vuelta) {
      setParadas({ servicio: savedService, compartir: compartirDirecto });
      showNotification(compartirDirecto ? '✨ ¡Cita guardada! Elige la ida/vuelta y luego se comparte' : '✅ Servicio guardado · elige la ida/vuelta');
      return;
    }

    if (compartirDirecto) {
      setSharingService(savedService);
      showNotification('✨ ¡Cita guardada! Lista para enviar por WhatsApp');
    } else {
      showNotification('✅ Servicio guardado correctamente en la agenda');
    }
  };

  // Botón atrás de Android: desde cualquier pestaña vuelve al inicio (Agenda) en vez de salir
  useAtras(activeTab !== 'agenda', () => setActiveTab('agenda'));

  // Si no está autenticado, mostrar la vista de Login idéntica a captura del usuario
  if (!currentUser) {
    return (
      <LoginView
        onLoginSuccess={(user) => {
          setCurrentUser(user);
          showNotification(`¡Bienvenido, ${user.username}!`);
        }}
      />
    );
  }

  const isLight = theme === 'light';

  // Vista de escritorio del Modo PRO (el celular y los demás roles conservan el diseño original)
  if (proActivo) {
    return (
      <>
        {toast && (
          <div className="fixed top-5 left-1/2 -translate-x-1/2 z-[60] bg-[#0e2348] border border-[#1e88e5]/60 text-[#eaf3ff] px-4 py-2 rounded-full text-xs font-bold shadow-2xl">
            {toast}
          </div>
        )}
        <ProShell
          theme={theme}
          onToggleTheme={handleToggleTheme}
          onDisableProMode={handleToggleProMode}
          onLogout={handleLogout}
          username={currentUser.username}
          role={currentUser.role}
          refreshKey={refreshKey}
          onRefresh={() => setRefreshKey(prev => prev + 1)}
          onEditService={svc => setEditingService(svc)}
          onShareService={svc => setSharingService(svc)}
          onCreateSuccess={handleCreateSuccess}
          onNotify={showNotification}
        />
        {sharingService && <WhatsAppSummary servicio={sharingService} onClose={() => setSharingService(null)} />}
        {paradas && (
          <ParadasSheet
            servicio={paradas.servicio}
            onClose={() => {
              if (paradas.compartir) setSharingService(paradas.servicio);
              setParadas(null);
            }}
          />
        )}

        {editingService && (
          <EditServiceModal
            servicio={editingService}
            onClose={() => setEditingService(null)}
            onSuccess={() => {
              setRefreshKey(prev => prev + 1);
              showNotification('✅ Servicio actualizado correctamente');
            }}
          />
        )}
      </>
    );
  }

  return (
    <div className={`min-h-screen ${isLight ? 'light-mode bg-[#F1F5F9] text-slate-900' : 'bg-[#0A0E11] text-[#F0F4F8]'} flex justify-center selection:bg-[#00CED1] selection:text-slate-950 w-full overflow-x-hidden transition-colors`}>
      <div className={`w-full max-w-full lg:max-w-6xl xl:max-w-7xl min-h-screen flex flex-col relative ${isLight ? 'bg-[#F8FAFC] lg:border-x lg:border-slate-200 shadow-xl' : 'bg-[#0A0E11] lg:border-x lg:border-[#1E2530] shadow-2xl'}`}>
        
        {/* Barra Superior SUMAQ con Logo y Menú de Perfil */}
        <Header
          onRefresh={() => {
            setRefreshKey(prev => prev + 1);
            showNotification('🔄 Agenda sincronizada');
          }}
          onOpenSettings={() => (puedeVer('ajustes') ? setActiveTab('ajustes') : showNotification('Configuración no disponible para tu perfil'))}
          theme={theme}
          onToggleTheme={handleToggleTheme}
          onLogout={handleLogout}
          username={currentUser.username}
          role={currentUser.role}
          proMode={proMode}
          onToggleProMode={puedeUsarPro ? handleToggleProMode : undefined}
        />

        {/* Notificación Flotante Toast */}
        {toast && (
          <div className="fixed top-14 left-1/2 -translate-x-1/2 z-50 bg-[#1E2530]/95 border border-[#00CED1]/50 text-[#F0F4F8] px-4 py-2 rounded-full text-xs font-bold shadow-2xl backdrop-blur-md animate-in fade-in slide-in-from-top-2">
            {toast}
          </div>
        )}

        {/* Contenido Principal por Módulo */}
        <main className="flex-1 w-full">
          {activeTab === 'agenda' && (
            <AgendaView
              key={refreshKey}
              onNewService={() => setActiveTab('crear')}
              onAgendaRapida={(b) => { setBorrador(b); setActiveTab('crear'); }}
              onAgendarTurno={(t) => { setTurnoLibre(t); setActiveTab('crear'); }}
              onShareService={(svc) => setSharingService(svc)}
              onEditService={(svc) => setEditingService(svc)}
            />
          )}

          {activeTab === 'servicios' && puedeVer('servicios') && (
            <ServicesCatalogView />
          )}

          {activeTab === 'crear' && (
            <CreateServiceView
              borrador={borrador}
              turnoLibre={turnoLibre}
              onSuccess={handleCreateSuccess}
              onCancel={() => setActiveTab('agenda')}
            />
          )}

          {activeTab === 'personas' && puedeVer('personas') && (
            <PeopleView />
          )}

          {activeTab === 'caja' && puedeVer('caja') && (
            <CajaView usuario={currentUser.username} onNotify={showNotification} />
          )}

          {activeTab === 'ajustes' && puedeVer('ajustes') && (
            <SettingsView gestionarPerfiles={esSuperAdmin ? { actor: currentUser.username } : null} />
          )}
        </main>

        {/* Barra de Navegación Inferior (Visible en todos los módulos excepto al crear) */}
        {activeTab !== 'crear' && (
          <BottomNav
            activeTab={activeTab}
            onChangeTab={setActiveTab}
            ocultar={ocultarTabs}
          />
        )}

        {paradas && (
          <ParadasSheet
            servicio={paradas.servicio}
            onClose={() => {
              if (paradas.compartir) setSharingService(paradas.servicio);
              setParadas(null);
            }}
          />
        )}
        {/* Modal de Compartir WhatsApp */}
        {sharingService && (
          <WhatsAppSummary
            servicio={sharingService}
            onClose={() => setSharingService(null)}
          />
        )}

        {/* Modal de Edición / Reprogramación / Rectificación */}
        {editingService && (
          <EditServiceModal
            servicio={editingService}
            onClose={() => setEditingService(null)}
            onSuccess={() => {
              setRefreshKey(prev => prev + 1);
              showNotification('✅ Servicio actualizado correctamente');
            }}
          />
        )}
      </div>
    </div>
  );
}
