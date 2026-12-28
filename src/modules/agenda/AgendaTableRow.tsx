import React, { useState, useRef } from 'react';
import { 
  GripVertical, Clock, Phone, MapPin, 
  Edit2, Trash2, Share2, Plus, Check, ChevronDown, Car 
} from 'lucide-react';
import { ServicioAgenda, Operario, Vehiculo } from '../../types';
import { soles, type DescuentoAplicado } from '../../utils/descuentos';
import { 
  updateServicioOperario, 
  updateServicioMovilidad, 
  updateServicioMontoExtra
} from '../../integrations/supabase-main/services';
import { ESTADO_INFO, siguienteEstado, aplicarEstado, type AlertaServicio } from '../../utils/estadoAgenda';
import { formatMontoSoles } from '../../utils/businessRules';
import { ponerParadaServicio, type Etiqueta } from '../../integrations/supabase-main/etiquetas';
import { colorPorDefecto, leerEtiquetaParada, nombreVisibleEtiqueta, quienesVanA, SOLO } from '../../utils/paradas';

interface AgendaTableRowProps {
  servicio: ServicioAgenda;
  index: number;
  operariosDisponibles: Operario[];
  vehiculosDisponibles: Vehiculo[];
  onShare: (svc: ServicioAgenda) => void;
  onEdit: (svc: ServicioAgenda) => void;
  onCancel: (id: string, cliente: string) => void;
  /** Agarrar la tarjeta por el asa (6 puntos) para arrastrarla y cambiar su orden */
  onAgarrar?: (id: string, e: React.PointerEvent) => void;
  /** Esta tarjeta es la que se está arrastrando */
  levantada?: boolean;
  /** Se está arrastrando alguna tarjeta de la lista */
  hayArrastre?: boolean;
  /** Cuánto se corre la tarjeta (px) mientras se arrastra */
  desplazamiento?: number;
  /** Acaba de soltarse un arrastre: el toque no abre la tarjeta */
  recienSoltado?: () => boolean;
  /** Etiquetas del servicio y acción de etiquetar (mantener presionado o clic derecho) */
  etiquetas?: Etiqueta[];
  onEtiquetar?: (svc: ServicioAgenda) => void;
  /** Tocar la tarjeta abre la ventana con todo el detalle */
  onVer?: (svc: ServicioAgenda) => void;
  /** Choques de turno o saltos largos en la ruta del operario */
  alertas?: AlertaServicio[];
  /** Taxi registrado en Caja para este servicio */
  taxi?: number;
  /** Servicios del día (para el número de servicio del operario al registrar el ingreso) */
  serviciosDelDia?: ServicioAgenda[];
  /** Descuentos al operario ligados a este servicio (tardanza, daño…) con su razón */
  descuentos?: DescuentoAplicado[];
}

