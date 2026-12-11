import React, { useEffect, useMemo, useState } from 'react';
import { Wallet, TrendingUp, ReceiptText, PiggyBank, Info } from 'lucide-react';
import { ServicioAgenda } from '../types';
import { fetchServiciosEnRango } from '../integrations/supabase-main/services';
import { fetchMovimientos, calcularTotales, MovimientoCaja } from '../integrations/supabase-main/caja';
import { StatCard, Variacion, variacion, BarList, SeccionPro, montoServicio, soles, SIN_INFO, fechaLocal, sumarDias, diasEntre } from './proUi';

type Periodo = 'semana' | 'mes' | 'mes_anterior' | 'rango';

const rango = (p: Periodo, desde: string, hasta: string): [string, string] => {
  const d = new Date();
  if (p === 'semana') return [sumarDias(fechaLocal(), -6), fechaLocal()];
  if (p === 'mes') return [fechaLocal(new Date(d.getFullYear(), d.getMonth(), 1)), fechaLocal()];
  if (p === 'mes_anterior') return [fechaLocal(new Date(d.getFullYear(), d.getMonth() - 1, 1)), fechaLocal(new Date(d.getFullYear(), d.getMonth(), 0))];
  return desde <= hasta ? [desde, hasta] : [hasta, desde];
};

const pct = (parte: number, total: number) => (total > 0 ? `${((parte / total) * 100).toFixed(0)}%` : '—');

interface Datos {
  servicios: ServicioAgenda[];
  caja: MovimientoCaja[];
}

