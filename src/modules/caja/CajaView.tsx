import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { Camera as CapCamera, CameraResultType, CameraSource } from '@capacitor/camera';
import {
  ChevronLeft, ChevronRight, Camera, ImagePlus, X, Trash2, Copy,
  FileSpreadsheet, ArrowDownCircle, ArrowUpCircle, CloudOff, Cloud, Wallet, Send, Loader2, Plus, UploadCloud
} from 'lucide-react';
import {
  MovimientoCaja, TipoMovimiento,
  fechaLocalHoy, horaLocalAhora, nuevoIdMovimiento,
  getMovimientosCacheados, fetchMovimientos, guardarMovimiento, eliminarMovimiento,
  calcularTotales, formatearMovimiento, generarReporteCajaTexto,
  procesarFoto, urlFotoMovimiento, suscribirCaja,
  CATEGORIAS_EXCEL, CategoriaExcel, leerMetaConcepto, limpiarConcepto, armarConcepto
} from '../../integrations/supabase-main/caja';
import { getOperariosCacheados, fetchOperariosActivos } from '../../integrations/supabase-operators/operators';
import { exportarCajaExcel } from './CajaExcel';
import { descargarReporteSemanal, lunesDeSemana } from './ReporteSemanal';
import type { FiltroEstados } from './reporteSemanalCore';
import { useEsEscritorio } from '../../utils/useMediaQuery';
import { SueldosSemana } from './SueldosSemana';
import { VentasEspuma } from './VentasEspuma';
import { leerReglasDescuento } from '../../utils/descuentos';

interface CajaViewProps {
  usuario: string;
  onNotify: (msg: string) => void;
}

// Atajos iguales al reporte de caja de SPLASH
const CONCEPTOS: Record<TipoMovimiento, string[]> = {
  ENTRADA: ['primer servicio', 'segundo servicio', 'tercer servicio', 'cuarto servicio', 'lavado completo', 'servicio extra'],
  SALIDA: ['servicio 1', 'servicio 2', 'servicio 3', 'Sueldo', 'Adelanto', 'Insumos', 'Taxi', 'Descuento', 'Tardanza', 'Almuerzo']
};
// Al tocar estos atajos de detalle, la casilla del Excel semanal se marca sola
const CATEGORIA_DE_ATAJO: Record<string, CategoriaExcel> = {
  Adelanto: 'ADELANTO',
  Insumos: 'INSUMOS',
  Taxi: 'TAXIS',
  Descuento: 'DESCUENTO',
  Tardanza: 'DESCUENTO'
};
const MONTOS = [20, 30, 50, 80, 100, 120, 150, 200];
const METODOS = ['Efectivo', 'Yape Andrea', 'Yape Shogui', 'Yape', 'Plin', 'Transferencia', 'Tarjeta', 'Link'];

const fechaLarga = (iso: string) =>
  new Date(iso + 'T12:00:00').toLocaleDateString('es-PE', { weekday: 'long', day: 'numeric', month: 'long' });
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
const casillaExcel = (m: MovimientoCaja) => {
  const { categoria, nro } = leerMetaConcepto(m.concepto);
  return categoria ? `${categoria}${nro ? ' ' + nro + '°' : ''}` : '';
};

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
  return <img src={src} alt="Foto del billete" className={className} onClick={onClick} />;
};

