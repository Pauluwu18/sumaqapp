import React, { useState, useEffect, useMemo } from 'react';
import { 
  Calendar, ChevronLeft, ChevronRight, Search, 
  Download, Filter, Sparkles, AlertCircle, RefreshCw, Plus, 
  Sun, Sunset, Clock, Zap, MapPin, LayoutGrid, Map as MapaIcono, Car as TaxiIcono 
} from 'lucide-react';
import { ServicioAgenda, Operario, Vehiculo, TurnoHorario } from '../../types';
import { 
  fetchServiciosPorFecha, 
  getServiciosCacheadosPorFecha,
  deleteServicioRecord, 
  subscribeToServiciosRealtime,
  reorderServicios,
  getVansPersonalizadas,
  VANS_DEFAULT 
} from '../../integrations/supabase-main/services';
import { fetchOperarios, getOperariosCacheados } from '../../integrations/supabase-operators/operators';
import { exportarAgendaExcel } from './ExcelExport';
import { AgendaTableRow } from './AgendaTableRow';
import { EtiquetasSheet } from './EtiquetasSheet';
import { AgendaDetalleModal } from './AgendaDetalleModal';
import { AgendaRapidaModal } from './AgendaRapidaModal';
import { TableroOperarios } from './TableroOperarios';
import { MensajeIdaModal } from './MensajeIdaModal';
import { useAtras } from '../../utils/atras';
const MapaDia = React.lazy(() => import('./MapaDia').then(m => ({ default: m.MapaDia })));
import { calcularAlertas, EVENTO_AVISO, ponerAlDiaIngresos, eliminarServicio } from '../../utils/estadoAgenda';
import { GastoTaxiModal } from './GastoTaxiModal';
import { taxisPorServicio } from '../../utils/taxiServicio';
import { fetchMovimientos, getMovimientosCacheados, suscribirCaja, type MovimientoCaja } from '../../integrations/supabase-main/caja';
import type { BorradorAgenda } from '../../utils/agendaRapida';
import { useEtiquetas } from '../../integrations/supabase-main/etiquetas';
import { getTodayKey, formatMontoSoles, TURNOS } from '../../utils/businessRules';

interface AgendaViewProps {
  onNewService: () => void;
  /** Agenda rápida: abre el formulario con los datos que llenó el cliente */
  onAgendaRapida?: (b: BorradorAgenda) => void;
  onShareService: (svc: ServicioAgenda) => void;
  onEditService: (svc: ServicioAgenda) => void;
}

