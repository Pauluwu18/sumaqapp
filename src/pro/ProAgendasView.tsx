import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ordenTurno } from '../utils/businessRules';
import * as XLSX from 'xlsx';
import {
  CalendarDays, Users, CheckCircle2, Clock, Search, Plus, Download, Eye, Pencil, CalendarClock,
  MoreHorizontal, Copy, MessageCircle, Trash2, X, ChevronLeft, ChevronRight, MapPin, RefreshCw, Tag, Zap
} from 'lucide-react';
import { ServicioAgenda, EstadoServicio, Cliente } from '../types';
import {
  fetchServiciosEnRango, fetchClientes, getClientesCacheados,
  deleteServicioRecord, subscribeToServiciosRealtime
} from '../integrations/supabase-main/services';
import { exportarAgendaExcel } from '../modules/agenda/ExcelExport';
import { EtiquetasSheet } from '../modules/agenda/EtiquetasSheet';
import { AgendaRapidaModal } from '../modules/agenda/AgendaRapidaModal';
import type { BorradorAgenda } from '../utils/agendaRapida';
import { useEtiquetas } from '../integrations/supabase-main/etiquetas';
import { aplicarEstado, EVENTO_AVISO } from '../utils/estadoAgenda';
import { getOperariosCacheados } from '../integrations/supabase-operators/operators';
import { fetchMovimientos, getMovimientosCacheados, suscribirCaja, type MovimientoCaja } from '../integrations/supabase-main/caja';
import { descuentosPorServicio, soles as solesCorto } from '../utils/descuentos';
import { DescuentoModal } from '../modules/agenda/DescuentoModal';
import {
  ESTADOS, EstadoBadge, StatCard, Variacion, variacion, montoServicio, soles,
  fechaLocal, sumarDias, fechaCorta
} from './proUi';

interface ProAgendasViewProps {
  rol: string;
  refreshKey: number;
  onNewService: () => void;
  onAgendaRapida: (b: BorradorAgenda) => void;
  onEditService: (s: ServicioAgenda) => void;
  onShareService: (s: ServicioAgenda) => void;
  onNotify: (msg: string) => void;
}

type FiltroFecha = 'hoy' | 'manana' | 'semana' | 'mes' | 'rango';
const POR_PAGINA = 10;

const rangoDeFiltro = (f: FiltroFecha, desde: string, hasta: string): [string, string] => {
  const hoy = fechaLocal();
  if (f === 'hoy') return [hoy, hoy];
  if (f === 'manana') return [sumarDias(hoy, 1), sumarDias(hoy, 1)];
  if (f === 'semana') return [hoy, sumarDias(hoy, 6)];
  if (f === 'mes') {
    const d = new Date();
    return [fechaLocal(new Date(d.getFullYear(), d.getMonth(), 1)), fechaLocal(new Date(d.getFullYear(), d.getMonth() + 1, 0))];
  }
  return desde <= hasta ? [desde, hasta] : [hasta, desde];
};

const nombresServicio = (s: ServicioAgenda): string[] => {
  const desdeItems = (s.items || []).map(i => i.subcategoria_nombre).filter(Boolean);
  return desdeItems.length ? desdeItems : [s.servicio_detalle].filter(Boolean);
};

const telefonoWa = (tel: string) => {
  const limpio = (tel || '').replace(/\D/g, '');
  return limpio.length === 9 ? `51${limpio}` : limpio;
};

const iniciales = (nombre: string) => (nombre || '?').trim().charAt(0).toUpperCase();
const TONOS_AVATAR = ['#1E88E5', '#0B3D91', '#4FC3F7', '#1565C0', '#0288D1'];

