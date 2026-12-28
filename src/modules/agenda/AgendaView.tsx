import React, { useState, useEffect, useMemo, useRef } from 'react';
import { 
  Calendar, ChevronLeft, ChevronRight, Search, 
  Download, Filter, Sparkles, AlertCircle, RefreshCw, Plus, 
  Sun, Sunset, Clock, Zap, MapPin, LayoutGrid, Map as MapaIcono, Car as TaxiIcono,
  X
} from 'lucide-react';
import { ServicioAgenda, Operario, Vehiculo, TurnoHorario, TurnoLibre } from '../../types';
import { 
  fetchServiciosPorFecha, 
  getServiciosCacheadosPorFecha,
  deleteServicioRecord, 
  subscribeToServiciosRealtime,
  guardarOrdenServicios,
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
import { DescuentoModal } from './DescuentoModal';
import { descuentosPorServicio } from '../../utils/descuentos';
import { fetchMovimientos, getMovimientosCacheados, suscribirCaja, type MovimientoCaja } from '../../integrations/supabase-main/caja';
import type { BorradorAgenda } from '../../utils/agendaRapida';
import { useEtiquetas } from '../../integrations/supabase-main/etiquetas';
import { leerEtiquetaParada, compararEnElDia, quienesVanA, quienesVuelvenDesde, SOLO } from '../../utils/paradas';
import { getTodayKey, formatMontoSoles, TURNOS } from '../../utils/businessRules';

interface AgendaViewProps {
  onNewService: () => void;
  /** Agenda rápida: abre el formulario con los datos que llenó el cliente */
  onAgendaRapida?: (b: BorradorAgenda) => void;
  /** Turno vacío del tablero: abre el formulario con día, turno y operario puestos */
  onAgendarTurno?: (t: TurnoLibre) => void;
  onShareService: (svc: ServicioAgenda) => void;
  onEditService: (svc: ServicioAgenda) => void;
}

export const AgendaView: React.FC<AgendaViewProps> = ({
  onNewService,
  onAgendaRapida,
  onAgendarTurno,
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
  const [descuentoPara, setDescuentoPara] = useState<ServicioAgenda | null>(null);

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
  useAtras(!!descuentoPara, () => setDescuentoPara(null));

  const [etiquetando, setEtiquetando] = useState<ServicioAgenda | 'gestion' | null>(null);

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
  // Descuentos al operario (Caja, casilla Descuento con N° de servicio): salen como nota en su servicio
  const descuentos = useMemo(() => descuentosPorServicio(servicios, operarios, movimientos), [servicios, operarios, movimientos]);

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

  // Filtro por grupo de taxi (🚕 IDA TAXI 1, 🏠 VUELTA SOLO…): muestra a todo el grupo junto,
  // de todos los turnos (la ida es el 1er servicio y la vuelta el último de cada operario)
  const etiquetaParada = (() => {
    const e = etiquetasCatalogo.find(x => x.id === filtroEtiqueta);
    const p = e ? leerEtiquetaParada(e.nombre) : null;
    return e && p ? { ...p, etiqueta: e } : null;
  })();

  // Filtrado por turno actual y búsqueda
  const serviciosDelTurno = etiquetaParada
    ? servicios.filter(s => s.estado !== 'CANCELADO' && (asignaciones[s.id] || []).includes(etiquetaParada.etiqueta.id)).sort(compararEnElDia)
    : servicios
        .filter(s => s.horario === filtroTurno)
        .sort((a, b) => (Number(a.orden) || 0) - (Number(b.orden) || 0));

  // Quiénes van en ese grupo (para el aviso de arriba de la lista)
  const genteDelGrupo = etiquetaParada
    ? [...new Set(serviciosDelTurno.flatMap(s => (etiquetaParada.tipo === 'IDA' ? quienesVanA(s, servicios) : quienesVuelvenDesde(s, servicios))))]
        .map(id => operarios.find(o => o.id === id))
        .filter((o): o is Operario => Boolean(o))
    : [];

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

  // ---------------------------------------------------------------------
  // Arrastrar para acomodar: se agarra la tarjeta por el asa (los 6 puntos, a la izquierda),
  // la tarjeta sigue al dedo, las demás se corren para hacerle espacio y al soltar se guarda
  // el nuevo orden del turno (solo el campo `orden`, nada más del servicio).
  // Solo dentro del mismo turno: pasar a otro turno cambiaría su horario.
  // ---------------------------------------------------------------------
  const listaRef = useRef<HTMLDivElement>(null);
  const filtradosRef = useRef<ServicioAgenda[]>([]);
  filtradosRef.current = serviciosFiltrados;
  const delTurnoRef = useRef<ServicioAgenda[]>([]);
  delTurnoRef.current = serviciosDelTurno;
  const [arrastre, setArrastre] = useState<{ id: string; desde: number; hacia: number; dy: number; alto: number } | null>(null);
  const arrastreRef = useRef<{
    id: string; desde: number; hacia: number; alto: number;
    centro0: number;      // centro de la tarjeta al levantarla (coordenadas de la página)
    dedo0: number;        // posición del dedo al levantarla (coordenadas de la página)
    centros: number[];    // centro de las demás tarjetas al levantarla (coordenadas de la página)
    y: number;            // dedo en pantalla
    arriba: number;       // borde de arriba visible (debajo de la barra fija)
  } | null>(null);
  const autoScroll = useRef(0);
  const ultimoSoltar = useRef(0);

  const moverArrastre = (y: number) => {
    const a = arrastreRef.current;
    if (!a) return;
    a.y = y;
    const centro = a.centro0 + (y + window.scrollY) - a.dedo0;
    const hacia = a.centros.filter(c => c < centro).length;
    a.hacia = hacia;
    setArrastre({ id: a.id, desde: a.desde, hacia, dy: centro - a.centro0, alto: a.alto });
    // Cerca del borde de arriba o de abajo la pantalla se desplaza sola (más rápido cuanto más cerca)
    const abajo = window.innerHeight - 90; // barra de abajo
    autoScroll.current = y < a.arriba + 70
      ? -Math.min(18, 4 + (a.arriba + 70 - y) / 4)
      : y > abajo - 70 ? Math.min(18, 4 + (y - (abajo - 70)) / 4) : 0;
  };

  const iniciarArrastre = (id: string, e: React.PointerEvent) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const tarjetas = [...(listaRef.current?.querySelectorAll<HTMLElement>('[data-agenda-id]') || [])];
    const desde = tarjetas.findIndex(t => t.dataset.agendaId === id);
    if (desde < 0 || tarjetas.length < 2) return;
    e.preventDefault();
    e.stopPropagation();
    const sy = window.scrollY;
    const cajas = tarjetas.map(t => t.getBoundingClientRect());
    const propia = cajas[desde];
    const vecina = cajas[desde + 1] || cajas[desde - 1];
    const hueco = desde + 1 < cajas.length ? vecina.top - propia.bottom : propia.top - vecina.bottom;
    const alto = propia.height + Math.max(0, hueco);
    // Una tarjeta se corre cuando el centro de la levantada pasa por su centro
    const centros = cajas
      .map((r, i) => ({ c: r.top + r.height / 2 + sy, i }))
      .filter(x => x.i !== desde)
      .map(x => x.c);
    const barra = listaRef.current?.closest('.pb-28')?.querySelector<HTMLElement>('.sticky');
    arrastreRef.current = {
      id, desde, hacia: desde, alto,
      centro0: propia.top + propia.height / 2 + sy,
      dedo0: e.clientY + sy,
      centros,
      y: e.clientY,
      arriba: Math.max(0, barra?.getBoundingClientRect().bottom || 0)
    };
    setArrastre({ id, desde, hacia: desde, dy: 0, alto });
    document.body.style.userSelect = 'none';
    try { navigator.vibrate?.(25); } catch (_) {}
  };

  // Mover el servicio dentro del turno completo (aunque haya filtro de distrito, etiqueta o búsqueda)
  const reordenar = async (id: string, hacia: number) => {
    const filtrados = filtradosRef.current;
    const movido = filtrados.find(s => s.id === id);
    const sinEl = filtrados.filter(s => s.id !== id);
    if (!movido || !sinEl.length) return;
    const turno = delTurnoRef.current.filter(s => s.id !== id);
    const pos = hacia < sinEl.length
      ? turno.findIndex(s => s.id === sinEl[hacia].id)
      : turno.findIndex(s => s.id === sinEl[sinEl.length - 1].id) + 1;
    if (pos < 0) return;
    turno.splice(pos, 0, movido);
    const nuevoOrden = new Map(turno.map((s, i) => [s.id, i]));
    const cambios = turno
      .map((s, i) => ({ id: s.id, orden: i, antes: Number(s.orden) || 0 }))
      .filter(c => c.orden !== c.antes)
      .map(({ id, orden }) => ({ id, orden }));
    if (!cambios.length) return;
    // En pantalla al instante; Supabase se guarda en segundo plano
    setServicios(prev => prev.map(s => nuevoOrden.has(s.id) ? { ...s, orden: nuevoOrden.get(s.id) } : s));
    const fallidos = await guardarOrdenServicios(cambios);
    if (fallidos) window.dispatchEvent(new CustomEvent(EVENTO_AVISO, { detail: 'No se pudo guardar el nuevo orden. Revisa tu conexión.' }));
  };

  useEffect(() => {
    const alMover = (e: PointerEvent) => {
      if (!arrastreRef.current) return;
      e.preventDefault();
      moverArrastre(e.clientY);
    };
    // Mientras se arrastra, el dedo no desplaza la pantalla
    const alTocarMover = (e: TouchEvent) => {
      if (arrastreRef.current && e.cancelable) e.preventDefault();
    };
    const alSoltar = () => {
      const a = arrastreRef.current;
      if (!a) return;
      arrastreRef.current = null;
      autoScroll.current = 0;
      ultimoSoltar.current = Date.now();
      document.body.style.userSelect = '';
      setArrastre(null);
      if (a.hacia !== a.desde) reordenar(a.id, a.hacia);
    };
    document.addEventListener('pointermove', alMover, { passive: false });
    document.addEventListener('touchmove', alTocarMover, { passive: false });
    document.addEventListener('pointerup', alSoltar);
    document.addEventListener('pointercancel', alSoltar);
    const intervalo = window.setInterval(() => {
      const a = arrastreRef.current;
      if (!a || !autoScroll.current) return;
      const antes = window.scrollY;
      window.scrollBy(0, autoScroll.current);
      if (window.scrollY !== antes) moverArrastre(a.y);
    }, 16);
    return () => {
      document.removeEventListener('pointermove', alMover);
      document.removeEventListener('touchmove', alTocarMover);
      document.removeEventListener('pointerup', alSoltar);
      document.removeEventListener('pointercancel', alSoltar);
      window.clearInterval(intervalo);
      document.body.style.userSelect = '';
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Al cambiar de día, turno o filtro se suelta lo que se estuviera arrastrando
  useEffect(() => {
    if (!arrastreRef.current) return;
    arrastreRef.current = null;
    autoScroll.current = 0;
    document.body.style.userSelect = '';
    setArrastre(null);
  }, [fecha, filtroTurno, filtroDistrito, filtroEtiqueta, busqueda]);

  // Cuánto se corre cada tarjeta mientras se arrastra otra
  const desplazamiento = (idx: number): number => {
    if (!arrastre) return 0;
    const { desde, hacia, dy, alto } = arrastre;
    if (idx === desde) return dy;
    if (desde < hacia && idx > desde && idx <= hacia) return -alto;
    if (desde > hacia && idx >= hacia && idx < desde) return alto;
    return 0;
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
              title="Taxis del día: ida y vuelta de cada operario"
              aria-label="Taxis del día"
            >
              <TaxiIcono className="w-4 h-4 text-amber-400" />
              <span className="hidden sm:inline">Taxis</span>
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
            const isActive = filtroTurno === t.id && !etiquetaParada;
            return (
              <button
                key={t.id}
                onClick={() => { setFiltroTurno(t.id); if (etiquetaParada) setFiltroEtiqueta('todas'); }}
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
            // Grupos de taxi primero (ida y luego vuelta), con nombre corto
            ...[...etiquetasCatalogo]
              .map(e => ({ e, p: leerEtiquetaParada(e.nombre) }))
              .sort((a, b) => (a.p ? (a.p.tipo === 'IDA' ? 0 : 1) : 2) - (b.p ? (b.p.tipo === 'IDA' ? 0 : 1) : 2) || a.e.nombre.localeCompare(b.e.nombre, 'es', { numeric: true }))
              .map(({ e, p }) => ({
                id: e.id,
                nombre: p ? `${p.grupo === SOLO ? '🚶🏻' : '🚖'} ${p.tipo === 'IDA' ? 'Ida' : 'Vuelta'} · ${p.grupo === SOLO ? 'solos' : p.grupo.replace('TAXI', 'Grupo')}` : e.nombre,
                color: e.color,
                n: servicios.filter(s => s.estado !== 'CANCELADO' && (asignaciones[s.id] || []).includes(e.id)).length
              }))
              .filter(c => c.n > 0 || !leerEtiquetaParada(etiquetasCatalogo.find(e => e.id === c.id)?.nombre || '')),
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

        {etiquetaParada && (
          <div className="mt-2 mb-1 p-3 rounded-xl border flex items-start gap-2" style={{ borderColor: etiquetaParada.etiqueta.color + '80', background: etiquetaParada.etiqueta.color + '14' }}>
            <div className="flex-1 min-w-0">
              <p className="text-xs font-black text-[#F0F4F8]">
                {etiquetaParada.grupo === SOLO ? '🚶🏻' : '🚖'} {etiquetaParada.tipo === 'IDA' ? 'Ida' : 'Vuelta'} · {etiquetaParada.grupo === SOLO ? 'solos (cada uno en su taxi)' : `${etiquetaParada.grupo.replace('TAXI', 'Grupo')} (${genteDelGrupo.length}P)`}
              </p>
              <p className="text-[11px] text-[#8A9BB0]">
                {etiquetaParada.tipo === 'IDA' ? 'Primer servicio' : 'Último servicio'} de cada uno, todo el día{genteDelGrupo.length ? ` · ${genteDelGrupo.map(o => o.nombres || o.nombre_completo).join(', ')}` : ''}
              </p>
            </div>
            <button type="button" onClick={() => setFiltroEtiqueta('todas')} className="shrink-0 p-1 text-[#8A9BB0] hover:text-[#F0F4F8] cursor-pointer" aria-label="Quitar filtro de taxi"><X className="w-4 h-4" /></button>
          </div>
        )}

        {/* 4. Lista de Filas Reordenables */}
        <div ref={listaRef} className="space-y-1.5 lg:space-y-1.5 pt-1.5 lg:pt-0">
          {cargando ? (
            <div className="py-24 text-center text-xs text-[#8A9BB0] space-y-2">
              <RefreshCw className="w-6 h-6 animate-spin mx-auto text-[#00CED1]" />
              <p>Cargando agenda de SUMAQ...</p>
            </div>
          ) : serviciosFiltrados.length === 0 ? (
            <div className="text-center py-20 bg-[#13171C] rounded-2xl border border-[#232B36] p-6 space-y-3">
              <p className="text-sm font-bold text-[#F0F4F8]">{etiquetaParada ? 'No hay servicios en este grupo' : `No hay citas en el ${filtroTurno}`}{filtroDistrito ? ` en ${filtroDistrito}` : ''}</p>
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
                onAgarrar={etiquetaParada ? () => {} : iniciarArrastre}
                levantada={arrastre?.id === svc.id}
                hayArrastre={!!arrastre}
                desplazamiento={desplazamiento(idx)}
                recienSoltado={() => !!arrastreRef.current || Date.now() - ultimoSoltar.current < 400}
                etiquetas={etiquetasDe(svc.id)}
                onEtiquetar={setEtiquetando}
                onVer={setViendo}
                alertas={alertas[svc.id]}
                taxi={taxis[svc.id]}
                descuentos={descuentos[svc.id]}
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
          onAgendar={onAgendarTurno && ((operarioId, horario) => onAgendarTurno({ fecha, horario, operarioId }))}
          taxis={taxis}
          onClose={() => setTablero(false)}
        />
      )}

      {idaAbierta && <MensajeIdaModal fecha={fecha} servicios={servicios} operarios={operarios} onClose={() => setIdaAbierta(false)} onEtiquetar={svc => setEtiquetando(svc)} />}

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
          descuentos={descuentos[viendo.id]}
          onDescuento={svc => setDescuentoPara(svc)}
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

      {descuentoPara && (
        <DescuentoModal
          servicio={servicios.find(x => x.id === descuentoPara.id) || descuentoPara}
          serviciosDelDia={servicios}
          operarios={operarios}
          fecha={fecha}
          yaAplicados={descuentos[descuentoPara.id]}
          onClose={() => setDescuentoPara(null)}
          onGuardado={mov => {
            setDescuentoPara(null);
            setMovimientos(l => [...l.filter(m => m.id !== mov.id), mov]);
          }}
        />
      )}

      {etiquetando && (
        <EtiquetasSheet servicio={etiquetando === 'gestion' ? null : etiquetando} serviciosDelDia={servicios} operarios={operarios} onClose={() => setEtiquetando(null)} />
      )}
    </div>
  );
};