export const CajaView: React.FC<CajaViewProps> = ({ usuario, onNotify }) => {
  const [fecha, setFecha] = useState<string>(fechaLocalHoy());
  const [movimientos, setMovimientos] = useState<MovimientoCaja[]>(() => getMovimientosCacheados(fechaLocalHoy()));
  const [operarios, setOperarios] = useState<string[]>(() =>
    nombresOperarios(getOperariosCacheados().filter(o => o.estado === 'ACTIVO'))
  );

  // Formulario (siempre visible, como en SPLASH)
  const [tipo, setTipo] = useState<TipoMovimiento>('ENTRADA');
  const [monto, setMonto] = useState('');
  const [operario, setOperario] = useState('');
  const [concepto, setConcepto] = useState('');
  const [categoria, setCategoria] = useState<CategoriaExcel | ''>('');
  const [nroServicio, setNroServicio] = useState(1);
  const [nroDescuento, setNroDescuento] = useState(0); // 0 = descuento del día, sin servicio
  const [generandoSemanal, setGenerandoSemanal] = useState(false);
  const [semanalAbierto, setSemanalAbierto] = useState(false);
  const [semFecha, setSemFecha] = useState(fechaLocalHoy());
  const [semEstados, setSemEstados] = useState<FiltroEstados>({ pendientes: true, terminados: true, rectificaciones: true });
  const [metodo, setMetodo] = useState('Efectivo');
  const [fotoOriginal, setFotoOriginal] = useState<File | null>(null);
  const [fotoPreview, setFotoPreview] = useState('');
  const [sellarFoto, setSellarFoto] = useState(true);
  const [enviando, setEnviando] = useState(false);

  // Visor y exportación
  const [visor, setVisor] = useState<MovimientoCaja | null>(null);
  const [exportAbierto, setExportAbierto] = useState(false);
  const [expDesde, setExpDesde] = useState(fechaLocalHoy());
  const [expHasta, setExpHasta] = useState(fechaLocalHoy());
  const [exportando, setExportando] = useState(false);

  const esPC = useEsEscritorio();
  const [modalAbierto, setModalAbierto] = useState(false);
  const [arrastrando, setArrastrando] = useState(false);
  const archivoPcRef = useRef<HTMLInputElement>(null);

  const camaraRef = useRef<HTMLInputElement>(null);
  const galeriaRef = useRef<HTMLInputElement>(null);
  const montoRef = useRef<HTMLInputElement>(null);

  const cargar = async (f: string) => {
    setMovimientos(getMovimientosCacheados(f));
    setMovimientos(await fetchMovimientos(f));
  };

  useEffect(() => {
    cargar(fecha);
    const recargar = () => cargar(fecha);
    const alVolver = () => document.visibilityState === 'visible' && recargar();
    document.addEventListener('visibilitychange', alVolver);
    window.addEventListener('online', recargar);
    const desuscribir = suscribirCaja(recargar);
    return () => {
      document.removeEventListener('visibilitychange', alVolver);
      window.removeEventListener('online', recargar);
      desuscribir();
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

  const elegirFoto = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      setFotoOriginal(file);
      setTimeout(() => montoRef.current?.focus(), 300);
    }
    e.target.value = '';
  };

  // Cámara: en el APK se usa el plugin nativo (el atributo capture del WebView abre la galería);
  // en navegador o APK antiguo se usa el input con capture.
  const abrirCamara = async () => {
    if (Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('Camera')) {
      try {
        const foto = await CapCamera.getPhoto({
          source: CameraSource.Camera,
          resultType: CameraResultType.DataUrl,
          quality: 80,
          width: 1600,
          correctOrientation: true,
          saveToGallery: false
        });
        if (foto.dataUrl) {
          const blob = await (await fetch(foto.dataUrl)).blob();
          setFotoOriginal(new File([blob], `caja_${Date.now()}.jpg`, { type: blob.type || 'image/jpeg' }));
          setTimeout(() => montoRef.current?.focus(), 300);
        }
      } catch (e: any) {
        const msg = String(e?.message || e || '');
        if (!/cancel/i.test(msg)) onNotify('No se pudo abrir la cámara. Revisa el permiso de Cámara de la app.');
      }
      return;
    }
    camaraRef.current?.click();
  };

  const tomarArchivo = (file?: File | null) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) return onNotify('El archivo debe ser una imagen');
    setFotoOriginal(file);
  };

  // Ctrl+V: pegar la foto desde el portapapeles mientras la ventana está abierta
  useEffect(() => {
    if (!modalAbierto) return;
    const alPegar = (e: ClipboardEvent) => {
      const item = [...(e.clipboardData?.items || [])].find(i => i.type.startsWith('image/'));
      const file = item?.getAsFile();
      if (file) {
        e.preventDefault();
        tomarArchivo(new File([file], `pegada_${Date.now()}.png`, { type: file.type }));
        onNotify('📋 Foto pegada');
      }
    };
    const alEsc = (e: KeyboardEvent) => e.key === 'Escape' && !enviando && setModalAbierto(false);
    window.addEventListener('paste', alPegar);
    window.addEventListener('keydown', alEsc);
    return () => {
      window.removeEventListener('paste', alPegar);
      window.removeEventListener('keydown', alEsc);
    };
  }, [modalAbierto, enviando]);

  const abrirModal = () => {
    limpiarFormulario();
    setTipo('ENTRADA');
    setModalAbierto(true);
  };

  const semanal = async () => {
    setGenerandoSemanal(true);
    try {
      const r = await descargarReporteSemanal(semFecha, semEstados);
      setSemanalAbierto(false);
      onNotify(r.avisos.length ? `📊 Excel semanal listo (${r.operarios} operarios). ${r.avisos[0]}` : `📊 Excel semanal listo (${r.operarios} operarios)`);
    } catch (e) {
      console.error(e);
      onNotify('No se pudo generar el Excel semanal');
    } finally {
      setGenerandoSemanal(false);
    }
  };

  const limpiarFormulario = () => {
    setMonto('');
    setOperario('');
    setConcepto('');
    setCategoria('');
    setNroServicio(1);
    setNroDescuento(0);
    setMetodo('Efectivo');
    setFotoOriginal(null);
  };

  const enviarACaja = async () => {
    const valor = parseFloat(monto.replace(',', '.'));
    if (!valor || valor <= 0) {
      montoRef.current?.focus();
      return onNotify('Ingresa un monto válido');
    }
    const cat = tipo === 'SALIDA' && categoria ? CATEGORIAS_EXCEL.find(c => c.id === categoria) : undefined;
    if (cat && !operario.trim()) return onNotify('Elige el operario para ubicar el gasto en el Excel semanal');
    const textoConcepto = concepto.trim() || (cat ? `${cat.label}${cat.porServicio ? ` ${nroServicio}° servicio` : ''}` : '');
    if (!textoConcepto) return onNotify('Ingresa el detalle o concepto');

    setEnviando(true);
    try {
      const ahora = new Date();
      const mov: MovimientoCaja = {
        id: nuevoIdMovimiento(),
        fecha,
        hora: horaLocalAhora(ahora),
        tipo,
        monto: Math.round(valor * 100) / 100,
        operario: operario.trim(),
        concepto: armarConcepto(textoConcepto, cat?.id, cat?.porServicio ? nroServicio : cat?.id === 'DESCUENTO' && nroDescuento ? nroDescuento : undefined),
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
                sub: `${fechaCorta(fecha)} ${mov.hora} • ${usuario} • SUMAQ`,
                esEntrada: tipo === 'ENTRADA'
              }
            : undefined
        );
      }

      const guardado = await guardarMovimiento(mov, foto);
      setMovimientos(getMovimientosCacheados(fecha));
      limpiarFormulario();
      setModalAbierto(false);
      onNotify(
        guardado.sincronizado
          ? `✅ ${tipo === 'ENTRADA' ? 'Entrada' : 'Salida'} de ${soles(guardado.monto)} enviada a caja`
          : '📱 Guardado en el teléfono; se enviará a caja al volver la conexión'
      );
    } catch (e) {
      console.error(e);
      onNotify('No se pudo registrar el movimiento');
    } finally {
      setEnviando(false);
    }
  };

  const borrar = async (m: MovimientoCaja) => {
    if (!confirm(`¿Eliminar ${m.tipo.toLowerCase()} de ${soles(m.monto)} (${limpiarConcepto(m.concepto)})?`)) return;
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
  const inputCls = 'w-full px-3 py-3 text-sm font-semibold bg-[#181D22] border border-[#252D38] rounded-xl text-[#F0F4F8] placeholder-[#5A6D82] focus:outline-none focus:border-[#00CED1] transition';
  const pillCls = (activo: boolean) =>
    `px-3 py-1.5 rounded-full text-xs font-bold border transition cursor-pointer ${
      activo ? 'bg-[#00CED1] text-slate-950 border-[#00CED1]' : 'bg-[#181D22] text-[#8A9BB0] border-[#252D38] hover:text-[#F0F4F8]'
    }`;
  const seccionCls = 'bg-[#13171C] border border-[#252D38] rounded-2xl p-4 space-y-3';

  const seccionFotoMovil = (
    <>
      {/* 1. Foto del billete */}
      <section className={seccionCls}>
        <h3 className="text-sm font-black text-[#F0F4F8]">1. Foto del billete <span className="text-[#8A9BB0] font-semibold">(tomar foto primero)</span></h3>
        <input ref={camaraRef} type="file" accept="image/*" capture="environment" onChange={elegirFoto} className="hidden" />
        <input ref={galeriaRef} type="file" accept="image/*" onChange={elegirFoto} className="hidden" />
        {fotoPreview ? (
          <div className="space-y-2">
            <div className="relative">
              <img src={fotoPreview} alt="Vista previa del billete" className="w-full max-h-64 object-contain rounded-xl bg-black border border-[#252D38]" />
              <button type="button" onClick={() => setFotoOriginal(null)} className="absolute top-2 right-2 p-1.5 rounded-full bg-black/70 text-white cursor-pointer" aria-label="Quitar foto">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex items-center justify-between gap-2">
              <label className="flex items-center gap-2 text-[11px] text-[#8A9BB0] cursor-pointer">
                <input type="checkbox" checked={sellarFoto} onChange={e => setSellarFoto(e.target.checked)} className="accent-[#00CED1]" />
                Escribir monto y concepto sobre la foto
              </label>
              <button type="button" onClick={abrirCamara} className="text-[11px] font-bold text-[#00CED1] cursor-pointer">
                Repetir foto
              </button>
            </div>
          </div>
        ) : (
          <div className="border-2 border-dashed border-[#00CED1]/40 rounded-2xl p-2 space-y-2">
            <button type="button" onClick={abrirCamara} className="w-full flex items-center justify-center gap-2 py-4 rounded-xl bg-gradient-to-tr from-[#00838F] to-[#00A3A8] text-white text-sm font-black shadow-lg active:scale-95 transition cursor-pointer">
              <Camera className="w-5 h-5" /> Abrir cámara del billete
            </button>
            <button type="button" onClick={() => galeriaRef.current?.click()} className="w-full flex items-center justify-center gap-2 py-2 rounded-xl text-[#8A9BB0] text-xs font-bold cursor-pointer">
              <ImagePlus className="w-4 h-4" /> o elegir de la galería
            </button>
          </div>
        )}
      </section>

    </>
  );

  const seccionFotoPC = (
    <section className={seccionCls}>
      <h3 className="text-sm font-black text-[#F0F4F8]">1. Foto del billete o comprobante</h3>
      <input ref={archivoPcRef} type="file" accept="image/*" onChange={e => { tomarArchivo(e.target.files?.[0]); e.target.value = ''; }} className="hidden" />
      {fotoPreview ? (
        <div className="space-y-2">
          <div className="relative">
            <img src={fotoPreview} alt="Vista previa del billete" className="w-full max-h-64 object-contain rounded-xl bg-black border border-[#252D38]" />
            <button type="button" onClick={() => setFotoOriginal(null)} className="absolute top-2 right-2 p-1.5 rounded-full bg-black/70 text-white cursor-pointer" aria-label="Quitar foto">
              <X className="w-4 h-4" />
            </button>
          </div>
          <label className="flex items-center gap-2 text-[11px] text-[#8A9BB0] cursor-pointer">
            <input type="checkbox" checked={sellarFoto} onChange={e => setSellarFoto(e.target.checked)} className="accent-[#00CED1]" />
            Escribir monto y concepto sobre la foto
          </label>
        </div>
      ) : (
        <div
          role="button"
          tabIndex={0}
          onClick={() => archivoPcRef.current?.click()}
          onKeyDown={e => (e.key === 'Enter' || e.key === ' ') && archivoPcRef.current?.click()}
          onDragOver={e => { e.preventDefault(); setArrastrando(true); }}
          onDragLeave={() => setArrastrando(false)}
          onDrop={e => { e.preventDefault(); setArrastrando(false); tomarArchivo(e.dataTransfer.files?.[0]); }}
          className={`flex flex-col items-center justify-center gap-2 py-8 px-4 rounded-2xl border-2 border-dashed text-center transition cursor-pointer ${
            arrastrando ? 'border-[#00CED1] bg-[#00CED1]/10' : 'border-[#00CED1]/40 hover:border-[#00CED1]/80'
          }`}
        >
          <UploadCloud className="w-8 h-8 text-[#00CED1]" />
          <p className="text-sm font-bold text-[#F0F4F8]">Arrastra la foto aquí</p>
          <p className="text-xs text-[#8A9BB0]">
            o pégala con <kbd className="px-1.5 py-0.5 rounded bg-[#1E2530] border border-[#252D38] text-[10px] font-bold">Ctrl</kbd> + <kbd className="px-1.5 py-0.5 rounded bg-[#1E2530] border border-[#252D38] text-[10px] font-bold">V</kbd>, o haz clic para buscarla en tus archivos
          </p>
        </div>
      )}
    </section>
  );

  const seccionDatos = (
    <>
      {/* 2. Datos del movimiento */}
      <section className={seccionCls}>
        <h3 className="text-sm font-black text-[#F0F4F8]">2. Datos del movimiento</h3>

        <div className="grid grid-cols-2 gap-2">
          {(['ENTRADA', 'SALIDA'] as TipoMovimiento[]).map(t => {
            const activo = tipo === t;
            const color = t === 'ENTRADA' ? 'emerald' : 'rose';
            return (
              <button
                key={t}
                type="button"
                onClick={() => {
                  setTipo(t);
                  setConcepto('');
                }}
                className={`py-3 rounded-xl border-2 text-xs font-black transition cursor-pointer ${
                  activo
                    ? color === 'emerald' ? 'border-emerald-500 bg-emerald-950/50 text-emerald-400' : 'border-rose-500 bg-rose-950/50 text-rose-400'
                    : 'border-[#252D38] text-[#8A9BB0]'
                }`}
              >
                {t === 'ENTRADA' ? '+ ENTRADA (ingreso a caja)' : '− SALIDA (retiro de caja)'}
              </button>
            );
          })}
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-bold text-[#F0F4F8]">Monto (S/) <span className="text-[#8A9BB0] font-medium">(ej. 100, 120 o 130.30)</span></label>
          <div className="flex items-stretch bg-[#181D22] border border-[#252D38] rounded-xl focus-within:border-[#00CED1] overflow-hidden">
            <span className="px-3 flex items-center text-[#8A9BB0] font-bold border-r border-[#252D38]">S/</span>
            <input
              ref={montoRef}
              type="number"
              inputMode="decimal"
              min="0"
              step="0.1"
              value={monto}
              onChange={e => setMonto(e.target.value)}
              placeholder="100, 120 o 130.30"
              className={`flex-1 min-w-0 px-3 py-3 bg-transparent text-xl font-black focus:outline-none placeholder-[#5A6D82] ${esEntrada ? 'text-emerald-400' : 'text-rose-400'}`}
            />
          </div>
          <div className="flex flex-wrap gap-1.5">
            {MONTOS.map(v => (
              <button key={v} type="button" onClick={() => setMonto(String(v))} className={pillCls(monto === String(v))}>
                S/{v}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-bold text-[#F0F4F8]">Operario / Persona <span className="text-[#8A9BB0] font-medium">(opcional)</span></label>
          <input type="text" value={operario} onChange={e => setOperario(e.target.value)} placeholder="Ej. ADRIANO, RAUL…" className={inputCls} />
          {operarios.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {operarios.map(o => (
                <button key={o} type="button" onClick={() => setOperario(operario === o ? '' : o)} className={pillCls(operario === o)}>
                  {o}
                </button>
              ))}
            </div>
          ) : (
            <p className="text-[11px] text-[#5A6D82]">No hay operarios activos registrados.</p>
          )}
        </div>

        {tipo === 'SALIDA' && (
          <div className="space-y-1.5">
            <label className="text-xs font-bold text-[#F0F4F8]">Casilla del Excel semanal <span className="text-[#8A9BB0] font-medium">(opcional)</span></label>
            <div className="flex flex-wrap gap-1.5">
              {CATEGORIAS_EXCEL.map(c => (
                <button key={c.id} type="button" onClick={() => setCategoria(categoria === c.id ? '' : c.id)} className={pillCls(categoria === c.id)}>
                  {c.label}
                </button>
              ))}
            </div>
            {categoria && CATEGORIAS_EXCEL.find(c => c.id === categoria)?.porServicio && (
              <div className="space-y-1">
                <span className="text-[11px] font-bold text-[#8A9BB0]">N° de servicio del día</span>
                <div className="flex flex-wrap gap-1.5">
                  {[1, 2, 3, 4, 5, 6].map(n => (
                    <button key={n} type="button" onClick={() => setNroServicio(n)} className={pillCls(nroServicio === n)}>
                      {n}°
                    </button>
                  ))}
                </div>
              </div>
            )}
            {categoria === 'DESCUENTO' && (
              <div className="space-y-1">
                <span className="text-[11px] font-bold text-[#8A9BB0]">Motivo del descuento</span>
                <div className="flex flex-wrap gap-1.5">
                  {leerReglasDescuento().motivos.map(mo => (
                    <button
                      key={mo.id}
                      type="button"
                      onClick={() => { setConcepto(`Descuento por ${mo.nombre.toLowerCase()}`); if (mo.monto > 0) setMonto(String(mo.monto)); }}
                      className={pillCls(concepto === `Descuento por ${mo.nombre.toLowerCase()}`)}
                    >
                      {mo.nombre}
                    </button>
                  ))}
                </div>
                <span className="text-[11px] font-bold text-[#8A9BB0]">¿En qué servicio del día? <span className="font-medium">(sale como nota en ese servicio)</span></span>
                <div className="flex flex-wrap gap-1.5">
                  <button type="button" onClick={() => setNroDescuento(0)} className={pillCls(nroDescuento === 0)}>Del día</button>
                  {[1, 2, 3, 4, 5, 6].map(n => (
                    <button key={n} type="button" onClick={() => setNroDescuento(n)} className={pillCls(nroDescuento === n)}>
                      {n}°
                    </button>
                  ))}
                </div>
              </div>
            )}
            {categoria && <p className="text-[11px] text-[#5A6D82]">Se anotará en el Excel del operario elegido, en el día {fechaCorta(fecha)}.</p>}
          </div>
        )}

        <div className="space-y-1.5">
          <label className="text-xs font-bold text-[#F0F4F8]">Detalle / Servicio / Concepto</label>
          <input type="text" value={concepto} onChange={e => setConcepto(e.target.value)} placeholder="Ej. primer servicio, sueldo, insumos…" className={inputCls} />
          <div className="flex flex-wrap gap-1.5">
            {CONCEPTOS[tipo].map(c => (
              <button key={c} type="button" onClick={() => { setConcepto(c); if (tipo === 'SALIDA' && CATEGORIA_DE_ATAJO[c]) setCategoria(CATEGORIA_DE_ATAJO[c]); }} className={`${pillCls(concepto === c)} ${concepto === c ? '' : 'border-dashed'}`}>
                {c}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-bold text-[#F0F4F8]">Método</label>
          <div className="flex flex-wrap gap-1.5">
            {METODOS.map(m => (
              <button key={m} type="button" onClick={() => setMetodo(m)} className={pillCls(metodo === m)}>
                {m}
              </button>
            ))}
          </div>
        </div>

        <button
          type="button"
          disabled={enviando}
          onClick={enviarACaja}
          className={`w-full flex items-center justify-center gap-2 py-4 rounded-xl text-white text-sm font-black shadow-lg transition active:scale-95 disabled:opacity-60 cursor-pointer ${
            esEntrada ? 'bg-emerald-600 hover:bg-emerald-500' : 'bg-rose-600 hover:bg-rose-500'
          }`}
        >
          {enviando ? <Loader2 className="w-5 h-5 animate-spin" /> : <Send className="w-5 h-5" />}
          {enviando ? 'Enviando a caja…' : `Enviar ${esEntrada ? 'entrada' : 'salida'} a caja`}
        </button>
      </section>

    </>
  );

  return (
    <div className={`px-4 pt-4 pb-28 space-y-4 mx-auto ${esPC ? 'max-w-5xl' : 'max-w-2xl'}`}>
      {/* Encabezado */}
      <div className="flex items-start justify-between gap-2">
        <div>
          <span className="text-[10px] font-black tracking-[0.2em] text-[#00CED1]">CAJA Y DINERO</span>
          <h2 className="text-xl font-black text-[#F0F4F8] flex items-center gap-2">
            <Wallet className="w-5 h-5 text-[#00CED1]" /> Reportes de caja
          </h2>
          {pendientes > 0 && (
            <span className="inline-flex items-center gap-1 mt-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-950 text-amber-400 border border-amber-800">
              <CloudOff className="w-3 h-3" /> {pendientes} sin enviar a caja
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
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
        <button
          type="button"
          onClick={() => {
            setSemFecha(fecha);
            setSemanalAbierto(true);
          }}
          title="Excel semanal por operario (formato REPORTES SEMANALES)"
          className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#00CED1]/15 hover:bg-[#00CED1]/25 border border-[#00CED1]/40 text-[#00CED1] text-xs font-bold transition cursor-pointer disabled:opacity-50"
        >
          <FileSpreadsheet className="w-4 h-4" /> Semanal
        </button>
        </div>
      </div>

      {/* Fecha */}
      <div className="flex items-center justify-between bg-[#13171C] border border-[#252D38] rounded-2xl p-1.5">
        <button type="button" onClick={() => setFecha(sumarDias(fecha, -1))} className="p-2 rounded-xl text-[#8A9BB0] hover:bg-[#252D38] cursor-pointer" aria-label="Día anterior">
          <ChevronLeft className="w-5 h-5" />
        </button>
        <label className="relative flex-1 text-center cursor-pointer">
          <span className="block text-sm font-extrabold text-[#F0F4F8] capitalize">{fechaLarga(fecha)}</span>
          <span className="block text-[10px] text-[#8A9BB0]">Fecha de caja: {fechaCorta(fecha)}{fecha === fechaLocalHoy() ? ' (hoy)' : ''}</span>
          <input type="date" value={fecha} onChange={e => e.target.value && setFecha(e.target.value)} className="absolute inset-0 opacity-0 cursor-pointer" />
        </label>
        <button type="button" onClick={() => setFecha(sumarDias(fecha, 1))} className="p-2 rounded-xl text-[#8A9BB0] hover:bg-[#252D38] cursor-pointer" aria-label="Día siguiente">
          <ChevronRight className="w-5 h-5" />
        </button>
      </div>

      {/* Totales */}
      <div className="grid grid-cols-3 gap-2">
        <div className="bg-emerald-950/40 border border-emerald-900 rounded-2xl p-3">
          <span className="text-[10px] font-black text-emerald-400 uppercase">Entradas</span>
          <p className="text-base font-black text-emerald-400">{soles(totales.entradas)}</p>
          <span className="text-[10px] text-[#8A9BB0]">{totales.nEntradas} entrada{totales.nEntradas === 1 ? '' : 's'}</span>
        </div>
        <div className="bg-rose-950/40 border border-rose-900 rounded-2xl p-3">
          <span className="text-[10px] font-black text-rose-400 uppercase">Salidas</span>
          <p className="text-base font-black text-rose-400">{soles(totales.salidas)}</p>
          <span className="text-[10px] text-[#8A9BB0]">{totales.nSalidas} salida{totales.nSalidas === 1 ? '' : 's'}</span>
        </div>
        <div className="bg-sky-950/40 border border-sky-900 rounded-2xl p-3">
          <span className="text-[10px] font-black text-sky-400 uppercase">Saldo</span>
          <p className={`text-base font-black ${totales.saldo < 0 ? 'text-rose-400' : 'text-[#F0F4F8]'}`}>{soles(totales.saldo)}</p>
          <span className="text-[10px] text-[#8A9BB0]">{totales.saldo > 0 ? 'Superávit' : totales.saldo < 0 ? 'Déficit' : 'Equilibrado'}</span>
        </div>
      </div>

      {/* Puntos de los servicios terminados → sueldo de cada operario */}
      <SueldosSemana fecha={fecha} />

      {/* Ventas de espumadoras: aparte de los reportes de servicios */}
      <VentasEspuma fecha={fecha} />

      {/* Registro: en el celular va en la página; en PC, en una ventana flotante */}
      {esPC ? (
        <button
          type="button"
          onClick={abrirModal}
          className="w-full flex items-center justify-center gap-2 py-3.5 rounded-2xl bg-gradient-to-tr from-[#00838F] to-[#00A3A8] text-white text-sm font-black shadow-lg hover:brightness-110 transition cursor-pointer"
        >
          <Plus className="w-5 h-5" /> Registrar reporte de caja
        </button>
      ) : (
        <>
          {seccionFotoMovil}
          {seccionDatos}
        </>
      )}

      {/* Movimientos registrados */}
      <section className="space-y-2">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-black text-[#F0F4F8]">Movimientos registrados</h3>
          <span className="text-xs font-black px-2.5 py-0.5 rounded-full bg-[#1E2530] text-[#00CED1]">{movimientos.length}</span>
        </div>
        {movimientos.length === 0 ? (
          <p className="text-center text-xs text-[#5A6D82] py-8 bg-[#13171C] border border-dashed border-[#252D38] rounded-2xl">
            No hay movimientos en esta fecha.
          </p>
        ) : esPC ? (
          <div className="bg-[#13171C] border border-[#252D38] rounded-2xl overflow-hidden">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-[10px] font-black uppercase text-[#8A9BB0] border-b border-[#252D38]">
                  <th className="px-3 py-2.5">Foto</th>
                  <th className="px-3 py-2.5">Hora</th>
                  <th className="px-3 py-2.5">Tipo</th>
                  <th className="px-3 py-2.5 text-right">Monto</th>
                  <th className="px-3 py-2.5">Operario</th>
                  <th className="px-3 py-2.5">Concepto</th>
                  <th className="px-3 py-2.5">Método</th>
                  <th className="px-3 py-2.5">Registró</th>
                  <th className="px-3 py-2.5">Estado</th>
                  <th className="px-3 py-2.5"></th>
                </tr>
              </thead>
              <tbody>
                {movimientos.map(m => {
                  const entrada = m.tipo === 'ENTRADA';
                  return (
                    <tr key={m.id} className="border-b border-[#252D38] last:border-0 hover:bg-[#181D23]">
                      <td className="px-3 py-2">
                        {m.tiene_foto ? (
                          <FotoMovimiento mov={m} onClick={() => setVisor(m)} className="w-10 h-10 rounded-lg object-cover cursor-pointer border border-[#252D38]" />
                        ) : (
                          <span className="text-[#4A5A70]">—</span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-[#8A9BB0] font-semibold">{m.hora}</td>
                      <td className="px-3 py-2">
                        <span className={`text-[9px] font-black px-1.5 py-0.5 rounded ${entrada ? 'bg-emerald-950 text-emerald-400' : 'bg-rose-950 text-rose-400'}`}>{m.tipo}</span>
                      </td>
                      <td className={`px-3 py-2 text-right font-black ${entrada ? 'text-emerald-400' : 'text-rose-400'}`}>
                        {entrada ? '+' : '−'} {soles(m.monto)}
                      </td>
                      <td className="px-3 py-2 font-bold text-[#F0F4F8]">{m.operario || '—'}</td>
                      <td className="px-3 py-2 text-[#F0F4F8]">{limpiarConcepto(m.concepto)}{casillaExcel(m) && <span className="ml-2 text-[10px] font-black px-1.5 py-0.5 rounded bg-emerald-950 text-emerald-400 border border-emerald-800">{casillaExcel(m)}</span>}</td>
                      <td className="px-3 py-2 text-[#8A9BB0]">{m.metodo_pago}</td>
                      <td className="px-3 py-2 text-[#8A9BB0]">{m.registrado_por}</td>
                      <td className="px-3 py-2">
                        {m.sincronizado === false ? (
                          <span className="flex items-center gap-1 text-amber-400 font-bold"><CloudOff className="w-3.5 h-3.5" /> Pendiente</span>
                        ) : (
                          <span className="flex items-center gap-1 text-[#00CED1] font-bold"><Cloud className="w-3.5 h-3.5" /> En caja</span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-right">
                        <button type="button" onClick={() => borrar(m)} className="p-1.5 rounded-lg text-[#4A5A70] hover:text-rose-400 hover:bg-rose-950/40 cursor-pointer" title="Eliminar">
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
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
                    <span className={`text-[9px] font-black px-1.5 py-0.5 rounded ${entrada ? 'bg-emerald-950 text-emerald-400' : 'bg-rose-950 text-rose-400'}`}>{m.tipo}</span>
                    <span className={`text-sm font-black ${entrada ? 'text-emerald-400' : 'text-rose-400'}`}>{soles(m.monto)}</span>
                    {m.operario && <span className="text-xs font-bold text-[#F0F4F8] truncate">{m.operario}</span>}
                  </div>
                  <p className="text-[11px] text-[#8A9BB0] truncate">{limpiarConcepto(m.concepto)}{casillaExcel(m) ? ` • ${casillaExcel(m)}` : ''} • {m.metodo_pago}</p>
                  <p className="text-[10px] text-[#5A6D82] flex items-center gap-1">
                    {m.hora} • {m.registrado_por}
                    {m.sincronizado === false ? (
                      <span className="flex items-center gap-0.5 text-amber-400"><CloudOff className="w-3 h-3" /> pendiente</span>
                    ) : (
                      <span className="flex items-center gap-0.5 text-[#00CED1]"><Cloud className="w-3 h-3" /> en caja</span>
                    )}
                  </p>
                </div>
                <button type="button" onClick={() => borrar(m)} className="p-2 rounded-xl text-[#4A5A70] hover:text-rose-400 hover:bg-rose-950/40 cursor-pointer" title="Eliminar">
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            );
          })
        )}
      </section>

      {/* Reporte del día en texto */}
      {movimientos.length > 0 && (
        <section className={seccionCls}>
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-black text-[#F0F4F8]">Texto del reporte</h3>
            <button type="button" onClick={copiarReporte} className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#1E2530] text-[#F0F4F8] text-[11px] font-bold cursor-pointer">
              <Copy className="w-3.5 h-3.5" /> Copiar
            </button>
          </div>
          <pre className="text-[11px] text-[#8A9BB0] whitespace-pre-wrap font-mono max-h-48 overflow-y-auto">{reporteTexto}</pre>
        </section>
      )}

      {/* ---------------- Ventana flotante de registro (PC) ---------------- */}
      {esPC && modalAbierto && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-6" onClick={() => !enviando && setModalAbierto(false)}>
          <div className="w-full max-w-4xl bg-[#111418] border border-[#252D38] rounded-3xl p-5 space-y-4 max-h-[92vh] overflow-y-auto shadow-2xl" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <div>
                <span className="text-[10px] font-black tracking-[0.2em] text-[#00CED1]">CAJA Y DINERO</span>
                <h3 className="text-lg font-black text-[#F0F4F8]">Registrar reporte · {fechaCorta(fecha)}</h3>
              </div>
              <button type="button" onClick={() => setModalAbierto(false)} disabled={enviando} className="p-2 rounded-xl text-[#8A9BB0] hover:bg-[#252D38] cursor-pointer" aria-label="Cerrar">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-4 items-start">
              {seccionFotoPC}
              {seccionDatos}
            </div>
          </div>
        </div>
      )}

      {/* ---------------- Visor de foto ---------------- */}
      {visor && (
        <div className="fixed inset-0 z-50 bg-black/90 flex flex-col items-center justify-center p-4 gap-3" onClick={() => setVisor(null)}>
          <FotoMovimiento mov={visor} className="max-w-full max-h-[70vh] object-contain rounded-xl" />
          <pre className="text-xs text-white whitespace-pre-wrap text-center">{formatearMovimiento(visor).replace(/\*/g, '')}</pre>
          <button type="button" onClick={() => setVisor(null)} className="px-4 py-2 rounded-xl bg-[#1E2530] text-white text-xs font-bold cursor-pointer">
            Cerrar
          </button>
        </div>
      )}

      {/* ---------------- Excel semanal por operario ---------------- */}
      {semanalAbierto && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-end sm:items-center justify-center" onClick={() => !generandoSemanal && setSemanalAbierto(false)}>
          <div className="w-full max-w-md bg-[#111418] border border-[#252D38] rounded-t-3xl sm:rounded-3xl p-4 space-y-3" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-black text-[#F0F4F8] flex items-center gap-2">
                <FileSpreadsheet className="w-4 h-4 text-[#00CED1]" /> Excel semanal por operario
              </h3>
              <button type="button" onClick={() => setSemanalAbierto(false)} className="p-1.5 rounded-lg text-[#8A9BB0] cursor-pointer" aria-label="Cerrar">
                <X className="w-4 h-4" />
              </button>
            </div>
            <label className="space-y-1 block">
              <span className="text-[11px] font-bold text-[#8A9BB0]">Semana que contiene el día</span>
              <input type="date" value={semFecha} onChange={e => e.target.value && setSemFecha(e.target.value)} className={inputCls} />
              <span className="text-[11px] text-[#5A6D82]">Del lunes {fechaCorta(lunesDeSemana(semFecha))} al domingo {fechaCorta(sumarDias(lunesDeSemana(semFecha), 6))}</span>
            </label>
            <div className="space-y-1.5">
              <span className="text-[11px] font-bold text-[#8A9BB0]">Agendas que entran al reporte</span>
              {([
                ['pendientes', 'Pendientes', 'Aún no atendidas o en camino'],
                ['terminados', 'Terminadas', 'Ya atendidas'],
                ['rectificaciones', 'Rectificaciones', 'Servicios repetidos por reclamo (se marcan "RECT.")']
              ] as [keyof FiltroEstados, string, string][]).map(([k, titulo, sub]) => (
                <label key={k} className="flex items-center gap-3 bg-[#13171C] border border-[#252D38] rounded-xl px-3 py-2 cursor-pointer">
                  <input type="checkbox" checked={semEstados[k]} onChange={e => setSemEstados({ ...semEstados, [k]: e.target.checked })} className="w-4 h-4 accent-[#00CED1]" />
                  <span className="min-w-0">
                    <span className="block text-xs font-bold text-[#F0F4F8]">{titulo}</span>
                    <span className="block text-[10px] text-[#8A9BB0]">{sub}</span>
                  </span>
                </label>
              ))}
            </div>
            <p className="text-[11px] text-[#5A6D82]">Los gastos de Caja con casilla (taxis, insumos, descuentos…) entran siempre. Los puntos de cada servicio se editan en Servicios.</p>
            <button
              type="button"
              disabled={generandoSemanal || !(semEstados.pendientes || semEstados.terminados || semEstados.rectificaciones)}
              onClick={semanal}
              className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-black disabled:opacity-50 cursor-pointer flex items-center justify-center gap-2"
            >
              {generandoSemanal && <Loader2 className="w-4 h-4 animate-spin" />}
              {generandoSemanal ? 'Preparando…' : 'Descargar Excel semanal'}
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
            <div className="flex flex-wrap gap-1.5">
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