export const ProFinanzasView: React.FC = () => {
  const [periodo, setPeriodo] = useState<Periodo>('mes');
  const [desde, setDesde] = useState(fechaLocal());
  const [hasta, setHasta] = useState(fechaLocal());
  const [actual, setActual] = useState<Datos | null>(null);
  const [previo, setPrevio] = useState<Datos | null>(null);

  const [d1, d2] = rango(periodo, desde, hasta);
  const dias = diasEntre(d1, d2);
  const p2 = sumarDias(d1, -1);
  const p1 = sumarDias(d1, -dias);

  useEffect(() => {
    let vivo = true;
    setActual(null);
    setPrevio(null);
    const cargar = async (a: string, b: string): Promise<Datos> => {
      const [servicios, caja] = await Promise.all([fetchServiciosEnRango(a, b), fetchMovimientos(a, b)]);
      return { servicios, caja };
    };
    cargar(d1, d2).then(r => vivo && setActual(r));
    cargar(p1, p2).then(r => vivo && setPrevio(r));
    return () => {
      vivo = false;
    };
  }, [d1, d2]);

  const calc = (d: Datos | null) => {
    if (!d) return null;
    const validos = d.servicios.filter(s => s.estado !== 'CANCELADO');
    const atendidos = d.servicios.filter(s => s.estado === 'COMPLETADO');
    const cancelados = d.servicios.filter(s => s.estado === 'CANCELADO');
    const sum = (l: ServicioAgenda[]) => l.reduce((a, s) => a + montoServicio(s), 0);
    const t = calcularTotales(d.caja);
    return {
      registrados: sum(validos),
      nRegistrados: validos.length,
      atendidos: sum(atendidos),
      nAtendidos: atendidos.length,
      cancelados: sum(cancelados),
      nCancelados: cancelados.length,
      total: d.servicios.length,
      cobrado: t.entradas,
      gastos: t.salidas,
      hayCaja: d.caja.length > 0,
      validos,
      atendidosLista: atendidos
    };
  };

  const A = useMemo(() => calc(actual), [actual]);
  const P = useMemo(() => calc(previo), [previo]);

  const ganancia = A && A.hayCaja ? A.atendidos - A.gastos : null;
  const gananciaPrev = P && P.hayCaja ? P.atendidos - P.gastos : null;

  // Agrupaciones sobre datos reales
  const porMetodo = useMemo(() => {
    if (!A) return [];
    const m = new Map<string, { monto: number; n: number }>();
    for (const s of A.validos) {
      const k = s.metodo_pago || 'Sin método';
      const x = m.get(k) || { monto: 0, n: 0 };
      x.monto += montoServicio(s);
      x.n++;
      m.set(k, x);
    }
    return [...m.entries()].sort((a, b) => b[1].monto - a[1].monto).map(([etiqueta, v]) => ({ etiqueta, valor: v.monto, detalle: `${v.n} serv. · ${pct(v.monto, A.registrados)}` }));
  }, [A]);

  const porServicio = useMemo(() => {
    if (!A) return [];
    const m = new Map<string, { monto: number; n: number }>();
    for (const s of A.validos) {
      const items = s.items && s.items.length ? s.items : null;
      if (items) {
        for (const it of items) {
          const k = it.subcategoria_nombre || 'Sin nombre';
          const x = m.get(k) || { monto: 0, n: 0 };
          x.monto += Number(it.precio) || 0;
          x.n++;
          m.set(k, x);
        }
      } else {
        const k = s.servicio_detalle || 'Sin nombre';
        const x = m.get(k) || { monto: 0, n: 0 };
        x.monto += montoServicio(s);
        x.n++;
        m.set(k, x);
      }
    }
    return [...m.entries()]
      .sort((a, b) => b[1].monto - a[1].monto)
      .slice(0, 8)
      .map(([etiqueta, v]) => ({ etiqueta, valor: v.monto, detalle: `${v.n} × · prom. ${soles(v.monto / v.n)}` }));
  }, [A]);

  const porOperario = useMemo(() => {
    if (!A) return [];
    const m = new Map<string, { nombre: string; n: number; ingreso: number; sueldo: number; sinSueldo: boolean }>();
    for (const s of A.atendidosLista) {
      const ops = s.operarios || [];
      if (!ops.length) continue;
      for (const o of ops) {
        const x = m.get(o.id) || { nombre: o.nombres || o.nombre_completo || 'Operario', n: 0, ingreso: 0, sueldo: 0, sinSueldo: false };
        x.n++;
        x.ingreso += montoServicio(s) / ops.length;
        if (o.sueldo_por_servicio) x.sueldo += Number(o.sueldo_por_servicio);
        else x.sinSueldo = true;
        m.set(o.id, x);
      }
    }
    return [...m.values()].sort((a, b) => b.ingreso - a.ingreso);
  }, [A]);

  const proyeccion = useMemo(() => {
    // Solo para el mes en curso y con al menos 7 días transcurridos con datos
    if (periodo !== 'mes' || !A) return null;
    const hoy = new Date();
    const transcurridos = hoy.getDate();
    if (transcurridos < 7 || A.nAtendidos < 3) return null;
    const diasMes = new Date(hoy.getFullYear(), hoy.getMonth() + 1, 0).getDate();
    return { valor: (A.atendidos / transcurridos) * diasMes, transcurridos, diasMes };
  }, [A, periodo]);

  const cancelRate = A && A.total ? (A.nCancelados / A.total) * 100 : null;
  const cancelRatePrev = P && P.total ? (P.nCancelados / P.total) * 100 : null;

  const cargando = !A;
  const etiqueta = periodo === 'semana' ? 'Últimos 7 días' : periodo === 'mes' ? 'Este mes' : periodo === 'mes_anterior' ? 'Mes anterior' : 'Rango personalizado';

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <select value={periodo} onChange={e => setPeriodo(e.target.value as Periodo)} className="pro-input px-3 py-2.5 text-sm font-semibold cursor-pointer" aria-label="Periodo">
          <option value="semana">Últimos 7 días</option>
          <option value="mes">Este mes</option>
          <option value="mes_anterior">Mes anterior</option>
          <option value="rango">Rango personalizado</option>
        </select>
        {periodo === 'rango' && (
          <div className="flex items-center gap-2">
            <input type="date" value={desde} onChange={e => setDesde(e.target.value)} className="pro-input px-3 py-2 text-sm" aria-label="Desde" />
            <span className="text-xs text-[var(--pro-faint)]">a</span>
            <input type="date" value={hasta} onChange={e => setHasta(e.target.value)} className="pro-input px-3 py-2 text-sm" aria-label="Hasta" />
          </div>
        )}
        <p className="text-xs text-[var(--pro-muted)]">{etiqueta}: {d1} → {d2} · comparado con {p1} → {p2}</p>
      </div>

      <div className="pro-card p-3.5 flex items-start gap-2.5 text-xs text-[var(--pro-muted)]">
        <Info className="w-4 h-4 mt-0.5 shrink-0 text-[var(--pro-accent)]" />
        <p>
          <b className="text-[var(--pro-text)]">Ingresos registrados</b> son las agendas no canceladas (lo que se vendió). <b className="text-[var(--pro-text)]">Cobrado</b> y <b className="text-[var(--pro-text)]">gastos</b> salen de los movimientos de Caja.
          La <b className="text-[var(--pro-text)]">ganancia estimada</b> = ingresos de agendas atendidas − gastos de caja. Nada de esto es contabilidad oficial.
        </p>
      </div>

      <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
        <StatCard
          icon={TrendingUp}
          valor={cargando ? '…' : soles(A!.registrados)}
          label="Ingresos registrados"
          pie={cargando ? null : <Variacion valor={P ? variacion(A!.registrados, P.registrados) : null} />}
        />
        <StatCard
          icon={Wallet}
          tono="var(--pro-good)"
          valor={cargando ? '…' : A!.hayCaja ? soles(A!.cobrado) : '—'}
          label="Cobrado (entradas de caja)"
          pie={cargando || !A!.hayCaja ? <span className="text-[11px] text-[var(--pro-faint)]">{SIN_INFO}: no hay movimientos de caja en el periodo</span> : <Variacion valor={P && P.hayCaja ? variacion(A!.cobrado, P.cobrado) : null} />}
        />
        <StatCard
          icon={ReceiptText}
          tono="var(--pro-bad)"
          valor={cargando ? '…' : A!.hayCaja ? soles(A!.gastos) : '—'}
          label="Gastos (salidas de caja)"
          pie={cargando || !A!.hayCaja ? <span className="text-[11px] text-[var(--pro-faint)]">{SIN_INFO}: no hay movimientos de caja en el periodo</span> : <Variacion valor={P && P.hayCaja ? variacion(A!.gastos, P.gastos) : null} invertir />}
        />
        <StatCard
          icon={PiggyBank}
          tono="var(--pro-accent)"
          valor={cargando ? '…' : ganancia === null ? '—' : soles(ganancia)}
          label="Ganancia estimada"
          pie={cargando || ganancia === null ? <span className="text-[11px] text-[var(--pro-faint)]">{SIN_INFO}: requiere gastos registrados en Caja</span> : <Variacion valor={gananciaPrev !== null ? variacion(ganancia, gananciaPrev) : null} />}
        />
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        <SeccionPro titulo="Servicios realizados" subtitulo="Estado de las agendas del periodo">
          {cargando ? (
            <p className="text-xs text-[var(--pro-muted)]">Cargando…</p>
          ) : A!.total === 0 ? (
            <p className="text-xs text-[var(--pro-faint)] py-4 text-center">{SIN_INFO}</p>
          ) : (
            <dl className="grid grid-cols-3 gap-3 text-center">
              <div className="pro-card p-3"><dd className="text-xl font-black text-[var(--pro-good)]">{A!.nAtendidos}</dd><dt className="text-[11px] text-[var(--pro-muted)]">Atendidas</dt></div>
              <div className="pro-card p-3"><dd className="text-xl font-black text-[var(--pro-text)]">{A!.nRegistrados - A!.nAtendidos}</dd><dt className="text-[11px] text-[var(--pro-muted)]">Por atender</dt></div>
              <div className="pro-card p-3"><dd className="text-xl font-black text-[var(--pro-bad)]">{A!.nCancelados}</dd><dt className="text-[11px] text-[var(--pro-muted)]">Canceladas</dt></div>
            </dl>
          )}
        </SeccionPro>

        <SeccionPro titulo="Análisis de cancelaciones" subtitulo="Agendas canceladas sobre el total del periodo">
          {cargando ? (
            <p className="text-xs text-[var(--pro-muted)]">Cargando…</p>
          ) : cancelRate === null ? (
            <p className="text-xs text-[var(--pro-faint)] py-4 text-center">{SIN_INFO}</p>
          ) : (
            <div className="space-y-2">
              <p className="text-3xl font-black text-[var(--pro-text)] tabular-nums">{cancelRate.toFixed(1)}%</p>
              <p className="text-xs text-[var(--pro-muted)]">
                {A!.nCancelados} de {A!.total} agendas · ingreso no concretado {soles(A!.cancelados)}
              </p>
              <Variacion valor={cancelRatePrev !== null ? variacion(cancelRate, cancelRatePrev) : null} invertir />
            </div>
          )}
        </SeccionPro>

        <SeccionPro titulo="Métodos de pago" subtitulo="Ingresos registrados por método">
          {cargando ? <p className="text-xs text-[var(--pro-muted)]">Cargando…</p> : <BarList filas={porMetodo} formato={soles} />}
        </SeccionPro>

        <SeccionPro titulo="Ingresos por servicio" subtitulo="Rentabilidad exacta no disponible: no se registra el costo de cada servicio">
          {cargando ? <p className="text-xs text-[var(--pro-muted)]">Cargando…</p> : <BarList filas={porServicio} formato={soles} />}
        </SeccionPro>

        <SeccionPro titulo="Rendimiento por operario" subtitulo="Solo agendas atendidas con operario asignado" className="xl:col-span-2">
          {cargando ? (
            <p className="text-xs text-[var(--pro-muted)]">Cargando…</p>
          ) : !porOperario.length ? (
            <p className="text-xs text-[var(--pro-faint)] py-4 text-center">{SIN_INFO}</p>
          ) : (
            <table className="pro-table w-full text-sm">
              <thead>
                <tr className="text-left text-xs font-bold">
                  <th className="py-2">Operario</th>
                  <th className="py-2 text-right">Servicios</th>
                  <th className="py-2 text-right">Ingreso generado</th>
                  <th className="py-2 text-right">Pago estimado</th>
                  <th className="py-2 text-right">Margen</th>
                </tr>
              </thead>
              <tbody>
                {porOperario.map(o => (
                  <tr key={o.nombre}>
                    <td className="py-2.5 font-bold text-[var(--pro-text)]">{o.nombre}</td>
                    <td className="py-2.5 text-right tabular-nums">{o.n}</td>
                    <td className="py-2.5 text-right tabular-nums">{soles(o.ingreso)}</td>
                    <td className="py-2.5 text-right tabular-nums">{o.sinSueldo ? <span className="text-[var(--pro-faint)]">{SIN_INFO}</span> : soles(o.sueldo)}</td>
                    <td className="py-2.5 text-right tabular-nums font-bold">{o.sinSueldo ? '—' : soles(o.ingreso - o.sueldo)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </SeccionPro>

        <SeccionPro titulo="Comparación de periodos" subtitulo="Este periodo frente al anterior de igual duración">
          {cargando || !P ? (
            <p className="text-xs text-[var(--pro-muted)]">Cargando…</p>
          ) : (
            <table className="pro-table w-full text-sm">
              <thead>
                <tr className="text-left text-xs font-bold">
                  <th className="py-2">Concepto</th>
                  <th className="py-2 text-right">Anterior</th>
                  <th className="py-2 text-right">Actual</th>
                  <th className="py-2 text-right">Cambio</th>
                </tr>
              </thead>
              <tbody>
                {[
                  { n: 'Ingresos registrados', a: A!.registrados, p: P.registrados, f: soles },
                  { n: 'Servicios (no cancelados)', a: A!.nRegistrados, p: P.nRegistrados, f: (x: number) => String(x) },
                  { n: 'Servicios atendidos', a: A!.nAtendidos, p: P.nAtendidos, f: (x: number) => String(x) }
                ].map(r => (
                  <tr key={r.n}>
                    <td className="py-2.5 font-semibold text-[var(--pro-text)]">{r.n}</td>
                    <td className="py-2.5 text-right tabular-nums text-[var(--pro-muted)]">{r.f(r.p)}</td>
                    <td className="py-2.5 text-right tabular-nums">{r.f(r.a)}</td>
                    <td className="py-2.5 text-right"><Variacion valor={variacion(r.a, r.p)} sufijo="" /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </SeccionPro>

        <SeccionPro titulo="Proyección financiera" subtitulo="Estimación lineal del mes en curso">
          {proyeccion ? (
            <div className="space-y-1.5">
              <p className="text-3xl font-black text-[var(--pro-text)] tabular-nums">{soles(proyeccion.valor)}</p>
              <p className="text-xs text-[var(--pro-muted)]">
                Ingresos de agendas atendidas proyectados a fin de mes, según el ritmo de {proyeccion.transcurridos} de {proyeccion.diasMes} días. Es una estimación, no un valor real.
              </p>
            </div>
          ) : (
            <p className="text-xs text-[var(--pro-faint)] py-4 text-center">
              {SIN_INFO}. Se calcula con el periodo «Este mes» cuando hay al menos 7 días y 3 servicios atendidos.
            </p>
          )}
        </SeccionPro>
      </div>
    </div>
  );
};
