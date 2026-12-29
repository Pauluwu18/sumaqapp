import React, { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { X, ChevronLeft, ChevronRight, Navigation, Eye, MapPin, Route } from 'lucide-react';
import type { Operario, ServicioAgenda } from '../../types';
import { ordenTurno } from '../../utils/businessRules';
import { ubicacionDeServicio } from '../../utils/sugerenciaOperarios';
import { resolverCoordenadas, rutaPorCalles, type RutaPorCalles } from '../../integrations/supabase-main/ubicacion';
import { enlaceComoLlegar } from '../../utils/comoLlegar';

// =========================================================================
// MAPA DEL DÍA: todos los servicios en un mapa, por colores de operario, con su ruta en orden.
// Mapa: OpenStreetMap (gratis, sin clave). Puntos aproximados = centro del distrito.
// =========================================================================

interface Props {
  fecha: string;
  servicios: ServicioAgenda[];
  operarios: Operario[];
  onCambiarDia: (offset: number) => void;
  onVer: (s: ServicioAgenda) => void;
  onClose: () => void;
}

const SIN_ASIGNAR = '__sin__';
const PALETA = ['#00CED1', '#f59e0b', '#8b5cf6', '#ec4899', '#10b981', '#ef4444', '#0284c7', '#84cc16', '#FACC15', '#F97316', '#22D3EE', '#6366F1', '#D946EF', '#F43F5E', '#14B8A6', '#7C3AED'];
const GRIS = '#6B7A8F';

const minutosDeHora = (h?: string): number => {
  const m = (h || '').toLowerCase().match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/);
  if (!m) return 0;
  let hh = Number(m[1]) % 12;
  if (m[3] === 'pm') hh += 12;
  return hh * 60 + Number(m[2] || 0);
};
const orden = (s: ServicioAgenda) => ordenTurno(s.horario) * 10000 + minutosDeHora(s.hora_estimada);
const idOp = (s: ServicioAgenda) => s.operario_ids?.[0] || s.operario_id || s.operarios?.[0]?.id || SIN_ASIGNAR;
const nombreOp = (o?: Operario) => (o ? o.nombres || o.nombre_completo || 'Operario' : 'Sin asignar');
const horaCorta = (h?: string) => (h || '').replace(/\s*aprox\.?/i, '').split('-')[0].trim() || 'Sin hora';
const esc = (t: string) => t.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

interface PuntoMapa {
  s: ServicioAgenda;
  lat: number;
  lng: number;
  exacta: boolean;
  op: string;
  n: number;
  color: string;
}

