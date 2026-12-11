import React, { useEffect, useMemo, useState } from 'react';
import {
  TrendingUp, PiggyBank, ReceiptText, CalendarCheck, Star, CreditCard, Users, CalendarClock, ArrowRight, AlertTriangle, UserX
} from 'lucide-react';
import { ServicioAgenda, ItemServicio } from '../types';
import { fetchServiciosEnRango } from '../integrations/supabase-main/services';
import { fetchMovimientos, MovimientoCaja, suscribirCaja } from '../integrations/supabase-main/caja';
import { EstadoBadge, Variacion, variacion, SeccionPro, montoServicio, soles, SIN_INFO, fechaLocal, sumarDias, diasEntre } from './proUi';
import { Sparkline, Donut } from './proCharts';
import type { ProTab } from './ProShell';

interface Props {
  refreshKey: number;
  onIr: (t: ProTab) => void;
  onNewService: () => void;
}

// ---------------- Periodos ----------------
type Periodo = 'mes' | 'mes_ant' | '7d' | '30d' | 'rango';
const ETIQUETA_PERIODO: Record<Periodo, string> = { mes: 'Este mes', mes_ant: 'Mes anterior', '7d': 'Últimos 7 días', '30d': 'Últimos 30 días', rango: 'Personalizado' };

const rangoPeriodo = (p: Periodo, desde: string, hasta: string): [string, string] => {
  const hoy = new Date();
  const h = fechaLocal(hoy);
  if (p === 'mes') return [fechaLocal(new Date(hoy.getFullYear(), hoy.getMonth(), 1)), fechaLocal(new Date(hoy.getFullYear(), hoy.getMonth() + 1, 0))];
  if (p === 'mes_ant') return [fechaLocal(new Date(hoy.getFullYear(), hoy.getMonth() - 1, 1)), fechaLocal(new Date(hoy.getFullYear(), hoy.getMonth(), 0))];
  if (p === '7d') return [sumarDias(h, -6), h];
  if (p === '30d') return [sumarDias(h, -29), h];
  return desde <= hasta ? [desde, hasta] : [hasta, desde];
};

type RangoGrafico = '7d' | '30d' | '6m' | '12m' | 'anio' | 'rango';
const ETIQUETA_GRAFICO: Record<RangoGrafico, string> = { '7d': 'Últimos 7 días', '30d': 'Últimos 30 días', '6m': 'Últimos 6 meses', '12m': 'Últimos 12 meses', anio: 'Año actual', rango: 'Personalizado' };

const rangoGrafico = (r: RangoGrafico, desde: string, hasta: string): { d1: string; d2: string; porMes: boolean } => {
  const hoy = new Date();
  const h = fechaLocal(hoy);
  if (r === '7d') return { d1: sumarDias(h, -6), d2: h, porMes: false };
  if (r === '30d') return { d1: sumarDias(h, -29), d2: h, porMes: false };
  if (r === '6m') return { d1: fechaLocal(new Date(hoy.getFullYear(), hoy.getMonth() - 5, 1)), d2: h, porMes: true };
  if (r === '12m') return { d1: fechaLocal(new Date(hoy.getFullYear(), hoy.getMonth() - 11, 1)), d2: h, porMes: true };
  if (r === 'anio') return { d1: `${hoy.getFullYear()}-01-01`, d2: h, porMes: true };
  const [a, b] = desde <= hasta ? [desde, hasta] : [hasta, desde];
  return { d1: a, d2: b, porMes: diasEntre(a, b) > 62 };
};

const MESES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
const enRango = (f: string, a: string, b: string) => f >= a && f <= b;
const nombreOp = (o: { nombre_completo?: string; nombres: string; apellidos?: string }) => o.nombre_completo || `${o.nombres} ${o.apellidos || ''}`.trim();

const minutosHora = (h?: string): number | null => {
  const m = h?.match(/(\d{1,2}):(\d{2})\s*(AM|PM)?/i);
  if (!m) return null;
  let hh = Number(m[1]);
  const ap = m[3]?.toUpperCase();
  if (ap === 'PM' && hh < 12) hh += 12;
  if (ap === 'AM' && hh === 12) hh = 0;
  return hh * 60 + Number(m[2]);
};

const COLORES_METODO: Record<string, string> = {
  Yape: '#4fc3f7', Plin: '#9870ff', Efectivo: '#ffb547', Transferencia: '#00d68f', Otros: '#8aa4c8'
};
const clasificarMetodo = (m: string): string => {
  const t = (m || '').toLowerCase();
  if (t.includes('yape')) return 'Yape';
  if (t.includes('plin')) return 'Plin';
  if (t.includes('efectivo')) return 'Efectivo';
  if (t.includes('transf')) return 'Transferencia';
  return 'Otros';
};

