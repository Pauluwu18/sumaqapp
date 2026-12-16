import React, { useState, useEffect } from 'react';
import { 
  Sparkles, Plus, Trash2, Edit2, Check, X, 
  DollarSign, Tag, Sofa, Bed, Layers, Car, CheckCircle2 
} from 'lucide-react';
import { CategoriaCatalogo, SubcategoriaCatalogo } from '../../types';
import { 
  getCatalogoPersonalizado, 
  addServicioToCatalog, 
  updateServicioInCatalog,
  deleteServicioFromCatalog,
  getPagoPorPunto,
  setPagoPorPunto
} from '../../integrations/supabase-main/services';
import { puntosDeSubcategoria } from '../../utils/puntos';
import { EVENTO_CONFIG } from '../../integrations/supabase-main/config';
import { formatMontoSoles } from '../../utils/businessRules';

/** Campo de etiquetas: se escriben separadas por coma; se ven como chips y se quitan tocándolas */
const CampoEtiquetas: React.FC<{ valor: string[]; onChange: (v: string[]) => void }> = ({ valor, onChange }) => {
  const [texto, setTexto] = useState('');
  const agregar = (t: string) => {
    const nuevas = t.split(',').map(x => x.trim().toLowerCase()).filter(Boolean);
    if (nuevas.length) onChange([...valor, ...nuevas.filter(n => !valor.includes(n))]);
    setTexto('');
  };
  return (
    <div className="space-y-1.5">
      <label className="text-[10px] font-bold text-[#8A9BB0] uppercase">Etiquetas para Agenda rápida:</label>
      {valor.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {valor.map(e => (
            <button
              key={e}
              type="button"
              onClick={() => onChange(valor.filter(x => x !== e))}
              className="px-2 py-0.5 rounded-full bg-[#00CED1]/10 border border-[#00CED1]/40 text-[10px] font-bold text-[#00CED1] cursor-pointer"
              title="Quitar etiqueta"
            >
              {e} ✕
            </button>
          ))}
        </div>
      )}
      <input
        type="text"
        placeholder="Ej: 2plz, 2 plz, matrimonial"
        value={texto}
        onChange={e => (e.target.value.endsWith(',') ? agregar(e.target.value) : setTexto(e.target.value))}
        onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); agregar(texto); } }}
        onBlur={() => texto.trim() && agregar(texto)}
        className="w-full px-3 py-2 text-xs bg-[#111418] border border-[#2E3847] rounded-xl text-[#F0F4F8] placeholder-[#4A5A70] focus:ring-1 focus:ring-[#00CED1] focus:outline-none"
      />
      <p className="text-[10px] text-[#5A6D82]">Otras formas en que lo escriben en la plantilla. Separa con coma. Al corregir un ítem en Agenda rápida, se agregan solas.</p>
    </div>
  );
};

const CATEGORIAS_PREDEFINIDAS = [
  'Muebles y Tapices',
  'Colchones',
  'Alfombras',
  'Vehículos',
  'Otros / Personalizado'
];

interface EditModalState {
  id: string;
  nombre: string;
  precio: string;
  categoria: string;
  puntos: string;
  etiquetas: string[];
}