export const AgendaTableRow: React.FC<AgendaTableRowProps> = ({
  servicio,
  index,
  operariosDisponibles,
  vehiculosDisponibles,
  onShare,
  onEdit,
  onCancel,
  onAgarrar,
  levantada = false,
  hayArrastre = false,
  desplazamiento = 0,
  recienSoltado,
  etiquetas = [],
  onEtiquetar,
  onVer,
  alertas = [],
  taxi = 0,
  serviciosDelDia = [],
  descuentos = []
}) => {
  const notaDescuento = descuentos.length
    ? descuentos.map(d => `−${soles(d.monto)} ${d.razon}`).join(' · ')
    : '';
  const rowRef = useRef<HTMLDivElement>(null);
  const [modalExtra, setModalExtra] = useState(false);
  const [extraInput, setExtraInput] = useState(
    servicio.monto_extra ? String(servicio.monto_extra) : ''
  );

  const operarioActualId = servicio.operario_ids?.[0] || servicio.operario_id || '';
  // Taxi de ida: si este es el primer servicio del día de su operario, manda su grupo (🚖 Grupo n / 🚶🏻 Solo)
  const idaActual = etiquetas.map(e => leerEtiquetaParada(e.nombre)).find(p => p?.tipo === 'IDA')?.grupo;
  const esPrimero = quienesVanA(servicio, serviciosDelDia).length > 0;
  const movilidadActual = idaActual || servicio.van_nombre || (servicio.es_taxi ? 'TAXI 1' : 'Sin movilidad');
  /** "TAXI 2" → "🚖 GRUPO 2"; "SOLO" → "🚶🏻 SOLO" */
  // Color del grupo (cada grupo de taxi tiene el suyo)
  const etiquetaIda = etiquetas.find(e => leerEtiquetaParada(e.nombre)?.tipo === 'IDA');
  const colorGrupo = etiquetaIda?.color || (/^(SOLO|TAXI\s*\d+)$/i.test(movilidadActual) ? colorPorDefecto(movilidadActual.toUpperCase()) : undefined);
  const etiquetaMovilidad = (v: string) =>
    /^SOLO$/i.test(v) ? '🚶🏻 SOLO' : /^TAXI\s*\d+$/i.test(v) ? `🚖 GRUPO ${v.replace(/\D/g, '')}` : v;

  const handleOperarioChange = async (newId: string) => {
    const op = operariosDisponibles.find(o => o.id === newId);
    await updateServicioOperario(servicio.id, newId, op?.nombre_completo || op?.nombres || '');
  };

  const handleMovilidadChange = async (newMov: string) => {
    await updateServicioMovilidad(servicio.id, newMov);
    // En el primer servicio del día también queda como su grupo de ida (para la pantalla Taxis y el mensaje)
    if (esPrimero || idaActual) {
      const esGrupo = newMov === SOLO || /^TAXI\s*\d+$/i.test(newMov);
      await ponerParadaServicio(servicio.id, 'IDA', esGrupo ? newMov.toUpperCase() : null);
    }
  };

  const handleGuardarExtra = async (e: React.FormEvent) => {
    e.preventDefault();
    const val = Number(extraInput) || 0;
    await updateServicioMontoExtra(servicio.id, val);
    setModalExtra(false);
  };

  // Mantener presionado (celular) o clic derecho (PC) abre las etiquetas.
  // Se ignora sobre botones, selectores y el asa de arrastre para no estorbar sus gestos.
  const lpTimer = useRef<number | undefined>(undefined);
  const lpInicio = useRef<{ x: number; y: number } | null>(null);
  const lpDisparado = useRef(false);
  const esControl = (t: EventTarget | null) => !!(t as HTMLElement | null)?.closest?.('button, select, input, textarea, a, [data-asa]');
  const cancelarLp = () => {
    window.clearTimeout(lpTimer.current);
    lpInicio.current = null;
  };
  const iniciarLp = (e: React.PointerEvent) => {
    if (modalExtra || !onEtiquetar || esControl(e.target) || (e.pointerType === 'mouse' && e.button !== 0)) return;
    lpDisparado.current = false;
    lpInicio.current = { x: e.clientX, y: e.clientY };
    lpTimer.current = window.setTimeout(() => {
      lpDisparado.current = true;
      try { navigator.vibrate?.(25); } catch (_) {}
      onEtiquetar(servicio);
    }, 550);
  };
  const moverLp = (e: React.PointerEvent) => {
    const i = lpInicio.current;
    if (i && Math.hypot(e.clientX - i.x, e.clientY - i.y) > 10) cancelarLp();
  };

  const isCancelado = servicio.estado === 'CANCELADO';
  // El estado cambia al instante en pantalla; el guardado sigue en segundo plano
  const [estadoLocal, setEstadoLocal] = useState<ServicioAgenda['estado'] | null>(null);
  const estado = estadoLocal ?? servicio.estado;
  React.useEffect(() => setEstadoLocal(null), [servicio.estado]);
  const estadoInfo = ESTADO_INFO[estado] || ESTADO_INFO.PENDIENTE;
  const cambiarEstado = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (isCancelado) return;
    const nuevo = siguienteEstado(estado);
    setEstadoLocal(nuevo);
    aplicarEstado({ ...servicio, estado }, nuevo, operariosDisponibles, serviciosDelDia).catch(() => setEstadoLocal(null));
  };
  const botonEstado = (compacto: boolean) => (
    <button
      type="button"
      onClick={cambiarEstado}
      disabled={isCancelado}
      title={`${estadoInfo.etiqueta} · toca para cambiar`}
      aria-label={`Estado: ${estadoInfo.etiqueta}. Toca para cambiar`}
      className={`shrink-0 inline-flex items-center gap-1 rounded-full border font-black cursor-pointer ${compacto ? 'px-1.5 py-0.5 text-[9px]' : 'px-2 py-0.5 text-[10px]'}`}
      style={{ color: estadoInfo.color, borderColor: `${estadoInfo.color}66`, background: `${estadoInfo.color}1a` }}
    >
      <i className="w-1.5 h-1.5 rounded-full" style={{ background: estadoInfo.color }} />
      {estadoInfo.etiqueta}
    </button>
  );
  const lineaAlertas = alertas.length > 0 && (
    <div className="mt-1 space-y-0.5">
      {alertas.map((a, i) => (
        <p key={i} className={`text-[10px] font-bold leading-tight ${a.tipo === 'lejos' ? 'text-amber-400' : 'text-red-400'}`}>⚠️ {a.texto}</p>
      ))}
    </div>
  );

  return (
    <div
      ref={rowRef}
      data-agenda-row-index={index}
      data-agenda-id={servicio.id}
      onClick={(e) => {
        if (lpDisparado.current) { lpDisparado.current = false; return; }
        if (recienSoltado?.()) return;
        if (modalExtra || !onVer || esControl(e.target) || window.getSelection()?.toString()) return;
        onVer(servicio);
      }}
      onPointerDown={iniciarLp}
      onPointerMove={moverLp}
      onPointerUp={cancelarLp}
      onPointerCancel={cancelarLp}
      onPointerLeave={cancelarLp}
      onContextMenu={(e) => {
        if (!onEtiquetar) return;
        if (lpDisparado.current || !esControl(e.target)) {
          e.preventDefault();
          if (!lpDisparado.current) onEtiquetar(servicio);
          lpDisparado.current = false;
        }
      }}
      style={{
        WebkitTouchCallout: 'none',
        borderLeftWidth: 3,
        borderLeftColor: alertas.some(a => a.tipo !== 'lejos') ? '#ef4444' : estadoInfo.color,
        // Mientras se arrastra: la tarjeta levantada sigue al dedo y las demás se corren suavemente
        transform: levantada ? `translateY(${desplazamiento}px) scale(1.02)` : desplazamiento ? `translateY(${desplazamiento}px)` : undefined,
        transition: hayArrastre && !levantada ? 'transform 160ms ease' : undefined,
        zIndex: levantada ? 15 : undefined,
      } as React.CSSProperties}
      className={`group relative bg-[#13171C] cursor-pointer border rounded-xl px-2.5 py-1.5 lg:px-4 lg:py-3 ${hayArrastre ? '' : 'hover:bg-[#181D23] transition-colors'} ${
        levantada
          ? 'border-[#00CED1] bg-[#16212B] shadow-2xl shadow-black/60 ring-1 ring-[#00CED1]/40'
          : 'border-[#232B36]'
      } ${isCancelado ? 'opacity-50 line-through' : ''}`}
    >
      {/* Celular: tarjeta compacta de 2-3 líneas. Todo lo demás se ve y asigna al tocarla. */}
      <div className="lg:hidden flex items-center gap-2">
        <div
          data-asa=""
          onPointerDown={(e) => onAgarrar?.(servicio.id, e)}
          onContextMenu={(e) => e.preventDefault()}
          className={`self-stretch w-9 -ml-2.5 -my-1.5 flex items-center justify-center rounded-l-xl shrink-0 touch-none select-none cursor-grab active:cursor-grabbing ${levantada ? 'text-[#00CED1] bg-[#00CED1]/15' : 'text-[#00CED1]/80 active:bg-[#00CED1]/20'}`}
          title="Arrastra para acomodar"
          aria-label="Arrastrar para acomodar"
        >
          <GripVertical className="w-4 h-4" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2 leading-tight">
            <span className="flex items-center gap-1.5 min-w-0">
              {botonEstado(true)}
              <span className="font-extrabold text-[#F0F4F8] text-[12.5px] uppercase tracking-tight truncate">{servicio.cliente_nombre}</span>
              {etiquetas.slice(0, 3).map(et => (
                <i key={et.id} title={nombreVisibleEtiqueta(et.nombre)} className="w-2 h-2 rounded-full shrink-0" style={{ background: et.color }} />
              ))}
            </span>
            <span className="flex items-baseline gap-2 shrink-0">
              <span className="text-[10.5px] font-bold text-[#00CED1]">{(servicio.hora_estimada || servicio.horario || '').replace(/\s*aprox\.?/i, '').split(' - ')[0]}</span>
              <span className="text-[11px] font-black text-emerald-400 font-mono">S/ {formatMontoSoles((Number(servicio.precio_final) || 0) + (Number(servicio.monto_extra) || 0))}</span>
            </span>
          </div>
          <div className="flex items-center justify-between gap-2 text-[10.5px] leading-tight mt-px">
            <span className="text-[#8A9BB0] truncate">{servicio.distrito ? `${servicio.distrito} · ` : ''}{servicio.servicio_detalle}</span>
            <span className="flex items-center gap-1 shrink-0 text-[10px]">
              <span className={`font-bold ${operarioActualId ? 'text-[#F0F4F8]' : 'text-amber-400'}`}>
                {(() => { const o = (servicio.operarios && servicio.operarios[0]) || operariosDisponibles.find(x => x.id === operarioActualId); return o ? (o.nombres || o.nombre_completo || '').split(' ')[0] : 'Sin asignar'; })()}
              </span>
              <span className="text-[#4A5A70]">·</span>
              <span className="font-bold uppercase text-amber-300/90" style={colorGrupo ? { color: colorGrupo } : undefined}>{etiquetaMovilidad(movilidadActual)}</span>
              {taxi > 0 && <span className="font-black text-amber-400" title="Taxi registrado en Caja">🚕{formatMontoSoles(taxi).replace(/\.00$/, '')}</span>}
            </span>
          </div>
          {notaDescuento && <p className="text-[10px] font-bold text-rose-400 truncate mt-px" title="Descuento al operario">📝 Descuento: {notaDescuento}</p>}
          {lineaAlertas}
        </div>
      </div>

      {/* PC: fila completa con todos los controles */}
      <div className="hidden lg:block">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        {/* Lado Izquierdo: Grip Handle + Cliente + Dirección + Tipo */}
        <div className="flex items-start lg:items-center gap-2 sm:gap-2.5 flex-1 min-w-0">
          
          {/* GRIP HANDLE OFICIAL: SOLO se arrastra tocando esta zona señalada */}
          <div 
            data-asa=""
            onPointerDown={(e) => onAgarrar?.(servicio.id, e)}
            onContextMenu={(e) => e.preventDefault()}
            className="w-10 h-10 sm:w-7 sm:h-7 flex items-center justify-center rounded-xl sm:rounded-lg text-[#00CED1] hover:text-cyan-300 bg-[#00CED1]/10 sm:bg-transparent hover:bg-[#00CED1]/20 active:bg-[#00CED1]/30 transition shrink-0 cursor-grab active:cursor-grabbing touch-none select-none -ml-1 sm:ml-0"
            title="Arrastra para acomodar"
            aria-label="Arrastrar fila"
          >
            <GripVertical className="w-5 h-5 sm:w-4 sm:h-4 stroke-[2.5]" />
          </div>

          {/* 1. CLIENTE */}
          <div className="min-w-[170px] sm:min-w-[190px] max-w-[240px] space-y-1 shrink-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              {botonEstado(false)}
              <span className="font-extrabold text-[#F0F4F8] text-xs uppercase tracking-tight truncate">
                {servicio.cliente_nombre}
              </span>
              <span className="hidden lg:inline text-[9px] font-black px-1.5 py-0.2 rounded bg-[#1E2530] text-[#8A9BB0] border border-[#2E3847]">
                {servicio.sucursal_nombre || 'SUCURSAL SANTA ANITA'}
              </span>
              <span className="hidden lg:inline text-[9px] font-black px-1.5 py-0.2 rounded bg-[#00CED1]/15 text-[#00CED1] border border-[#00CED1]/30">
                {servicio.empresa_nombre || 'SUMAQ'}
              </span>
            </div>

            <div className="flex items-center gap-2 text-[11px] text-[#8A9BB0] flex-wrap">
              <span className="hidden lg:inline font-mono text-[#A0AEC0]">{servicio.telefono}</span>
              {servicio.telefono_secundario && (
                <span className="hidden lg:inline font-mono text-[#00CED1] font-semibold text-[10px]">
                  / {servicio.telefono_secundario}
                </span>
              )}
              {servicio.hora_estimada && (
                <span className="flex items-center gap-0.5 text-[#00CED1] font-semibold">
                  <Clock className="w-3 h-3" />
                  <span>{servicio.hora_estimada}</span>
                </span>
              )}
            </div>

            {etiquetas.length > 0 && (
              <div className="flex flex-wrap gap-1 pt-0.5">
                {etiquetas.map(et => (
                  <span key={et.id} className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full border text-[10px] font-bold text-[#F0F4F8] max-w-[200px]" style={{ borderColor: `${et.color}88`, background: `${et.color}22` }}>
                    <i className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: et.color }} />
                    <span className="truncate">{nombreVisibleEtiqueta(et.nombre)}</span>
                  </span>
                ))}
              </div>
            )}

            {servicio.comentarios && (
              <p className="text-[10px] text-amber-400/90 italic truncate max-w-[220px]">
                {servicio.comentarios}
              </p>
            )}
            {taxi > 0 && <p className="text-[10px] font-black text-amber-400">🚕 Taxi S/ {formatMontoSoles(taxi)}</p>}
            {notaDescuento && <p className="text-[10px] font-bold text-rose-400 max-w-[220px]" title="Descuento al operario">📝 Descuento: {notaDescuento}</p>}
            {lineaAlertas}
          </div>

          {/* 2. DIRECCIÓN */}
          <div className="min-w-[150px] max-w-[200px] shrink-0 hidden md:block">
            <span className="text-xs font-black text-[#F0F4F8] uppercase block truncate">
              {servicio.distrito}
            </span>
            <span className="text-[11px] text-[#8A9BB0] truncate block">
              {servicio.direccion}
            </span>
          </div>

          {/* 3. TIPO / SERVICIO */}
          <div className="min-w-[160px] max-w-[230px] shrink-0 hidden lg:block">
            <span className="text-[10px] font-black uppercase text-[#8A9BB0] block">
              {servicio.items && servicio.items[0]?.categoria_nombre ? servicio.items[0].categoria_nombre : 'MUEBLES'}
            </span>
            <span className="text-xs font-extrabold text-[#E2E8F0] block truncate">
              {servicio.servicio_detalle}
            </span>
          </div>
        </div>

        {/* Lado Derecho: Precio + Extra + Operario + Movilidad + Acciones */}
        <div className="flex items-center justify-between lg:justify-end gap-2.5 shrink-0 flex-wrap pt-2 lg:pt-0 border-t lg:border-t-0 border-[#1E2530]">
          {/* PRECIO */}
          <div className="hidden lg:block text-left lg:text-right min-w-[85px]">
            <span className="text-xs font-black text-emerald-400 block font-mono">
              S/ {formatMontoSoles(servicio.precio_final)}
            </span>
            <span className="text-[10px] text-[#8A9BB0] block font-medium">
              {servicio.metodo_pago}
            </span>
          </div>

          {/* EXTRA */}
          <div className="hidden lg:block">
            <button
              type="button"
              onClick={() => setModalExtra(true)}
              className={`h-10 sm:h-8 px-2.5 sm:px-2 flex items-center justify-center text-xs font-bold rounded-xl border transition cursor-pointer ${
                servicio.monto_extra && servicio.monto_extra > 0
                  ? 'bg-amber-950/70 border-amber-700 text-amber-300'
                  : 'bg-[#181D22] hover:bg-[#232B36] border-[#2E3847] text-[#8A9BB0] hover:text-[#F0F4F8]'
              }`}
            >
              {servicio.monto_extra && servicio.monto_extra > 0 
                ? `+ S/ ${formatMontoSoles(servicio.monto_extra)}`
                : '+ Extra'}
            </button>
          </div>

          {/* OPERARIO SELECTOR */}
          <div className="hidden lg:block relative min-w-[140px] sm:min-w-[160px] max-w-[190px]">
            <select
              value={operarioActualId}
              onChange={(e) => handleOperarioChange(e.target.value)}
              className="w-full h-10 sm:h-8 pl-2.5 pr-6 text-xs font-bold bg-[#181D22] hover:bg-[#222A36] border border-[#2E3847] rounded-xl text-[#F0F4F8] focus:border-[#00CED1] focus:outline-none appearance-none truncate cursor-pointer"
            >
              <option value="">Sin asignar</option>
              {operariosDisponibles.map(op => (
                <option key={op.id} value={op.id}>
                  {op.nombre_completo || `${op.nombres} ${op.apellidos || ''}`.trim()}
                </option>
              ))}
            </select>
            <ChevronDown className="w-3.5 h-3.5 text-[#8A9BB0] absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none" />
          </div>

          {/* MOVILIDAD SELECTOR */}
          <div className="hidden lg:block relative">
            <select
              value={movilidadActual}
              onChange={(e) => handleMovilidadChange(e.target.value)}
              className="h-10 sm:h-8 pl-2.5 pr-6 text-xs font-black uppercase rounded-xl border border-amber-600/80 bg-amber-950/40 text-amber-300 hover:bg-amber-900/40 focus:outline-none appearance-none cursor-pointer"
              style={colorGrupo ? { color: colorGrupo, borderColor: `${colorGrupo}cc`, background: `${colorGrupo}22` } : undefined}
            >
              <optgroup label="Taxi (grupo o solo)" className="bg-[#181D22] text-[#8A9BB0]">
                <option value="SOLO" className="bg-[#181D22] text-[#F0F4F8]">🚶🏻 SOLO</option>
                {[1, 2, 3, 4, 5, 6, 7, 8].map(n => (
                  <option key={n} value={`TAXI ${n}`} className="bg-[#181D22] text-[#F0F4F8]">🚖 GRUPO {n}</option>
                ))}
              </optgroup>
              <optgroup label="Vans de la flota" className="bg-[#181D22] text-[#8A9BB0]">
                {vehiculosDisponibles.map(v => (
                  <option key={v.id} value={v.nombre} className="bg-[#181D22] text-[#F0F4F8]">
                    {v.nombre}
                  </option>
                ))}
              </optgroup>
              <option value="Sin movilidad" className="bg-[#181D22] text-[#8A9BB0]">Sin movilidad</option>
              {!['SOLO', 'Sin movilidad', ...[1, 2, 3, 4, 5, 6, 7, 8].map(n => `TAXI ${n}`), ...vehiculosDisponibles.map(v => v.nombre)].includes(movilidadActual) && (
                <option value={movilidadActual} className="bg-[#181D22] text-[#F0F4F8]">{etiquetaMovilidad(movilidadActual)}</option>
              )}
            </select>
            <ChevronDown className="w-3.5 h-3.5 text-amber-400 absolute right-1.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          </div>

          {/* ACCIONES (ÍCONOS GRANDES EN ANDROID / MÓVIL) */}
          <div className="hidden lg:flex items-center gap-2 sm:gap-1.5 shrink-0">
            {/* 1. Botón Editar */}
            <button
              type="button"
              onClick={() => onEdit(servicio)}
              className="w-10 h-10 sm:w-8 sm:h-8 flex items-center justify-center rounded-xl bg-[#181D22] hover:bg-[#252D38] active:bg-[#00CED1]/20 text-[#8A9BB0] hover:text-[#00CED1] border border-[#2E3847] shadow-xs active:scale-95 transition cursor-pointer"
              title="Editar servicio"
            >
              <Edit2 className="w-5 h-5 sm:w-3.5 sm:h-3.5" />
            </button>

            {/* 2. Botón Compartir por WhatsApp */}
            <button
              type="button"
              onClick={() => onShare(servicio)}
              className="w-10 h-10 sm:w-8 sm:h-8 flex items-center justify-center rounded-xl bg-[#181D22] hover:bg-emerald-950/80 active:bg-emerald-900/50 text-[#8A9BB0] hover:text-emerald-400 border border-[#2E3847] shadow-xs active:scale-95 transition cursor-pointer"
              title="Compartir por WhatsApp"
            >
              <Share2 className="w-5 h-5 sm:w-3.5 sm:h-3.5" />
            </button>

            {/* 3. Botón Cancelar / Eliminar */}
            <button
              type="button"
              onClick={() => onCancel(servicio.id, servicio.cliente_nombre)}
              className="w-10 h-10 sm:w-8 sm:h-8 flex items-center justify-center rounded-xl bg-[#181D22] hover:bg-rose-950/80 active:bg-rose-900/50 text-[#8A9BB0] hover:text-rose-400 border border-[#2E3847] shadow-xs active:scale-95 transition cursor-pointer"
              title="Cancelar / Eliminar"
            >
              <Trash2 className="w-5 h-5 sm:w-3.5 sm:h-3.5" />
            </button>
          </div>
        </div>
      </div>
      </div>

      {/* Mini-Modal para editar Extra */}
      {modalExtra && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 animate-in fade-in">
          <form 
            onSubmit={handleGuardarExtra}
            className="w-full max-w-xs bg-[#181D22] border border-[#2E3847] rounded-2xl p-4 space-y-3 shadow-2xl"
          >
            <h4 className="text-xs font-black text-[#F0F4F8]">Monto Extra (S/) — {servicio.cliente_nombre}</h4>
            <input
              type="number"
              step="1"
              min="0"
              placeholder="Ej. 20"
              value={extraInput}
              onChange={(e) => setExtraInput(e.target.value)}
              className="w-full px-3 py-2 text-xs font-black bg-[#111418] border border-[#2E3847] rounded-xl text-amber-400 focus:outline-none"
              autoFocus
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setModalExtra(false)}
                className="flex-1 py-1.5 bg-[#111418] text-[#8A9BB0] text-xs font-bold rounded-lg border border-[#252D38]"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="flex-1 py-1.5 bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-black rounded-lg"
              >
                Guardar Extra
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
