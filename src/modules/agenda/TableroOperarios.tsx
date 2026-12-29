import React, { useEffect, useMemo, useRef, useState } from 'react';
import { X, Plus, ChevronLeft, ChevronRight, Move, UserX, Check } from 'lucide-react';
import type { Operario, ServicioAgenda, TurnoHorario } from '../../types';
import { updateServicioOperario } from '../../integrations/supabase-main/services';
import { ordenarOperarios } from '../../integrations/supabase-operators/operators';
import { calcularAlertas, ESTADO_INFO, siguienteEstado, aplicarEstado } from '../../utils/estadoAgenda';
import type { EstadoServicio } from '../../types';
import { ordenTurno, formatMontoSoles, getTodayKey, TURNOS, HORA_TURNO } from '../../utils/businessRules';
import { descansanEl, marcarDescanso } from '../../utils/descansos';
import { EVENTO_CONFIG, sincronizarConfig } from '../../integrations/supabase-main/config';

// =========================================================================
// MODO TABLERO: un tablero por operario con su ruta del día.
// Cada tablero tiene un lugar fijo por turno: el turno sin servicio se ve vacío (disponible).
// Mantén pulsado un servicio y arrástralo a otro tablero para reasignarlo: cae en su mismo turno.
// Si hay varios en un turno se pueden ordenar entre ellos. El orden es solo visual (no cambia
// nada del servicio) y se guarda en este celular.
// Mantén pulsado el nombre de un operario (o clic derecho en la PC) para marcarlo Descansando o
// Activo ese día: si descansa, su tablero se ve difuminado. Se comparte entre celular y PC.
// =========================================================================

interface Props {
  fecha: string;
  servicios: ServicioAgenda[];
  operarios: Operario[];
  onCambiarDia: (offset: number) => void;
  onVer: (s: ServicioAgenda) => void;
  /** Tocar un turno vacío: agendar con ese operario y turno ya puestos */
  onAgendar?: (operarioId: string, turno: TurnoHorario) => void;
  /** Taxi registrado en Caja por servicio */
  taxis?: Record<string, number>;
  onClose: () => void;
}

const SIN_ASIGNAR = '__sin__';
const ESPERA_ARRASTRE = 350; // ms manteniendo pulsado para levantar un servicio
const TOLERANCIA = 10; // px: si el dedo se mueve más antes de eso, es para desplazar la pantalla
const ESPERA_MENU = 450; // ms manteniendo pulsado el nombre para abrir su menú

// Orden visual de cada tablero, por día (solo en este celular)
type OrdenDia = Record<string, string[]>;
const claveOrden = (fecha: string) => `sumaq_orden_tablero_${fecha}`;
const leerOrden = (fecha: string): OrdenDia => {
  try { return JSON.parse(localStorage.getItem(claveOrden(fecha)) || '{}') || {}; } catch { return {}; }
};
const guardarOrden = (fecha: string, o: OrdenDia) => {
  try { localStorage.setItem(claveOrden(fecha), JSON.stringify(o)); } catch { /* sin espacio: no pasa nada */ }
};

/**
 * Aplica el orden elegido a mano sobre el orden por hora: los servicios que ya se ordenaron
 * ocupan sus lugares en el orden elegido; los nuevos quedan en su lugar por hora.
 */
const aplicarOrdenManual = (lista: ServicioAgenda[], ids?: string[]): ServicioAgenda[] => {
  if (!ids?.length) return lista;
  const pos = new Map(ids.map((id, k) => [id, k]));
  const elegidos = lista.filter(s => pos.has(s.id)).sort((a, z) => pos.get(a.id)! - pos.get(z.id)!);
  let k = 0;
  return lista.map(s => (pos.has(s.id) ? elegidos[k++] : s));
};

const nombreOp = (o: Operario) => o.nombres || o.nombre_completo || 'Operario';

const minutosDeHora = (h?: string): number => {
  const m = (h || '').toLowerCase().match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm)/);
  if (!m) return 0;
  let hh = Number(m[1]) % 12;
  if (m[2] === undefined && !m[3]) return 0;
  if (m[3] === 'pm') hh += 12;
  return hh * 60 + Number(m[2] || 0);
};

/** "8:00am - 9:00am Aprox" → "8am"; "11:30am - ..." → "11:30am" */
const horaCorta = (h?: string) => {
  const m = (h || '').toLowerCase().match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm)/);
  if (!m) return '';
  return `${m[1]}${m[2] && m[2] !== '00' ? `:${m[2]}` : ''}${m[3]}`;
};