export const MapaDia: React.FC<Props> = ({ fecha, servicios, operarios, onCambiarDia, onVer, onClose }) => {
  const contenedor = useRef<HTMLDivElement>(null);
  const mapa = useRef<L.Map | null>(null);
  const capa = useRef<L.LayerGroup | null>(null);
  const encuadrado = useRef('');
  const [resueltas, setResueltas] = useState<Record<string, { lat: number; lng: number }>>({});
  const [oculto, setOculto] = useState<Set<string>>(new Set());
  const [rutas, setRutas] = useState(true);
  const [elegido, setElegido] = useState<string | null>(null);
  const [calles, setCalles] = useState<Record<string, RutaPorCalles>>({});
  const [calculando, setCalculando] = useState(false);
  const [fallaCalles, setFallaCalles] = useState(false);

  const activos = useMemo(() => servicios.filter(s => s.estado !== 'CANCELADO').sort((a, b) => orden(a) - orden(b)), [servicios]);

  // Links cortos de Maps sin coordenadas: se resuelven de a uno en segundo plano (la función las recuerda)
  useEffect(() => {
    let vigente = true;
    (async () => {
      for (const s of activos) {
        if (!vigente) return;
        if (s.link_maps && !ubicacionDeServicio(s)?.exacta && !resueltas[s.id]) {
          const c = await resolverCoordenadas(s.link_maps);
          if (c && vigente) setResueltas(r => ({ ...r, [s.id]: c }));
        }
      }
    })();
    return () => { vigente = false; };
  }, [activos]); // eslint-disable-line react-hooks/exhaustive-deps

  const colores = useMemo(() => {
    const m = new Map<string, string>();
    operarios.forEach((o, i) => m.set(o.id, o.color || PALETA[i % PALETA.length]));
    m.set(SIN_ASIGNAR, GRIS);
    return m;
  }, [operarios]);

  const { puntos, sinUbicar } = useMemo(() => {
    const cont = new Map<string, number>();
    const pts: PuntoMapa[] = [];
    const sin: ServicioAgenda[] = [];
    for (const s of activos) {
      const r = resueltas[s.id];
      const u = r ? { ...r, exacta: true } : ubicacionDeServicio(s);
      if (!u) { sin.push(s); continue; }
      const op = idOp(s);
      const n = (cont.get(op) || 0) + 1;
      cont.set(op, n);
      pts.push({ s, lat: u.lat, lng: u.lng, exacta: u.exacta, op, n, color: colores.get(op) || GRIS });
    }
    // Puntos aproximados del mismo distrito caerían uno encima de otro: se abren en abanico
    const vistos = new Map<string, number>();
    for (const p of pts) {
      if (p.exacta) continue;
      const k = `${p.lat},${p.lng}`;
      const i = vistos.get(k) || 0;
      vistos.set(k, i + 1);
      if (i > 0) {
        const ang = i * 2.4;
        p.lat += Math.sin(ang) * 0.0045 * Math.sqrt(i);
        p.lng += Math.cos(ang) * 0.0045 * Math.sqrt(i);
      }
    }
    return { puntos: pts, sinUbicar: sin };
  }, [activos, resueltas, colores]);

  const operariosDelDia = useMemo(() => {
    const ids = Array.from(new Set(activos.map(idOp)));
    return ids.map(id => ({ id, nombre: nombreOp(operarios.find(o => o.id === id)), color: colores.get(id) || GRIS, n: activos.filter(s => idOp(s) === id).length }));
  }, [activos, operarios, colores]);

  // Recorrido de cada operario en orden: solo si todos sus puntos son exactos (si no, los km no valdrían)
  const recorridos = useMemo(() => {
    const porOp = new Map<string, PuntoMapa[]>();
    puntos.forEach(p => porOp.set(p.op, [...(porOp.get(p.op) || []), p]));
    const out: { op: string; clave: string; lista: PuntoMapa[] }[] = [];
    porOp.forEach((lista, op) => {
      if (op === SIN_ASIGNAR || lista.length < 2 || lista.length > 25 || lista.some(p => !p.exacta)) return;
      out.push({ op, clave: lista.map(p => `${p.s.id}:${p.lat.toFixed(5)},${p.lng.toFixed(5)}`).join('|'), lista });
    });
    return out;
  }, [puntos]);

  useEffect(() => {
    let vigente = true;
    setFallaCalles(false);
    (async () => {
      const nuevo: Record<string, RutaPorCalles> = {};
      setCalculando(recorridos.length > 0);
      for (const r of recorridos) {
        const res = await rutaPorCalles(r.lista.map(p => ({ lat: p.lat, lng: p.lng })));
        if (!vigente) return;
        if (res) nuevo[r.clave] = res;
        else setFallaCalles(true);
      }
      if (vigente) {
        setCalles(prev => ({ ...prev, ...nuevo }));
        setCalculando(false);
      }
    })();
    return () => { vigente = false; };
  }, [recorridos]);

  const calleDe = (op: string) => {
    const r = recorridos.find(x => x.op === op);
    return r ? { r, datos: calles[r.clave] } : null;
  };
  const resumenOp = (op: string) => {
    const d = calleDe(op)?.datos;
    if (!d) return null;
    return { km: d.tramos.reduce((a, t) => a + t.km, 0), min: d.tramos.reduce((a, t) => a + t.min, 0) };
  };
  const fmtKm = (km: number) => `${km.toLocaleString('es-PE', { maximumFractionDigits: 1 })} km`;
  const fmtMin = (min: number) => (min >= 60 ? `${Math.floor(min / 60)} h ${Math.round(min % 60)} min` : `${Math.round(min)} min`);

  // Crear el mapa una sola vez
  useEffect(() => {
    if (!contenedor.current || mapa.current) return;
    const m = L.map(contenedor.current, { zoomControl: false, attributionControl: true }).setView([-12.08, -77.03], 11);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '© OpenStreetMap'
    }).addTo(m);
    L.control.zoom({ position: 'bottomright' }).addTo(m);
    capa.current = L.layerGroup().addTo(m);
    mapa.current = m;
    setTimeout(() => m.invalidateSize(), 200);
    return () => { m.remove(); mapa.current = null; capa.current = null; };
  }, []);

  // Dibujar puntos y rutas
  useEffect(() => {
    const m = mapa.current;
    const g = capa.current;
    if (!m || !g) return;
    g.clearLayers();
    const visibles = puntos.filter(p => !oculto.has(p.op));
    if (rutas) {
      const porOp = new Map<string, PuntoMapa[]>();
      visibles.forEach(p => porOp.set(p.op, [...(porOp.get(p.op) || []), p]));
      porOp.forEach((lista, op) => {
        if (op === SIN_ASIGNAR || lista.length < 2) return;
        const c = calleDe(op)?.datos;
        if (c && c.coords.length > 1) L.polyline(c.coords, { color: lista[0].color, weight: 4, opacity: 0.85 }).addTo(g);
        else L.polyline(lista.map(p => [p.lat, p.lng] as [number, number]), { color: lista[0].color, weight: 3, opacity: 0.7, dashArray: '7 7' }).addTo(g);
      });
    }
    visibles.forEach(p => {
      const sel = elegido === p.s.id;
      const borde = p.exacta ? '3px solid #fff' : '3px dashed #fff';
      // El 1er servicio de cada operario lleva su nombre ("1 SAID"), para ubicar rápido de quién es la ruta
      const primero = p.op !== SIN_ASIGNAR && p.n === 1;
      const nombre = primero ? esc(nombreOp(operarios.find(o => o.id === p.op)).split(' ')[0].toUpperCase()) : '';
      const icono = primero
        ? L.divIcon({
            className: '',
            iconSize: [0, 0],
            iconAnchor: [0, 0],
            html: `<div style="position:absolute;left:0;top:0;transform:translate(-16px,-50%)${sel ? ' scale(1.25)' : ''};transform-origin:16px 50%;display:flex;align-items:center;gap:5px;height:32px;padding:0 10px 0 3px;border-radius:16px;background:${p.color};color:#0A0E11;font:900 12px sans-serif;white-space:nowrap;border:${borde};opacity:${p.exacta ? 1 : 0.85};box-shadow:0 2px 8px rgba(0,0,0,.6)"><span style="width:20px;height:20px;border-radius:50%;background:#0A0E11;color:${p.color};display:flex;align-items:center;justify-content:center;font-size:11px">1</span>${nombre}</div>`
          })
        : L.divIcon({
            className: '',
            iconSize: [32, 32],
            iconAnchor: [16, 16],
            html: `<div style="width:32px;height:32px;border-radius:50%;background:${p.color};color:#0A0E11;font:900 13px sans-serif;display:flex;align-items:center;justify-content:center;border:${borde};opacity:${p.exacta ? 1 : 0.8};box-shadow:0 2px 8px rgba(0,0,0,.6);${sel ? 'transform:scale(1.35);' : ''}">${p.op === SIN_ASIGNAR ? '•' : p.n}</div>`
          });
      L.marker([p.lat, p.lng], { icon: icono, title: esc(p.s.cliente_nombre), zIndexOffset: primero ? 500 : 0 })
        .on('click', () => setElegido(p.s.id))
        .addTo(g);
    });
    const firma = visibles.map(p => p.s.id).join(',') + fecha;
    if (visibles.length && encuadrado.current !== firma) {
      encuadrado.current = firma;
      m.fitBounds(L.latLngBounds(visibles.map(p => [p.lat, p.lng] as [number, number])), { padding: [50, 50], maxZoom: 15 });
    }
  }, [puntos, oculto, rutas, elegido, fecha, calles, recorridos]); // eslint-disable-line react-hooks/exhaustive-deps

  const fechaBonita = new Date(fecha + 'T12:00:00').toLocaleDateString('es-PE', { weekday: 'long', day: 'numeric', month: 'long' });
  const sel = puntos.find(p => p.s.id === elegido);
  const tramoSel = (() => {
    if (!sel || sel.n < 2) return null;
    return calleDe(sel.op)?.datos?.tramos[sel.n - 2] || null;
  })();
  const urlRuta = (p: PuntoMapa) => enlaceComoLlegar({ ...p.s, ...(p.exacta ? { lat: p.lat, lng: p.lng } : { lat: undefined, lng: undefined }) }).url;
  const alternar = (id: string) => setOculto(prev => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  return (
    <div className="fixed inset-0 z-[60] bg-[#0A0E11] flex flex-col">
      <div className="flex items-center justify-between gap-2 px-3 py-2.5 border-b border-[#252D38] bg-[#111418]">
        <div className="flex items-center gap-1.5 min-w-0">
          <button onClick={() => onCambiarDia(-1)} className="p-2 rounded-lg bg-[#181D22] text-[#8A9BB0]" aria-label="Día anterior"><ChevronLeft className="w-4 h-4" /></button>
          <div className="min-w-0 text-center px-1">
            <p className="text-sm font-black text-[#F0F4F8] first-letter:uppercase truncate">{fechaBonita}</p>
            <p className="text-[10px] text-[#8A9BB0]">{puntos.length} en el mapa{sinUbicar.length ? ` · ${sinUbicar.length} sin ubicación` : ''}</p>
          </div>
          <button onClick={() => onCambiarDia(1)} className="p-2 rounded-lg bg-[#181D22] text-[#8A9BB0]" aria-label="Día siguiente"><ChevronRight className="w-4 h-4" /></button>
        </div>
        <div className="flex items-center gap-1.5">
          <button onClick={() => setRutas(r => !r)} className={`p-2 rounded-lg border text-xs font-black flex items-center gap-1 ${rutas ? 'bg-[#00CED1]/15 border-[#00CED1]/50 text-[#00CED1]' : 'bg-[#181D22] border-[#2E3847] text-[#8A9BB0]'}`} aria-label="Mostrar rutas"><Route className="w-4 h-4" /><span className="hidden sm:inline">Rutas</span></button>
          <button onClick={onClose} className="p-2 rounded-lg bg-[#181D22] border border-[#2E3847] text-[#F0F4F8]" aria-label="Cerrar mapa"><X className="w-4 h-4" /></button>
        </div>
      </div>

      <div className="flex gap-1.5 overflow-x-auto px-3 py-2 bg-[#111418] border-b border-[#252D38] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {operariosDelDia.map(o => (
          <button key={o.id} onClick={() => alternar(o.id)}
            className={`shrink-0 px-2.5 py-1.5 rounded-full border text-[11px] font-black flex items-center gap-1.5 transition ${oculto.has(o.id) ? 'opacity-40 border-[#2E3847] text-[#8A9BB0]' : 'border-[#2E3847] text-[#F0F4F8] bg-[#181D22]'}`}>
            <span className="w-3 h-3 rounded-full" style={{ background: o.color }} />{o.nombre} ({o.n}){resumenOp(o.id) && <span className="text-[#00CED1]"> · {fmtKm(resumenOp(o.id)!.km)} · {fmtMin(resumenOp(o.id)!.min)}</span>}
          </button>
        ))}
        {operariosDelDia.length === 0 && <p className="text-[11px] text-[#8A9BB0] py-1">No hay servicios este día.</p>}
      </div>

      <div className="relative flex-1">
        <div ref={contenedor} className="absolute inset-0 bg-[#0A0E11]" />
        {sinUbicar.length > 0 && (
          <div className="absolute top-2 left-2 right-14 z-[500] bg-amber-950/90 border border-amber-800 text-amber-200 text-[11px] rounded-xl px-3 py-2">
            Sin ubicación: {sinUbicar.map(s => s.cliente_nombre).join(', ')}
          </div>
        )}
        {(calculando || fallaCalles) && !sel && (
          <div className="absolute bottom-3 left-3 right-14 z-[500] bg-[#111418]/95 border border-[#2E3847] text-[#C9D4E0] text-[11px] rounded-xl px-3 py-2">
            {calculando ? 'Calculando recorrido por las calles…' : 'No se pudo calcular por calles; se muestran líneas rectas. Revisa que la función "ubicacion" esté desplegada con ORS_API_KEY.'}
          </div>
        )}
        {sel && (
          <div className="absolute bottom-3 left-3 right-3 z-[500] bg-[#111418] border border-[#2E3847] rounded-2xl p-3.5 space-y-2.5 shadow-2xl max-w-md mx-auto">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[11px] font-black flex items-center gap-1.5" style={{ color: sel.color }}>
                  <span className="w-2.5 h-2.5 rounded-full" style={{ background: sel.color }} />
                  {nombreOp(operarios.find(o => o.id === sel.op))} · #{sel.n} · {horaCorta(sel.s.hora_estimada)}
                </p>
                <p className="text-sm font-black text-[#F0F4F8] truncate">{sel.s.cliente_nombre}</p>
              </div>
              <button onClick={() => setElegido(null)} className="p-1 text-[#8A9BB0]" aria-label="Cerrar"><X className="w-4 h-4" /></button>
            </div>
            <p className="text-xs text-[#C9D4E0] flex gap-1.5"><MapPin className="w-3.5 h-3.5 text-red-400 shrink-0 mt-0.5" /><span><b>{sel.s.distrito}</b> — {sel.s.direccion}</span></p>
            <p className="text-xs text-[#8A9BB0]">{sel.s.servicio_detalle}</p>
            {tramoSel && (
              <p className="text-xs text-[#00CED1] font-black flex items-center gap-1.5"><Route className="w-3.5 h-3.5" />Desde el servicio anterior: {fmtKm(tramoSel.km)} · {fmtMin(tramoSel.min)} por calles</p>
            )}
            {!sel.exacta && <p className="text-[10px] text-amber-300">Ubicación aproximada (centro del distrito): falta el link de Maps.</p>}
            <div className="flex gap-2">
              <button onClick={() => onVer(sel.s)} className="flex-1 py-2 rounded-xl bg-[#181D22] border border-[#2E3847] text-[#F0F4F8] text-xs font-black flex items-center justify-center gap-1.5"><Eye className="w-3.5 h-3.5" />Ver detalle</button>
              <a href={urlRuta(sel)} target="_blank" rel="noopener noreferrer" className="flex-1 py-2 rounded-xl bg-sky-600 text-white text-xs font-black flex items-center justify-center gap-1.5"><Navigation className="w-3.5 h-3.5" />Cómo llegar</a>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
