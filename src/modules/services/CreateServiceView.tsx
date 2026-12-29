import React, { useState, useEffect, useMemo, useRef } from 'react';
import { 
  Calendar, Clock, User, Phone, MapPin, 
  Sparkles, DollarSign, Send, Save, ArrowLeft, 
  Plus, Trash2, Check, AlertCircle, Users, Truck, Info, ClipboardPaste, ExternalLink, Navigation 
} from 'lucide-react';
import confetti from 'canvas-confetti';
import { 
  TurnoHorario, TurnoLibre, MetodoPago, ItemServicio, 
  Empresa, CanalOrigen, CategoriaCatalogo, Operario, Vehiculo, ServicioAgenda 
} from '../../types';
import { 
  saveServicioAgenda, 
  updateServicio,
  buscarClientePorTelefono,
  fetchServiciosPorFecha,
  getServiciosCacheadosPorFecha,
  EMPRESAS_DEFAULT, 
  CANALES_DEFAULT, 
  CATALOGO_DEFAULT,
  getCatalogoPersonalizado, 
  getPagoPorPunto,
  aprenderEtiqueta,
  getVansPersonalizadas,
  VANS_DEFAULT, 
  DISTRITOS_LIMA 
} from '../../integrations/supabase-main/services';
import { fetchOperariosActivos } from '../../integrations/supabase-operators/operators';
import { cantidadYNombre, extraerLinkMaps, esLinkMaps, emparejarServicios, repartirPrecio, leerHora, type BorradorAgenda } from '../../utils/agendaRapida';
import { 
  getTodayKey, 
  getMananaKey, 
  HORAS_POR_TURNO, TURNOS, FRANJAS, turnoPorMinutos, problemaHoraTurno, normalizarTurno, 
  corteAsignacionYaPaso, 
  formatMontoSoles 
} from '../../utils/businessRules';
import { puntosDeSubcategoria, puntosDeServicio } from '../../utils/puntos';
import { buscarDuplicados } from '../../utils/duplicados';
import { sugerirOperarios, sugerirDistanciaActiva, coordenadasDelDia, type DistanciaReal } from '../../utils/sugerenciaOperarios';
import { resolverCoordenadas, matrizDistancias, type Coords, type MatrizDistancias } from '../../integrations/supabase-main/ubicacion';
import { EVENTO_CONFIG } from '../../integrations/supabase-main/config';
import { descansanEl } from '../../utils/descansos';

interface CreateServiceViewProps {
  onSuccess: (savedService: any, compartirDirecto: boolean) => void;
  onCancel: () => void;
  /** Datos ya rellenados desde Agenda rápida */
  borrador?: BorradorAgenda | null;
  /** Turno vacío elegido en el tablero: día, turno y operario ya puestos */
  turnoLibre?: TurnoLibre | null;
}