const distritoCorto = (d: string) =>
  d
    .replace(/^San Juan de Lurigancho$/, 'SJL')
    .replace(/^San Juan de Miraflores$/, 'SJM')
    .replace(/^San Martín de Porres$/, 'SMP')
    .replace(/^Villa El Salvador$/, 'VES')
    .replace(/^Villa María del Triunfo$/, 'VMT')
    .replace(/^Santiago de Surco$/, 'Surco')
    .replace(/^Puente Piedra$/, 'P.Piedra')
    .replace(/^Magdalena del Mar$/, 'Magdalena');

/** 120 → "120"; 120.5 → "120.50" (como se anota a mano) */
const montoCorto = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2));

const idOperarioDe = (s: ServicioAgenda) => s.operario_ids?.[0] || s.operario_id || '';

interface MenuOperario {
  id: string;
  nombre: string;
  x: number;
  y: number;
}

interface Arrastre {
  servicio: ServicioAgenda;
  x: number;
  y: number;
  sobre: string | null; // tablero bajo el dedo
  indice: number; // lugar donde quedaría dentro de su turno (o de la fila "Sin asignar")
}

export const TableroOperarios: React.FC<Props> = ({ fecha, servicios, operarios, onCambiarDia, onVer, onAgendar, taxis = {}, onClose }) => {
  // Cambios hechos aquí se ven al instante (la agenda se refresca sola después)
  const [reasignados, setReasignados] = useState<Record<string, string>>({});
  const [estados, setEstados] = useState<Record<string, EstadoServicio>>({});
  const [arrastre, setArrastre] = useState<Arrastre | null>(null);
  const [aviso, setAviso] = useState('');
  const arrastreRef = useRef<Arrastre | null>(null);
  // Servicio tocado: si se mantiene pulsado (sin mover) se levanta para arrastrarlo
  const tocado = useRef<{ x: number; y: number; s: ServicioAgenda; timer: number } | null>(null);
  const [orden, setOrden] = useState<OrdenDia>(() => leerOrden(fecha));
  const contenedor = useRef<HTMLDivElement>(null);
  const autoScroll = useRef<number>(0);
  const ultimoSoltar = useRef<number>(0);

  useEffect(() => { setReasignados({}); setEstados({}); setOrden(leerOrden(fecha)); }, [fecha]);

  // Operarios que descansan este día (se comparte entre celular y PC)
  const [descansan, setDescansan] = useState<string[]>(() => descansanEl(fecha));
  const descansanRef = useRef(descansan); // para soltar(), que se registra una sola vez
  descansanRef.current = descansan;
  const [menu, setMenu] = useState<MenuOperario | null>(null);
  const toqueNombre = useRef<{ x: number; y: number; timer: number } | null>(null);
  // En Android, si el dedo sigue apretado el sistema manda un "clic derecho" (y al soltar, a veces un toque)
  // justo donde ya se abrió el menú. Hasta que se levanta el dedo que lo abrió (y un momento después)
  // se ignoran, para que el menú no se cierre solo ni elija una opción sin querer.
  const menuAbiertoEn = useRef(0);
  const dedoDelMenu = useRef({ abajo: false, soltadoEn: 0 });
  const recienAbierto = () => {
    const ahora = Date.now(), d = dedoDelMenu.current;
    if (d.abajo && ahora - menuAbiertoEn.current > 8000) d.abajo = false; // por si nunca llegó el aviso de soltar
    return d.abajo || ahora - d.soltadoEn < 400 || ahora - menuAbiertoEn.current < 300;
  };
  useEffect(() => {
    setDescansan(descansanEl(fecha));
    setMenu(null);
    const refrescar = () => setDescansan(descansanEl(fecha));
    window.addEventListener(EVENTO_CONFIG, refrescar);
    return () => window.removeEventListener(EVENTO_CONFIG, refrescar);
  }, [fecha]);
  useEffect(() => { void sincronizarConfig(); }, []); // traer lo que marcó otro celular

  const abrirMenu = (o: Operario, x: number, y: number, conDedo: boolean) => {
    if (arrastreRef.current) return;
    if (menu?.id === o.id && recienAbierto()) return; // el "clic derecho" de Android tras la pulsación larga
    navigator.vibrate?.(20);
    menuAbiertoEn.current = Date.now();
    dedoDelMenu.current = { abajo: conDedo, soltadoEn: 0 };
    setMenu({ id: o.id, nombre: nombreOp(o), x, y });
  };
  const cancelarToqueNombre = () => {
    if (toqueNombre.current) window.clearTimeout(toqueNombre.current.timer);
    toqueNombre.current = null;
  };
  const elegirDescanso = (descansa: boolean) => {
    if (recienAbierto()) return; // el dedo que abrió el menú recién se levanta
    const m = menu;
    setMenu(null);
    if (!m) return;
    setDescansan(d => (descansa ? [...d.filter(id => id !== m.id), m.id] : d.filter(id => id !== m.id)));
    setAviso(descansa ? `${m.nombre} está descansando` : `${m.nombre} está activo`);
    window.setTimeout(() => setAviso(''), 2200);
    marcarDescanso(fecha, m.id, descansa).catch(() => setAviso('No se pudo guardar. Revisa tu conexión.'));
  };
  useEffect(() => {
    if (!menu) return;
    const alTecla = (e: KeyboardEvent) => e.key === 'Escape' && setMenu(null);
    document.addEventListener('keydown', alTecla);
    return () => document.removeEventListener('keydown', alTecla);
  }, [menu]);
  useEffect(() => {
    const alSoltarDedo = () => {
      if (dedoDelMenu.current.abajo) dedoDelMenu.current = { abajo: false, soltadoEn: Date.now() };
    };
    // touchend llega aunque el sistema haya cancelado los eventos del puntero por la pulsación larga
    document.addEventListener('touchend', alSoltarDedo, true);
    document.addEventListener('touchcancel', alSoltarDedo, true);
    document.addEventListener('pointerup', alSoltarDedo, true);
    return () => {
      document.removeEventListener('touchend', alSoltarDedo, true);
      document.removeEventListener('touchcancel', alSoltarDedo, true);
      document.removeEventListener('pointerup', alSoltarDedo, true);
    };
  }, []);

  // Servicios del día con los cambios hechos aquí (operario y estado) ya aplicados
  const activos = useMemo(
    () =>
      servicios
        .filter(s => s.estado !== 'CANCELADO')
        .map(s => {
          const op = s.id in reasignados ? reasignados[s.id] : null;
          const est = estados[s.id];
          return op === null && !est ? s : { ...s, ...(op !== null ? { operario_ids: op ? [op] : [], operario_id: op || undefined } : {}), ...(est ? { estado: est } : {}) };
        }),
    [servicios, reasignados, estados]
  );
  const alertas = useMemo(() => calcularAlertas(activos, operarios), [activos, operarios]);

  const cambiarEstado = (s: ServicioAgenda) => {
    const nuevo = siguienteEstado(s.estado);
    setEstados(e => ({ ...e, [s.id]: nuevo }));
    aplicarEstado(s, nuevo, operarios, activos).catch(() => setAviso('No se pudo guardar el estado. Revisa tu conexión.'));
  };
  const operarioDe = (s: ServicioAgenda) => (s.id in reasignados ? reasignados[s.id] : idOperarioDe(s));

  const porTablero = useMemo(() => {
    const mapa = new Map<string, ServicioAgenda[]>();
    for (const s of activos) {
      const op = operarioDe(s);
      const clave = op && operarios.some(o => o.id === op) ? op : SIN_ASIGNAR;
      mapa.set(clave, [...(mapa.get(clave) || []), s]);
    }
    for (const [clave, lista] of mapa) {
      lista.sort((a, z) => ordenTurno(a.horario) - ordenTurno(z.horario) || minutosDeHora(a.hora_estimada) - minutosDeHora(z.hora_estimada));
      // En los tableros el orden a mano solo vale dentro de cada turno
      mapa.set(clave, clave === SIN_ASIGNAR
        ? aplicarOrdenManual(lista, orden[clave])
        : TURNOS.flatMap((_, i) => aplicarOrdenManual(lista.filter(s => ordenTurno(s.horario) === i), orden[clave])));
    }
    return mapa;
  }, [activos, operarios, reasignados, orden]); // eslint-disable-line react-hooks/exhaustive-deps
  const porTableroRef = useRef(porTablero);
  porTableroRef.current = porTablero;

  // Orden de los tableros: los que tienen ruta van primero, pero el orden se fija al abrir el día
  // (y al cambiar de día). Así los tableros no saltan de lugar al mover servicios entre ellos.
  const ordenFijo = useRef<{ fecha: string; ids: string[] }>({ fecha: '', ids: [] });
  const tableros = useMemo(() => {
    const activosOps = operarios.filter(o => o.estado === 'ACTIVO');
    const f = ordenFijo.current;
    if (f.fecha !== fecha || f.ids.length === 0) {
      f.fecha = fecha;
      // Si los operarios tienen número (Personas), el tablero sigue ese orden: 1, 2, 3…
      const conNumero = activosOps.some(o => typeof o.numero === 'number' && o.numero > 0);
      f.ids = conNumero
        ? ordenarOperarios(activosOps).map(o => o.id)
        : activosOps
            .map((o, i) => ({ o, i, n: porTablero.get(o.id)?.length || 0 }))
            .sort((a, z) => (z.n > 0 ? 1 : 0) - (a.n > 0 ? 1 : 0) || a.i - z.i)
            .map(x => x.o.id);
    } else {
      // Operarios nuevos (o que se activaron) se agregan al final, sin mover a los demás
      for (const o of activosOps) if (!f.ids.includes(o.id)) f.ids.push(o.id);
    }
    const porId = new Map(activosOps.map(o => [o.id, o]));
    return f.ids.map(id => porId.get(id)).filter((o): o is Operario => Boolean(o));
  }, [operarios, porTablero, fecha]);
  const sinAsignar = porTablero.get(SIN_ASIGNAR) || [];

  // ---------------------------------------------------------------------
  // Arrastre: mantener pulsado → mover → soltar sobre otro tablero
  // ---------------------------------------------------------------------
  const tableroEn = (x: number, y: number): string | null =>
    (document.elementFromPoint(x, y)?.closest('[data-tablero]') as HTMLElement | null)?.dataset.tablero || null;

  // Lugar según la altura del dedo, entre los servicios de su mismo turno (antes de la primera tarjeta cuyo centro queda abajo)
  const indiceEn = (clave: string | null, x: number, y: number, servicio: ServicioAgenda): number => {
    if (!clave) return 0;
    const caja = document.querySelector(`[data-tablero="${clave}"]`);
    const enFila = clave === SIN_ASIGNAR;
    const donde = enFila ? '[data-sid]' : `[data-turno="${ordenTurno(servicio.horario)}"] [data-sid]`;
    const tarjetas = [...(caja?.querySelectorAll<HTMLElement>(donde) || [])].filter(t => t.dataset.sid !== servicio.id);
    const k = tarjetas.findIndex(t => {
      const r = t.getBoundingClientRect();
      return enFila ? x < r.left + r.width / 2 : y < r.top + r.height / 2;
    });
    return k === -1 ? tarjetas.length : k;
  };

  const mover = (x: number, y: number) => {
    const a = arrastreRef.current;
    if (!a) return;
    const sobre = tableroEn(x, y);
    const nuevo = { ...a, x, y, sobre, indice: indiceEn(sobre, x, y, a.servicio) };
    arrastreRef.current = nuevo;
    setArrastre(nuevo);
    // Desplazar la vista si el dedo llega al borde de arriba o de abajo
    const c = contenedor.current;
    if (c) {
      const r = c.getBoundingClientRect();
      autoScroll.current = y < r.top + 60 ? -12 : y > r.bottom - 60 ? 12 : 0;
    }
  };

  const soltar = async () => {
    const a = arrastreRef.current;
    arrastreRef.current = null;
    setArrastre(null);
    autoScroll.current = 0;
    ultimoSoltar.current = Date.now();
    if (!a || !a.sobre) return;
    // Orden visual del tablero donde se soltó (solo en este celular, no cambia el servicio)
    const idsDestino = (porTableroRef.current.get(a.sobre) || [])
      .filter(x => x.id !== a.servicio.id && (a.sobre === SIN_ASIGNAR || ordenTurno(x.horario) === ordenTurno(a.servicio.horario)))
      .map(x => x.id);
    idsDestino.splice(Math.min(a.indice, idsDestino.length), 0, a.servicio.id);
    setOrden(o => {
      const otros = (o[a.sobre!] || []).filter(id => !idsDestino.includes(id)); // orden ya elegido en los demás turnos
      const n = { ...o, [a.sobre!]: [...otros, ...idsDestino] };
      guardarOrden(fecha, n);
      return n;
    });
    const destino = a.sobre === SIN_ASIGNAR ? '' : a.sobre;
    if (destino === (operarioDe(a.servicio) || '')) return; // mismo tablero: solo cambió el orden
    const op = operarios.find(o => o.id === destino);
    setReasignados(r => ({ ...r, [a.servicio.id]: destino }));
    setAviso(op ? `${a.servicio.cliente_nombre} → ${nombreOp(op)}${descansanRef.current.includes(op.id) ? ' (descansa hoy)' : ''}` : `${a.servicio.cliente_nombre} quedó sin asignar`);
    window.setTimeout(() => setAviso(''), 2200);
    try {
      await updateServicioOperario(a.servicio.id, destino, op ? nombreOp(op) : '');
    } catch {
      setAviso('No se pudo guardar el cambio. Revisa tu conexión.');
    }
  };

  // Mantener pulsado y arrastrar: si el dedo se queda quieto un momento sobre un servicio, se levanta.
  // Si se mueve antes, es para desplazar la pantalla (las tarjetas dejan desplazar).
  useEffect(() => {
    const soltarToque = () => {
      if (tocado.current) window.clearTimeout(tocado.current.timer);
      tocado.current = null;
    };
    const alMover = (e: PointerEvent) => {
      const t = tocado.current;
      if (!arrastreRef.current && t && Math.hypot(e.clientX - t.x, e.clientY - t.y) > TOLERANCIA) soltarToque();
      if (arrastreRef.current) {
        e.preventDefault();
        mover(e.clientX, e.clientY);
      }
    };
    // Mientras se arrastra, el dedo no desplaza la pantalla
    const alTocarMover = (e: TouchEvent) => {
      if (arrastreRef.current && e.cancelable) e.preventDefault();
    };
    const alSoltar = () => {
      soltarToque();
      if (arrastreRef.current) soltar();
    };
    document.addEventListener('pointermove', alMover, { passive: false });
    document.addEventListener('touchmove', alTocarMover, { passive: false });
    document.addEventListener('pointerup', alSoltar);
    document.addEventListener('pointercancel', alSoltar);
    const intervalo = window.setInterval(() => {
      if (arrastreRef.current && autoScroll.current && contenedor.current) {
        contenedor.current.scrollBy(0, autoScroll.current);
        // Con el dedo quieto la pantalla sigue bajando: el tablero bajo el dedo cambia, se vuelve a calcular
        mover(arrastreRef.current.x, arrastreRef.current.y);
      }
    }, 16);
    return () => {
      document.removeEventListener('pointermove', alMover);
      document.removeEventListener('touchmove', alTocarMover);
      document.removeEventListener('pointerup', alSoltar);
      document.removeEventListener('pointercancel', alSoltar);
      window.clearInterval(intervalo);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const tarjeta = (s: ServicioAgenda, numero: number) => {
    const levantada = arrastre?.servicio.id === s.id;
    const info = ESTADO_INFO[s.estado] || ESTADO_INFO.PENDIENTE;
    const susAlertas = alertas[s.id] || [];
    const choque = susAlertas.some(a => a.tipo !== 'lejos');
    const parar = (e: React.SyntheticEvent) => e.stopPropagation();
    return (
      <button
        key={s.id}
        type="button"
        onPointerDown={e => {
          if (e.pointerType === 'mouse' && e.button !== 0) return;
          // Que el dedo siga mandando eventos aunque salga de la tarjeta
          (e.currentTarget as HTMLElement).releasePointerCapture?.(e.pointerId);
          if (tocado.current) window.clearTimeout(tocado.current.timer);
          const x = e.clientX, y = e.clientY;
          const timer = window.setTimeout(() => {
            if (tocado.current?.s.id !== s.id) return;
            navigator.vibrate?.(25);
            const sobre = tableroEn(x, y);
            const a = { servicio: s, x, y, sobre, indice: indiceEn(sobre, x, y, s) };
            arrastreRef.current = a;
            setArrastre(a);
            tocado.current = null;
          }, ESPERA_ARRASTRE);
          tocado.current = { x, y, s, timer };
        }}
        onClick={() => !arrastreRef.current && Date.now() - ultimoSoltar.current > 400 && onVer(s)}
        onContextMenu={e => e.preventDefault()}
        data-sid={s.id}
        style={{ borderLeftWidth: 3, borderLeftColor: choque ? '#ef4444' : info.color, touchAction: arrastre ? 'none' : 'pan-x pan-y' }}
        className={`w-full text-left px-2 py-1 rounded-lg border text-[11px] leading-tight select-none [-webkit-touch-callout:none] transition ${
          levantada ? 'opacity-30 border-dashed border-[#00CED1]' : choque ? 'bg-red-950/30 border-red-900' : 'bg-[#111418] border-[#252D38] active:bg-[#1E2530]'
        } ${s.estado === 'COMPLETADO' ? 'opacity-60' : ''}`}
      >
        <span className="flex items-start gap-1">
        <span className="flex-1 min-w-0">
        <span className="font-black text-[#F0F4F8]">
          {numero}. {distritoCorto(s.distrito)}
          <span className="text-emerald-400"> ({montoCorto(Number(s.precio_final) || 0)})</span>
        </span>
        <span className="block text-[10px] text-[#8A9BB0] truncate">
          {horaCorta(s.hora_estimada) || s.horario}{taxis[s.id] ? <b className="text-amber-400"> · 🚕{montoCorto(taxis[s.id])}</b> : ''} · {s.cliente_nombre}
        </span>
        </span>
        {/* Estado: tocar el punto cambia Pendiente → En camino → Terminado */}
        <span
          role="button"
          tabIndex={0}
          aria-label={`Estado: ${info.etiqueta}. Toca para cambiar`}
          title={info.etiqueta}
          onPointerDown={parar}
          onClick={e => { e.stopPropagation(); cambiarEstado(s); }}
          className="shrink-0 -m-1 p-1.5 cursor-pointer"
        >
          <i className="block w-3 h-3 rounded-full border-2" style={{ borderColor: info.color, background: s.estado === 'PENDIENTE' ? 'transparent' : info.color }} />
        </span>
        </span>
        {susAlertas.map((a, k) => (
          <span key={k} className={`block text-[9.5px] font-bold leading-tight mt-0.5 ${a.tipo === 'lejos' ? 'text-amber-400' : 'text-red-400'}`}>
            ⚠️ {a.tipo === 'choque' ? 'Choque de turno' : a.tipo === 'duplicado' ? 'Posible duplicado' : a.texto.replace('Salto largo: ', 'Lejos: ')}
          </span>
        ))}
      </button>
    );
  };

  // Servicios seguidos, con una raya donde quedaría el que se está arrastrando
  const tarjetas = (clave: string, lista: ServicioAgenda[], numero: (k: number) => number, enFila: boolean, recibe: boolean) => {
    const sinEl = arrastre && recibe && arrastre.sobre === clave ? lista.filter(x => x.id !== arrastre.servicio.id) : null;
    const raya = <i className={`block shrink-0 rounded-full bg-[#00CED1] ${enFila ? 'w-1' : 'h-1 my-0.5'}`} />;
    return lista.map((s, k) => (
      <React.Fragment key={s.id}>
        {sinEl && sinEl[arrastre!.indice]?.id === s.id && raya}
        {tarjeta(s, numero(k))}
        {sinEl && arrastre!.indice >= sinEl.length && k === lista.length - 1 && raya}
      </React.Fragment>
    ));
  };

  // Un lugar por turno: con sus servicios, o vacío (disponible) para ver qué falta llenar
  const lugarTurno = (clave: string, titulo: string, lista: ServicioAgenda[], turno: TurnoHorario, i: number, difuminado = false) => {
    const delTurno = lista.filter(s => ordenTurno(s.horario) === i);
    const recibe = Boolean(arrastre) && ordenTurno(arrastre!.servicio.horario) === i;
    const caeAqui = recibe && arrastre!.sobre === clave;
    return (
      <div key={turno} data-turno={i} className="space-y-1">
        {delTurno.length ? tarjetas(clave, delTurno, () => i + 1, false, recibe) : (
          <button
            type="button"
            disabled={!onAgendar}
            onClick={() => !arrastreRef.current && Date.now() - ultimoSoltar.current > 400 && onAgendar?.(clave, turno)}
            aria-label={`${titulo}: ${turno} disponible${onAgendar ? '. Toca para agendar' : ''}`}
            className={`w-full h-6 md:h-9 px-2 rounded-lg border border-dashed flex items-center gap-1 text-left text-[10px] select-none transition ${
              caeAqui ? 'border-[#00CED1] bg-[#00CED1]/20 text-[#00CED1] font-bold' : 'border-[#2E3847] bg-transparent text-[#8A9BB0] active:bg-[#1E2530]'
            } ${difuminado && !caeAqui ? 'opacity-35 grayscale blur-[1.5px]' : ''}`}
          >
            <span className="font-bold">{i + 1}.</span>
            <span className="truncate flex-1">{caeAqui ? 'Suelta aquí' : horaCorta(HORA_TURNO[turno])}</span>
            {onAgendar && !arrastre && <Plus className="w-3 h-3 shrink-0" />}
          </button>
        )}
      </div>
    );
  };

  const tablero = (clave: string, titulo: string, lista: ServicioAgenda[], color?: string, numero?: number, enFila = false, op?: Operario) => {
    const resaltado = arrastre?.sobre === clave;
    const descansa = Boolean(op && descansan.includes(op.id));
    const difuminado = descansa && !resaltado; // al soltar algo encima se ve normal para ver dónde cae
    const total = lista.reduce((a, s) => a + (Number(s.precio_final) || 0) + (Number(s.monto_extra) || 0), 0);
    return (
      <div
        key={clave}
        data-tablero={clave}
        className={`rounded-xl border p-1.5 flex flex-col min-h-0 transition ${
          resaltado ? 'border-[#00CED1] bg-[#00CED1]/10 ring-2 ring-[#00CED1]/40' : descansa ? 'border-dashed border-[#2E3847] bg-[#12161A]' : 'border-[#252D38] bg-[#181D22]'
        }`}
      >
        <div
          className={`flex items-center gap-1.5 px-1 pb-1 ${op ? 'select-none [-webkit-touch-callout:none] cursor-context-menu' : ''} ${difuminado ? 'opacity-60' : ''}`}
          {...(op
            ? {
                title: 'Mantén pulsado (o clic derecho): descansando o activo',
                onPointerDown: (e: React.PointerEvent) => {
                  if (e.pointerType === 'mouse') return; // en la PC se usa el clic derecho
                  cancelarToqueNombre();
                  const x = e.clientX, y = e.clientY;
                  toqueNombre.current = { x, y, timer: window.setTimeout(() => { toqueNombre.current = null; abrirMenu(op, x, y, true); }, ESPERA_MENU) };
                },
                onPointerMove: (e: React.PointerEvent) => {
                  const t = toqueNombre.current;
                  if (t && Math.hypot(e.clientX - t.x, e.clientY - t.y) > TOLERANCIA) cancelarToqueNombre();
                },
                onPointerUp: cancelarToqueNombre,
                onPointerCancel: cancelarToqueNombre,
                onContextMenu: (e: React.MouseEvent) => {
                  e.preventDefault();
                  // En el celular la pulsación larga también llega como "clic derecho" con el dedo todavía apretado
                  const n = e.nativeEvent as MouseEvent & { pointerType?: string; sourceCapabilities?: { firesTouchEvents?: boolean } };
                  const conDedo = Boolean(toqueNombre.current) || n.pointerType === 'touch' || n.sourceCapabilities?.firesTouchEvents === true;
                  cancelarToqueNombre();
                  abrirMenu(op, e.clientX, e.clientY, conDedo);
                }
              }
            : {})}
        >
          <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: descansa ? '#4A5A70' : color || '#4A5A70' }} />
          <span className={`text-xs font-black truncate flex-1 ${descansa ? 'text-[#8A9BB0]' : 'text-[#F0F4F8]'}`}>
            {numero ? `${numero}. ` : ''}{titulo}
            {descansa && <span className="ml-1 text-[9.5px] font-bold text-amber-300/90">😴 Descansa</span>}
            {descansa && lista.length > 0 && (
              <span className="ml-1 text-[9.5px] font-bold text-red-400">· tiene {lista.length}</span>
            )}
          </span>
          {lista.some(x => alertas[x.id]?.length) && <span className="text-[10px]" title="Revisa las alertas de esta ruta">⚠️</span>}
          <span className="text-[10px] font-bold text-[#8A9BB0]">{lista.length}</span>
        </div>
        <div className={`${enFila ? 'flex gap-1 overflow-x-auto h-11 items-stretch [&>button]:w-36 [&>button]:shrink-0' : 'space-y-1 overflow-y-auto min-h-0 flex-1'}`}>
          {/* Si el operario descansa, se apagan las casillas vacías, pero sus servicios siguen bien a la vista */}
          {!enFila ? TURNOS.map((t, i) => lugarTurno(clave, titulo, lista, t, i, difuminado))
            : lista.length ? tarjetas(clave, lista, k => k + 1, true, true) : (
            <p className="text-[10px] text-[#4A5A70] text-center py-1.5 w-full">{arrastre ? 'Suelta aquí' : 'Sin servicios'}</p>
          )}
        </div>
        {total > 0 && !enFila && (
          <p className={`text-[10px] font-black text-right px-1 pt-1 flex justify-end gap-2 ${difuminado ? 'opacity-40' : ''}`}>
            {(() => {
              const t = lista.reduce((a, x) => a + (taxis[x.id] || 0), 0);
              return t > 0 ? <span className="text-amber-400">🚕 {montoCorto(t)}</span> : null;
            })()}
            <span className="text-emerald-400">S/ {formatMontoSoles(total)}</span>
          </p>
        )}
      </div>
    );
  };

  const fechaBonita = new Date(fecha + 'T12:00:00').toLocaleDateString('es-PE', { weekday: 'long', day: 'numeric', month: 'short' });

  return (
    <div className="fixed inset-0 z-50 bg-[#0A0E11] flex flex-col">
      {/* Cabecera */}
      <div className="flex items-center gap-2 px-3 py-2.5 border-b border-[#252D38]">
        <button onClick={() => onCambiarDia(-1)} className="w-8 h-8 rounded-lg bg-[#181D22] border border-[#2E3847] flex items-center justify-center text-[#F0F4F8] cursor-pointer" aria-label="Día anterior">
          <ChevronLeft className="w-4 h-4" />
        </button>
        <div className="flex-1 text-center">
          <p className="text-xs font-black text-[#F0F4F8] capitalize">{fecha === getTodayKey() ? `Hoy · ${fechaBonita}` : fechaBonita}</p>
          <p className="text-[10px] text-[#8A9BB0] flex items-center justify-center gap-1">
            <Move className="w-3 h-3" /> Arrastra: reasignar · Vacío: agendar · Punto: estado
          </p>
        </div>
        <button onClick={() => onCambiarDia(1)} className="w-8 h-8 rounded-lg bg-[#181D22] border border-[#2E3847] flex items-center justify-center text-[#F0F4F8] cursor-pointer" aria-label="Día siguiente">
          <ChevronRight className="w-4 h-4" />
        </button>
        <button onClick={onClose} className="w-8 h-8 rounded-lg bg-[#181D22] border border-[#2E3847] flex items-center justify-center text-[#F0F4F8] cursor-pointer" aria-label="Cerrar tablero">
          <X className="w-4 h-4" />
        </button>
      </div>

      <div ref={contenedor} className={`flex-1 overflow-y-auto p-2 space-y-2 ${arrastre ? 'touch-none' : ''}`}>
        {/* Servicios sin operario: se arrastran desde aquí a un tablero */}
        {/* Siempre a la vista (fijo) para no mover los tableros mientras se arrastra */}
        {tablero(SIN_ASIGNAR, 'Sin asignar', sinAsignar, '#f59e0b', undefined, true)}

        {tableros.length === 0 ? (
          <div className="text-center text-xs text-[#8A9BB0] py-10 flex flex-col items-center gap-2">
            <UserX className="w-6 h-6" /> No hay operarios activos.
          </div>
        ) : (
          // 2 columnas en el celular (4 filas = 8 tableros a la vista), más en pantallas grandes
          <div
            className="grid grid-cols-2 md:grid-cols-4 gap-2 auto-rows-[var(--fila)] md:auto-rows-[calc(var(--fila)*2)]"
            style={{ ['--fila' as string]: 'calc((100dvh - 10.5rem) / 4)' }}
          >
            {tableros.map((o, i) => tablero(o.id, nombreOp(o), porTablero.get(o.id) || [], o.color, o.numero || i + 1, false, o))}
          </div>
        )}
      </div>

      {/* Tarjeta que sigue al dedo */}
      {arrastre && (
        <div
          className="fixed z-[60] pointer-events-none px-2.5 py-1.5 rounded-lg bg-[#00CED1] text-slate-950 text-[11px] font-black shadow-xl shadow-black/50 -translate-x-1/2 -translate-y-[130%] whitespace-nowrap"
          style={{ left: arrastre.x, top: arrastre.y }}
        >
          {distritoCorto(arrastre.servicio.distrito)} ({montoCorto(Number(arrastre.servicio.precio_final) || 0)}) ·{' '}
          {horaCorta(arrastre.servicio.hora_estimada)}
        </div>
      )}

      {/* Menú del operario (como el clic derecho de Windows): Descansando / Activo */}
      {menu && (
        <>
          <div
            className="fixed inset-0 z-[65]"
            onClick={() => !recienAbierto() && setMenu(null)}
            onContextMenu={e => { e.preventDefault(); if (!recienAbierto()) setMenu(null); }}
          />
          <div
            role="menu"
            aria-label={`Estado de ${menu.nombre} hoy`}
            onContextMenu={e => e.preventDefault()}
            className="fixed z-[70] w-44 py-1 rounded-lg bg-[#1E2530] border border-[#2E3847] shadow-2xl shadow-black/60 text-xs select-none [-webkit-touch-callout:none]"
            // Un poco debajo del dedo, para que se vea y el dedo no quede encima de una opción
            style={{ left: Math.max(8, Math.min(menu.x - 16, window.innerWidth - 184)), top: Math.max(8, Math.min(menu.y + 14, window.innerHeight - 120)) }}
          >
            <p className="px-3 pt-1 pb-1.5 text-[10px] font-bold text-[#8A9BB0] truncate border-b border-[#2E3847] mb-1">{menu.nombre} · este día</p>
            {[
              { descansa: true, texto: '😴 Descansando' },
              { descansa: false, texto: '✅ Activo' }
            ].map(op => {
              const actual = descansan.includes(menu.id) === op.descansa;
              return (
                <button
                  key={op.texto}
                  type="button"
                  role="menuitemradio"
                  aria-checked={actual}
                  onClick={() => elegirDescanso(op.descansa)}
                  className="w-full flex items-center gap-2 px-3 py-2 text-left font-bold text-[#F0F4F8] hover:bg-[#00CED1]/15 active:bg-[#00CED1]/25 cursor-pointer"
                >
                  <span className="flex-1">{op.texto}</span>
                  {actual && <Check className="w-3.5 h-3.5 text-[#00CED1]" />}
                </button>
              );
            })}
          </div>
        </>
      )}

      {aviso && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-[60] px-4 py-2 rounded-xl bg-[#181D22] border border-[#00CED1]/50 text-xs font-bold text-[#F0F4F8] shadow-lg">
          {aviso}
        </div>
      )}
    </div>
  );
};
