import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft, ChevronRight, Camera, ImagePlus, X, Trash2, Send, Copy,
  FileSpreadsheet, ArrowDownCircle, ArrowUpCircle, CloudOff, Cloud, Wallet
} from 'lucide-react';
import {
  MovimientoCaja, TipoMovimiento,
  fechaLocalHoy, horaLocalAhora, nuevoIdMovimiento,
  getMovimientosCacheados, fetchMovimientos, guardarMovimiento, eliminarMovimiento,
  calcularTotales, formatearMovimiento, generarReporteCajaTexto,
  procesarFoto, urlFotoMovimiento, getFotoLocal
} from '../../integrations/supabase-main/caja';
import { getOperariosCacheados, fetchOperariosActivos } from '../../integrations/supabase-operators/operators';
import { exportarCajaExcel } from './CajaExcel';

interface CajaViewProps {
  usuario: string;
  onNotify: (msg: string) => void;
}

const CONCEPTOS: Record<TipoMovimiento, string[]> = {
  ENTRADA: ['Primer servicio', 'Segundo servicio', 'Tercer servicio', 'Cuarto servicio', 'Servicio extra', 'Pago de cliente'],
  SALIDA: ['Sueldo', 'Adelanto', 'Insumos', 'Taxi', 'Combustible', 'Almuerzo', 'Pasajes']
};
const MONTOS = [20, 50, 80, 100, 150, 200];
const METODOS = ['Efectivo', 'Yape / Plin', 'Transferencia', 'Tarjeta'];

const fechaLarga = (iso: string) => {
  const d = new Date(iso + 'T12:00:00');
  return d.toLocaleDateString('es-PE', { weekday: 'long', day: 'numeric', month: 'long' });
};
const fechaCorta = (iso: string) => iso.split('-').reverse().join('/');
const sumarDias = (iso: string, n: number) => {
  const d = new Date(iso + 'T12:00:00');
  d.setDate(d.getDate() + n);
  return fechaLocalHoy(d);
};
const finDeMes = (iso: string) => {
  const [y, m] = iso.split('-').map(Number);
  return fechaLocalHoy(new Date(y, m, 0));
};
const nombresOperarios = (ops: { nombres?: string; nombre_completo?: string }[]): string[] =>
  [...new Set(ops.map(o => (o.nombres || o.nombre_completo || '').trim()).filter(Boolean))];
const soles = (n: number) => `S/ ${n.toFixed(2)}`;

// Miniatura que resuelve la foto (Supabase o copia local)
const FotoMovimiento: React.FC<{ mov: MovimientoCaja; className: string; onClick?: () => void }> = ({ mov, className, onClick }) => {
  const [src, setSrc] = useState('');
  useEffect(() => {
    let url = '';
    let vivo = true;
    urlFotoMovimiento(mov).then(u => {
      url = u;
      if (vivo) setSrc(u);
    });
    return () => {
      vivo = false;
      if (url.startsWith('blob:')) URL.revokeObjectURL(url);
    };
  }, [mov.id, mov.foto_url, mov.tiene_foto]);
  if (!src) return null;
  return <img src={src} alt="Foto del comprobante" className={className} onClick={onClick} />;
};

// Comparte texto + foto por WhatsApp (hoja de compartir del teléfono si se puede)
const compartirWhatsApp = async (texto: string, mov?: MovimientoCaja) => {
  if (mov?.tiene_foto) {
    try {
      let blob = await getFotoLocal(mov.id);
      if (!blob && mov.foto_url) blob = await (await fetch(mov.foto_url)).blob();
      if (blob) {
        const file = new File([blob], `caja_${mov.tipo.toLowerCase()}_${mov.fecha}.jpg`, { type: 'image/jpeg' });
        if (navigator.canShare?.({ files: [file] })) {
          await navigator.share({ files: [file], text: texto });
          return;
        }
      }
    } catch (e: any) {
      if (e?.name === 'AbortError') return;
    }
  }
  window.open(`https://wa.me/?text=${encodeURIComponent(texto)}`, '_blank', 'noopener,noreferrer');
};