export const CreateServiceView: React.FC<CreateServiceViewProps> = ({
  onSuccess,
  onCancel,
  borrador,
  turnoLibre
}) => {
  const catalogo = useMemo(() => getCatalogoPersonalizado(), []);
  const primerCat = catalogo[0] || CATALOGO_DEFAULT[0];
  const primerSub = primerCat?.subcategorias?.[0] || { id: "sub-custom", nombre: "Servicio", tipo_medida: "unidad", precio_sugerido: 100 };

  // Agenda rápida con la plantilla de agenda armada: fecha, hora y servicios vienen en el texto pegado
  const desdePlantilla = useMemo(() => {
    if (!borrador) return null;
    let horarioLeido: TurnoHorario | null = null;
    let horaLeida: string | null = null;
    if (borrador.hora) {
      const { hora, minutos } = leerHora(borrador.hora, FRANJAS);
      horaLeida = hora;
      // El turno al que le toca esa hora (8am · 11:30am · 3pm · 5pm · 7pm)
      if (minutos !== null) horarioLeido = turnoPorMinutos(minutos);
    }
    let itemsLeidos: ItemServicio[] | null = null;
    let dudosos: string[] = [];
    let sinEncontrar: string[] = [];
    if (borrador.servicio) {
      const r = emparejarServicios(borrador.servicio, catalogo);
      sinEncontrar = r.sinEncontrar;
      dudosos = r.items.filter(i => i.dudoso).map(i => i.sub.nombre);
      if (r.items.length) {
        const sugeridos = r.items.map(i => (Number(i.sub.precio_sugerido) || 0) * i.cantidad);
        // Si todo el servicio se encontró y viene el precio, se reparte para que el total sea el pegado
        const precios = borrador.precio && !sinEncontrar.length ? repartirPrecio(sugeridos, borrador.precio) : sugeridos;
        itemsLeidos = r.items.map((i, k) => ({
          categoria_id: i.cat.id,
          categoria_nombre: i.cat.nombre,
          subcategoria_id: i.sub.id,
          subcategoria_nombre: i.sub.nombre,
          tipo_medida: i.sub.tipo_medida,
          valor_editable: i.cantidad,
          precio: precios[k],
          puntos: puntosDeSubcategoria(i.sub),
          texto_plantilla: i.frase,
          sub_reconocido: i.sub.id
        }));
      }
    }
    return { horario: horarioLeido, hora: horaLeida, items: itemsLeidos, dudosos, sinEncontrar };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // 1. Programación
  const [fecha, setFecha] = useState<string>(borrador?.fecha || turnoLibre?.fecha || getTodayKey());
  const [horario, setHorario] = useState<TurnoHorario>(desdePlantilla?.horario || turnoLibre?.horario || '1er turno');
  const [horaEstimada, setHoraEstimada] = useState<string>(
    () => desdePlantilla?.hora || HORAS_POR_TURNO[desdePlantilla?.horario || turnoLibre?.horario || '1er turno'][0]
  );

  // 2. Cliente
  const [telefono, setTelefono] = useState<string>(borrador?.telefono || '');
  const [telefonoSecundario, setTelefonoSecundario] = useState<string>(borrador?.telefonoSecundario || '');
  const [clienteNombre, setClienteNombre] = useState<string>(borrador?.nombre || '');
  const [clienteEncontrado, setClienteEncontrado] = useState<boolean>(false);
  const [empresaId] = useState<string>(EMPRESAS_DEFAULT[0].id);
  const [canalOrigenId] = useState<string>(CANALES_DEFAULT[0].id);

  // 3. Ubicación
  const [distrito, setDistrito] = useState<string>(borrador?.distrito || 'Santiago de Surco');
  const [direccion, setDireccion] = useState<string>(borrador?.direccion || '');
  const [referencia, setReferencia] = useState<string>(borrador?.referencia || '');
  const [linkMaps, setLinkMaps] = useState<string>(borrador?.linkMaps || '');

  // 4. Servicios e Ítems
  const [items, setItems] = useState<ItemServicio[]>(() => desdePlantilla?.items || [
    {
      subcategoria_nombre: primerSub.nombre,
      subcategoria_id: primerSub.id,
      categoria_id: primerCat?.id || "cat-general",
      categoria_nombre: primerCat?.nombre || "General",
      tipo_medida: primerSub.tipo_medida,
      valor_editable: 1,
      precio: primerSub.precio_sugerido,
      puntos: puntosDeSubcategoria(primerSub)
    }
  ]);
  const [descuento, setDescuento] = useState<string>('0');

  // 5. Pago
  const [metodoPago, setMetodoPago] = useState<MetodoPago>(borrador?.metodoPago && borrador.metodoPago !== 'Yape / Plin' ? borrador.metodoPago : 'Yape');

  // 6. Personal (Segundo Supabase) & Flota
  const [operariosDisponibles, setOperariosDisponibles] = useState<Operario[]>([]);
  const [operariosSeleccionados, setOperariosSeleccionados] = useState<string[]>(turnoLibre ? [turnoLibre.operarioId] : []);
  const [esTaxi, setEsTaxi] = useState<boolean>(true);
  const [movilidad, setMovilidad] = useState<string>('TAXI 1');
  const [vans, setVans] = useState<Vehiculo[]>(() => getVansPersonalizadas());
  const [vehiculoId, setVehiculoId] = useState<string>('');

  // 7. Observaciones
  const [comentarios, setComentarios] = useState<string>(borrador?.observaciones || '');

  // Estados de control
  const [guardando, setGuardando] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>('');

  // Agenda rápida: los datos del cliente ya vienen puestos, así que se lleva la vista al link de Maps y al servicio
  const seccionRapidaRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!borrador) return;
    const t = setTimeout(() => seccionRapidaRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 250);
    return () => clearTimeout(t);
  }, [borrador]);

  // Cargar operarios disponibles
  useEffect(() => {
    fetchOperariosActivos().then(setOperariosDisponibles);
  }, []);

  // Servicios ya agendados ese día: sirven para sugerir al operario que le queda más cerca
  // (opcional: se enciende en Ajustes, por separado para Administración y Ventas)
  const [sugerirActivo, setSugerirActivo] = useState<boolean>(sugerirDistanciaActiva);
  useEffect(() => {
    const actualizar = () => setSugerirActivo(sugerirDistanciaActiva());
    window.addEventListener(EVENTO_CONFIG, actualizar);
    return () => window.removeEventListener(EVENTO_CONFIG, actualizar);
  }, []);
  const [serviciosDelDia, setServiciosDelDia] = useState<ServicioAgenda[]>([]);
  // Se cargan siempre: sirven para la sugerencia por distancia y para avisar de duplicados
  useEffect(() => {
    let vigente = true;
    setServiciosDelDia(getServiciosCacheadosPorFecha(fecha));
    fetchServiciosPorFecha(fecha).then(l => { if (vigente) setServiciosDelDia(l); }).catch(() => {});
    return () => { vigente = false; };
  }, [fecha]);

  // Ubicación exacta del link de Maps (los cortos se leen con la Edge Function "ubicacion")
  const [coordsNuevo, setCoordsNuevo] = useState<Coords | null>(null);
  const [estadoUbic, setEstadoUbic] = useState<'' | 'buscando' | 'ok' | 'no'>('');
  useEffect(() => {
    setCoordsNuevo(null);
    if (!esLinkMaps(linkMaps)) { setEstadoUbic(''); return; }
    setEstadoUbic('buscando');
    let vigente = true;
    const t = setTimeout(() => {
      resolverCoordenadas(linkMaps).then(c => {
        if (!vigente) return;
        setCoordsNuevo(c);
        setEstadoUbic(c ? 'ok' : 'no');
      });
    }, 500);
    return () => { vigente = false; clearTimeout(t); };
  }, [linkMaps]);


  // Actualizar hora estimada por defecto al cambiar de turno (no al abrir: así se respeta la hora pegada)
  const primerTurno = useRef(true);
  useEffect(() => {
    if (primerTurno.current) { primerTurno.current = false; return; }
    const horas = HORAS_POR_TURNO[horario];
    if (horas && horas.length > 0) {
      setHoraEstimada(horas[0]);
    }
  }, [horario]);

  // Búsqueda inteligente de cliente con debounce de 350ms
  useEffect(() => {
    const cleanTel = telefono.replace(/\D/g, '');
    if (cleanTel.length >= 6) {
      const t = setTimeout(async () => {
        const c = await buscarClientePorTelefono(cleanTel);
        if (c) {
          setClienteEncontrado(true);
          if (!clienteNombre) setClienteNombre(c.nombre);
          if (c.distrito && !borrador?.distrito) setDistrito(c.distrito);
          if (c.direccion && !direccion) setDireccion(c.direccion);
        } else {
          setClienteEncontrado(false);
        }
      }, 350);
      return () => clearTimeout(t);
    } else {
      setClienteEncontrado(false);
    }
  }, [telefono]);

  // Manejo de ítems
  const handleAddItem = () => {
    const curCat = catalogo[0] || CATALOGO_DEFAULT[0];
    const defaultSub = curCat?.subcategorias?.[0] || { id: "sub-custom", nombre: "Servicio", tipo_medida: "unidad", precio_sugerido: 100 };
    setItems(prev => [
      ...prev,
      {
        categoria_id: curCat?.id || "cat-general",
        categoria_nombre: curCat?.nombre || "General",
        subcategoria_id: defaultSub.id,
        subcategoria_nombre: defaultSub.nombre,
        tipo_medida: defaultSub.tipo_medida,
        valor_editable: 1,
        precio: defaultSub.precio_sugerido,
        puntos: puntosDeSubcategoria(defaultSub as any)
      }
    ]);
  };

  const handleRemoveItem = (index: number) => {
    if (items.length <= 1) return;
    setItems(prev => prev.filter((_, i) => i !== index));
  };

  const handleItemChange = (index: number, updates: Partial<ItemServicio>) => {
    setItems(prev => prev.map((item, i) => i === index ? { ...item, ...updates } : item));
  };

  // El precio de cada ítem es el total de esa línea: precio por unidad × cantidad (o × m²).
  const redondear = (n: number) => Math.round(n * 100) / 100;
  const unitarioDe = (it: ItemServicio) =>
    it.precio_unitario ?? (Number(it.precio) || 0) / (Number(it.valor_editable) || 1);

  /** Cambiar la cantidad recalcula el precio de la línea. Vacío mientras se escribe = no cambia el precio. */
  const cambiarCantidad = (index: number, texto: string) => {
    setItems(prev => prev.map((it, i) => {
      if (i !== index) return it;
      const unit = unitarioDe(it);
      const q = parseFloat(texto.replace(',', '.'));
      if (!texto.trim() || !(q > 0)) return { ...it, valor_editable: 0, precio_unitario: unit };
      return { ...it, valor_editable: q, precio_unitario: unit, precio: redondear(unit * q) };
    }));
  };

  /** Cambiar el precio de la línea actualiza el precio por unidad (para la próxima vez que cambie la cantidad). */
  const cambiarPrecio = (index: number, texto: string) => {
    setItems(prev => prev.map((it, i) => {
      if (i !== index) return it;
      const p = Number(texto) || 0;
      return { ...it, precio: p, precio_unitario: p / (Number(it.valor_editable) || 1) };
    }));
  };

  // Cálculos de totales
  const subtotal = useMemo(() => {
    return items.reduce((acc, item) => acc + (Number(item.precio) || 0), 0);
  }, [items]);

  const descNumber = Number(descuento) || 0;
  const descuentoItems = Math.min(Math.max(descNumber, 0), subtotal);
  const totalCalculado = Math.max(0, subtotal - descuentoItems);

  // Total y puntos se pueden fijar a mano (null = se calculan solos)
  const [totalManual, setTotalManual] = useState<string | null>(null);
  const [puntosManual, setPuntosManual] = useState<string | null>(null);
  const total = totalManual !== null ? Math.max(0, Number(totalManual) || 0) : totalCalculado;
  // Si el total a mano es menor que los ítems, la diferencia queda como descuento
  const descuentoAplicado = totalManual !== null ? Math.max(0, Math.round((subtotal - total) * 100) / 100) : descuentoItems;
  const puntosCalculados = puntosDeServicio({ items, precio_final: total }, catalogo);
  const puntos = puntosManual !== null ? Math.max(0, Number(puntosManual) || 0) : puntosCalculados;
  const pagoPorPunto = getPagoPorPunto();

  // Un servicio tiene un solo operario (se guarda solo uno). Antes se podían marcar varios y se guardaba
  // el primero que se marcó: si ya venía uno marcado (por ejemplo al tocar una casilla del tablero)
  // y se elegía otro, el servicio quedaba con el primero. Ahora elegir uno reemplaza al anterior.
  const toggleOperario = (id: string) => {
    setOperariosSeleccionados(prev => (prev.includes(id) ? [] : [id]));
  };

  // Regla de corte a las 18:00
  const advertenciaCorte = corteAsignacionYaPaso(fecha);

  // Guardar servicio
  // Resumen del detalle concatenado
  // Si los ítems siguen tal cual se leyeron de la plantilla, el servicio se escribe como venía
  // ("8 sillas + 3 puff"); si se cambiaron, se arma con la cantidad de cada ítem ("8 sillas + 4 puff")
  const detalleTexto = useMemo(() => {
    const leidos = desdePlantilla?.items;
    const igualQuePlantilla = Boolean(
      borrador?.servicio && leidos && !desdePlantilla?.sinEncontrar.length &&
      leidos.length === items.length &&
      leidos.every((l, k) => items[k].subcategoria_id === l.subcategoria_id && Number(items[k].valor_editable) === Number(l.valor_editable))
    );
    return igualQuePlantilla ? borrador!.servicio!.trim() : items.map(it => {
      const cant = Number(it.valor_editable) || 1;
      if (it.tipo_medida && it.tipo_medida !== 'unidad' && cant > 1) {
        return `${it.subcategoria_nombre} (${cant} ${it.tipo_medida})`;
      }
      return cantidadYNombre(cant, it.subcategoria_nombre);
    }).join(' + ');
  }, [items, desdePlantilla, borrador]);

  // Ya agendado ese día con la misma dirección y los mismos ítems
  const duplicados = useMemo(
    () => buscarDuplicados({ fecha, direccion, servicio_detalle: detalleTexto }, serviciosDelDia),
    [fecha, direccion, detalleTexto, serviciosDelDia]
  );
  const [confirmarDuplicado, setConfirmarDuplicado] = useState<null | boolean>(null); // valor = compartirDirecto pendiente

  const handleGuardar = async (compartirDirecto: boolean, aunqueDuplicado = false) => {
    setErrorMsg('');
    if (duplicados.length && !aunqueDuplicado) {
      setConfirmarDuplicado(compartirDirecto);
      return;
    }
    setConfirmarDuplicado(null);
    if (!clienteNombre.trim()) {
      setErrorMsg('El nombre del cliente es obligatorio');
      return;
    }
    const malHora = problemaHoraTurno(horario, horaEstimada);
    if (malHora) {
      setErrorMsg(malHora);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    if (!telefono.trim() || telefono.replace(/\D/g, '').length < 6) {
      setErrorMsg('Ingresa un teléfono válido de 9 dígitos');
      return;
    }
    if (!direccion.trim()) {
      setErrorMsg('La dirección es obligatoria');
      return;
    }

    setGuardando(true);

    // Agenda rápida aprende: si corrigieron un ítem reconocido, lo escrito queda como etiqueta del correcto
    try {
      for (const it of items) {
        if (it.texto_plantilla && it.sub_reconocido && it.subcategoria_id && it.subcategoria_id !== it.sub_reconocido) {
          aprenderEtiqueta(it.subcategoria_id, it.texto_plantilla, it.sub_reconocido);
        }
      }
      // Un solo texto sin reconocer y un solo ítem puesto a mano: ese ítem era lo que decía el texto
      const sinEnc = desdePlantilla?.sinEncontrar || [];
      const aMano = items.filter(it => !it.texto_plantilla && it.subcategoria_id);
      if (sinEnc.length === 1 && aMano.length === 1 && aMano[0].subcategoria_id !== primerSub.id) {
        aprenderEtiqueta(aMano[0].subcategoria_id!, sinEnc[0].replace(/^\s*\d+\s+/, '').replace(/\s*x\s*\d+\s*$/i, ''));
      }
    } catch { /* aprender es opcional */ }

    try {
      const empresaActual = EMPRESAS_DEFAULT.find(e => e.id === empresaId);
      const canalActual = CANALES_DEFAULT.find(c => c.id === canalOrigenId);
      const esTaxi = movilidad.toUpperCase().includes('TAXI');

      const payload = {
        cliente_nombre: clienteNombre.trim(),
        telefono: telefono.trim(),
        telefono_secundario: telefonoSecundario.trim(),
        empresa_id: empresaId,
        empresa_nombre: empresaActual?.nombre || 'SUMAQ',
        empresa_color: empresaActual?.color || '#00CED1',
        canal_origen_id: canalOrigenId,
        canal_origen_nombre: canalActual?.nombre || 'WhatsApp',
        distrito,
        direccion: direccion.trim(),
        referencia: referencia.trim(),
        link_maps: linkMaps.trim(),
        ...(coordsNuevo || {}),
        fecha,
        horario,
        hora_estimada: horaEstimada,
        servicio_detalle: detalleTexto,
        items: items.map(({ texto_plantilla: _t, sub_reconocido: _s, ...it }) => ({ ...it, valor_editable: Number(it.valor_editable) || 1 })),
        precio_final: total,
        descuento: descuentoAplicado,
        ...(puntosManual !== null ? { puntos_manual: puntos } : {}),
        metodo_pago: metodoPago,
        es_taxi: esTaxi,
        vehiculo_id: esTaxi ? undefined : vehiculoId || undefined,
        van_nombre: esTaxi ? (movilidad || 'TAXI 1') : (movilidad === 'Sin movilidad' ? '' : movilidad),
        comentarios: comentarios.trim(),
        estado: 'PENDIENTE' as const
      };

      const saved = await saveServicioAgenda(payload, operariosSeleccionados);

      // Traer operarios completos para la vista y compartir
      const opsCompletos = operariosDisponibles.filter(o => 
        operariosSeleccionados.includes(o.id)
      );

      confetti({ particleCount: 50, spread: 70, origin: { y: 0.7 } });
      onSuccess({ ...saved, operarios: opsCompletos }, compartirDirecto);
    } catch (e: any) {
      setErrorMsg(e.message || 'Error al guardar el servicio');
    } finally {
      setGuardando(false);
    }
  };

  // El servicio ya existe (aviso de duplicado): en vez de crear otro, se pasa ese al operario, turno y hora de este formulario
  const pasarExistente = async (d: ServicioAgenda) => {
    const malHora = problemaHoraTurno(horario, horaEstimada);
    if (malHora) { setConfirmarDuplicado(null); setErrorMsg(malHora); window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
    setGuardando(true);
    try {
      const opIds = operariosSeleccionados.slice(0, 1);
      await updateServicio(d.id, { horario, hora_estimada: horaEstimada, operario_ids: opIds });
      setConfirmarDuplicado(null);
      onSuccess({ ...d, horario, hora_estimada: horaEstimada, operario_ids: opIds, operarios: operariosDisponibles.filter(o => opIds.includes(o.id)) }, false);
    } catch (e: any) {
      setErrorMsg(e.message || 'No se pudo mover el servicio');
    } finally {
      setGuardando(false);
    }
  };
  const nombreOperarioDe = (d: ServicioAgenda) => {
    const id = d.operario_ids?.[0] || d.operario_id;
    const op = operariosDisponibles.find(o => o.id === id) || d.operarios?.[0];
    return op ? (op.nombres || op.nombre_completo || 'Operario') : 'Sin operario';
  };
  const opElegido = operariosDisponibles.find(o => o.id === operariosSeleccionados[0]);

  // Sugerencia por cercanía: a quién le alarga menos el recorrido del día
  // Km y minutos por calles (OpenRouteService) entre las direcciones con ubicación exacta del día
  const ubicNuevo = { distrito, link_maps: linkMaps, ...(coordsNuevo || {}) };
  const puntosDia = useMemo(
    () => (sugerirActivo ? coordenadasDelDia(ubicNuevo, serviciosDelDia) : []),
    [sugerirActivo, distrito, linkMaps, coordsNuevo, serviciosDelDia] // eslint-disable-line react-hooks/exhaustive-deps
  );
  const [matriz, setMatriz] = useState<{ puntos: Coords[]; m: MatrizDistancias } | null>(null);
  useEffect(() => {
    if (puntosDia.length < 2) { setMatriz(null); return; }
    let vigente = true;
    const t = setTimeout(() => {
      matrizDistancias(puntosDia).then(m => { if (vigente) setMatriz(m ? { puntos: puntosDia, m } : null); });
    }, 700);
    return () => { vigente = false; clearTimeout(t); };
  }, [puntosDia]);
  const distanciaReal = useMemo<DistanciaReal | undefined>(() => {
    if (!matriz) return undefined;
    const idx = (c: Coords) => matriz.puntos.findIndex(p => Math.abs(p.lat - c.lat) < 1e-5 && Math.abs(p.lng - c.lng) < 1e-5);
    return (a, b) => {
      const i = idx(a);
      const j = idx(b);
      const km = i >= 0 && j >= 0 ? matriz.m.km[i]?.[j] : null;
      const min = i >= 0 && j >= 0 ? matriz.m.min[i]?.[j] : null;
      return typeof km === 'number' ? { km, min: typeof min === 'number' ? min : 0 } : null;
    };
  }, [matriz]);

  const sugerencias = useMemo(
    () => !sugerirActivo ? [] : sugerirOperarios({ fecha, horario, hora_estimada: horaEstimada, ...ubicNuevo }, serviciosDelDia, operariosDisponibles, distanciaReal),
    [sugerirActivo, fecha, horario, horaEstimada, distrito, linkMaps, coordsNuevo, serviciosDelDia, operariosDisponibles, distanciaReal] // eslint-disable-line react-hooks/exhaustive-deps
  );
  const sugeridos = sugerencias.filter(x => !x.ocupado && x.kmExtra !== null).slice(0, 3);
  const ocupadosEnTurno = new Set(sugerencias.filter(x => x.ocupado).map(x => x.operario.id));
  // Operarios marcados como "descansando" ese día en el tablero (se les puede agendar, pero con aviso)
  const descansanEseDia = new Set(descansanEl(fecha));

  return (
    <div className="pb-36 max-w-2xl mx-auto">
      {/* Header móvil */}
      <div className="sticky top-0 z-20 bg-[#0A0E11]/95 backdrop-blur-md px-4 py-3.5 border-b border-[#252D38] flex items-center justify-between">
        <div className="flex items-center gap-2">
          <button 
            type="button"
            onClick={onCancel}
            className="p-1.5 -ml-1.5 rounded-xl text-[#8A9BB0] hover:text-[#F0F4F8] hover:bg-[#181D22]"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div>
            <h2 className="text-base font-extrabold text-[#F0F4F8]">Crear Servicio</h2>
            {/* A quién y a qué hora se va a guardar, siempre a la vista (sobre todo si se abrió desde una casilla del tablero) */}
            <p className="text-[10px] font-bold text-[#8A9BB0]">
              {(() => {
                const op = operariosDisponibles.find(o => o.id === operariosSeleccionados[0]);
                const nombre = op ? (op.nombres || op.nombre_completo) : operariosSeleccionados.length ? 'Operario' : 'Sin operario';
                return `${nombre} · ${horario} · ${horaEstimada}`;
              })()}
            </p>
          </div>
        </div>

        <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-[#00CED1]/15 text-[#00CED1] border border-[#00CED1]/30">
          Android Touch
        </span>
      </div>

      <div className="p-4 space-y-4">
        {errorMsg && (
          <div className="p-3 bg-rose-950/80 border border-rose-800 text-rose-300 text-xs rounded-xl flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
            <span>{errorMsg}</span>
          </div>
        )}

        {borrador && (
          <div className="p-3 bg-emerald-950/60 border border-emerald-800 text-emerald-200 text-xs rounded-xl space-y-1.5">
            <div className="flex items-start gap-2">
              <Check className="w-4 h-4 shrink-0 text-emerald-400 mt-0.5" />
              <span>
                <b>Datos cargados:</b> {borrador.nombre}
                {borrador.telefono ? ` · ${borrador.telefono}` : ''}
                {borrador.distrito ? ` · ${borrador.distrito}` : ' · revisa el distrito'}
                {desdePlantilla?.items ? ` · ${desdePlantilla.items.length} servicio(s)` : ''}
                {borrador.precio ? ` · S/${borrador.precio}` : ''}.
                {' '}{desdePlantilla?.items
                  ? 'Revisa los servicios y guarda.'
                  : 'Enlaza la ubicación de Google Maps, elige el servicio, revisa fecha y turno, y guarda.'}
              </span>
            </div>
            {!borrador.telefono && (
              <p className="font-bold text-amber-300">⚠️ La plantilla no trae celular: escríbelo en Datos del Cliente.</p>
            )}
            {borrador.fecha && borrador.fecha < getTodayKey() && (
              <p className="font-bold text-amber-300">⚠️ La fecha pegada ya pasó ({borrador.fecha}). Revísala.</p>
            )}
            {desdePlantilla?.dudosos.map(d => (
              <p key={d} className="font-bold text-amber-300">⚠️ Se eligió "{d}": confirma si es el correcto.</p>
            ))}
            {desdePlantilla && desdePlantilla.sinEncontrar.length > 0 && (
              <p className="font-bold text-amber-300">
                ⚠️ No está en el catálogo: {desdePlantilla.sinEncontrar.join(', ')}. Agrégalo a mano y revisa el precio.
              </p>
            )}
          </div>
        )}

        {/* 1. SECCIÓN CLIENTE */}
        <div className="bg-[#181D22] p-4 rounded-2xl border border-[#252D38] space-y-3">
          <label className="text-[11px] font-black uppercase tracking-wider text-[#00CED1] flex items-center gap-1.5">
            <User className="w-3.5 h-3.5" />
            <span>1. Datos del Cliente</span>
          </label>

          {/* Teléfono móvil */}
          <div className="relative">
            <Phone className="w-4 h-4 text-[#8A9BB0] absolute left-3 top-3.5" />
            <input
              type="tel"
              placeholder="Teléfono móvil principal (9 dígitos) *"
              value={telefono}
              onChange={(e) => setTelefono(e.target.value.replace(/\D/g, '').slice(0, 9))}
              className="w-full pl-9 pr-3 py-2.5 text-xs font-bold bg-[#111418] border border-[#2E3847] rounded-xl text-[#F0F4F8] placeholder-[#4A5A70] focus:ring-1 focus:ring-[#00CED1] focus:outline-none"
            />
            {clienteEncontrado && (
              <span className="absolute right-3 top-2.5 text-[10px] font-bold text-emerald-400 bg-emerald-950/80 px-2 py-0.5 rounded-full border border-emerald-800 flex items-center gap-1">
                <Check className="w-3 h-3" />
                <span>Cliente existente</span>
              </span>
            )}
          </div>

          {/* Teléfono 2 / Opcional */}
          <div className="relative">
            <Phone className="w-4 h-4 text-[#8A9BB0] absolute left-3 top-3.5" />
            <input
              type="tel"
              placeholder="Teléfono 2 / Contacto opcional"
              value={telefonoSecundario}
              onChange={(e) => setTelefonoSecundario(e.target.value.replace(/\D/g, '').slice(0, 9))}
              className="w-full pl-9 pr-3 py-2.5 text-xs font-bold bg-[#111418] border border-[#2E3847] rounded-xl text-[#F0F4F8] placeholder-[#4A5A70] focus:ring-1 focus:ring-[#00CED1] focus:outline-none"
            />
          </div>

          {/* Nombre del cliente */}
          <input
            type="text"
            placeholder="Nombre completo del cliente *"
            value={clienteNombre}
            onChange={(e) => setClienteNombre(e.target.value)}
            className="w-full px-3 py-2.5 text-xs font-bold bg-[#111418] border border-[#2E3847] rounded-xl text-[#F0F4F8] placeholder-[#4A5A70] focus:ring-1 focus:ring-[#00CED1] focus:outline-none"
          />
        </div>

        {/* 2. SECCIÓN UBICACIÓN */}
        <div className="bg-[#181D22] p-4 rounded-2xl border border-[#252D38] space-y-3">
          <label className="text-[11px] font-black uppercase tracking-wider text-[#00CED1] flex items-center gap-1.5">
            <MapPin className="w-3.5 h-3.5" />
            <span>2. Ubicación del Servicio</span>
          </label>

          {/* Distrito */}
          <div className="space-y-1">
            <span className="text-[10px] font-bold text-[#8A9BB0]">Distrito:</span>
            <select
              value={distrito}
              onChange={(e) => setDistrito(e.target.value)}
              className="w-full px-3 py-2 text-xs font-bold bg-[#111418] border border-[#2E3847] rounded-xl text-[#F0F4F8] focus:ring-1 focus:ring-[#00CED1] focus:outline-none"
            >
              {DISTRITOS_LIMA.map(d => (
                <option key={d} value={d}>{d}</option>
              ))}
            </select>
          </div>

          {/* Dirección exacta */}
          <input
            type="text"
            placeholder="Dirección exacta (Calle, Av, Nro, Piso) *"
            value={direccion}
            onChange={(e) => setDireccion(e.target.value)}
            className="w-full px-3 py-2.5 text-xs font-semibold bg-[#111418] border border-[#2E3847] rounded-xl text-[#F0F4F8] placeholder-[#4A5A70] focus:ring-1 focus:ring-[#00CED1] focus:outline-none"
          />

          {/* Referencia */}
          <input
            type="text"
            placeholder="Referencia (opcional, ej. Frente al parque)"
            value={referencia}
            onChange={(e) => setReferencia(e.target.value)}
            className="w-full px-3 py-2 text-xs bg-[#111418] border border-[#252D38] rounded-xl text-[#F0F4F8] placeholder-[#4A5A70] focus:ring-1 focus:ring-[#00CED1] focus:outline-none"
          />

          {/* Link de Google Maps / GPS */}
          <input
            type="url"
            placeholder="Link de Google Maps / GPS (opcional, ej. https://maps.app.goo.gl/...)"
            value={linkMaps}
            onChange={(e) => setLinkMaps(extraerLinkMaps(e.target.value))}
            className="w-full px-3 py-2 text-xs bg-[#111418] border border-[#252D38] rounded-xl text-[#F0F4F8] placeholder-[#4A5A70] focus:ring-1 focus:ring-[#00CED1] focus:outline-none"
          />
          {!linkMaps.trim() && direccion.trim() && (
            <p className="text-[10px] font-bold text-amber-400">Sin link de ubicación: el operario buscará la dirección escrita y Maps puede dejarlo a la vuelta. Si puedes, pide al cliente su ubicación.</p>
          )}
          {!borrador && estadoUbic && (
            <p className={`text-[10px] font-bold ${estadoUbic === 'ok' ? 'text-emerald-400' : estadoUbic === 'no' ? 'text-[#8A9BB0]' : 'text-[#8A9BB0]'}`}>
              {estadoUbic === 'buscando' && 'Leyendo la ubicación del link…'}
              {estadoUbic === 'ok' && '📍 Ubicación exacta leída del link'}
              {estadoUbic === 'no' && 'No se pudo leer la ubicación exacta: se usará el distrito'}
            </p>
          )}
        </div>

        {/* 3. SECCIÓN PROGRAMACIÓN & HORARIOS */}
        <div className="bg-[#181D22] p-4 rounded-2xl border border-[#252D38] space-y-3">
          <label className="text-[11px] font-black uppercase tracking-wider text-[#00CED1] flex items-center gap-1.5">
            <Calendar className="w-3.5 h-3.5" />
            <span>3. Fecha y Horario</span>
          </label>

          {/* Selector de Fecha */}
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => setFecha(getTodayKey())}
              className={`py-2 px-2 text-xs font-bold rounded-xl border transition ${
                fecha === getTodayKey()
                  ? 'bg-[#00CED1] text-slate-950 border-[#00CED1]'
                  : 'bg-[#111418] text-[#8A9BB0] border-[#252D38] hover:text-[#F0F4F8]'
              }`}
            >
              Hoy
            </button>

            <button
              type="button"
              onClick={() => setFecha(getMananaKey())}
              className={`py-2 px-2 text-xs font-bold rounded-xl border transition ${
                fecha === getMananaKey()
                  ? 'bg-[#00CED1] text-slate-950 border-[#00CED1]'
                  : 'bg-[#111418] text-[#8A9BB0] border-[#252D38] hover:text-[#F0F4F8]'
              }`}
            >
              Mañana
            </button>

            <input
              type="date"
              value={fecha}
              onChange={(e) => setFecha(e.target.value)}
              className="py-1 px-1.5 bg-[#111418] text-[#F0F4F8] text-xs font-bold rounded-xl border border-[#252D38] text-center focus:outline-none"
            />
          </div>

          {/* Turno */}
          <div className="grid grid-cols-5 gap-1.5 pt-1">
            {TURNOS.map(t => (
              <button
                key={t}
                type="button"
                onClick={() => {
                  setHorario(t);
                  const firstHour = HORAS_POR_TURNO[t]?.[0];
                  if (firstHour) setHoraEstimada(firstHour);
                }}
                className={`py-2 px-1 text-[11px] font-black rounded-xl border transition flex items-center justify-center gap-1 whitespace-nowrap ${
                  horario === t
                    ? 'bg-[#1E2530] text-[#00CED1] border-[#00CED1]'
                    : 'bg-[#111418] text-[#8A9BB0] border-[#252D38] hover:bg-[#181D22]'
                }`}
              >
                <span>{t}</span>
              </button>
            ))}
          </div>

          {/* Hora Estimada de Llegada */}
          <div className="space-y-1.5 pt-1">
            <span className="text-[10px] font-bold text-[#8A9BB0] flex items-center gap-1">
              <Clock className="w-3 h-3 text-[#00CED1]" />
              <span>Hora de llegada estimada:</span>
            </span>
            <div className="space-y-1.5">
              <select
                value={HORAS_POR_TURNO[horario].includes(horaEstimada) ? horaEstimada : ''}
                onChange={(e) => {
                  if (e.target.value) setHoraEstimada(e.target.value);
                }}
                className="w-full px-3 py-2 text-xs font-bold bg-[#111418] border border-[#2E3847] rounded-xl text-[#00CED1] focus:ring-1 focus:ring-[#00CED1] focus:outline-none"
              >
                {HORAS_POR_TURNO[horario].map(h => (
                  <option key={h} value={h}>{h}</option>
                ))}
              </select>

              <input
                type="text"
                placeholder="O escribir rango manual (ej. 1:30pm - 2:30pm Aprox)"
                value={horaEstimada}
                onChange={(e) => setHoraEstimada(e.target.value)}
                className="w-full px-3 py-1.5 text-xs font-medium bg-[#111418] border border-[#252D38] rounded-xl text-[#F0F4F8] placeholder-[#4A5A70] focus:ring-1 focus:ring-[#00CED1] focus:outline-none"
              />
            </div>
          </div>

          {/* Advertencia de regla de corte 18:00 */}
          {advertenciaCorte && (
            <div className="p-2.5 bg-amber-950/70 border border-amber-800/80 rounded-xl text-[11px] text-amber-300 flex items-start gap-2">
              <Info className="w-4 h-4 shrink-0 text-amber-400 mt-0.5" />
              <span>
                Ya pasó el corte de las 18:00 de hoy — este servicio para mañana se asignará manualmente desde la agenda.
              </span>
            </div>
          )}
        </div>

        {/* Agenda rápida: enlazar la ubicación de Google Maps antes de elegir el servicio */}
        {borrador && (
          <div ref={seccionRapidaRef} className="scroll-mt-20 bg-[#181D22] p-4 rounded-2xl border border-[#00CED1]/40 space-y-2">
            <label className="text-[11px] font-black uppercase tracking-wider text-[#00CED1] flex items-center gap-1.5">
              <MapPin className="w-3.5 h-3.5" />
              <span>Ubicación en Google Maps</span>
            </label>
            <div className="flex gap-2">
              <input
                type="url"
                placeholder="Pega el link (https://maps.app.goo.gl/...)"
                value={linkMaps}
                onChange={(e) => setLinkMaps(extraerLinkMaps(e.target.value))}
                className="flex-1 min-w-0 px-3 py-2.5 text-xs font-semibold bg-[#111418] border border-[#2E3847] rounded-xl text-[#F0F4F8] placeholder-[#4A5A70] focus:ring-1 focus:ring-[#00CED1] focus:outline-none"
              />
              <button
                type="button"
                onClick={async () => {
                  try { setLinkMaps(extraerLinkMaps(await navigator.clipboard.readText())); } catch { /* sin permiso: se pega a mano */ }
                }}
                className="px-3 rounded-xl bg-[#00CED1]/15 border border-[#00CED1]/40 text-[#00CED1] text-xs font-black flex items-center gap-1 cursor-pointer"
              >
                <ClipboardPaste className="w-4 h-4" /> Pegar
              </button>
            </div>
            {linkMaps && (
              esLinkMaps(linkMaps) ? (
                <a href={linkMaps} target="_blank" rel="noreferrer" className="text-[11px] font-bold text-emerald-400 flex items-center gap-1">
                  <Check className="w-3.5 h-3.5" /> Link enlazado · abrir para comprobar <ExternalLink className="w-3 h-3" />
                </a>
              ) : (
                <p className="text-[11px] font-bold text-amber-400">Esto no parece un link de Google Maps.</p>
              )
            )}
            {!linkMaps.trim() && direccion.trim() && (
              <p className="text-[10px] font-bold text-amber-400">Sin link de ubicación: el operario buscará la dirección escrita y Maps puede dejarlo a la vuelta. Si puedes, pide al cliente su ubicación.</p>
            )}
            {estadoUbic && (
              <p className={`text-[10px] font-bold ${estadoUbic === 'ok' ? 'text-emerald-400' : estadoUbic === 'no' ? 'text-[#8A9BB0]' : 'text-[#8A9BB0]'}`}>
                {estadoUbic === 'buscando' && 'Leyendo la ubicación del link…'}
                {estadoUbic === 'ok' && '📍 Ubicación exacta leída del link'}
                {estadoUbic === 'no' && 'No se pudo leer la ubicación exacta: se usará el distrito'}
              </p>
            )}
            <p className="text-[10px] text-[#8A9BB0]">Opcional. Se enviará debajo de la dirección.</p>
          </div>
        )}

        {/* 4. SECCIÓN SERVICIOS E ÍTEMS MULTI-ITEM */}
        <div className="bg-[#181D22] p-4 rounded-2xl border border-[#252D38] space-y-3.5">
          <div className="flex items-center justify-between">
            <label className="text-[11px] font-black uppercase tracking-wider text-[#00CED1] flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5" />
              <span>4. Servicios a Realizar ({items.length})</span>
            </label>

            <button
              type="button"
              onClick={handleAddItem}
              className="text-xs font-bold text-[#00CED1] hover:underline flex items-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>+ Agregar ítem</span>
            </button>
          </div>

          {/* Lista de Ítems */}
          <div className="space-y-3">
            {items.map((item, idx) => (
              <div 
                key={idx} 
                className="bg-[#111418] p-3 rounded-xl border border-[#252D38] space-y-2.5 relative"
              >
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-black text-[#8A9BB0]">
                    Ítem #{idx + 1}
                  </span>
                  {items.length > 1 && (
                    <button
                      type="button"
                      onClick={() => handleRemoveItem(idx)}
                      className="text-rose-400 hover:text-rose-300 p-1"
                      title="Eliminar ítem"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {/* Subcategoría / Servicio */}
                <select
                  value={item.subcategoria_id}
                  onChange={(e) => {
                    const subId = e.target.value;
                    let foundSub: any = null;
                    let foundCat: any = null;
                    for (const cat of catalogo) {
                      const s = cat.subcategorias.find(x => x.id === subId);
                      if (s) {
                        foundSub = s;
                        foundCat = cat;
                        break;
                      }
                    }
                    if (foundSub) {
                      handleItemChange(idx, {
                        subcategoria_id: foundSub.id,
                        subcategoria_nombre: foundSub.nombre,
                        categoria_id: foundCat?.id,
                        categoria_nombre: foundCat?.nombre,
                        tipo_medida: foundSub.tipo_medida,
                        precio: redondear((Number(foundSub.precio_sugerido) || 0) * (Number(item.valor_editable) || 1)),
                        precio_unitario: Number(foundSub.precio_sugerido) || 0,
                        puntos: puntosDeSubcategoria(foundSub)
                      });
                    }
                  }}
                  className="w-full px-2.5 py-2 text-xs font-bold bg-[#181D22] border border-[#2E3847] rounded-xl text-[#F0F4F8] focus:outline-none"
                >
                  {catalogo.map(cat => (
                    <optgroup key={cat.id} label={cat.nombre}>
                      {cat.subcategorias.map(sub => (
                        <option key={sub.id} value={sub.id}>
                          {sub.nombre} (Sugerido: S/ {sub.precio_sugerido})
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>

                {/* Precio y medida */}
                <div className="grid grid-cols-2 gap-2 pt-0.5">
                  {item.tipo_medida && item.tipo_medida !== 'unidad' ? (
                    <div>
                      <span className="text-[10px] text-[#8A9BB0] block capitalize">
                        {item.tipo_medida}:
                      </span>
                      <input
                        type="number"
                        min="1"
                        inputMode="decimal"
                        value={item.valor_editable === 0 ? '' : item.valor_editable || 1}
                        onChange={(e) => cambiarCantidad(idx, e.target.value)}
                        onBlur={() => { if (!item.valor_editable) cambiarCantidad(idx, '1'); }}
                        className="w-full px-2.5 py-1.5 text-xs font-bold bg-[#181D22] border border-[#2E3847] rounded-lg text-[#F0F4F8]"
                      />
                    </div>
                  ) : (
                    <div>
                      <span className="text-[10px] text-[#8A9BB0] block">Cantidad:</span>
                      <input
                        type="number"
                        min="1"
                        inputMode="decimal"
                        value={item.valor_editable === 0 ? '' : item.valor_editable || 1}
                        onChange={(e) => cambiarCantidad(idx, e.target.value)}
                        onBlur={() => { if (!item.valor_editable) cambiarCantidad(idx, '1'); }}
                        className="w-full px-2.5 py-1.5 text-xs font-bold bg-[#181D22] border border-[#2E3847] rounded-lg text-[#F0F4F8]"
                      />
                    </div>
                  )}

                  <div>
                    <span className="text-[10px] text-[#8A9BB0] block">Precio total (S/):</span>
                    <input
                      type="number"
                      step="1"
                      value={item.precio}
                      onChange={(e) => cambiarPrecio(idx, e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs font-black bg-[#181D22] border border-[#2E3847] rounded-lg text-[#00CED1]"
                    />
                    {(Number(item.valor_editable) || 1) !== 1 && (
                      <span className="text-[10px] text-[#8A9BB0] block mt-0.5">
                        {item.valor_editable} × S/ {redondear(unitarioDe(item))}
                        {item.tipo_medida && item.tipo_medida !== 'unidad' ? ` por ${item.tipo_medida}` : ' c/u'}
                      </span>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* Descuento */}
          <div className="pt-1 flex items-center justify-between gap-3 border-t border-[#252D38]">
            <span className="text-xs font-bold text-[#8A9BB0]">Descuento especial (S/):</span>
            <input
              type="number"
              min="0"
              placeholder="0"
              value={descuento}
              onChange={(e) => setDescuento(e.target.value)}
              className="w-24 py-1 px-2 text-xs font-bold bg-[#111418] border border-[#2E3847] rounded-xl text-center text-rose-400 focus:outline-none"
            />
          </div>
        </div>

        {/* 5. SECCIÓN PAGO Y TOTALES */}
        <div className="bg-[#181D22] p-4 rounded-2xl border border-[#252D38] space-y-3">
          <label className="text-[11px] font-black uppercase tracking-wider text-[#00CED1] flex items-center gap-1.5">
            <DollarSign className="w-3.5 h-3.5" />
            <span>5. Método de Pago y Total</span>
          </label>

          <div className="grid grid-cols-3 gap-2">
            {(['Yape', 'Plin', 'Efectivo', 'Transferencia', 'Tarjeta', 'Link'] as MetodoPago[]).map(m => (
              <button
                key={m}
                type="button"
                onClick={() => setMetodoPago(m)}
                className={`py-2 px-2 text-xs font-bold rounded-xl border transition ${
                  metodoPago === m
                    ? 'bg-[#00CED1] text-slate-950 border-[#00CED1]'
                    : 'bg-[#111418] text-[#8A9BB0] border-[#252D38] hover:bg-[#1E2530]'
                }`}
              >
                {m}
              </button>
            ))}
          </div>

          {/* Resumen de cobro */}
          <div className="bg-[#111418] p-3 rounded-xl border border-[#252D38] space-y-1 text-xs">
            <div className="flex justify-between text-[#8A9BB0]">
              <span>Subtotal ítems:</span>
              <span>S/ {formatMontoSoles(subtotal)}</span>
            </div>
            {descuentoAplicado > 0 && (
              <div className="flex justify-between text-rose-400">
                <span>Descuento aplicado:</span>
                <span>- S/ {formatMontoSoles(descuentoAplicado)}</span>
              </div>
            )}
            <div className="flex items-center justify-between gap-2 text-base font-black text-[#F0F4F8] pt-1.5 border-t border-[#252D38]">
              <span>Total a cobrar:</span>
              <span className="flex items-center gap-1 text-[#00CED1]">
                S/
                <input
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="1"
                  aria-label="Total a cobrar"
                  value={totalManual ?? String(Math.round(totalCalculado * 100) / 100)}
                  onChange={e => setTotalManual(e.target.value)}
                  className={`w-28 px-2 py-1 text-right text-base font-black bg-[#181D22] border rounded-lg text-[#00CED1] focus:outline-none ${totalManual !== null ? 'border-[#00CED1]' : 'border-[#2E3847]'}`}
                />
              </span>
            </div>
            {totalManual !== null && (
              <button type="button" onClick={() => setTotalManual(null)} className="text-[10px] font-bold text-[#8A9BB0] underline cursor-pointer">
                Total editado a mano · volver al calculado (S/ {formatMontoSoles(totalCalculado)})
              </button>
            )}

            {/* Puntos que gana el operario por este servicio (para su sueldo) */}
            <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-[#252D38]">
              <span className="text-xs font-bold text-[#8A9BB0]">
                Puntos para el operario
                <span className="block text-[10px] font-semibold text-amber-400">= S/ {formatMontoSoles(puntos * pagoPorPunto)} de sueldo</span>
              </span>
              <input
                type="number"
                inputMode="decimal"
                min="0"
                step="0.5"
                aria-label="Puntos para el operario"
                value={puntosManual ?? String(puntosCalculados)}
                onChange={e => setPuntosManual(e.target.value)}
                className={`w-20 px-2 py-1 text-right text-sm font-black bg-[#181D22] border rounded-lg text-amber-400 focus:outline-none ${puntosManual !== null ? 'border-amber-400' : 'border-[#2E3847]'}`}
              />
            </div>
            {puntosManual !== null && (
              <button type="button" onClick={() => setPuntosManual(null)} className="text-[10px] font-bold text-[#8A9BB0] underline cursor-pointer">
                Puntos editados a mano · volver al calculado ({puntosCalculados})
              </button>
            )}
          </div>
        </div>

        {/* 6. SECCIÓN ASIGNACIÓN DE PERSONAL (2do Supabase) */}
        <div className="bg-[#181D22] p-4 rounded-2xl border border-[#252D38] space-y-3">
          <div className="flex items-center justify-between">
            <label className="text-[11px] font-black uppercase tracking-wider text-[#00CED1] flex items-center gap-1.5">
              <Users className="w-3.5 h-3.5" />
              <span>6. Personal Asignado ({operariosSeleccionados.length})</span>
            </label>
            <span className="text-[10px] text-[#8A9BB0]">2do Supabase</span>
          </div>

          {sugeridos.length > 0 && (
            <div className="rounded-xl bg-[#00CED1]/5 border border-[#00CED1]/30 p-2.5 space-y-1.5">
              <p className="text-[10px] font-black uppercase tracking-wider text-[#00CED1] flex items-center gap-1">
                <Navigation className="w-3 h-3" /> Sugerencia por cercanía
              </p>
              {sugeridos.map((sg, i) => {
                const elegido = operariosSeleccionados.includes(sg.operario.id);
                return (
                  <button
                    key={sg.operario.id}
                    type="button"
                    onClick={() => toggleOperario(sg.operario.id)}
                    className={`w-full text-left px-2.5 py-2 rounded-lg border flex items-center gap-2 cursor-pointer active:scale-[0.99] ${
                      elegido ? 'bg-[#00CED1]/15 border-[#00CED1]' : 'bg-[#111418] border-[#252D38]'
                    }`}
                  >
                    <span className="text-[11px] font-black text-[#00CED1] w-4">{i + 1}</span>
                    <span className="flex-1 min-w-0">
                      <span className="block text-xs font-black text-[#F0F4F8] truncate">
                        {sg.operario.nombres || sg.operario.nombre_completo}
                        <span className="ml-1.5 text-[10px] font-bold text-[#8A9BB0]">
                          {sg.serviciosDelDia} servicio{sg.serviciosDelDia === 1 ? '' : 's'} ese día
                        </span>
                      </span>
                      <span className="block text-[10px] text-[#8A9BB0]">{sg.motivo}</span>
                      {sg.justo && <span className="block text-[10px] font-bold text-amber-400">⚠️ Va justo de tiempo entre turnos</span>}
                    </span>
                    <span className="text-right whitespace-nowrap">
                      <span className="block text-[11px] font-black text-emerald-400">+{Math.round(sg.kmExtra ?? 0)} km</span>
                      {sg.porCalles && <span className="block text-[9px] font-bold text-[#8A9BB0]">por calles</span>}
                    </span>
                    {elegido && <Check className="w-4 h-4 text-[#00CED1] shrink-0" />}
                  </button>
                );
              })}
              <p className="text-[10px] text-[#4A5A70]">
                Km extra que le suma a su recorrido del día: por calles cuando hay ubicación exacta; si no, aproximado por distrito.
              </p>
            </div>
          )}

          <p className="text-[11px] text-[#8A9BB0]">
            Toca a los colaboradores que asistirán:
          </p>

          <div className="flex flex-wrap gap-1.5 pt-1">
            {operariosDisponibles.map(op => {
              const selected = operariosSeleccionados.includes(op.id);
              return (
                <button
                  key={op.id}
                  type="button"
                  onClick={() => toggleOperario(op.id)}
                  className={`py-1.5 px-3 rounded-xl text-xs font-bold flex items-center gap-2 border transition active:scale-95 ${
                    selected
                      ? 'bg-[#00CED1] text-slate-950 border-[#00CED1] shadow-xs'
                      : 'bg-[#111418] text-[#8A9BB0] border-[#252D38] hover:text-[#F0F4F8]'
                  }`}
                >
                  <span
                    className="w-2.5 h-2.5 rounded-full"
                    style={{ backgroundColor: selected ? '#0A0E11' : (op.color || '#00CED1') }}
                  />
                  <span>{op.nombres || op.nombre_completo}</span>
                  <span className={`text-[10px] ${selected ? 'text-slate-800' : 'text-[#4A5A70]'}`}>
                    ({op.rol || 'Operario'})
                  </span>
                  {ocupadosEnTurno.has(op.id) && (
                    <span className={`text-[10px] font-black ${selected ? 'text-red-900' : 'text-amber-400'}`}>· ocupado en ese turno</span>
                  )}
                  {descansanEseDia.has(op.id) && (
                    <span className={`text-[10px] font-black ${selected ? 'text-red-900' : 'text-amber-400'}`}>· 😴 descansa ese día</span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

                {/* 7. SECCIÓN FLOTA / MOVILIDAD */}
        <div className="bg-[#181D22] p-4 rounded-2xl border border-[#252D38] space-y-3">
          <label className="text-[11px] font-black uppercase tracking-wider text-[#00CED1] flex items-center gap-1.5">
            <Truck className="w-3.5 h-3.5" />
            <span>7. Movilidad (Taxi o Van)</span>
          </label>

          <div className="space-y-1.5">
            <select
              value={movilidad}
              onChange={(e) => setMovilidad(e.target.value)}
              className="w-full px-3 py-2.5 text-xs font-black bg-[#111418] border border-[#2E3847] rounded-xl text-[#F0F4F8] focus:border-[#00CED1] focus:outline-none cursor-pointer"
            >
              <option value="">-- Sin movilidad asignada aún --</option>
              <optgroup label="Taxi (grupo o solo)">
                <option value="SOLO">🚶🏻 SOLO</option>
                {[1, 2, 3, 4, 5, 6, 7, 8].map(n => (<option key={n} value={`TAXI ${n}`}>🚖 GRUPO {n}</option>))}
              </optgroup>
              <optgroup label="Vans de la flota (Choferes)">
                {vans.map(v => (
                  <option key={v.id} value={v.nombre}>{v.nombre}</option>
                ))}
              </optgroup>
              <option value="Sin movilidad">Sin movilidad</option>
            </select>
          </div>
        </div>

        {/* 8. SECCIÓN OBSERVACIONES */}
        <div className="bg-[#181D22] p-4 rounded-2xl border border-[#252D38] space-y-2">
          <label className="text-[11px] font-black uppercase tracking-wider text-[#8A9BB0]">
            8. Observaciones / Comentarios
          </label>
          <input
            type="text"
            placeholder="Notas opcionales sobre el servicio o cliente..."
            value={comentarios}
            onChange={(e) => setComentarios(e.target.value)}
            className="w-full px-3 py-2 text-xs bg-[#111418] border border-[#252D38] rounded-xl text-[#F0F4F8] placeholder-[#4A5A70] focus:ring-1 focus:ring-[#00CED1] focus:outline-none"
          />
        </div>
      </div>

      {/* Confirmación al guardar un posible duplicado */}
      {confirmarDuplicado !== null && (
        <div className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center bg-black/75" onClick={() => setConfirmarDuplicado(null)}>
          <div className="w-full sm:max-w-md bg-[#181D22] border border-red-800 rounded-t-3xl sm:rounded-2xl p-4 space-y-3" onClick={e => e.stopPropagation()}>
            <h3 className="text-sm font-black text-red-300">⚠️ ¿Servicio duplicado?</h3>
            <p className="text-xs text-[#F0F4F8]">
              Ya hay {duplicados.length === 1 ? 'un servicio' : `${duplicados.length} servicios`} el {fecha.split('-').reverse().join('/')} con la misma dirección y los mismos ítems:
            </p>
            <div className="space-y-1">
              {duplicados.map(d => (
                <div key={d.id} className="text-[11px] text-[#8A9BB0] bg-[#111418] rounded-lg px-2.5 py-1.5 border border-[#252D38] space-y-1.5">
                  <p>
                    <b className="text-[#F0F4F8]">{d.cliente_nombre}</b> · {d.servicio_detalle || 'servicio'} · S/ {formatMontoSoles(Number(d.precio_final) || 0)}
                  </p>
                  {/* Dónde está ahora (operario, turno y hora), para encontrarlo en el tablero */}
                  <p className="font-bold text-amber-300">
                    Está en: {nombreOperarioDe(d)} · {normalizarTurno(d.horario, d.hora_estimada)}{d.hora_estimada ? ` · ${d.hora_estimada}` : ''}
                  </p>
                  {problemaHoraTurno(d.horario, d.hora_estimada || '') && (
                    <p className="text-red-400 font-bold">⚠️ Su hora no cuadra con su turno: por eso puede no verse donde se agendó.</p>
                  )}
                  <button
                    type="button"
                    disabled={guardando}
                    onClick={() => pasarExistente(d)}
                    className="w-full py-2 rounded-lg bg-[#00CED1] text-slate-950 text-[11px] font-black cursor-pointer disabled:opacity-50"
                  >
                    Pasar este a {opElegido ? (opElegido.nombres || opElegido.nombre_completo) : 'sin operario'} · {horario} · {horaEstimada}
                  </button>
                </div>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-2 pt-1">
              <button type="button" onClick={() => setConfirmarDuplicado(null)} className="py-3 rounded-xl bg-[#111418] border border-[#2E3847] text-[#F0F4F8] text-xs font-black cursor-pointer">
                No, revisar
              </button>
              <button type="button" onClick={() => handleGuardar(confirmarDuplicado, true)} className="py-3 rounded-xl bg-red-600 text-white text-xs font-black cursor-pointer">
                Agendar igual
              </button>
            </div>
          </div>
        </div>
      )}

      {/* =========================================================================
          BOTONES INFERIORES FIJOS (REQUISITO FUNDAMENTAL DEL SISTEMA)
          1. "Guardar y compartir agenda"
          2. "Solo guardar"
         ========================================================================= */}
      <div className="fixed bottom-0 left-0 right-0 z-30 p-3.5 bg-[#0A0E11]/95 backdrop-blur-md border-t border-[#252D38] shadow-2xl max-w-lg mx-auto safe-area-bottom">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {/* Botón 1: Guardar y compartir agenda */}
          <button
            type="button"
            disabled={guardando}
            onClick={() => handleGuardar(true)}
            className="w-full py-3.5 px-4 bg-gradient-to-r from-emerald-600 to-teal-500 hover:brightness-110 active:scale-98 disabled:opacity-50 text-slate-950 font-black text-xs rounded-xl flex items-center justify-center gap-2 shadow-lg shadow-emerald-500/20 transition cursor-pointer"
          >
            <Send className="w-4 h-4 shrink-0" />
            <span>{guardando ? 'Guardando...' : 'Guardar y compartir agenda'}</span>
          </button>

          {/* Botón 2: Solo guardar */}
          <button
            type="button"
            disabled={guardando}
            onClick={() => handleGuardar(false)}
            className="w-full py-3 px-4 bg-[#1E2530] hover:bg-[#252D38] active:scale-98 disabled:opacity-50 text-[#F0F4F8] font-bold text-xs rounded-xl border border-[#2E3847] flex items-center justify-center gap-2 transition cursor-pointer"
          >
            <Save className="w-4 h-4 shrink-0 text-[#00CED1]" />
            <span>Solo guardar</span>
          </button>
        </div>
      </div>
    </div>
  );
};