export const ServicesCatalogView: React.FC = () => {
  const [catalogo, setCatalogo] = useState<CategoriaCatalogo[]>([]);
  const [mostrarModal, setMostrarModal] = useState<boolean>(false);
  const [categoriaSeleccionada, setCategoriaSeleccionada] = useState<string>('Muebles y Tapices');
  const [nombreServicio, setNombreServicio] = useState<string>('');
  const [precioServicio, setPrecioServicio] = useState<string>('120');
  const [puntosServicio, setPuntosServicio] = useState<string>('1');
  const [etiquetasServicio, setEtiquetasServicio] = useState<string[]>([]);
  const [pagoPunto, setPagoPunto] = useState<string>(() => String(getPagoPorPunto()));
  const [mensaje, setMensaje] = useState<string>('');

  // Estado para editar un servicio existente
  const [servicioAEditar, setServicioAEditar] = useState<EditModalState | null>(null);

  const cargar = () => {
    setCatalogo(getCatalogoPersonalizado());
  };

  useEffect(() => {
    cargar();
    // Si el otro dispositivo cambió el catálogo o el pago por punto, se refleja aquí
    const alCambiar = () => {
      cargar();
      setPagoPunto(String(getPagoPorPunto()));
    };
    window.addEventListener(EVENTO_CONFIG, alCambiar);
    return () => window.removeEventListener(EVENTO_CONFIG, alCambiar);
  }, []);

  const handleGuardar = (e: React.FormEvent) => {
    e.preventDefault();
    if (!nombreServicio.trim() || !precioServicio) return;

    addServicioToCatalog(
      categoriaSeleccionada.trim(),
      nombreServicio.trim(),
      Number(precioServicio) || 0,
      Number(puntosServicio) >= 0 ? Number(puntosServicio) : 1,
      etiquetasServicio
    );
    setEtiquetasServicio([]);

    setNombreServicio('');
    setPrecioServicio('100');
    setMostrarModal(false);
    cargar();
    setMensaje('✅ Servicio agregado al catálogo.');
    setTimeout(() => setMensaje(''), 3000);
  };

  const handleGuardarEdicion = (e: React.FormEvent) => {
    e.preventDefault();
    if (!servicioAEditar || !servicioAEditar.nombre.trim() || !servicioAEditar.precio) return;

    updateServicioInCatalog(
      servicioAEditar.id,
      servicioAEditar.nombre.trim(),
      Number(servicioAEditar.precio) || 0,
      servicioAEditar.categoria.trim(),
      Number(servicioAEditar.puntos) >= 0 ? Number(servicioAEditar.puntos) : undefined,
      servicioAEditar.etiquetas
    );

    setServicioAEditar(null);
    cargar();
    setMensaje('✅ Servicio actualizado correctamente.');
    setTimeout(() => setMensaje(''), 3000);
  };

  const handleEliminar = (subId: string, nombre: string) => {
    if (confirm(`¿Eliminar el servicio "${nombre}" del catálogo?`)) {
      deleteServicioFromCatalog(subId);
      cargar();
      setMensaje('🗑️ Servicio eliminado.');
      setTimeout(() => setMensaje(''), 2500);
    }
  };

  const getIcono = (nombreCat: string) => {
    const n = nombreCat.toLowerCase();
    if (n.includes('mueble') || n.includes('tapiz')) return <Sofa className="w-4 h-4 text-[#00CED1]" />;
    if (n.includes('colch')) return <Bed className="w-4 h-4 text-[#60A5FA]" />;
    if (n.includes('alfombra')) return <Layers className="w-4 h-4 text-[#FB923C]" />;
    if (n.includes('veh') || n.includes('auto')) return <Car className="w-4 h-4 text-[#4ADE80]" />;
    return <Sparkles className="w-4 h-4 text-[#A855F7]" />;
  };

  const totalServicios = catalogo.reduce((acc, c) => acc + c.subcategorias.length, 0);

  return (
    <div className="pb-28 max-w-lg lg:max-w-4xl mx-auto">
      {/* Header móvil y desktop */}
      <div className="sticky top-13 z-20 bg-[#0A0E11]/95 backdrop-blur-md px-4 py-3.5 border-b border-[#252D38] flex items-center justify-between">
        <div>
          <h2 className="text-base font-extrabold text-[#F0F4F8] flex items-center gap-1.5">
            <Tag className="w-4 h-4 text-[#00CED1]" />
            <span>Catálogo de Servicios SUMAQ</span>
          </h2>
          <p className="text-[10px] text-[#8A9BB0]">
            {totalServicios} servicios y precios configurados
          </p>
        </div>

        <button
          onClick={() => setMostrarModal(true)}
          className="py-2 px-3 bg-[#00CED1] hover:brightness-110 active:scale-95 text-slate-950 text-xs font-black rounded-xl flex items-center gap-1.5 shadow-md shadow-[#00CED1]/20 transition cursor-pointer"
        >
          <Plus className="w-4 h-4 stroke-[3]" />
          <span>Agregar Servicio</span>
        </button>
      </div>

      <div className="p-4 space-y-4">
        <div className="flex items-center justify-between gap-3 bg-[#13171C] border border-[#252D38] rounded-2xl px-4 py-3">
          <div>
            <p className="text-xs font-black text-[#F0F4F8]">Pago por punto (sueldo del operario)</p>
            <p className="text-[10px] text-[#8A9BB0]">Sueldo = puntos de los servicios atendidos × este monto. Se usa en el Excel semanal.</p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <span className="text-xs font-bold text-[#8A9BB0]">S/</span>
            <input
              type="number"
              min="1"
              step="1"
              value={pagoPunto}
              onChange={e => {
                setPagoPunto(e.target.value);
                if (Number(e.target.value) > 0) setPagoPorPunto(Number(e.target.value));
              }}
              className="w-20 px-2 py-1.5 text-sm font-black text-center bg-[#111418] border border-[#2E3847] rounded-xl text-amber-300 font-mono focus:outline-none focus:ring-1 focus:ring-[#00CED1]"
              aria-label="Pago por punto"
            />
          </div>
        </div>

        {mensaje && (
          <div className="p-3 bg-emerald-950/80 border border-emerald-800 text-emerald-300 text-xs font-bold rounded-2xl flex items-center gap-2 animate-in fade-in">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>{mensaje}</span>
          </div>
        )}

        {/* Lista de Categorías y Servicios */}
        <div className="space-y-4">
          {catalogo.map(cat => (
            <div key={cat.id} className="bg-[#181D22] rounded-2xl border border-[#252D38] overflow-hidden shadow-xs">
              <div className="px-4 py-3 bg-[#111418] border-b border-[#252D38] flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className="w-7 h-7 rounded-lg bg-[#1E2530] flex items-center justify-center">
                    {getIcono(cat.nombre)}
                  </div>
                  <h3 className="font-extrabold text-xs text-[#F0F4F8]">{cat.nombre}</h3>
                </div>
                <span className="text-[10px] font-bold text-[#8A9BB0] px-2 py-0.5 rounded-full bg-[#1E2530]">
                  {cat.subcategorias.length} servicios
                </span>
              </div>

              <div className="divide-y divide-[#252D38]">
                {cat.subcategorias.map(sub => (
                  <div key={sub.id} className="px-4 py-3 flex items-center justify-between gap-2 hover:bg-[#1E2530]/50 transition">
                    <span className="min-w-0">
                      <span className="block text-xs font-bold text-[#F0F4F8]">{sub.nombre}</span>
                      {(sub.etiquetas || []).length > 0 && (
                        <span className="block text-[10px] text-[#8A9BB0] truncate" title={(sub.etiquetas || []).join(', ')}>
                          🏷️ {(sub.etiquetas || []).join(' · ')}
                        </span>
                      )}
                    </span>
                    <div className="flex items-center gap-2.5 shrink-0 [&>span]:whitespace-nowrap">
                      <span className="text-[11px] font-black text-amber-300 bg-amber-950/40 px-2 py-1 rounded-xl border border-amber-800/50 font-mono" title="Puntos para el sueldo">
                        {puntosDeSubcategoria(sub)} pto{puntosDeSubcategoria(sub) === 1 ? '' : 's'}
                      </span>
                      <span className="text-xs font-black text-emerald-400 bg-emerald-950/50 px-2.5 py-1 rounded-xl border border-emerald-800/60 font-mono">
                        S/ {formatMontoSoles(sub.precio_sugerido)}
                      </span>

                      {/* Botón Editar Servicio */}
                      <button
                        type="button"
                        onClick={() => setServicioAEditar({
                          id: sub.id,
                          nombre: sub.nombre,
                          precio: String(sub.precio_sugerido),
                          categoria: cat.nombre,
                          puntos: String(puntosDeSubcategoria(sub)),
                          etiquetas: sub.etiquetas || []
                        })}
                        className="w-8 h-8 rounded-lg bg-[#111418] border border-[#252D38] text-[#8A9BB0] hover:text-[#00CED1] hover:bg-[#1E2530] flex items-center justify-center transition cursor-pointer"
                        title="Editar servicio y precio"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                      </button>

                      {/* Botón Eliminar Servicio */}
                      <button
                        type="button"
                        onClick={() => handleEliminar(sub.id, sub.nombre)}
                        className="w-8 h-8 rounded-lg bg-[#111418] border border-[#252D38] text-[#8A9BB0] hover:text-rose-400 hover:bg-rose-950/40 flex items-center justify-center transition cursor-pointer"
                        title="Eliminar del catálogo"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Modal para Agregar Nuevo Servicio */}
      {mostrarModal && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/80 backdrop-blur-xs p-0 sm:p-4 animate-in fade-in">
          <div className="w-full max-w-md bg-[#181D22] rounded-t-3xl sm:rounded-2xl border border-[#252D38] shadow-2xl p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-[#252D38] pb-3">
              <h3 className="text-sm font-extrabold text-[#F0F4F8] flex items-center gap-2">
                <Tag className="w-4 h-4 text-[#00CED1]" />
                <span>Nuevo Servicio y Precio</span>
              </h3>
              <button
                onClick={() => setMostrarModal(false)}
                className="w-7 h-7 rounded-full bg-[#1E2530] text-[#8A9BB0] flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleGuardar} className="space-y-3.5">
              <div className="space-y-1">
                <label className="text-[10px] font-bold text-[#8A9BB0] uppercase">Categoría:</label>
                <select
                  value={categoriaSeleccionada}
                  onChange={(e) => setCategoriaSeleccionada(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-bold bg-[#111418] border border-[#2E3847] rounded-xl text-[#F0F4F8] focus:outline-none"
                >
                  {CATEGORIAS_PREDEFINIDAS.map(c => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label className="text-[10px] font-bold text-[#8A9BB0] uppercase">Nombre del Servicio (Ítem):</label>
                <input
                  type="text"
                  required
                  placeholder="Ej. Mueble 3-2-1, Colchón Queen, etc."
                  value={nombreServicio}
                  onChange={(e) => setNombreServicio(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-bold bg-[#111418] border border-[#2E3847] rounded-xl text-[#F0F4F8] focus:ring-1 focus:ring-[#00CED1] focus:outline-none"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[10px] font-bold text-[#8A9BB0] uppercase">Precio en Soles (S/):</label>
                <input
                  type="number"
                  required
                  step="1"
                  min="0"
                  placeholder="140"
                  value={precioServicio}
                  onChange={(e) => setPrecioServicio(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-black bg-[#111418] border border-[#2E3847] rounded-xl text-emerald-400 focus:ring-1 focus:ring-[#00CED1] focus:outline-none font-mono"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[10px] font-bold text-[#8A9BB0] uppercase">Puntos para el sueldo:</label>
                <input
                  type="number"
                  required
                  step="0.5"
                  min="0"
                  placeholder="1"
                  value={puntosServicio}
                  onChange={(e) => setPuntosServicio(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-black bg-[#111418] border border-[#2E3847] rounded-xl text-amber-300 focus:ring-1 focus:ring-[#00CED1] focus:outline-none font-mono"
                />
                <p className="text-[10px] text-[#5A6D82]">Ej. un colchón de 1 plaza = 1 punto. El sueldo del operario = puntos × pago por punto.</p>
              </div>

              <CampoEtiquetas valor={etiquetasServicio} onChange={setEtiquetasServicio} />

              <div className="pt-2 flex gap-2">
                <button
                  type="button"
                  onClick={() => setMostrarModal(false)}
                  className="flex-1 py-2.5 bg-[#111418] text-[#8A9BB0] font-bold text-xs rounded-xl border border-[#2E3847] cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2.5 bg-[#00CED1] text-slate-950 font-black text-xs rounded-xl shadow-md transition cursor-pointer"
                >
                  Guardar Servicio
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL PARA EDITAR SERVICIO EXISTENTE */}
      {servicioAEditar && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/80 backdrop-blur-xs p-0 sm:p-4 animate-in fade-in">
          <div className="w-full max-w-md bg-[#181D22] rounded-t-3xl sm:rounded-2xl border border-[#2E3847] shadow-2xl p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-[#252D38] pb-3">
              <h3 className="text-sm font-extrabold text-[#F0F4F8] flex items-center gap-2">
                <Edit2 className="w-4 h-4 text-[#00CED1]" />
                <span>Editar Servicio y Precio</span>
              </h3>
              <button
                onClick={() => setServicioAEditar(null)}
                className="w-7 h-7 rounded-full bg-[#1E2530] text-[#8A9BB0] flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleGuardarEdicion} className="space-y-3.5">
              <div className="space-y-1">
                <label className="text-[10px] font-bold text-[#8A9BB0] uppercase">Categoría:</label>
                <select
                  value={servicioAEditar.categoria}
                  onChange={(e) => setServicioAEditar({ ...servicioAEditar, categoria: e.target.value })}
                  className="w-full px-3 py-2 text-xs font-bold bg-[#111418] border border-[#2E3847] rounded-xl text-[#F0F4F8] focus:outline-none"
                >
                  {CATEGORIAS_PREDEFINIDAS.map(c => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label className="text-[10px] font-bold text-[#8A9BB0] uppercase">Nombre del Servicio:</label>
                <input
                  type="text"
                  required
                  value={servicioAEditar.nombre}
                  onChange={(e) => setServicioAEditar({ ...servicioAEditar, nombre: e.target.value })}
                  className="w-full px-3 py-2 text-xs font-bold bg-[#111418] border border-[#2E3847] rounded-xl text-[#F0F4F8] focus:ring-1 focus:ring-[#00CED1] focus:outline-none"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[10px] font-bold text-[#8A9BB0] uppercase">Precio en Soles (S/):</label>
                <input
                  type="number"
                  required
                  step="1"
                  min="0"
                  value={servicioAEditar.precio}
                  onChange={(e) => setServicioAEditar({ ...servicioAEditar, precio: e.target.value })}
                  className="w-full px-3 py-2 text-xs font-black bg-[#111418] border border-[#2E3847] rounded-xl text-emerald-400 focus:ring-1 focus:ring-[#00CED1] focus:outline-none font-mono"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[10px] font-bold text-[#8A9BB0] uppercase">Puntos para el sueldo:</label>
                <input
                  type="number"
                  required
                  step="0.5"
                  min="0"
                  placeholder="1"
                  value={servicioAEditar.puntos}
                  onChange={(e) => setServicioAEditar({ ...servicioAEditar, puntos: e.target.value })}
                  className="w-full px-3 py-2 text-xs font-black bg-[#111418] border border-[#2E3847] rounded-xl text-amber-300 focus:ring-1 focus:ring-[#00CED1] focus:outline-none font-mono"
                />
                <p className="text-[10px] text-[#5A6D82]">Ej. un colchón de 1 plaza = 1 punto. El sueldo del operario = puntos × pago por punto.</p>
              </div>

              <CampoEtiquetas valor={servicioAEditar.etiquetas} onChange={v => setServicioAEditar({ ...servicioAEditar, etiquetas: v })} />

              <div className="pt-2 flex gap-2">
                <button
                  type="button"
                  onClick={() => setServicioAEditar(null)}
                  className="flex-1 py-2.5 bg-[#111418] text-[#8A9BB0] font-bold text-xs rounded-xl border border-[#2E3847] cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2.5 bg-[#00CED1] text-slate-950 font-black text-xs rounded-xl shadow-md transition cursor-pointer"
                >
                  Guardar Cambios
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