export const AgendaView: React.FC<AgendaViewProps> = ({
  onNewService,
  onAgendaRapida,
  onShareService,
  onEditService
}) => {
  const [fecha, setFecha] = useState<string>(getTodayKey());
  // Se pinta al instante con el caché local; Supabase lo actualiza en segundo plano
  const [servicios, setServicios] = useState<ServicioAgenda[]>(() => getServiciosCacheadosPorFecha(getTodayKey()));
  const [operarios, setOperarios] = useState<Operario[]>(() => getOperariosCacheados());
  const [vehiculos, setVehiculos] = useState<Vehiculo[]>(() => getVansPersonalizadas());
  const [cargando, setCargando] = useState<boolean>(false);
  
  // Turno seleccionado (1er a 5to turno) y filtro por distrito
  const [filtroTurno, setFiltroTurno] = useState<TurnoHorario>('1er turno');
  const [filtroDistrito, setFiltroDistrito] = useState<string>('');
  const [busqueda, setBusqueda] = useState<string>('');

  // Etiquetas (como WhatsApp Business): filtro, hoja para etiquetar y gestión del catálogo
  const { catalogo: etiquetasCatalogo, asignaciones, etiquetasDe } = useEtiquetas();
  const [filtroEtiqueta, setFiltroEtiqueta] = useState<string>('todas'); // 'todas' | 'sin' | id
  const [rapida, setRapida] = useState(false);
  const [tablero, setTablero] = useState(false);
  const [mapaAbierto, setMapaAbierto] = useState(false);
  const [idaAbierta, setIdaAbierta] = useState(false);
  const [taxiPara, setTaxiPara] = useState<ServicioAgenda | null>(null);

  // Avisos cortos (ej. al terminar un servicio: ingreso a Caja y puntos del operario)
  const [aviso, setAviso] = useState('');
  useEffect(() => {
    let t = 0;
    const mostrar = (e: Event) => {
      setAviso(String((e as CustomEvent).detail || ''));
      window.clearTimeout(t);
      t = window.setTimeout(() => setAviso(''), 3500);
    };
    window.addEventListener(EVENTO_AVISO, mostrar);
    return () => { window.removeEventListener(EVENTO_AVISO, mostrar); window.clearTimeout(t); };
  }, []);
  const [viendo, setViendo] = useState<ServicioAgenda | null>(null);

  // Botón atrás: cierra primero la ventana abierta (detalle, taxi, tablero, agenda rápida)
  useAtras(tablero, () => setTablero(false));
  useAtras(rapida, () => setRapida(false));
  useAtras(!!viendo, () => setViendo(null));
  useAtras(!!taxiPara, () => setTaxiPara(null));

  const [etiquetando, setEtiquetando] = useState<ServicioAgenda | 'gestion' | null>(null);

  // Estado para Drag and Drop
  const [draggedIndex, setDraggedIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);

  const cargarDatos = async (fechaActual = fecha, silencioso = false) => {
    if (!silencioso) {
      // Mostrar de inmediato lo que haya en caché; el spinner solo si no hay nada
      const cache = getServiciosCacheadosPorFecha(fechaActual);
      setServicios(cache);
      setCargando(cache.length === 0);
    }
    try {
      const [svcData, opsData] = await Promise.all([
        fetchServiciosPorFecha(fechaActual),
        fetchOperarios()
      ]);
      setServicios(svcData);
      setOperarios(opsData);
      setVehiculos(getVansPersonalizadas());
    } catch (e) {
      console.error('Error cargando agenda:', e);
    } finally {
      if (!silencioso) setCargando(false);
    }
  };

  useEffect(() => {
    cargarDatos(fecha, false);

    const unsubscribe = subscribeToServiciosRealtime(() => {
      cargarDatos(fecha, true);
    });

    return () => {
      unsubscribe();
    };
  }, [fecha]);

  const cambiarDia = (offset: number) => {
    const cur = new Date(fecha + 'T12:00:00');
    cur.setDate(cur.getDate() + offset);
    setFecha(getTodayKey(cur));
  };

  const handleCancelarServicio = async (id: string, cliente: string) => {
    if (confirm(`¿Eliminar el servicio de ${cliente}? Se quita de la agenda y no se puede deshacer.`)) {
      const s = servicios.find(x => x.id === id);
      if (s) await eliminarServicio(s); else await deleteServicioRecord(id);
      cargarDatos(fecha, true);
    }
  };

  // Gastos de taxi del día (Caja, categoría Taxis) para mostrarlos en cada servicio
  const [movimientos, setMovimientos] = useState<MovimientoCaja[]>(() => getMovimientosCacheados(fecha));
  useEffect(() => {
    let vigente = true;
    const cargar = () => fetchMovimientos(fecha).then(l => { if (vigente) setMovimientos(l); }).catch(() => {});
    setMovimientos(getMovimientosCacheados(fecha));
    cargar();
    const quitar = suscribirCaja(cargar);
    return () => { vigente = false; quitar(); };
  }, [fecha]);
  const taxis = useMemo(() => taxisPorServicio(servicios, operarios, movimientos), [servicios, operarios, movimientos]);

  // Servicio terminado y luego editado (precio, extra, pago u operario): su ingreso en Caja se pone al día
  useEffect(() => {
    if (!operarios.length) return;
    ponerAlDiaIngresos(servicios, movimientos, operarios)
      .then(n => { if (n) setMovimientos(getMovimientosCacheados(fecha)); })
      .catch(() => {});
  }, [servicios, movimientos, operarios]); // eslint-disable-line react-hooks/exhaustive-deps

  // Choques de turno y saltos largos en la ruta de cada operario (se revisa todo el día)
  const alertas = useMemo(() => calcularAlertas(servicios, operarios), [servicios, operarios]);

  // Conteo por turnos para las pestañas superiores (respeta el filtro de distrito)
  const delDistrito = (s: ServicioAgenda) => !filtroDistrito || s.distrito === filtroDistrito;
  const conteoTurno = (t: TurnoHorario) => servicios.filter(s => s.horario === t && s.estado !== 'CANCELADO' && delDistrito(s)).length;

  // Distritos presentes en las agendas del día (para el botón de filtro)
  const distritosDelDia = Array.from(
    servicios.filter(s => s.estado !== 'CANCELADO').reduce((m, s) => m.set(s.distrito, (m.get(s.distrito) || 0) + 1), new Map<string, number>())
  ).sort((a, b) => a[0].localeCompare(b[0], 'es'));

  // Filtrado por turno actual y búsqueda
  const serviciosDelTurno = servicios
    .filter(s => s.horario === filtroTurno)
    .sort((a, b) => (Number(a.orden) || 0) - (Number(b.orden) || 0));

  const serviciosFiltrados = serviciosDelTurno.filter(s => {
    if (!delDistrito(s)) return false;
    if (filtroEtiqueta === 'sin' && (asignaciones[s.id] || []).length > 0) return false;
    if (filtroEtiqueta !== 'todas' && filtroEtiqueta !== 'sin' && !(asignaciones[s.id] || []).includes(filtroEtiqueta)) return false;
    if (!busqueda.trim()) return true;
    const q = busqueda.toLowerCase();
    return (
      s.cliente_nombre.toLowerCase().includes(q) ||
      s.telefono.includes(q) ||
      s.direccion.toLowerCase().includes(q) ||
      s.distrito.toLowerCase().includes(q) ||
      s.servicio_detalle.toLowerCase().includes(q) ||
      etiquetasDe(s.id).some(e => e.nombre.toLowerCase().includes(q))
    );
  });

  // Reordenar servicios (soporta tanto PC como Pantallas Táctiles / Android)
  const handleReorder = async (fromIndex: number, toIndex: number) => {
    if (fromIndex === toIndex || fromIndex < 0 || toIndex < 0) {
      setDraggedIndex(null);
      setDragOverIndex(null);
      return;
    }

    const list = [...serviciosFiltrados];
    const [moved] = list.splice(fromIndex, 1);
    list.splice(toIndex, 0, moved);

    // Asignar nuevo orden numérico
    list.forEach((item, idx) => {
      item.orden = idx;
    });

    // Actualizar estado local inmediatamente
    const otrosServicios = servicios.filter(s => s.horario !== filtroTurno);
    setServicios([...otrosServicios, ...list]);
    setDraggedIndex(null);
    setDragOverIndex(null);

    // Persistir orden en Supabase y notificar en tiempo real
    await reorderServicios(list);
  };

  // Drag & Drop para PC / Mouse
  const handleDragStart = (e: React.DragEvent, index: number) => {
    setDraggedIndex(index);
    if (e.dataTransfer) {
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', String(index));
    }
  };

  const handleDragOver = (e: React.DragEvent, index: number) => {
    e.preventDefault();
    if (e.dataTransfer) {
      e.dataTransfer.dropEffect = 'move';
    }
    if (dragOverIndex !== index) {
      setDragOverIndex(index);
    }
  };

  const handleDrop = async (e: React.DragEvent, dropIndex: number) => {
    e.preventDefault();
    const sourceIndex = draggedIndex;
    if (sourceIndex !== null && sourceIndex !== dropIndex) {
      await handleReorder(sourceIndex, dropIndex);
    } else {
      setDraggedIndex(null);
      setDragOverIndex(null);
    }
  };

  const handleDragEnd = () => {
    setDraggedIndex(null);
    setDragOverIndex(null);
  };

  // Drag & Drop Táctil para Móviles (Android / iOS)
  const handleTouchDragStart = (index: number) => {
    setDraggedIndex(index);
    setDragOverIndex(index);
  };

  const handleTouchDragOver = (targetIndex: number) => {
    if (dragOverIndex !== targetIndex) {
      setDragOverIndex(targetIndex);
    }
  };

  const handleTouchDragEnd = async () => {
    const sourceIndex = draggedIndex;
    const targetIndex = dragOverIndex;
    if (sourceIndex !== null && targetIndex !== null && sourceIndex !== targetIndex) {
      await handleReorder(sourceIndex, targetIndex);
    }
    setDraggedIndex(null);
    setDragOverIndex(null);
  };

  const totalRecaudadoTurno = serviciosFiltrados
    .filter(s => s.estado !== 'CANCELADO')
    .reduce((acc, s) => acc + (Number(s.precio_final) || 0) + (Number(s.monto_extra) || 0), 0);

  const fechaBonita = new Date(fecha + 'T12:00:00').toLocaleDateString('es-PE', {
    weekday: 'short',
    day: 'numeric',
    month: 'short'
  });
  const isToday = fecha === getTodayKey();

  return (
    <div className="pb-28 w-full max-w-full lg:max-w-6xl xl:max-w-7xl mx-auto">
      {/* 1. Barra de Controles y Fecha Superior */}
      <div className="sticky top-13 z-20 bg-[#0A0E11]/95 backdrop-blur-md px-4 py-3 border-b border-[#252D38] shadow-md space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Navegación entre Fechas */}
          <div className="flex items-center gap-1.5">
            <button
              onClick={() => cambiarDia(-1)}
              className="w-9 h-9 rounded-xl bg-[#181D22] hover:bg-[#252D38] border border-[#2E3847] active:scale-95 flex items-center justify-center text-[#F0F4F8] transition cursor-pointer"
              title="Día anterior"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>

            <button
              onClick={() => setFecha(getTodayKey())}
              className={`px-3 py-1.5 rounded-xl border font-bold text-xs flex items-center gap-1.5 transition cursor-pointer ${
                isToday 
                  ? 'bg-[#00CED1]/15 text-[#00CED1] border-[#00CED1]/40 shadow-xs' 
                  : 'bg-[#181D22] text-[#8A9BB0] border-[#2E3847] hover:text-[#F0F4F8]'
              }`}
            >
              <Calendar className="w-4 h-4 text-[#00CED1]" />
              <span className="capitalize">{isToday ? `Hoy (${fechaBonita})` : fechaBonita}</span>
            </button>

            <button
              onClick={() => cambiarDia(1)}
              className="w-9 h-9 rounded-xl bg-[#181D22] hover:bg-[#252D38] border border-[#2E3847] active:scale-95 flex items-center justify-center text-[#F0F4F8] transition cursor-pointer"
              title="Día siguiente"
            >
              <ChevronRight className="w-5 h-5" />
            </button>

            <input
              type="date"
              value={fecha}
              onChange={(e) => setFecha(e.target.value)}
              className="w-9 h-9 py-1 px-1.5 bg-[#181D22] border border-[#2E3847] rounded-xl text-center text-xs font-bold text-[#F0F4F8] focus:outline-none cursor-pointer"
              title="Seleccionar fecha calendario"
            />
          </div>

          {/* Buscador Rápido */}
          <div className="relative flex-1 min-w-[200px] max-w-md">
            <Search className="w-4 h-4 text-[#8A9BB0] absolute left-3 top-2.5" />
            <input
              type="text"
              placeholder="Buscar cliente, teléfono, distrito o mueble..."
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              className="w-full pl-9 pr-3 py-1.5 text-xs bg-[#181D22] border border-[#2E3847] rounded-xl text-[#F0F4F8] placeholder-[#4A5A70] focus:ring-1 focus:ring-[#00CED1] focus:outline-none"
            />
          </div>

          {/* Botones de Acción (Crear y Exportar Excel) */}
          <div className="flex items-center gap-2">
            <button
              onClick={() => exportarAgendaExcel(servicios, fecha)}
              disabled={servicios.length === 0}
              className="px-3 py-2 rounded-xl bg-emerald-950/80 hover:bg-emerald-900 border border-emerald-800 disabled:opacity-40 flex items-center gap-1.5 text-emerald-400 text-xs font-black transition cursor-pointer shadow-sm"
              title="Descargar Excel oficial de la agenda"
            >
              <Download className="w-4 h-4" />
              <span className="hidden sm:inline">Exportar Excel</span>
            </button>

            <button
              onClick={() => setTablero(true)}
              className="px-3 py-2 rounded-xl bg-[#181D22] hover:bg-[#252D38] border border-[#2E3847] flex items-center gap-1.5 text-[#F0F4F8] text-xs font-black transition cursor-pointer"
              title="Modo tablero: rutas de cada operario del día"
              aria-label="Modo tablero"
            >
              <LayoutGrid className="w-4 h-4 text-[#00CED1]" />
              <span className="hidden sm:inline">Tablero</span>
            </button>

            <button
              onClick={() => setMapaAbierto(true)}
              className="px-3 py-2 rounded-xl bg-[#181D22] hover:bg-[#252D38] border border-[#2E3847] flex items-center gap-1.5 text-[#F0F4F8] text-xs font-black transition cursor-pointer"
              title="Mapa del día: dónde queda cada servicio"
              aria-label="Mapa del día"
            >
              <MapaIcono className="w-4 h-4 text-sky-400" />
              <span className="hidden sm:inline">Mapa</span>
            </button>

            <button
              onClick={() => setIdaAbierta(true)}
              className="px-3 py-2 rounded-xl bg-[#181D22] hover:bg-[#252D38] border border-[#2E3847] flex items-center gap-1.5 text-[#F0F4F8] text-xs font-black transition cursor-pointer"
              title="Mensaje de IDA: con quién va cada operario en el taxi"
              aria-label="Mensaje de ida en taxi"
            >
              <TaxiIcono className="w-4 h-4 text-amber-400" />
              <span className="hidden sm:inline">Ida</span>
            </button>

            {onAgendaRapida && (
              <button
                onClick={() => setRapida(true)}
                className="px-3 py-2 rounded-xl bg-[#00CED1]/15 hover:bg-[#00CED1]/25 border border-[#00CED1]/40 flex items-center gap-1.5 text-[#00CED1] text-xs font-black transition cursor-pointer"
                title="Agenda rápida: pega lo que rellenó el cliente"
                aria-label="Agenda rápida"
              >
                <Zap className="w-4 h-4" />
                <span className="hidden sm:inline">Rápida</span>
              </button>
            )}

            <button
              onClick={onNewService}
              className="px-3.5 py-2 rounded-xl bg-[#00CED1] hover:brightness-110 active:scale-95 text-slate-950 text-xs font-black flex items-center gap-1.5 transition cursor-pointer shadow-md shadow-[#00CED1]/20"
            >
              <Plus className="w-4 h-4 stroke-[3]" />
              <span>Agendar</span>
            </button>
          </div>
        </div>

        {/* 2. Pestañas de Turno con Barra Indicadora Turquesa (Idéntico a captura SUMAQ) */}
        <div className="flex items-center border-b border-[#252D38] -mx-4 px-4 gap-5 pt-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {TURNOS.map(t => ({ id: t, label: t, count: conteoTurno(t) })).map(t => {
            const isActive = filtroTurno === t.id;
            return (
              <button
                key={t.id}
                onClick={() => setFiltroTurno(t.id)}
                className={`shrink-0 pb-3 pt-1 text-xs font-black flex items-center gap-2 transition relative cursor-pointer whitespace-nowrap ${
                  isActive ? 'text-[#00CED1]' : 'text-[#8A9BB0] hover:text-[#F0F4F8]'
                }`}
              >
                <span>{t.label}</span>
                <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                  isActive 
                    ? 'bg-[#00CED1]/20 text-[#00CED1]' 
                    : 'bg-[#181D22] text-[#8A9BB0]'
                }`}>
                  {t.count}
                </span>

                {isActive && (
                  <span className="absolute bottom-0 left-0 right-0 h-0.5 bg-[#00CED1] shadow-sm shadow-[#00CED1]" />
                )}
              </button>
            );
          })}

          <div className="ml-auto text-xs font-extrabold text-[#00CED1] pb-2 hidden sm:block">
            Ingreso Turno: S/ {formatMontoSoles(totalRecaudadoTurno)}
          </div>
        </div>

        {/* Filtro por etiquetas (como en WhatsApp Business) + botón de distrito */}
        <div className="flex items-center gap-2 overflow-x-auto -mx-4 px-4 pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <label className={`relative shrink-0 inline-flex items-center gap-1.5 pl-3 pr-2 py-1.5 rounded-full border text-xs font-bold transition cursor-pointer ${filtroDistrito ? 'bg-[#00CED1]/15 border-[#00CED1]/60 text-[#00CED1]' : 'bg-transparent border-[#2E3847] text-[#8A9BB0] hover:text-[#F0F4F8]'}`} title="Filtrar por distrito">
            <MapPin className="w-3.5 h-3.5" />
            <select
              value={filtroDistrito}
              onChange={e => setFiltroDistrito(e.target.value)}
              aria-label="Filtrar por distrito"
              className="bg-transparent text-xs font-bold focus:outline-none cursor-pointer max-w-[150px] [&>option]:bg-[#13171C] [&>option]:text-[#F0F4F8]"
            >
              <option value="">Distrito: todos</option>
              {distritosDelDia.map(([d, n]) => (<option key={d} value={d}>{d} ({n})</option>))}
            </select>
          </label>
          {[
            { id: 'todas', nombre: 'Todas', color: '', n: servicios.filter(s => s.estado !== 'CANCELADO').length },
            ...etiquetasCatalogo.map(e => ({ id: e.id, nombre: e.nombre, color: e.color, n: servicios.filter(s => s.estado !== 'CANCELADO' && (asignaciones[s.id] || []).includes(e.id)).length })),
            ...(etiquetasCatalogo.length ? [{ id: 'sin', nombre: 'Sin etiqueta', color: '#6B7A8F', n: servicios.filter(s => s.estado !== 'CANCELADO' && !(asignaciones[s.id] || []).length).length }] : [])
          ].map(c => {
            const activo = filtroEtiqueta === c.id;
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => setFiltroEtiqueta(c.id)}
                className={`shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-xs font-bold transition cursor-pointer ${activo ? 'bg-[#252D38] border-[#00CED1]/60 text-[#F0F4F8]' : 'bg-transparent border-[#2E3847] text-[#8A9BB0] hover:text-[#F0F4F8]'}`}
              >
                {c.color && <i className="w-2.5 h-2.5 rounded-full" style={{ background: c.color }} />}
                <span className="whitespace-nowrap">{c.nombre}</span>
                <span className="text-[10px] opacity-70">{c.n}</span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setEtiquetando('gestion')}
            className="shrink-0 w-8 h-8 rounded-full border border-[#2E3847] text-[#8A9BB0] hover:text-[#00CED1] flex items-center justify-center cursor-pointer"
            title="Crear o administrar etiquetas"
            aria-label="Crear o administrar etiquetas"
          >
            <Plus className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* 3. Encabezados de Tabla en Desktop (Idéntico a captura de referencia) */}
      <div className="px-4 pt-4">
        <div className="hidden lg:flex items-center justify-between text-[10px] font-black tracking-wider uppercase text-[#8A9BB0] px-4 py-2 bg-[#0E1216] rounded-t-xl border-x border-t border-[#232B36]">
          <div className="flex items-center gap-3 flex-1">
            <span className="w-5"></span>
            <span className="min-w-[210px]">CLIENTE</span>
            <span className="min-w-[170px]">DIRECCIÓN</span>
            <span className="min-w-[180px]">TIPO</span>
          </div>
          <div className="flex items-center gap-6 justify-end">
            <span className="min-w-[85px] text-right">PRECIO</span>
            <span className="min-w-[65px] text-center">EXTRA</span>
            <span className="min-w-[170px]">OPERARIO</span>
            <span className="min-w-[90px]">VAN</span>
            <span className="w-20 text-center">ACCIONES</span>
          </div>
        </div>

        {/* 4. Lista de Filas Reordenables */}
        <div className="space-y-1.5 lg:space-y-1.5 pt-1.5 lg:pt-0">
          {cargando ? (
            <div className="py-24 text-center text-xs text-[#8A9BB0] space-y-2">
              <RefreshCw className="w-6 h-6 animate-spin mx-auto text-[#00CED1]" />
              <p>Cargando agenda de SUMAQ...</p>
            </div>
          ) : serviciosFiltrados.length === 0 ? (
            <div className="text-center py-20 bg-[#13171C] rounded-2xl border border-[#232B36] p-6 space-y-3">
              <p className="text-sm font-bold text-[#F0F4F8]">No hay citas en el {filtroTurno}{filtroDistrito ? ` en ${filtroDistrito}` : ''}</p>
              <p className="text-xs text-[#8A9BB0]">
                Puedes agendar un nuevo servicio con el botón superior.
              </p>
              <button
                onClick={onNewService}
                className="mt-2 py-2 px-4 bg-[#00CED1] hover:brightness-110 text-slate-950 font-black text-xs rounded-xl shadow-md transition"
              >
                + Agendar Cita
              </button>
            </div>
          ) : (
            serviciosFiltrados.map((svc, idx) => (
              <AgendaTableRow
                key={svc.id}
                servicio={svc}
                index={idx}
                operariosDisponibles={operarios}
                vehiculosDisponibles={vehiculos}
                onShare={onShareService}
                onEdit={onEditService}
                onCancel={handleCancelarServicio}
                onDragStart={handleDragStart}
                onDragOver={handleDragOver}
                onDrop={handleDrop}
                onDragEnd={handleDragEnd}
                isDragging={draggedIndex === idx}
                onTouchDragStart={handleTouchDragStart}
                onTouchDragOver={handleTouchDragOver}
                onTouchDragEnd={handleTouchDragEnd}
                isDragOverTarget={dragOverIndex === idx && draggedIndex !== null && draggedIndex !== idx}
                etiquetas={etiquetasDe(svc.id)}
                onEtiquetar={setEtiquetando}
                onVer={setViendo}
                alertas={alertas[svc.id]}
                taxi={taxis[svc.id]}
                serviciosDelDia={servicios}
              />
            ))
          )}
        </div>
      </div>

      {rapida && onAgendaRapida && (
        <AgendaRapidaModal onClose={() => setRapida(false)} onContinuar={(b) => { setRapida(false); onAgendaRapida(b); }} />
      )}

      {tablero && (
        <TableroOperarios
          fecha={fecha}
          servicios={servicios}
          operarios={operarios}
          onCambiarDia={cambiarDia}
          onVer={svc => setViendo(svc)}
          taxis={taxis}
          onClose={() => setTablero(false)}
        />
      )}

      {idaAbierta && <MensajeIdaModal fecha={fecha} servicios={servicios} operarios={operarios} onClose={() => setIdaAbierta(false)} />}

      {mapaAbierto && (
        <React.Suspense fallback={<div className="fixed inset-0 z-[60] bg-[#0A0E11] flex items-center justify-center text-sm text-[#8A9BB0]">Cargando mapa…</div>}>
          <MapaDia
            fecha={fecha}
            servicios={servicios}
            operarios={operarios}
            onCambiarDia={cambiarDia}
            onVer={svc => setViendo(svc)}
            onClose={() => setMapaAbierto(false)}
          />
        </React.Suspense>
      )}

      {viendo && (
        <AgendaDetalleModal
          servicio={servicios.find(x => x.id === viendo.id) || viendo}
          operariosDisponibles={operarios}
          vehiculosDisponibles={vehiculos}
          etiquetas={etiquetasDe(viendo.id)}
          onCancel={handleCancelarServicio}
          onClose={() => setViendo(null)}
          onEdit={onEditService}
          onShare={onShareService}
          onEtiquetar={svc => setEtiquetando(svc)}
          taxi={taxis[viendo.id] || 0}
          onTaxi={svc => setTaxiPara(svc)}
        />
      )}

      {aviso && (
        <div className="fixed bottom-24 left-1/2 -translate-x-1/2 z-[80] w-[calc(100%-2rem)] max-w-sm px-4 py-2.5 rounded-xl bg-[#181D22] border border-emerald-700 text-xs font-bold text-[#F0F4F8] shadow-xl text-center">
          {aviso}
        </div>
      )}

      {taxiPara && (
        <GastoTaxiModal
          servicio={servicios.find(x => x.id === taxiPara.id) || taxiPara}
          serviciosDelDia={servicios}
          operarios={operarios}
          yaRegistrado={taxis[taxiPara.id] || 0}
          onClose={() => setTaxiPara(null)}
          onGuardado={mov => {
            setTaxiPara(null);
            setMovimientos(l => [...l.filter(m => m.id !== mov.id), mov]);
          }}
        />
      )}

      {etiquetando && (
        <EtiquetasSheet servicio={etiquetando === 'gestion' ? null : etiquetando} onClose={() => setEtiquetando(null)} />
      )}
    </div>
  );
};