const Select: React.FC<{ valor: string; onChange: (v: string) => void; opciones: Record<string, string> }> = ({ valor, onChange, opciones }) => (
  <select value={valor} onChange={e => onChange(e.target.value)} className="pro-input !py-1.5 !text-xs max-w-[150px] cursor-pointer">
    {Object.entries(opciones).map(([k, v]) => (<option key={k} value={k}>{v}</option>))}
  </select>
);

// ---------------- Tarjeta KPI ----------------
const Kpi: React.FC<{
  icon: React.ElementType; tono: string; titulo: string; valor: React.ReactNode; variacion?: React.ReactNode;
  extra?: React.ReactNode; spark?: number[]; onClick?: () => void; cargando: boolean;
}> = ({ icon: Icon, tono, titulo, valor, variacion: vari, extra, spark, onClick, cargando }) => (
  <button type="button" onClick={onClick} className="pro-card pro-kpi p-4 text-left flex flex-col gap-2 cursor-pointer pro-fade-in" style={{ ["--kpi" as string]: tono }}>
    <div className="flex items-center gap-3">
      <div className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0" style={{ backgroundColor: `color-mix(in srgb, ${tono} 16%, transparent)`, color: tono }}>
        <Icon className="w-5 h-5" />
      </div>
      <p className="text-xs font-bold text-[var(--pro-muted)]">{titulo}</p>
    </div>
    <div className="flex items-end justify-between gap-2">
      <p className="text-2xl font-black text-[var(--pro-text)] tabular-nums leading-tight">{cargando ? '…' : valor}</p>
      {!cargando && spark && <Sparkline datos={spark} color={tono} />}
    </div>
    <div className="space-y-0.5 min-h-[34px]">{!cargando && vari}{!cargando && extra}</div>
  </button>
);

const Vacio: React.FC<{ texto?: string }> = ({ texto = SIN_INFO }) => <p className="text-xs text-[var(--pro-faint)] py-6 text-center">{texto}</p>;