export const ProAgendasView: React.FC<ProAgendasViewProps> = ({ rol, refreshKey, onNewService, onAgendaRapida, onEditService, onShareService, onNotify }) => {
  const hoy = fechaLocal();
  const puedeVerTelefono = rol === 'Administrador';

  const [filtroFecha, setFiltroFecha] = useState<FiltroFecha>('hoy');
  const [desde, setDesde] = useState(hoy);
  const [hasta, setHasta] = useState(hoy);
  const [busqueda, setBusqueda] = useState('');
  const [filtroServicio, setFiltroServicio] = useState('');
  const [filtroEstado, setFiltroEstado] = useState<'' | EstadoServicio>('');
  const [pagina, setPagina] = useState(1);
  const { catalogo: etiquetasCat, asignaciones, etiquetasDe } = useEtiquetas();
  const [filtroEtiqueta, setFiltroEtiqueta] = useState('');
  const [rapida, setRapida] = useState(false);
  const [etiquetando, setEtiquetando] = useState<ServicioAgenda | 'gestion' | null>(null);

  const [servicios, setServicios] = useState<ServicioAgenda[]>([]);
  const [semana, setSemana] = useState<ServicioAgenda[]>([]); // hoy y los 7 días previos (para estadísticas)
  const [clientes, setClientes] = useState<Cliente[]>(() => getClientesCacheados());
  const [cargando, setCargando] = useState(true);

  const [detalle, setDetalle] = useState<ServicioAgenda | null>(null);
  const [menuAbierto, setMenuAbierto] = useState<string | null>(null);
  // Descuentos al operario del día del servicio abierto (nota con su razón)
  const [movsDetalle, setMovsDetalle] = useState<MovimientoCaja[]>([]);
  const [descontando, setDescontando] = useState<ServicioAgenda | null>(null);
  const fechaDetalle = detalle?.fecha || '';
  useEffect(() => {
    if (!fechaDetalle) return;
    let vivo = true;
    setMovsDetalle(getMovimientosCacheados(fechaDetalle));
    const cargarMovs = () => fetchMovimientos(fechaDetalle).then(l => vivo && setMovsDetalle(l)).catch(() => {});
    cargarMovs();
    const quitar = suscribirCaja(cargarMovs);
    return () => { vivo = false; quitar(); };
  }, [fechaDetalle]);
  const serviciosDiaDetalle = useMemo(() => servicios.filter(x => x.fecha === fechaDetalle), [servicios, fechaDetalle]);
  const descuentosDetalle = useMemo(
    () => (detalle ? descuentosPorServicio(serviciosDiaDetalle, getOperariosCacheados(), movsDetalle)[detalle.id] || [] : []),
    [detalle, serviciosDiaDetalle, movsDetalle]
  );

  const [rDesde, rHasta] = rangoDeFiltro(filtroFecha, desde, hasta);
  const cargaId = useRef(0);

  const cargar = async (silencioso = false) => {
    const id = ++cargaId.current;
    if (!silencioso) setCargando(true);
    const [lista, sem] = await Promise.all([fetchServiciosEnRango(rDesde, rHasta), fetchServiciosEnRango(sumarDias(hoy, -7), hoy)]);
    if (id !== cargaId.current) return; // llegó una consulta más nueva
    setServicios(lista);
    setSemana(sem);
    setCargando(false);
  };

  useEffect(() => {
    cargar();
    setPagina(1);
    const desuscribir = subscribeToServiciosRealtime(() => cargar(true));
    return desuscribir;
  }, [rDesde, rHasta, refreshKey]);

  useEffect(() => {
    fetchClientes().then(setClientes);
  }, [refreshKey]);

  useEffect(() => {
    if (!menuAbierto) return;
    const cerrar = () => setMenuAbierto(null);
    window.addEventListener('click', cerrar);
    return () => window.removeEventListener('click', cerrar);
  }, [menuAbierto]);

  // ---------------- Estadísticas reales ----------------
  const stats = useMemo(() => {
    const deDia = (f: string) => semana.filter(s => s.fecha === f);
    const hoyL = deDia(hoy);
    const prev = deDia(sumarDias(hoy, -7)); // mismo día de la semana pasada
    const activas = (l: ServicioAgenda[]) => l.filter(s => s.estado !== 'CANCELADO').length;
    const por = (l: ServicioAgenda[], e: EstadoServicio) => l.filter(s => s.estado === e).length;

    const mes = hoy.slice(0, 7);
    const conFecha = clientes.filter(c => c.created_at);
    const nuevosMes = conFecha.filter(c => (c.created_at || '').slice(0, 7) === mes).length;

    return {
      hoy: activas(hoyL),
      hoyPrev: activas(prev),
      atendidas: por(hoyL, 'COMPLETADO'),
      atendidasPrev: por(prev, 'COMPLETADO'),
      pendientes: por(hoyL, 'PENDIENTE'),
      pendientesPrev: por(prev, 'PENDIENTE'),
      clientes: clientes.length,
      nuevosMes: conFecha.length ? nuevosMes : null
    };
  }, [semana, clientes, hoy]);

  // ---------------- Filtros ----------------
  const opcionesServicio = useMemo(
    () => [...new Set(servicios.flatMap(nombresServicio))].sort((a, b) => a.localeCompare(b)),
    [servicios]
  );

  const filtrados = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    return servicios
      .filter(s => !filtroEstado || s.estado === filtroEstado)
      .filter(s => !filtroServicio || nombresServicio(s).includes(filtroServicio))
      .filter(s => !filtroEtiqueta || (filtroEtiqueta === 'sin' ? !(asignaciones[s.id] || []).length : (asignaciones[s.id] || []).includes(filtroEtiqueta)))
      .filter(s => {
        if (!q) return true;
        return [s.cliente_nombre, s.telefono, s.telefono_secundario, s.distrito, s.direccion, s.servicio_detalle, ...nombresServicio(s)]
          .filter(Boolean)
          .some(v => String(v).toLowerCase().includes(q));
      })
      .sort((a, b) => (a.fecha + ordenTurno(a.horario) + String(a.orden ?? 0).padStart(4, '0')).localeCompare(
        b.fecha + ordenTurno(b.horario) + String(b.orden ?? 0).padStart(4, '0')
      ));
  }, [servicios, busqueda, filtroEstado, filtroServicio, filtroEtiqueta, asignaciones]);

  useEffect(() => setPagina(1), [busqueda, filtroEstado, filtroServicio, filtroEtiqueta]);

  const totalPaginas = Math.max(1, Math.ceil(filtrados.length / POR_PAGINA));
  const paginaActual = Math.min(pagina, totalPaginas);
  const visibles = filtrados.slice((paginaActual - 1) * POR_PAGINA, paginaActual * POR_PAGINA);

  // Avisos de Caja y puntos al terminar un servicio
  useEffect(() => {
    const mostrar = (e: Event) => onNotify(String((e as CustomEvent).detail || ''));
    window.addEventListener(EVENTO_AVISO, mostrar);
    return () => window.removeEventListener(EVENTO_AVISO, mostrar);
  }, [onNotify]);

  // ---------------- Acciones ----------------
  const cambiarEstado = async (s: ServicioAgenda, estado: EstadoServicio) => {
    setMenuAbierto(null);
    setServicios(prev => prev.map(x => (x.id === s.id ? { ...x, estado } : x)));
    // Igual que en la agenda: al terminar entra el ingreso a Caja y cuentan los puntos
    await aplicarEstado(s, estado, getOperariosCacheados(), servicios.filter(x => x.fecha === s.fecha));
    if (estado !== 'COMPLETADO' && s.estado !== 'COMPLETADO') onNotify(`Estado actualizado: ${ESTADOS[estado].label}`);
    cargar(true);
  };

  const eliminar = async (s: ServicioAgenda) => {
    setMenuAbierto(null);
    if (!confirm(`¿Eliminar definitivamente la agenda de ${s.cliente_nombre}? Esta acción no se puede deshacer.`)) return;
    await deleteServicioRecord(s.id);
    setDetalle(null);
    onNotify('🗑️ Agenda eliminada');
    cargar(true);
  };

  const copiarTelefono = async (tel: string) => {
    try {
      await navigator.clipboard.writeText(tel);
      onNotify('📋 Teléfono copiado');
    } catch {
      onNotify('No se pudo copiar');
    }
  };

  const exportar = () => {
    if (!filtrados.length) return onNotify('No hay agendas para exportar');
    if (rDesde === rHasta && !busqueda && !filtroEstado && !filtroServicio) {
      exportarAgendaExcel(servicios, rDesde); // formato oficial del día
      return;
    }
    const filas = filtrados.map(s => ({
      Fecha: s.fecha,
      Turno: s.horario,
      Hora: s.hora_estimada || '',
      Cliente: s.cliente_nombre,
      Teléfono: puedeVerTelefono ? s.telefono : '',
      Distrito: s.distrito,
      Dirección: s.direccion,
      Servicio: s.servicio_detalle,
      'Monto (S/)': Number(s.precio_final) || 0,
      'Extra (S/)': Number(s.monto_extra) || 0,
      'Método de pago': s.metodo_pago,
      Estado: ESTADOS[s.estado]?.label || s.estado,
      Operario: (s.operarios || []).map(o => o.nombres || o.nombre_completo).join(', '),
      Movilidad: s.van_nombre || ''
    }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(filas), 'Agendas');
    XLSX.writeFile(wb, `SUMAQ_Agendas_${rDesde}_a_${rHasta}.xlsx`);
  };

  const etiquetaFecha: Record<FiltroFecha, string> = {
    hoy: `Hoy, ${fechaCorta(hoy)}`,
    manana: 'Mañana',
    semana: 'Próximos 7 días',
    mes: 'Este mes',
    rango: 'Rango personalizado'
  };

  return (
    <div className="space-y-5">
      {/* Banner */}
      <div className="relative overflow-hidden rounded-3xl p-6 lg:p-7 pro-fade-in" style={{ background: 'linear-gradient(120deg, var(--pro-navy) 0%, var(--pro-primary-strong) 45%, var(--pro-primary) 100%)' }}>
        <div className="absolute -right-10 -top-16 w-72 h-72 rounded-full opacity-20" style={{ background: 'radial-gradient(circle, var(--pro-accent), transparent 70%)' }} />
        <div className="relative flex items-center gap-6">
          <div className="hidden xl:flex w-24 h-24 rounded-full bg-white items-center justify-center shrink-0 shadow-xl p-2">
            <img src="./logo-sumaq.png" alt="SUMAQ" className="w-full object-contain" />
          </div>
          <div className="space-y-1.5 text-white">
            <h2 className="text-2xl lg:text-3xl font-black leading-tight">
              Tus agendas <span className="text-[#BFE8FF]">SUMAQ</span> al alcance de un clic
            </h2>
            <p className="text-sm text-white/80">Organiza, despacha y da seguimiento a cada servicio de limpieza en tiempo real.</p>
          </div>
        </div>
      </div>

      {/* Estadísticas */}
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
        <StatCard icon={CalendarDays} valor={stats.hoy} label="Agendas de hoy" pie={<Variacion valor={variacion(stats.hoy, stats.hoyPrev)} sufijo="vs. mismo día sem. pasada" />} />
        <StatCard
          icon={Users}
          tono="var(--pro-accent)"
          valor={stats.clientes.toLocaleString('es-PE')}
          label="Clientes registrados"
          pie={
            stats.nuevosMes === null ? (
              <span className="text-[11px] text-[var(--pro-faint)]">Sin fecha de registro para comparar</span>
            ) : (
              <span className="text-[11px] font-bold text-[var(--pro-good)]">+{stats.nuevosMes} nuevos este mes</span>
            )
          }
        />
        <StatCard icon={CheckCircle2} tono="var(--pro-good)" valor={stats.atendidas} label="Atendidas hoy" pie={<Variacion valor={variacion(stats.atendidas, stats.atendidasPrev)} sufijo="vs. mismo día sem. pasada" />} />
        <StatCard icon={Clock} tono="var(--pro-warn)" valor={stats.pendientes} label="Pendientes hoy" pie={<Variacion valor={variacion(stats.pendientes, stats.pendientesPrev)} sufijo="vs. mismo día sem. pasada" invertir />} />
      </div>

      {/* Buscador y filtros */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--pro-faint)]" />
          <input
            type="search"
            value={busqueda}
            onChange={e => setBusqueda(e.target.value)}
            placeholder="Buscar cliente…" title="Busca por cliente, teléfono, distrito o servicio"
            className="pro-input w-full pl-10 pr-3 py-2.5 text-sm"
          />
        </div>
        <select value={filtroFecha} onChange={e => setFiltroFecha(e.target.value as FiltroFecha)} className="pro-input px-3 py-2.5 text-sm font-semibold cursor-pointer" aria-label="Filtrar por fecha">
          {(Object.keys(etiquetaFecha) as FiltroFecha[]).map(k => (
            <option key={k} value={k}>{etiquetaFecha[k]}</option>
          ))}
        </select>
        {filtroFecha === 'rango' && (
          <div className="flex items-center gap-2">
            <input type="date" value={desde} onChange={e => setDesde(e.target.value)} className="pro-input px-3 py-2 text-sm" aria-label="Desde" />
            <span className="text-[var(--pro-faint)] text-xs">a</span>
            <input type="date" value={hasta} onChange={e => setHasta(e.target.value)} className="pro-input px-3 py-2 text-sm" aria-label="Hasta" />
          </div>
        )}
        <select value={filtroServicio} onChange={e => setFiltroServicio(e.target.value)} className="pro-input px-3 py-2.5 text-sm font-semibold cursor-pointer max-w-[190px]" aria-label="Filtrar por servicio">
          <option value="">Todos los servicios</option>
          {opcionesServicio.map(o => (
            <option key={o} value={o}>{o}</option>
          ))}
        </select>
        <select value={filtroEstado} onChange={e => setFiltroEstado(e.target.value as '' | EstadoServicio)} className="pro-input px-3 py-2.5 text-sm font-semibold cursor-pointer" aria-label="Filtrar por estado">
          <option value="">Todos los estados</option>
          {(Object.keys(ESTADOS) as EstadoServicio[]).map(e => (
            <option key={e} value={e}>{ESTADOS[e].label}</option>
          ))}
        </select>
        <select value={filtroEtiqueta} onChange={e => setFiltroEtiqueta(e.target.value)} className="pro-input px-3 py-2.5 text-sm font-semibold cursor-pointer max-w-[170px]" aria-label="Filtrar por etiqueta">
          <option value="">Todas las etiquetas</option>
          {etiquetasCat.map(e => (<option key={e.id} value={e.id}>{e.nombre}</option>))}
          {etiquetasCat.length > 0 && <option value="sin">Sin etiqueta</option>}
        </select>
        <button type="button" onClick={() => setEtiquetando('gestion')} className="pro-btn-ghost flex items-center gap-2 px-3 py-2.5 text-sm font-bold cursor-pointer" title="Crear o administrar etiquetas">
          <Tag className="w-4 h-4 text-[var(--pro-accent)]" /> Etiquetas
        </button>
        <button type="button" onClick={exportar} className="pro-btn-ghost flex items-center gap-2 px-4 py-2.5 text-sm font-bold cursor-pointer">
          <Download className="w-4 h-4 text-[var(--pro-good)]" /> Exportar Excel
        </button>
        <button type="button" onClick={() => setRapida(true)} className="pro-btn-ghost flex items-center gap-2 px-4 py-2.5 text-sm font-bold cursor-pointer" title="Pega lo que rellenó el cliente">
          <Zap className="w-4 h-4 text-[var(--pro-accent)]" /> Agenda rápida
        </button>
        <button type="button" onClick={onNewService} className="pro-btn-primary flex items-center gap-2 px-5 py-2.5 text-sm cursor-pointer">
          <Plus className="w-4 h-4 stroke-[3]" /> Nueva Agenda
        </button>
      </div>

      {/* Tabla */}
      <div className="pro-panel overflow-hidden pro-fade-in">
        <div className="overflow-x-auto">
          <table className="pro-table w-full text-sm">
            <thead>
              <tr className="text-left text-xs font-bold">
                <th className="px-5 py-3.5">Cliente</th>
                <th className="px-4 py-3.5">Teléfono (WhatsApp)</th>
                <th className="px-4 py-3.5">Servicio</th>
                <th className="px-4 py-3.5">Fecha y hora</th>
                <th className="px-4 py-3.5 text-right">Monto</th>
                <th className="px-4 py-3.5">Estado</th>
                <th className="px-5 py-3.5 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody>
              {cargando && !servicios.length ? (
                <tr>
                  <td colSpan={7} className="py-16 text-center text-[var(--pro-muted)] text-xs">
                    <RefreshCw className="w-5 h-5 animate-spin mx-auto mb-2 text-[var(--pro-primary)]" />
                    Cargando agendas…
                  </td>
                </tr>
              ) : visibles.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-16 text-center">
                    <p className="text-sm font-bold text-[var(--pro-text)]">No hay agendas con estos filtros</p>
                    <p className="text-xs text-[var(--pro-muted)] mt-1">Cambia la fecha o los filtros, o crea una nueva agenda.</p>
                  </td>
                </tr>
              ) : (
                visibles.map((s, i) => (
                  <tr key={s.id} className="align-middle">
                    <td className="px-5 py-3">
                      <div className="flex items-center gap-3 min-w-[180px]">
                        <div className="w-9 h-9 rounded-full flex items-center justify-center text-white font-black text-sm shrink-0" style={{ backgroundColor: TONOS_AVATAR[i % TONOS_AVATAR.length] }}>
                          {iniciales(s.cliente_nombre)}
                        </div>
                        <div className="min-w-0">
                          <p className="font-bold text-[var(--pro-text)] truncate">{s.cliente_nombre}</p>
                          <p className="text-[11px] text-[var(--pro-muted)] truncate flex items-center gap-1"><MapPin className="w-3 h-3" />{s.distrito || '—'}</p>
                          {etiquetasDe(s.id).length > 0 && (
                            <div className="flex flex-wrap gap-1 pt-1">
                              {etiquetasDe(s.id).map(et => (
                                <span key={et.id} className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full border text-[10px] font-bold text-[var(--pro-text)]" style={{ borderColor: `${et.color}88`, background: `${et.color}22` }}>
                                  <i className="w-1.5 h-1.5 rounded-full" style={{ background: et.color }} />{et.nombre}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      {puedeVerTelefono && s.telefono ? (
                        <div className="flex items-center gap-1.5">
                          <a href={`https://wa.me/${telefonoWa(s.telefono)}`} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1.5 font-semibold text-[var(--pro-text)] hover:text-[var(--pro-good)]" title="Abrir chat de WhatsApp">
                            <MessageCircle className="w-4 h-4 text-[var(--pro-good)]" />
                            {s.telefono}
                          </a>
                          <button type="button" onClick={() => copiarTelefono(s.telefono)} className="p-1 rounded-md text-[var(--pro-faint)] hover:text-[var(--pro-text)] cursor-pointer" title="Copiar teléfono" aria-label="Copiar teléfono">
                            <Copy className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : (
                        <span className="text-[var(--pro-faint)] text-xs">{s.telefono ? 'Restringido' : '—'}</span>
                      )}
                    </td>
                    <td className="px-4 py-3 max-w-[260px]">
                      <p className="font-semibold text-[var(--pro-text)] truncate" title={s.servicio_detalle}>{nombresServicio(s)[0] || s.servicio_detalle}</p>
                      {nombresServicio(s).length > 1 && <p className="text-[11px] text-[var(--pro-muted)]">+{nombresServicio(s).length - 1} ítem(s) más</p>}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <p className="font-semibold text-[var(--pro-text)] capitalize flex items-center gap-1.5"><CalendarDays className="w-3.5 h-3.5 text-[var(--pro-muted)]" />{fechaCorta(s.fecha)}</p>
                      <p className="text-[11px] text-[var(--pro-muted)]">{s.horario}{s.hora_estimada ? ` · ${s.hora_estimada}` : ''}</p>
                    </td>
                    <td className="px-4 py-3 text-right font-bold text-[var(--pro-text)] tabular-nums whitespace-nowrap">{soles(montoServicio(s))}</td>
                    <td className="px-4 py-3"><EstadoBadge estado={s.estado} /></td>
                    <td className="px-5 py-3">
                      <div className="flex items-center justify-end gap-1.5 relative">
                        <button type="button" onClick={() => setDetalle(s)} className="pro-btn-ghost w-9 h-9 flex items-center justify-center cursor-pointer" title="Visualizar" aria-label="Visualizar">
                          <Eye className="w-4 h-4" />
                        </button>
                        <button type="button" onClick={() => onEditService(s)} className="pro-btn-ghost w-9 h-9 flex items-center justify-center cursor-pointer" title="Editar" aria-label="Editar">
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button type="button" onClick={() => onEditService(s)} className="pro-btn-ghost w-9 h-9 flex items-center justify-center cursor-pointer" title="Reprogramar (fecha y turno)" aria-label="Reprogramar">
                          <CalendarClock className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={e => {
                            e.stopPropagation();
                            setMenuAbierto(menuAbierto === s.id ? null : s.id);
                          }}
                          className="pro-btn-ghost w-9 h-9 flex items-center justify-center cursor-pointer"
                          title="Más opciones"
                          aria-label="Más opciones"
                          aria-expanded={menuAbierto === s.id}
                        >
                          <MoreHorizontal className="w-4 h-4" />
                        </button>
                        {menuAbierto === s.id && (
                          <div className="absolute right-0 top-11 z-30 w-56 pro-panel p-1.5 shadow-2xl text-left" onClick={e => e.stopPropagation()}>
                            <button type="button" onClick={() => { setMenuAbierto(null); onShareService(s); }} className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold text-[var(--pro-text)] hover:bg-[var(--pro-card-hover)] cursor-pointer">
                              <MessageCircle className="w-4 h-4 text-[var(--pro-good)]" /> Compartir por WhatsApp
                            </button>
                            <button type="button" onClick={() => { setMenuAbierto(null); setEtiquetando(s); }} className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold text-[var(--pro-text)] hover:bg-[var(--pro-card-hover)] cursor-pointer">
                              <Tag className="w-4 h-4 text-[var(--pro-accent)]" /> Etiquetar
                            </button>
                            <p className="px-3 pt-2 pb-1 text-[10px] font-black uppercase tracking-wide text-[var(--pro-faint)]">Cambiar estado</p>
                            {(Object.keys(ESTADOS) as EstadoServicio[]).filter(e => e !== s.estado).map(e => {
                              const Icon = ESTADOS[e].icon;
                              return (
                                <button key={e} type="button" onClick={() => cambiarEstado(s, e)} className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold text-[var(--pro-text)] hover:bg-[var(--pro-card-hover)] cursor-pointer">
                                  <Icon className="w-4 h-4" style={{ color: ESTADOS[e].color }} /> {ESTADOS[e].label}
                                </button>
                              );
                            })}
                            <div className="border-t border-[var(--pro-border)] my-1" />
                            <button type="button" onClick={() => eliminar(s)} className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold text-[var(--pro-bad)] hover:bg-[var(--pro-card-hover)] cursor-pointer">
                              <Trash2 className="w-4 h-4" /> Eliminar agenda
                            </button>
                          </div>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Paginación */}
        <div className="flex items-center justify-between px-5 py-3.5 border-t border-[var(--pro-border)]">
          <p className="text-xs text-[var(--pro-muted)]">
            {filtrados.length
              ? `Mostrando ${(paginaActual - 1) * POR_PAGINA + 1} - ${Math.min(paginaActual * POR_PAGINA, filtrados.length)} de ${filtrados.length} agendas`
              : '0 agendas'}
          </p>
          {totalPaginas > 1 && (
            <div className="flex items-center gap-1">
              <button type="button" disabled={paginaActual === 1} onClick={() => setPagina(paginaActual - 1)} className="w-8 h-8 rounded-lg flex items-center justify-center text-[var(--pro-muted)] hover:bg-[var(--pro-card)] disabled:opacity-30 cursor-pointer" aria-label="Página anterior">
                <ChevronLeft className="w-4 h-4" />
              </button>
              {Array.from({ length: totalPaginas }, (_, i) => i + 1)
                .filter(n => n === 1 || n === totalPaginas || Math.abs(n - paginaActual) <= 2)
                .map((n, idx, arr) => (
                  <React.Fragment key={n}>
                    {idx > 0 && n - arr[idx - 1] > 1 && <span className="px-1 text-[var(--pro-faint)]">…</span>}
                    <button
                      type="button"
                      onClick={() => setPagina(n)}
                      className={`w-8 h-8 rounded-lg text-xs font-bold cursor-pointer ${n === paginaActual ? 'bg-[var(--pro-primary)] text-white' : 'text-[var(--pro-muted)] hover:bg-[var(--pro-card)]'}`}
                      aria-current={n === paginaActual ? 'page' : undefined}
                    >
                      {n}
                    </button>
                  </React.Fragment>
                ))}
              <button type="button" disabled={paginaActual === totalPaginas} onClick={() => setPagina(paginaActual + 1)} className="w-8 h-8 rounded-lg flex items-center justify-center text-[var(--pro-muted)] hover:bg-[var(--pro-card)] disabled:opacity-30 cursor-pointer" aria-label="Página siguiente">
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>
      </div>

      {descontando && (
        <DescuentoModal
          servicio={descontando}
          serviciosDelDia={serviciosDiaDetalle}
          operarios={getOperariosCacheados()}
          fecha={descontando.fecha}
          yaAplicados={descuentosDetalle}
          onClose={() => setDescontando(null)}
          onGuardado={mov => {
            setDescontando(null);
            setMovsDetalle(l => [...l.filter(m => m.id !== mov.id), mov]);
            onNotify('Descuento guardado en Caja');
          }}
        />
      )}

      {/* Panel de detalle */}
      {detalle && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex justify-end" onClick={() => setDetalle(null)}>
          <aside className="w-full max-w-md h-full bg-[var(--pro-panel)] border-l border-[var(--pro-border)] p-6 overflow-y-auto space-y-5 pro-fade-in" onClick={e => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[10px] font-black tracking-[0.2em] text-[var(--pro-accent)]">DETALLE DE AGENDA</p>
                <h3 className="text-xl font-black text-[var(--pro-text)]">{detalle.cliente_nombre}</h3>
                <div className="mt-2"><EstadoBadge estado={detalle.estado} /></div>
              </div>
              <button type="button" onClick={() => setDetalle(null)} className="pro-btn-ghost w-9 h-9 flex items-center justify-center cursor-pointer" aria-label="Cerrar">
                <X className="w-4 h-4" />
              </button>
            </div>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-3.5 text-sm">
              {[
                ['Fecha', fechaCorta(detalle.fecha)],
                ['Turno', `${detalle.horario}${detalle.hora_estimada ? ` · ${detalle.hora_estimada}` : ''}`],
                ['Teléfono', puedeVerTelefono ? detalle.telefono || '—' : 'Restringido'],
                ['Teléfono 2', puedeVerTelefono ? detalle.telefono_secundario || '—' : 'Restringido'],
                ['Distrito', detalle.distrito || '—'],
                ['Método de pago', detalle.metodo_pago || '—'],
                ['Monto', soles(Number(detalle.precio_final) || 0)],
                ['Extra', soles(Number(detalle.monto_extra) || 0)],
                ['Operario', (detalle.operarios || []).map(o => o.nombres || o.nombre_completo).join(', ') || 'Sin asignar'],
                ['Movilidad', detalle.van_nombre || '—']
              ].map(([k, v]) => (
                <div key={k}>
                  <dt className="text-[11px] font-semibold text-[var(--pro-muted)]">{k}</dt>
                  <dd className="font-bold text-[var(--pro-text)] capitalize-first">{v}</dd>
                </div>
              ))}
              <div className="col-span-2">
                <dt className="text-[11px] font-semibold text-[var(--pro-muted)]">Dirección</dt>
                <dd className="font-bold text-[var(--pro-text)]">{detalle.direccion || '—'}</dd>
              </div>
              <div className="col-span-2">
                <dt className="text-[11px] font-semibold text-[var(--pro-muted)]">Servicio</dt>
                <dd className="font-bold text-[var(--pro-text)] whitespace-pre-wrap">{detalle.servicio_detalle}</dd>
              </div>
              {detalle.comentarios && (
                <div className="col-span-2">
                  <dt className="text-[11px] font-semibold text-[var(--pro-muted)]">Comentarios</dt>
                  <dd className="text-[var(--pro-text)] whitespace-pre-wrap">{detalle.comentarios}</dd>
                </div>
              )}
              {descuentosDetalle.length > 0 && (
                <div className="col-span-2">
                  <dt className="text-[11px] font-semibold text-[var(--pro-muted)]">Nota: descuento al operario</dt>
                  {descuentosDetalle.map(d => (
                    <dd key={d.id} className="font-bold text-rose-500">−{solesCorto(d.monto)} · {d.razon}{d.operario ? ` (${d.operario.split(' ')[0]})` : ''}</dd>
                  ))}
                </div>
              )}
            </dl>
            <button type="button" onClick={() => setDescontando(detalle)} className="pro-btn-ghost w-full flex items-center justify-center gap-2 py-2.5 text-sm font-bold text-rose-500 cursor-pointer">
              − {descuentosDetalle.length ? 'Aplicar otro descuento al operario' : 'Descuento al operario (tardanza, daño…)'}
            </button>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={() => { const s = detalle; setDetalle(null); onEditService(s); }} className="pro-btn-primary flex items-center justify-center gap-2 py-2.5 text-sm cursor-pointer">
                <Pencil className="w-4 h-4" /> Editar
              </button>
              <button type="button" onClick={() => { const s = detalle; setDetalle(null); onShareService(s); }} className="pro-btn-ghost flex items-center justify-center gap-2 py-2.5 text-sm font-bold cursor-pointer">
                <MessageCircle className="w-4 h-4 text-[var(--pro-good)]" /> WhatsApp
              </button>
            </div>
          </aside>
        </div>
      )}
      {rapida && <AgendaRapidaModal onClose={() => setRapida(false)} onContinuar={b => { setRapida(false); onAgendaRapida(b); }} />}
      {etiquetando && <EtiquetasSheet servicio={etiquetando === 'gestion' ? null : etiquetando} onClose={() => setEtiquetando(null)} />}
    </div>
  );
};