export const CajaView: React.FC<CajaViewProps> = ({ usuario, onNotify }) => {
  const [fecha, setFecha] = useState<string>(fechaLocalHoy());
  const [movimientos, setMovimientos] = useState<MovimientoCaja[]>(() => getMovimientosCacheados(fechaLocalHoy()));
  const [operarios, setOperarios] = useState<string[]>(() =>
    nombresOperarios(getOperariosCacheados().filter(o => o.estado === 'ACTIVO'))
  );

  // Formulario
  const [formAbierto, setFormAbierto] = useState(false);
  const [tipo, setTipo] = useState<TipoMovimiento>('ENTRADA');
  const [monto, setMonto] = useState('');
  const [operario, setOperario] = useState('');
  const [concepto, setConcepto] = useState('');
  const [metodo, setMetodo] = useState('Efectivo');
  const [fotoOriginal, setFotoOriginal] = useState<File | null>(null);
  const [fotoPreview, setFotoPreview] = useState('');
  const [sellarFoto, setSellarFoto] = useState(true);
  const [guardando, setGuardando] = useState(false);

  // Visor y exportación
  const [visor, setVisor] = useState<MovimientoCaja | null>(null);
  const [exportAbierto, setExportAbierto] = useState(false);
  const [expDesde, setExpDesde] = useState(fechaLocalHoy());
  const [expHasta, setExpHasta] = useState(fechaLocalHoy());
  const [exportando, setExportando] = useState(false);

  const camaraRef = useRef<HTMLInputElement>(null);
  const galeriaRef = useRef<HTMLInputElement>(null);

  const cargar = async (f = fecha) => {
    setMovimientos(getMovimientosCacheados(f));
    const data = await fetchMovimientos(f);
    setMovimientos(data);
  };

  useEffect(() => {
    cargar(fecha);
    const alVolver = () => document.visibilityState === 'visible' && cargar(fecha);
    document.addEventListener('visibilitychange', alVolver);
    window.addEventListener('online', alVolver);
    return () => {
      document.removeEventListener('visibilitychange', alVolver);
      window.removeEventListener('online', alVolver);
    };
  }, [fecha]);

  useEffect(() => {
    fetchOperariosActivos().then(ops => setOperarios(nombresOperarios(ops)));
  }, []);

  useEffect(() => {
    if (!fotoOriginal) {
      setFotoPreview('');
      return;
    }
    const url = URL.createObjectURL(fotoOriginal);
    setFotoPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [fotoOriginal]);

  const totales = useMemo(() => calcularTotales(movimientos), [movimientos]);
  const pendientes = movimientos.filter(m => m.sincronizado === false).length;

  const abrirFormulario = (t: TipoMovimiento) => {
    setTipo(t);
    setMonto('');
    setOperario('');
    setConcepto('');
    setMetodo('Efectivo');
    setFotoOriginal(null);
    setFormAbierto(true);
  };

  const elegirFoto = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) setFotoOriginal(file);
    e.target.value = '';
  };

  const guardar = async (enviar: boolean) => {
    const valor = parseFloat(monto.replace(',', '.'));
    if (!valor || valor <= 0) return onNotify('Ingresa un monto válido');
    if (!concepto.trim()) return onNotify('Ingresa el concepto del movimiento');

    setGuardando(true);
    try {
      const ahora = new Date();
      const mov: MovimientoCaja = {
        id: nuevoIdMovimiento(),
        fecha,
        hora: horaLocalAhora(ahora),
        tipo,
        monto: Math.round(valor * 100) / 100,
        operario: operario.trim(),
        concepto: concepto.trim(),
        metodo_pago: metodo,
        foto_url: '',
        tiene_foto: false,
        registrado_por: usuario,
        created_at: ahora.toISOString()
      };

      let foto: Blob | null = null;
      if (fotoOriginal) {
        const [l1, ...resto] = formatearMovimiento(mov).split('\n');
        foto = await procesarFoto(
          fotoOriginal,
          sellarFoto
            ? {
                linea1: l1,
                linea2: resto.join(' ').replace(/\*/g, ''),
                sub: `${fechaCorta(fecha)} ${mov.hora} • SUMAQ`,
                esEntrada: tipo === 'ENTRADA'
              }
            : undefined
        );
      }

      const guardado = await guardarMovimiento(mov, foto);
      setMovimientos(getMovimientosCacheados(fecha));
      setFormAbierto(false);
      onNotify(guardado.sincronizado ? `✅ ${tipo === 'ENTRADA' ? 'Entrada' : 'Salida'} registrada` : '📱 Guardado en el teléfono, se subirá al volver la conexión');
      if (enviar) await compartirWhatsApp(formatearMovimiento(guardado), guardado);
    } catch (e) {
      console.error(e);
      onNotify('No se pudo guardar el movimiento');
    } finally {
      setGuardando(false);
    }
  };

  const borrar = async (m: MovimientoCaja) => {
    if (!confirm(`¿Eliminar ${m.tipo.toLowerCase()} de ${soles(m.monto)} (${m.concepto})?`)) return;
    await eliminarMovimiento(m);
    setMovimientos(getMovimientosCacheados(fecha));
    setVisor(null);
    onNotify('🗑️ Movimiento eliminado');
  };

  const reporteTexto = generarReporteCajaTexto(fechaCorta(fecha), movimientos);

  const copiarReporte = async () => {
    try {
      await navigator.clipboard.writeText(reporteTexto);
      onNotify('📋 Reporte copiado');
    } catch {
      onNotify('No se pudo copiar');
    }
  };

  const exportar = async () => {
    if (expDesde > expHasta) return onNotify('La fecha inicial debe ser anterior a la final');
    setExportando(true);
    try {
      const data = await fetchMovimientos(expDesde, expHasta);
      if (!data.length) return onNotify('No hay movimientos en ese rango');
      exportarCajaExcel(data, expDesde, expHasta);
      setExportAbierto(false);
    } finally {
      setExportando(false);
    }
  };

  const preset = (p: 'dia' | 'semana' | 'mes') => {
    if (p === 'dia') {
      setExpDesde(fecha);
      setExpHasta(fecha);
    } else if (p === 'semana') {
      setExpDesde(sumarDias(fecha, -6));
      setExpHasta(fecha);
    } else {
      setExpDesde(fecha.slice(0, 8) + '01');
      setExpHasta(finDeMes(fecha));
    }
  };

  const esEntrada = tipo === 'ENTRADA';
  const inputCls = 'w-full px-3 py-2.5 text-sm font-semibold bg-[#181D22] border border-[#252D38] rounded-xl text-[#F0F4F8] placeholder-[#5A6D82] focus:outline-none focus:border-[#00CED1] transition';
  const pillCls = (activo: boolean) =>
    `px-2.5 py-1.5 rounded-lg text-[11px] font-bold border transition cursor-pointer ${
      activo ? 'bg-[#00CED1] text-slate-950 border-[#00CED1]' : 'bg-[#181D22] text-[#8A9BB0] border-[#252D38] hover:text-[#F0F4F8]'
    }`;

  return (
    <div className="px-4 pt-4 pb-28 space-y-4 max-w-3xl mx-auto">
      {/* Encabezado y fecha */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Wallet className="w-5 h-5 text-[#00CED1]" />
          <h2 className="text-lg font-black text-[#F0F4F8]">Caja</h2>
          {pendientes > 0 && (
            <span className="flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-950 text-amber-400 border border-amber-800">
              <CloudOff className="w-3 h-3" /> {pendientes} sin subir
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={() => {
            preset('dia');
            setExportAbierto(true);
          }}
          className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition cursor-pointer"
        >
          <FileSpreadsheet className="w-4 h-4" /> Excel
        </button>
      </div>

      <div className="flex items-center justify-between bg-[#13171C] border border-[#252D38] rounded-2xl p-1.5">
        <button type="button" onClick={() => setFecha(sumarDias(fecha, -1))} className="p-2 rounded-xl text-[#8A9BB0] hover:bg-[#252D38] cursor-pointer" aria-label="Día anterior">
          <ChevronLeft className="w-5 h-5" />
        </button>
        <label className="relative flex-1 text-center cursor-pointer">
          <span className="block text-sm font-extrabold text-[#F0F4F8] capitalize">{fechaLarga(fecha)}</span>
          <span className="block text-[10px] text-[#8A9BB0]">{fecha === fechaLocalHoy() ? 'Hoy' : fechaCorta(fecha)}</span>
          <input type="date" value={fecha} onChange={e => e.target.value && setFecha(e.target.value)} className="absolute inset-0 opacity-0 cursor-pointer" />
        </label>
        <button type="button" onClick={() => setFecha(sumarDias(fecha, 1))} className="p-2 rounded-xl text-[#8A9BB0] hover:bg-[#252D38] cursor-pointer" aria-label="Día siguiente">
          <ChevronRight className="w-5 h-5" />
        </button>
      </div>

      {/* Totales */}
      <div className="grid grid-cols-3 gap-2">
        <div className="bg-[#13171C] border border-[#252D38] rounded-2xl p-3">
          <span className="text-[10px] font-bold text-[#8A9BB0] uppercase">Entradas</span>
          <p className="text-base font-black text-emerald-400">{soles(totales.entradas)}</p>
          <span className="text-[10px] text-[#8A9BB0]">{totales.nEntradas} mov.</span>
        </div>
        <div className="bg-[#13171C] border border-[#252D38] rounded-2xl p-3">
          <span className="text-[10px] font-bold text-[#8A9BB0] uppercase">Salidas</span>
          <p className="text-base font-black text-rose-400">{soles(totales.salidas)}</p>
          <span className="text-[10px] text-[#8A9BB0]">{totales.nSalidas} mov.</span>
        </div>
        <div className="bg-[#13171C] border border-[#252D38] rounded-2xl p-3">
          <span className="text-[10px] font-bold text-[#8A9BB0] uppercase">Saldo</span>
          <p className={`text-base font-black ${totales.saldo < 0 ? 'text-rose-400' : 'text-[#F0F4F8]'}`}>{soles(totales.saldo)}</p>
          <span className="text-[10px] text-[#8A9BB0]">{totales.saldo > 0 ? 'Superávit' : totales.saldo < 0 ? 'Déficit' : 'Equilibrado'}</span>
        </div>
      </div>

      {/* Acciones principales */}
      <div className="grid grid-cols-2 gap-2">
        <button type="button" onClick={() => abrirFormulario('ENTRADA')} className="flex items-center justify-center gap-2 py-3.5 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white font-black text-sm transition active:scale-95 cursor-pointer">
          <ArrowDownCircle className="w-5 h-5" /> Entrada
        </button>
        <button type="button" onClick={() => abrirFormulario('SALIDA')} className="flex items-center justify-center gap-2 py-3.5 rounded-2xl bg-rose-600 hover:bg-rose-500 text-white font-black text-sm transition active:scale-95 cursor-pointer">
          <ArrowUpCircle className="w-5 h-5" /> Salida
        </button>
      </div>

      {/* Lista de movimientos */}
      <div className="space-y-2">
        <h3 className="text-xs font-black text-[#8A9BB0] uppercase tracking-wide">Movimientos ({movimientos.length})</h3>
        {movimientos.length === 0 ? (
          <p className="text-center text-xs text-[#5A6D82] py-8 bg-[#13171C] border border-dashed border-[#252D38] rounded-2xl">
            No hay movimientos en esta fecha.
          </p>
        ) : (
          movimientos.map(m => {
            const entrada = m.tipo === 'ENTRADA';
            return (
              <div key={m.id} className="flex items-center gap-3 bg-[#13171C] border border-[#252D38] rounded-2xl p-2.5">
                {m.tiene_foto ? (
                  <FotoMovimiento mov={m} onClick={() => setVisor(m)} className="w-12 h-12 rounded-xl object-cover shrink-0 cursor-pointer border border-[#252D38]" />
                ) : (
                  <div className={`w-12 h-12 rounded-xl shrink-0 flex items-center justify-center ${entrada ? 'bg-emerald-950 text-emerald-400' : 'bg-rose-950 text-rose-400'}`}>
                    {entrada ? <ArrowDownCircle className="w-5 h-5" /> : <ArrowUpCircle className="w-5 h-5" />}
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className={`text-sm font-black ${entrada ? 'text-emerald-400' : 'text-rose-400'}`}>
                      {entrada ? '+' : '−'} {soles(m.monto)}
                    </span>
                    {m.operario && <span className="text-xs font-bold text-[#F0F4F8] truncate">{m.operario}</span>}
                  </div>
                  <p className="text-[11px] text-[#8A9BB0] truncate">
                    {m.concepto} • {m.metodo_pago}
                  </p>
                  <p className="text-[10px] text-[#5A6D82] flex items-center gap-1">
                    {m.hora} • {m.registrado_por}
                    {m.sincronizado === false ? <CloudOff className="w-3 h-3 text-amber-400" /> : <Cloud className="w-3 h-3 text-[#00CED1]" />}
                  </p>
                </div>
                <button type="button" onClick={() => compartirWhatsApp(formatearMovimiento(m), m)} className="p-2 rounded-xl text-emerald-400 hover:bg-emerald-950/50 cursor-pointer" title="Enviar por WhatsApp">
                  <Send className="w-4 h-4" />
                </button>
                <button type="button" onClick={() => borrar(m)} className="p-2 rounded-xl text-[#4A5A70] hover:text-rose-400 hover:bg-rose-950/40 cursor-pointer" title="Eliminar">
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            );
          })
        )}
      </div>

      {/* Reporte del día en texto */}
      {movimientos.length > 0 && (
        <div className="bg-[#13171C] border border-[#252D38] rounded-2xl p-3 space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-black text-[#8A9BB0] uppercase">Reporte del día</h3>
            <div className="flex gap-1.5">
              <button type="button" onClick={copiarReporte} className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#1E2530] text-[#F0F4F8] text-[11px] font-bold cursor-pointer">
                <Copy className="w-3.5 h-3.5" /> Copiar
              </button>
              <button type="button" onClick={() => compartirWhatsApp(reporteTexto)} className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 text-white text-[11px] font-bold cursor-pointer">
                <Send className="w-3.5 h-3.5" /> WhatsApp
              </button>
            </div>
          </div>
          <pre className="text-[11px] text-[#8A9BB0] whitespace-pre-wrap font-mono max-h-48 overflow-y-auto">{reporteTexto}</pre>
        </div>
      )}

      {/* ---------------- Formulario de movimiento ---------------- */}
      {formAbierto && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-end sm:items-center justify-center" onClick={() => !guardando && setFormAbierto(false)}>
          <div className="w-full max-w-lg bg-[#111418] border border-[#252D38] rounded-t-3xl sm:rounded-3xl p-4 space-y-3.5 max-h-[92vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <div className="grid grid-cols-2 gap-1 bg-[#181D22] p-1 rounded-xl">
                {(['ENTRADA', 'SALIDA'] as TipoMovimiento[]).map(t => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => {
                      setTipo(t);
                      setConcepto('');
                    }}
                    className={`px-4 py-1.5 rounded-lg text-xs font-black transition cursor-pointer ${
                      tipo === t ? (t === 'ENTRADA' ? 'bg-emerald-600 text-white' : 'bg-rose-600 text-white') : 'text-[#8A9BB0]'
                    }`}
                  >
                    {t}
                  </button>
                ))}
              </div>
              <button type="button" onClick={() => setFormAbierto(false)} className="p-2 rounded-xl text-[#8A9BB0] hover:bg-[#252D38] cursor-pointer" aria-label="Cerrar">
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Monto */}
            <div className="space-y-1.5">
              <label className="text-[11px] font-bold text-[#8A9BB0]">Monto (S/)</label>
              <input type="number" inputMode="decimal" min="0" step="0.5" value={monto} onChange={e => setMonto(e.target.value)} placeholder="0.00" className={`${inputCls} text-2xl font-black ${esEntrada ? 'text-emerald-400' : 'text-rose-400'}`} autoFocus />
              <div className="flex flex-wrap gap-1.5">
                {MONTOS.map(v => (
                  <button key={v} type="button" onClick={() => setMonto(String(v))} className={pillCls(monto === String(v))}>
                    S/ {v}
                  </button>
                ))}
              </div>
            </div>

            {/* Concepto */}
            <div className="space-y-1.5">
              <label className="text-[11px] font-bold text-[#8A9BB0]">Concepto</label>
              <input type="text" value={concepto} onChange={e => setConcepto(e.target.value)} placeholder={esEntrada ? 'Ej: Primer servicio' : 'Ej: Insumos'} className={inputCls} />
              <div className="flex flex-wrap gap-1.5">
                {CONCEPTOS[tipo].map(c => (
                  <button key={c} type="button" onClick={() => setConcepto(c)} className={pillCls(concepto === c)}>
                    {c}
                  </button>
                ))}
              </div>
            </div>

            {/* Operario */}
            <div className="space-y-1.5">
              <label className="text-[11px] font-bold text-[#8A9BB0]">Operario (opcional)</label>
              <input type="text" value={operario} onChange={e => setOperario(e.target.value)} placeholder="Nombre" className={inputCls} />
              {operarios.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {operarios.map(o => (
                    <button key={o} type="button" onClick={() => setOperario(operario === o ? '' : o)} className={pillCls(operario === o)}>
                      {o}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Método */}
            <div className="space-y-1.5">
              <label className="text-[11px] font-bold text-[#8A9BB0]">Método</label>
              <div className="flex flex-wrap gap-1.5">
                {METODOS.map(m => (
                  <button key={m} type="button" onClick={() => setMetodo(m)} className={pillCls(metodo === m)}>
                    {m}
                  </button>
                ))}
              </div>
            </div>

            {/* Foto */}
            <div className="space-y-1.5">
              <label className="text-[11px] font-bold text-[#8A9BB0]">Foto del billete o comprobante</label>
              <input ref={camaraRef} type="file" accept="image/*" capture="environment" onChange={elegirFoto} className="hidden" />
              <input ref={galeriaRef} type="file" accept="image/*" onChange={elegirFoto} className="hidden" />
              {fotoPreview ? (
                <div className="relative">
                  <img src={fotoPreview} alt="Vista previa" className="w-full max-h-56 object-contain rounded-xl bg-black border border-[#252D38]" />
                  <button type="button" onClick={() => setFotoOriginal(null)} className="absolute top-2 right-2 p-1.5 rounded-full bg-black/70 text-white cursor-pointer" aria-label="Quitar foto">
                    <X className="w-4 h-4" />
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  <button type="button" onClick={() => camaraRef.current?.click()} className="flex items-center justify-center gap-2 py-3 rounded-xl bg-[#181D22] border border-dashed border-[#00CED1]/60 text-[#00CED1] text-xs font-bold cursor-pointer">
                    <Camera className="w-4 h-4" /> Tomar foto
                  </button>
                  <button type="button" onClick={() => galeriaRef.current?.click()} className="flex items-center justify-center gap-2 py-3 rounded-xl bg-[#181D22] border border-dashed border-[#252D38] text-[#8A9BB0] text-xs font-bold cursor-pointer">
                    <ImagePlus className="w-4 h-4" /> Galería
                  </button>
                </div>
              )}
              {fotoOriginal && (
                <label className="flex items-center gap-2 text-[11px] text-[#8A9BB0] cursor-pointer">
                  <input type="checkbox" checked={sellarFoto} onChange={e => setSellarFoto(e.target.checked)} className="accent-[#00CED1]" />
                  Escribir monto, concepto y hora sobre la foto
                </label>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2 pt-1">
              <button type="button" disabled={guardando} onClick={() => guardar(false)} className={`py-3 rounded-xl text-white text-sm font-black transition disabled:opacity-50 cursor-pointer ${esEntrada ? 'bg-emerald-600 hover:bg-emerald-500' : 'bg-rose-600 hover:bg-rose-500'}`}>
                {guardando ? 'Guardando…' : 'Guardar'}
              </button>
              <button type="button" disabled={guardando} onClick={() => guardar(true)} className="flex items-center justify-center gap-1.5 py-3 rounded-xl bg-[#1E2530] text-[#F0F4F8] text-sm font-bold disabled:opacity-50 cursor-pointer">
                <Send className="w-4 h-4" /> Guardar y enviar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ---------------- Visor de foto ---------------- */}
      {visor && (
        <div className="fixed inset-0 z-50 bg-black/90 flex flex-col items-center justify-center p-4 gap-3" onClick={() => setVisor(null)}>
          <FotoMovimiento mov={visor} className="max-w-full max-h-[70vh] object-contain rounded-xl" />
          <pre className="text-xs text-white whitespace-pre-wrap text-center">{formatearMovimiento(visor).replace(/\*/g, '')}</pre>
          <div className="flex gap-2" onClick={e => e.stopPropagation()}>
            <button type="button" onClick={() => compartirWhatsApp(formatearMovimiento(visor), visor)} className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold cursor-pointer">
              <Send className="w-4 h-4" /> WhatsApp
            </button>
            <button type="button" onClick={() => setVisor(null)} className="px-4 py-2 rounded-xl bg-[#1E2530] text-white text-xs font-bold cursor-pointer">
              Cerrar
            </button>
          </div>
        </div>
      )}

      {/* ---------------- Exportar a Excel ---------------- */}
      {exportAbierto && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-end sm:items-center justify-center" onClick={() => setExportAbierto(false)}>
          <div className="w-full max-w-md bg-[#111418] border border-[#252D38] rounded-t-3xl sm:rounded-3xl p-4 space-y-3" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-black text-[#F0F4F8] flex items-center gap-2">
                <FileSpreadsheet className="w-4 h-4 text-emerald-400" /> Exportar caja a Excel
              </h3>
              <button type="button" onClick={() => setExportAbierto(false)} className="p-1.5 rounded-lg text-[#8A9BB0] cursor-pointer" aria-label="Cerrar">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex gap-1.5">
              <button type="button" onClick={() => preset('dia')} className={pillCls(expDesde === fecha && expHasta === fecha)}>Este día</button>
              <button type="button" onClick={() => preset('semana')} className={pillCls(expDesde === sumarDias(fecha, -6) && expHasta === fecha)}>Últimos 7 días</button>
              <button type="button" onClick={() => preset('mes')} className={pillCls(expDesde === fecha.slice(0, 8) + '01' && expHasta === finDeMes(fecha))}>Todo el mes</button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1">
                <span className="text-[11px] font-bold text-[#8A9BB0]">Desde</span>
                <input type="date" value={expDesde} onChange={e => setExpDesde(e.target.value)} className={inputCls} />
              </label>
              <label className="space-y-1">
                <span className="text-[11px] font-bold text-[#8A9BB0]">Hasta</span>
                <input type="date" value={expHasta} onChange={e => setExpHasta(e.target.value)} className={inputCls} />
              </label>
            </div>
            <button type="button" disabled={exportando} onClick={exportar} className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-black disabled:opacity-50 cursor-pointer">
              {exportando ? 'Preparando…' : 'Descargar Excel'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