export const ProInicioView: React.FC<Props> = ({ refreshKey, onIr }) => {
  const hoy = fechaLocal();
  const [periodo, setPeriodo] = useState<Periodo>('mes');
  const [pDesde, setPDesde] = useState(hoy);
  const [pHasta, setPHasta] = useState(hoy);
  const [rg, setRg] = useState<RangoGrafico>('6m');
  const [gDesde, setGDesde] = useState(hoy);
  const [gHasta, setGHasta] = useState(hoy);

  const [servicios, setServicios] = useState<ServicioAgenda[] | null>(null);
  const [caja, setCaja] = useState<MovimientoCaja[]>([]);
  const [recarga, setRecarga] = useState(0);

  const [d1, d2] = rangoPeriodo(periodo, pDesde, pHasta);
  const dias = diasEntre(d1, d2);
  // Meses completos se comparan con el mes completo anterior; el resto, con un tramo de igual duración
  const hoyD = new Date();
  const mesAnt = (n: number): [string, string] => [fechaLocal(new Date(hoyD.getFullYear(), hoyD.getMonth() - n, 1)), fechaLocal(new Date(hoyD.getFullYear(), hoyD.getMonth() - n + 1, 0))];
  const [p1, p2]: [string, string] = periodo === 'mes' ? mesAnt(1) : periodo === 'mes_ant' ? mesAnt(2) : [sumarDias(d1, -dias), sumarDias(d1, -1)];
  const g = rangoGrafico(rg, gDesde, gHasta);

  // Una sola ventana de datos para todos los paneles (evita una consulta por tarjeta)
  const base = new Date();
  const hace12m = fechaLocal(new Date(base.getFullYear(), base.getMonth() - 11, 1));
  const vDesde = [hace12m, p1, g.d1].sort()[0];
  const vHasta = [sumarDias(hoy, 45), d2, g.d2].sort().reverse()[0];

  useEffect(() => suscribirCaja(() => setRecarga(n => n + 1)), []);

  useEffect(() => {
    let vivo = true;
    Promise.all([fetchServiciosEnRango(vDesde, vHasta), fetchMovimientos(vDesde, vHasta)]).then(([s, c]) => {
      if (!vivo) return;
      setServicios(s);
      setCaja(c);
    });
    return () => { vivo = false; };
  }, [vDesde, vHasta, refreshKey, recarga]);

  const cargando = servicios === null;
  const todos = servicios || [];

  // ---- Indicadores por periodo ----
  const resumen = (a: string, b: string) => {
    const sv = todos.filter(s => enRango(s.fecha, a, b));
    const atendidos = sv.filter(s => s.estado === 'COMPLETADO');
    const agendados = sv.filter(s => s.estado !== 'CANCELADO');
    const cj = caja.filter(m => enRango(m.fecha, a, b));
    const entradas = cj.filter(m => m.tipo === 'ENTRADA');
    const salidas = cj.filter(m => m.tipo === 'SALIDA');
    const suma = (l: ServicioAgenda[]) => l.reduce((x, s) => x + montoServicio(s), 0);
    return {
      sv, atendidos, agendados,
      cancelados: sv.filter(s => s.estado === 'CANCELADO').length,
      pendientes: sv.filter(s => s.estado === 'PENDIENTE' || s.estado === 'EN_CAMINO').length,
      ingresos: suma(atendidos),
      cobrado: entradas.reduce((x, m) => x + m.monto, 0),
      gastos: salidas.reduce((x, m) => x + m.monto, 0),
      salidas, entradas
    };
  };
  const A = useMemo(() => resumen(d1, d2), [todos, caja, d1, d2]); // eslint-disable-line react-hooks/exhaustive-deps
  const P = useMemo(() => resumen(p1, p2), [todos, caja, p1, p2]); // eslint-disable-line react-hooks/exhaustive-deps

  const ganancia = A.ingresos - A.gastos;
  const gananciaPrev = P.ingresos - P.gastos;
  const hayDatosPrev = P.sv.length > 0 || P.salidas.length > 0;
  const margen = A.ingresos > 0 ? (ganancia / A.ingresos) * 100 : null;

  // Series diarias para las tendencias de las tarjetas
  const serie = (f: (dia: string) => number) => {
    const out: number[] = [];
    for (let i = 0; i < dias; i++) out.push(f(sumarDias(d1, i)));
    return out;
  };
  const sIngresos = serie(dia => A.atendidos.filter(s => s.fecha === dia).reduce((x, s) => x + montoServicio(s), 0));
  const sGastos = serie(dia => A.salidas.filter(m => m.fecha === dia).reduce((x, m) => x + m.monto, 0));
  const sGanancia = sIngresos.map((v, i) => v - sGastos[i]);
  const sAgendas = serie(dia => A.agendados.filter(s => s.fecha === dia).length);

  // Categoría con más gasto (por concepto registrado en Caja)
  const topGasto = useMemo(() => {
    const m = new Map<string, { n: string; v: number }>();
    for (const x of A.salidas) {
      const k = (x.concepto || 'Sin concepto').trim().toLowerCase();
      const e = m.get(k) || { n: (x.concepto || 'Sin concepto').trim(), v: 0 };
      e.v += x.monto;
      m.set(k, e);
    }
    return [...m.values()].sort((a, b) => b.v - a.v)[0] || null;
  }, [A]);

  // ---- Gráfico Ingresos y Gastos ----
  const [sel, setSel] = useState<string | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const columnas = useMemo(() => {
    const out: { clave: string; etiqueta: string; ingresos: number; gastos: number; n: number }[] = [];
    if (g.porMes) {
      const ini = new Date(g.d1 + 'T12:00:00');
      const fin = new Date(g.d2 + 'T12:00:00');
      let y = ini.getFullYear();
      let m = ini.getMonth();
      while (y < fin.getFullYear() || (y === fin.getFullYear() && m <= fin.getMonth())) {
        out.push({ clave: `${y}-${String(m + 1).padStart(2, '0')}`, etiqueta: MESES[m], ingresos: 0, gastos: 0, n: 0 });
        m++;
        if (m > 11) { m = 0; y++; }
      }
    } else {
      for (let i = 0; i < diasEntre(g.d1, g.d2); i++) {
        const dia = sumarDias(g.d1, i);
        out.push({ clave: dia, etiqueta: dia.slice(8) + '/' + dia.slice(5, 7), ingresos: 0, gastos: 0, n: 0 });
      }
    }
    const idx = new Map(out.map(c => [c.clave, c]));
    const key = (f: string) => (g.porMes ? f.slice(0, 7) : f);
    for (const s of todos) {
      if (s.estado !== 'COMPLETADO' || !enRango(s.fecha, g.d1, g.d2)) continue;
      const c = idx.get(key(s.fecha));
      if (c) { c.ingresos += montoServicio(s); c.n++; }
    }
    for (const m of caja) {
      if (m.tipo !== 'SALIDA' || !enRango(m.fecha, g.d1, g.d2)) continue;
      const c = idx.get(key(m.fecha));
      if (c) c.gastos += m.monto;
    }
    return out;
  }, [todos, caja, g.d1, g.d2, g.porMes]);
  const maxCol = Math.max(...columnas.map(c => Math.max(c.ingresos, c.gastos)), 0);
  const hayGrafico = maxCol > 0;
  const colSel = columnas.find(c => c.clave === sel) || null;
  const colHover = columnas.find(c => c.clave === hover) || null;
  const totIng = columnas.reduce((x, c) => x + c.ingresos, 0);
  const totGas = columnas.reduce((x, c) => x + c.gastos, 0);

  // ---- Servicios más rentables (costo directo = pago al operario por servicio, si está registrado) ----
  const [abierto, setAbierto] = useState<string | null>(null);
  const rentables = useMemo(() => {
    const m = new Map<string, { n: number; ingresos: number; costo: number; completo: boolean }>();
    for (const s of A.atendidos) {
      const ops = s.operarios || [];
      const costoServicio = ops.reduce((x, o) => x + (Number(o.sueldo_por_servicio) || 0), 0);
      const completo = ops.length > 0 && ops.every(o => (Number(o.sueldo_por_servicio) || 0) > 0);
      const items: ItemServicio[] = s.items && s.items.length ? s.items : [{ subcategoria_nombre: s.servicio_detalle || 'Sin nombre', precio: montoServicio(s) }];
      const totalItems = items.reduce((x, it) => x + (Number(it.precio) || 0), 0) || 1;
      for (const it of items) {
        const k = it.subcategoria_nombre || 'Sin nombre';
        const e = m.get(k) || { n: 0, ingresos: 0, costo: 0, completo: true };
        const precio = Number(it.precio) || 0;
        e.n++;
        e.ingresos += precio;
        e.costo += costoServicio * (precio / totalItems);
        e.completo = e.completo && completo;
        m.set(k, e);
      }
    }
    const lista = [...m.entries()].map(([nombre, e]) => ({
      nombre, ...e,
      ganancia: e.ingresos - e.costo,
      margen: e.completo && e.ingresos > 0 ? ((e.ingresos - e.costo) / e.ingresos) * 100 : null
    }));
    return lista.sort((a, b) => (b.margen ?? -1) - (a.margen ?? -1) || b.ingresos - a.ingresos).slice(0, 6);
  }, [A]);

  // ---- Métodos de pago (solo cobros registrados en Caja) ----
  const [metodoSel, setMetodoSel] = useState<string | null>(null);
  const metodos = useMemo(() => {
    const m = new Map<string, { valor: number; n: number }>();
    for (const x of A.entradas) {
      const k = clasificarMetodo(x.metodo_pago);
      const e = m.get(k) || { valor: 0, n: 0 };
      e.valor += x.monto;
      e.n++;
      m.set(k, e);
    }
    return [...m.entries()].map(([k, v]) => ({ clave: k, ...v, color: COLORES_METODO[k] })).sort((a, b) => b.valor - a.valor);
  }, [A]);
  const totalMetodos = metodos.reduce((x, m) => x + m.valor, 0);
  const detalleMetodo = metodoSel ? A.entradas.filter(x => clasificarMetodo(x.metodo_pago) === metodoSel).sort((a, b) => b.fecha.localeCompare(a.fecha)).slice(0, 5) : [];

  // ---- Rendimiento de operarios ----
  const [opAbierto, setOpAbierto] = useState<string | null>(null);
  const operarios = useMemo(() => {
    const m = new Map<string, { id: string; nombre: string; color?: string; asignados: number; finalizados: number; pendientes: number; cancelados: number; ingresos: number; lista: ServicioAgenda[] }>();
    for (const s of A.sv) {
      const ops = s.operarios || [];
      for (const o of ops) {
        const e = m.get(o.id) || { id: o.id, nombre: nombreOp(o), color: o.color, asignados: 0, finalizados: 0, pendientes: 0, cancelados: 0, ingresos: 0, lista: [] };
        if (s.estado === 'CANCELADO') e.cancelados++;
        else {
          e.asignados++;
          if (s.estado === 'COMPLETADO') { e.finalizados++; e.ingresos += montoServicio(s) / ops.length; }
          else e.pendientes++;
        }
        e.lista.push(s);
        m.set(o.id, e);
      }
    }
    return [...m.values()].sort((a, b) => b.finalizados - a.finalizados || b.asignados - a.asignados).slice(0, 6);
  }, [A]);
  const maxAsignados = Math.max(...operarios.map(o => o.asignados), 1);

  // ---- Próximas agendas ----
  const ahora = new Date();
  const minAhora = ahora.getHours() * 60 + ahora.getMinutes();
  const proximas = useMemo(() => {
    return todos
      .filter(s => s.fecha >= hoy && (s.estado === 'PENDIENTE' || s.estado === 'EN_CAMINO'))
      .sort((a, b) => a.fecha.localeCompare(b.fecha) || (minutosHora(a.hora_estimada) ?? 9999) - (minutosHora(b.hora_estimada) ?? 9999));
  }, [todos, hoy]);
  const sinOperario = proximas.filter(s => !(s.operarios && s.operarios.length)).length;
  const etiquetaDia = (f: string) => (f === hoy ? 'Hoy' : f === sumarDias(hoy, 1) ? 'Mañana' : new Date(f + 'T12:00:00').toLocaleDateString('es-PE', { weekday: 'short', day: 'numeric', month: 'short' }));

  const selector = (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-xs font-bold text-[var(--pro-muted)]">Periodo:</span>
      <Select valor={periodo} onChange={v => setPeriodo(v as Periodo)} opciones={ETIQUETA_PERIODO} />
      {periodo === 'rango' && (
        <>
          <input type="date" value={pDesde} onChange={e => setPDesde(e.target.value)} className="pro-input !py-1.5 !text-xs" />
          <input type="date" value={pHasta} onChange={e => setPHasta(e.target.value)} className="pro-input !py-1.5 !text-xs" />
        </>
      )}
      <span className="text-[11px] text-[var(--pro-faint)]">{d1} → {d2} · comparado con {p1} → {p2}</span>
    </div>
  );

  return (
    <div className="space-y-5">
      {selector}

      {/* Fila 1: indicadores */}
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
        <Kpi
          cargando={cargando} icon={TrendingUp} tono="var(--pro-accent)" titulo="Ingresos totales" onClick={() => onIr('finanzas')}
          valor={soles(A.ingresos)} spark={sIngresos}
          variacion={<Variacion valor={hayDatosPrev ? variacion(A.ingresos, P.ingresos) : null} />}
          extra={<p className="text-[11px] text-[var(--pro-faint)]">Servicios atendidos · cobrado en caja {soles(A.cobrado)}</p>}
        />
        <Kpi
          cargando={cargando} icon={PiggyBank} tono="var(--pro-purple)" titulo="Ganancia estimada" onClick={() => onIr('finanzas')}
          valor={A.ingresos > 0 || A.gastos > 0 ? soles(ganancia) : '—'} spark={sGanancia}
          variacion={<Variacion valor={hayDatosPrev ? variacion(ganancia, gananciaPrev) : null} />}
          extra={
            <p className="text-[11px] text-[var(--pro-faint)]">
              {margen !== null ? `Margen ${margen.toFixed(1)}% · ` : ''}<span className="text-[var(--pro-warn)] font-bold">Provisional</span>
              {A.gastos === 0 ? ': sin gastos registrados' : ': sin costos por servicio'}
            </p>
          }
        />
        <Kpi
          cargando={cargando} icon={ReceiptText} tono="var(--pro-warn)" titulo="Gastos" onClick={() => onIr('reportes')}
          valor={A.salidas.length ? soles(A.gastos) : '—'} spark={sGastos}
          variacion={A.salidas.length || P.salidas.length ? <Variacion valor={variacion(A.gastos, P.gastos)} invertir /> : <span className="text-[11px] text-[var(--pro-faint)]">{SIN_INFO}</span>}
          extra={topGasto ? <p className="text-[11px] text-[var(--pro-faint)] truncate">Mayor gasto: {topGasto.n} ({soles(topGasto.v)})</p> : undefined}
        />
        <Kpi
          cargando={cargando} icon={CalendarCheck} tono="var(--pro-good)" titulo="Servicios agendados" onClick={() => onIr('agendas')}
          valor={A.agendados.length} spark={sAgendas}
          variacion={<Variacion valor={hayDatosPrev ? variacion(A.agendados.length, P.agendados.length) : null} />}
          extra={<p className="text-[11px] text-[var(--pro-faint)]">{A.pendientes} pendientes · {A.cancelados} canceladas</p>}
        />
      </div>

      {/* Fila 2: Ingresos y gastos + rentables */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
        <SeccionPro
          titulo="Ingresos y Gastos" className="xl:col-span-2"
          subtitulo={`${totIng > 0 || totGas > 0 ? `Ingresos ${soles(totIng)} · Gastos ${soles(totGas)} · ` : ''}${g.d1} → ${g.d2}`}
          accion={
            <div className="flex items-center gap-2">
              {rg === 'rango' && (
                <>
                  <input type="date" value={gDesde} onChange={e => setGDesde(e.target.value)} className="pro-input !py-1.5 !text-xs" />
                  <input type="date" value={gHasta} onChange={e => setGHasta(e.target.value)} className="pro-input !py-1.5 !text-xs" />
                </>
              )}
              <Select valor={rg} onChange={v => { setRg(v as RangoGrafico); setSel(null); }} opciones={ETIQUETA_GRAFICO} />
            </div>
          }
        >
          <div className="flex items-center gap-4 text-xs text-[var(--pro-muted)]">
            <span className="inline-flex items-center gap-1.5"><i className="w-2.5 h-2.5 rounded-sm bg-[var(--pro-accent)]" />Ingresos (atendidos)</span>
            <span className="inline-flex items-center gap-1.5"><i className="w-2.5 h-2.5 rounded-sm bg-[var(--pro-purple)]" />Gastos (caja)</span>
          </div>
          {cargando ? <Vacio texto="Cargando…" /> : !hayGrafico ? <Vacio texto="No hay ingresos ni gastos registrados en este periodo." /> : (
            <div className="relative">
              <div className="flex">
                <div className="flex flex-col justify-between h-52 pr-2 text-[10px] text-[var(--pro-faint)] tabular-nums text-right">
                  {[1, 0.75, 0.5, 0.25, 0].map(f => (<span key={f}>{Math.round(maxCol * f).toLocaleString('es-PE')}</span>))}
                </div>
                <div className="flex-1 h-52 flex items-end gap-1 border-l border-b border-[var(--pro-border)] px-1">
                  {columnas.map(c => (
                    <button
                      key={c.clave} type="button"
                      onClick={() => setSel(sel === c.clave ? null : c.clave)}
                      onMouseEnter={() => setHover(c.clave)} onMouseLeave={() => setHover(null)}
                      className={`flex-1 min-w-0 h-full flex items-end justify-center gap-[2px] cursor-pointer rounded-t transition-colors ${sel === c.clave ? 'bg-[color-mix(in_srgb,var(--pro-primary)_16%,transparent)]' : 'hover:bg-[color-mix(in_srgb,var(--pro-primary)_8%,transparent)]'}`}
                      aria-label={`${c.etiqueta}: ingresos ${soles(c.ingresos)}, gastos ${soles(c.gastos)}`}
                    >
                      <span className="pro-bar pro-bar-a w-full max-w-[18px] rounded-t bg-[var(--pro-accent)]" style={{ height: `${(c.ingresos / maxCol) * 100}%`, minHeight: c.ingresos ? 2 : 0 }} />
                      <span className="pro-bar pro-bar-p w-full max-w-[18px] rounded-t bg-[var(--pro-purple)]" style={{ height: `${(c.gastos / maxCol) * 100}%`, minHeight: c.gastos ? 2 : 0 }} />
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex pl-10 pr-1 gap-1 mt-1">
                {columnas.map((c, i) => (
                  <span key={c.clave} className="flex-1 min-w-0 text-center text-[10px] text-[var(--pro-faint)] truncate">
                    {columnas.length > 16 && i % Math.ceil(columnas.length / 12) !== 0 ? '' : c.etiqueta}
                  </span>
                ))}
              </div>
              {colHover && (
                <div className="absolute top-0 right-0 pro-card px-3 py-2 text-xs shadow-lg pointer-events-none">
                  <p className="font-black text-[var(--pro-text)]">{colHover.etiqueta}</p>
                  <p className="text-[var(--pro-accent)] font-bold">Ingresos {soles(colHover.ingresos)}</p>
                  <p className="text-[var(--pro-purple)] font-bold">Gastos {soles(colHover.gastos)}</p>
                </div>
              )}
            </div>
          )}
          {colSel && (
            <div className="pro-card p-3 grid grid-cols-4 gap-3 text-center text-xs">
              <div><p className="text-[var(--pro-muted)]">Periodo</p><p className="font-black text-[var(--pro-text)]">{colSel.etiqueta}</p></div>
              <div><p className="text-[var(--pro-muted)]">Ingresos · {colSel.n} serv.</p><p className="font-black text-[var(--pro-accent)]">{soles(colSel.ingresos)}</p></div>
              <div><p className="text-[var(--pro-muted)]">Gastos</p><p className="font-black text-[var(--pro-purple)]">{soles(colSel.gastos)}</p></div>
              <div><p className="text-[var(--pro-muted)]">Diferencia</p><p className="font-black text-[var(--pro-text)]">{soles(colSel.ingresos - colSel.gastos)}</p></div>
            </div>
          )}
        </SeccionPro>

        <SeccionPro titulo="Servicios más rentables" subtitulo="Margen sobre el pago a operarios (costo directo registrado)" accion={<Star className="w-4 h-4 text-[var(--pro-warn)]" />}>
          {cargando ? <Vacio texto="Cargando…" /> : !rentables.length ? <Vacio texto="No hay servicios atendidos en este periodo." /> : (
            <ul className="space-y-3">
              {rentables.map(r => (
                <li key={r.nombre}>
                  <button type="button" onClick={() => setAbierto(abierto === r.nombre ? null : r.nombre)} className="w-full text-left cursor-pointer">
                    <div className="flex items-baseline justify-between gap-2 text-xs mb-1">
                      <span className="font-bold text-[var(--pro-text)] truncate">{r.nombre}</span>
                      <span className={`font-bold shrink-0 ${r.margen === null ? 'text-[var(--pro-faint)]' : 'text-[var(--pro-good)]'}`}>
                        {r.margen === null ? 'Sin costos registrados' : `Margen: ${r.margen.toFixed(0)}%`}
                      </span>
                    </div>
                    <div className="h-2 rounded-full pro-track overflow-hidden">
                      <div className="pro-fill pro-fill-good h-full rounded-full bg-[var(--pro-good)]" style={{ width: `${r.margen === null ? 0 : Math.max(2, Math.min(100, r.margen))}%` }} />
                    </div>
                  </button>
                  {abierto === r.nombre && (
                    <dl className="grid grid-cols-2 gap-x-4 gap-y-1 mt-2 text-[11px] pro-card p-2.5">
                      <dt className="text-[var(--pro-muted)]">Veces atendido</dt><dd className="text-right font-bold text-[var(--pro-text)]">{r.n}</dd>
                      <dt className="text-[var(--pro-muted)]">Ingresos</dt><dd className="text-right font-bold text-[var(--pro-text)]">{soles(r.ingresos)}</dd>
                      <dt className="text-[var(--pro-muted)]">Costo directo</dt><dd className="text-right font-bold text-[var(--pro-text)]">{r.completo ? soles(r.costo) : SIN_INFO}</dd>
                      <dt className="text-[var(--pro-muted)]">Ganancia</dt><dd className="text-right font-bold text-[var(--pro-text)]">{r.completo ? soles(r.ganancia) : '—'}</dd>
                    </dl>
                  )}
                </li>
              ))}
            </ul>
          )}
        </SeccionPro>
      </div>

      {/* Fila 3 */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
        <SeccionPro titulo="Métodos de pago" subtitulo="Solo cobros registrados en Caja" accion={<CreditCard className="w-4 h-4 text-[var(--pro-accent)]" />}>
          {cargando ? <Vacio texto="Cargando…" /> : !metodos.length ? <Vacio texto="No hay cobros registrados en Caja en este periodo." /> : (
            <>
              <div className="flex items-center gap-4">
                <Donut
                  porciones={metodos.map(m => ({ clave: m.clave, valor: m.valor, color: m.color }))}
                  seleccion={metodoSel} onSeleccion={setMetodoSel}
                  centro={<><p className="text-[10px] text-[var(--pro-muted)]">{metodoSel || 'Total cobrado'}</p><p className="text-sm font-black text-[var(--pro-text)] tabular-nums">{soles(metodoSel ? metodos.find(m => m.clave === metodoSel)?.valor || 0 : totalMetodos)}</p></>}
                />
                <ul className="flex-1 space-y-1.5 text-xs">
                  {metodos.map(m => (
                    <li key={m.clave}>
                      <button type="button" onClick={() => setMetodoSel(metodoSel === m.clave ? null : m.clave)} className="w-full flex items-center justify-between gap-2 cursor-pointer text-left">
                        <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--pro-text)]"><i className="w-2.5 h-2.5 rounded-sm" style={{ background: m.color }} />{m.clave}</span>
                        <span className="tabular-nums text-[var(--pro-muted)]">{((m.valor / totalMetodos) * 100).toFixed(1)}% · {m.n} op.</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
              {metodoSel && (
                <ul className="divide-y divide-[var(--pro-border)] text-[11px]">
                  {detalleMetodo.map(x => (
                    <li key={x.id} className="py-1.5 flex justify-between gap-2">
                      <span className="truncate text-[var(--pro-text)]">{x.fecha.slice(5)} · {x.concepto}{x.operario ? ` · ${x.operario}` : ''}</span>
                      <b className="tabular-nums shrink-0">{soles(x.monto)}</b>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </SeccionPro>

        <SeccionPro titulo="Rendimiento de operarios" subtitulo="Ordenado por servicios finalizados" accion={<Users className="w-4 h-4 text-[var(--pro-accent)]" />}>
          {cargando ? <Vacio texto="Cargando…" /> : !operarios.length ? <Vacio texto="No hay servicios con operarios asignados en este periodo." /> : (
            <ul className="space-y-3">
              {operarios.map(o => (
                <li key={o.id}>
                  <button type="button" onClick={() => setOpAbierto(opAbierto === o.id ? null : o.id)} className="w-full text-left cursor-pointer">
                    <div className="flex items-center gap-2.5">
                      <span className="pro-avatar w-8 h-8 rounded-full flex items-center justify-center text-xs font-black text-white shrink-0" style={{ background: o.color || 'var(--pro-primary)' }}>
                        {o.nombre.charAt(0).toUpperCase()}
                      </span>
                      <div className="flex-1 min-w-0">
                        <div className="flex justify-between gap-2 text-xs">
                          <span className="font-bold text-[var(--pro-text)] truncate">{o.nombre}</span>
                          <span className="text-[var(--pro-muted)] shrink-0 tabular-nums">{o.finalizados}/{o.asignados} serv.</span>
                        </div>
                        <div className="h-2 rounded-full pro-track overflow-hidden mt-1 flex">
                          <div className="pro-fill pro-fill-good h-full bg-[var(--pro-good)]" style={{ width: `${(o.finalizados / maxAsignados) * 100}%` }} />
                          <div className="pro-fill pro-fill-warn h-full bg-[var(--pro-warn)]" style={{ width: `${(o.pendientes / maxAsignados) * 100}%` }} />
                        </div>
                      </div>
                    </div>
                  </button>
                  {opAbierto === o.id && (
                    <div className="mt-2 pro-card p-2.5 text-[11px] space-y-1.5">
                      <div className="grid grid-cols-2 gap-x-4 gap-y-1">
                        <span className="text-[var(--pro-muted)]">Asignados</span><b className="text-right text-[var(--pro-text)]">{o.asignados}</b>
                        <span className="text-[var(--pro-muted)]">Finalizados</span><b className="text-right text-[var(--pro-good)]">{o.finalizados}</b>
                        <span className="text-[var(--pro-muted)]">Pendientes</span><b className="text-right text-[var(--pro-warn)]">{o.pendientes}</b>
                        <span className="text-[var(--pro-muted)]">Cancelados</span><b className="text-right text-[var(--pro-bad)]">{o.cancelados}</b>
                        <span className="text-[var(--pro-muted)]">Ingresos generados</span><b className="text-right text-[var(--pro-text)]">{soles(o.ingresos)}</b>
                        <span className="text-[var(--pro-muted)]">Puntualidad / calificación</span><b className="text-right text-[var(--pro-faint)]">Sin registros</b>
                      </div>
                      <ul className="divide-y divide-[var(--pro-border)] pt-1">
                        {o.lista.slice().sort((a, b) => b.fecha.localeCompare(a.fecha)).slice(0, 4).map(s => (
                          <li key={s.id} className="py-1 flex justify-between gap-2"><span className="truncate">{s.fecha.slice(5)} · {s.cliente_nombre}</span><EstadoBadge estado={s.estado} /></li>
                        ))}
                      </ul>
                    </div>
                  )}
                </li>
              ))}
              <li className="flex gap-3 text-[10px] text-[var(--pro-faint)]">
                <span className="inline-flex items-center gap-1"><i className="w-2 h-2 rounded-sm bg-[var(--pro-good)]" />Finalizados</span>
                <span className="inline-flex items-center gap-1"><i className="w-2 h-2 rounded-sm bg-[var(--pro-warn)]" />Pendientes</span>
              </li>
            </ul>
          )}
        </SeccionPro>

        <SeccionPro
          titulo="Próximas agendas" subtitulo={sinOperario ? `${sinOperario} sin operario asignado` : 'Pendientes y en camino, en orden cronológico'}
          accion={<button type="button" onClick={() => onIr('agendas')} className="text-xs font-bold text-[var(--pro-accent)] hover:underline cursor-pointer inline-flex items-center gap-1">Ver todas <ArrowRight className="w-3.5 h-3.5" /></button>}
        >
          {cargando ? <Vacio texto="Cargando…" /> : !proximas.length ? (
            <div className="text-center py-6 text-xs text-[var(--pro-faint)] space-y-1"><CalendarClock className="w-6 h-6 mx-auto" /><p>No hay agendas próximas.</p></div>
          ) : (
            <ul className="divide-y divide-[var(--pro-border)]">
              {proximas.slice(0, 6).map(s => {
                const min = minutosHora(s.hora_estimada);
                const retrasada = s.fecha === hoy && s.estado === 'PENDIENTE' && min !== null && min < minAhora;
                const ops = (s.operarios || []).map(nombreOp).join(', ');
                return (
                  <li key={s.id}>
                    <button type="button" onClick={() => onIr('agendas')} className="w-full text-left py-2.5 flex items-start justify-between gap-3 cursor-pointer hover:bg-[color-mix(in_srgb,var(--pro-primary)_6%,transparent)] rounded-lg px-1">
                      <div className="min-w-0">
                        <p className="text-[11px] font-bold text-[var(--pro-accent)]">{etiquetaDia(s.fecha)} · {s.hora_estimada || s.horario}</p>
                        <p className="text-sm font-bold text-[var(--pro-text)] truncate">{s.cliente_nombre}</p>
                        <p className="text-[11px] text-[var(--pro-muted)] truncate">{s.servicio_detalle}{s.distrito ? ` · ${s.distrito}` : ''}</p>
                        <p className={`text-[11px] truncate inline-flex items-center gap-1 ${ops ? 'text-[var(--pro-muted)]' : 'text-[var(--pro-warn)] font-bold'}`}>
                          {ops || <><UserX className="w-3 h-3" />Sin operario</>}
                        </p>
                      </div>
                      <div className="flex flex-col items-end gap-1 shrink-0">
                        <EstadoBadge estado={s.estado} />
                        {retrasada && <span className="inline-flex items-center gap-1 text-[10px] font-bold text-[var(--pro-bad)]"><AlertTriangle className="w-3 h-3" />Retrasada</span>}
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </SeccionPro>
      </div>
    </div>
  );
};
