import React, { useState, useEffect } from 'react';
import { 
  Users, User, Plus, Phone, Check, X, AlertCircle, 
  Trash2, Truck, Search, MapPin, MessageCircle, Pencil, QrCode, ClipboardList 
} from 'lucide-react';
import { Operario, Vehiculo, Cliente } from '../../types';
import { fetchOperarios, getOperariosCacheados, saveOperarioToSupabase, deleteOperario, ordenarOperarios } from '../../integrations/supabase-operators/operators';
import { isOperatorsSupabaseConfigured } from '../../integrations/supabase-operators/client';
import { 
  getVansPersonalizadas, 
  addVanToFlota, 
  deleteVanFromFlota,
  fetchClientes,
  getClientesCacheados,
  getConteoServiciosCacheado,
  fetchConteoServiciosPorCliente,
  telClave,
  saveCliente,
  deleteCliente,
  DISTRITOS_LIMA
} from '../../integrations/supabase-main/services';
import { formatMontoSoles } from '../../utils/businessRules';
import { AsistenciaView } from '../asistencia/AsistenciaView';
import { LogisticaView } from '../logistica/LogisticaView';

// 24 colores bien distintos entre sí (para que cada operario tenga el suyo en el mapa y el tablero)
const COLORES = [
  '#00CED1', '#0284c7', '#0d9488', '#f59e0b', '#8b5cf6', '#ec4899', '#ef4444', '#10b981',
  '#FACC15', '#F97316', '#84CC16', '#22D3EE', '#6366F1', '#D946EF', '#F43F5E', '#14B8A6',
  '#A16207', '#7C3AED', '#BE123C', '#15803D', '#E879F9', '#FDA4AF', '#94A3B8', '#FFFFFF'
];

export const PeopleView: React.FC<{ subtabInicial?: 'colaboradores' | 'clientes' | 'vans' | 'asistencia' | 'logistica' }> = ({ subtabInicial = 'colaboradores' }) => {
  // Pestaña activa: Colaboradores, Clientes o Vans de la Flota
  const [subtab, setSubtab] = useState<'colaboradores' | 'clientes' | 'vans' | 'asistencia' | 'logistica'>(subtabInicial);

  // Estado para Operarios
  const [personas, setPersonas] = useState<Operario[]>(() => getOperariosCacheados());
  const [cargando, setCargando] = useState<boolean>(false);
  const [mostrarModal, setMostrarModal] = useState<boolean>(false);
  const [editando, setEditando] = useState<Operario | null>(null);

  // Campos de Operario
  const [nombres, setNombres] = useState<string>('');
  const [apellidos, setApellidos] = useState<string>('');
  const [dni, setDni] = useState<string>('');
  const [telefono, setTelefono] = useState<string>('');
  const [rol, setRol] = useState<string>('Operario');
  const [sucursal, setSucursal] = useState<string>('Santa Anita');
  const [sueldo, setSueldo] = useState<string>('25');
  const [enCapacitacion, setEnCapacitacion] = useState<boolean>(false);
  const [color, setColor] = useState<string>('#00CED1');
  const [numero, setNumero] = useState<string>('');
  const [guardando, setGuardando] = useState<boolean>(false);

  // Estado para Clientes
  const [clientes, setClientes] = useState<Cliente[]>(() => getClientesCacheados());
  const [cargandoClientes, setCargandoClientes] = useState<boolean>(false);
  const [busquedaCliente, setBusquedaCliente] = useState<string>('');
  // Veces que agendó cada cliente (por celular)
  const [conteo, setConteo] = useState<Record<string, number>>(() => getConteoServiciosCacheado());
  const [ordenClientes, setOrdenClientes] = useState<'nombre' | 'servicios'>('nombre');
  useEffect(() => {
    if (subtab === 'clientes') fetchConteoServiciosPorCliente().then(setConteo);
  }, [subtab]);
  const vecesDe = (c: Cliente) => conteo[telClave(c.telefono)] || 0;
  const [mostrarModalCliente, setMostrarModalCliente] = useState<boolean>(false);
  const [editandoCliente, setEditandoCliente] = useState<Cliente | null>(null);
  const [nombreClienteInput, setNombreClienteInput] = useState<string>('');
  const [telefonoClienteInput, setTelefonoClienteInput] = useState<string>('');
  const [distritoClienteInput, setDistritoClienteInput] = useState<string>('Santiago de Surco');
  const [direccionClienteInput, setDireccionClienteInput] = useState<string>('');
  const [guardandoCliente, setGuardandoCliente] = useState<boolean>(false);

  // Estado para Vans de la Flota
  const [vans, setVans] = useState<Vehiculo[]>(() => getVansPersonalizadas());
  const [mostrarModalVan, setMostrarModalVan] = useState<boolean>(false);
  const [nombreVanInput, setNombreVanInput] = useState<string>('');

  const isOpsSupa = isOperatorsSupabaseConfigured();

  const cargar = async () => {
    // Spinner solo si el caché está vacío; si hay datos se muestran y se refrescan en segundo plano
    setCargando(personas.length === 0);
    setCargandoClientes(clientes.length === 0);
    try {
      const [opsData, clisData] = await Promise.all([
        fetchOperarios(),
        fetchClientes()
      ]);
      setPersonas(opsData);
      setClientes(clisData);
      setVans(getVansPersonalizadas());
    } finally {
      setCargando(false);
      setCargandoClientes(false);
    }
  };

  useEffect(() => {
    cargar();
  }, []);

  // ---------------- Operarios handlers ----------------
  const abrirNuevoColaborador = () => {
    setEditando(null);
    setNombres('');
    setApellidos('');
    setDni('');
    setTelefono('');
    setRol('Operario');
    setSucursal('Santa Anita');
    setSueldo('25');
    setEnCapacitacion(false);
    setColor('#00CED1');
    // Siguiente número libre
    setNumero(String(Math.max(0, ...personas.map(p => p.numero || 0)) + 1));
    setMostrarModal(true);
  };

  const abrirEditarColaborador = (op: Operario) => {
    setEditando(op);
    setNombres(op.nombres);
    setApellidos(op.apellidos || '');
    setDni(op.dni || '');
    setTelefono(op.telefono || '');
    setRol(op.rol || 'Operario');
    setSucursal(op.sucursal || 'Santa Anita');
    setSueldo(String(op.sueldo_por_servicio !== undefined ? op.sueldo_por_servicio : 25));
    setEnCapacitacion(Boolean(op.en_capacitacion));
    setColor(op.color || '#00CED1');
    setNumero(op.numero ? String(op.numero) : '');
    setMostrarModal(true);
  };

  const handleEliminarColaborador = async (op: Operario, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    const conf = window.confirm(`¿Estás seguro de eliminar al colaborador ${op.nombres} ${op.apellidos || ''}?`);
    if (!conf) return;

    try {
      await deleteOperario(op.id);
      if (editando?.id === op.id) {
        setMostrarModal(false);
      }
      await cargar();
    } catch (err) {
      console.error('Error al eliminar operario:', err);
    }
  };

  const handleGuardarColaborador = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nombres.trim()) return;

    setGuardando(true);
    try {
      await saveOperarioToSupabase({
        id: editando ? editando.id : undefined,
        nombres: nombres.trim(),
        apellidos: apellidos.trim(),
        dni: dni.trim(),
        telefono: telefono.trim(),
        rol,
        sucursal,
        sueldo_por_servicio: Number(sueldo) || 0,
        en_capacitacion: enCapacitacion,
        color,
        numero: Number(numero) > 0 ? Number(numero) : undefined,
        estado: editando ? editando.estado : 'ACTIVO'
      });

      setMostrarModal(false);
      await cargar();
    } catch (err) {
      console.error(err);
    } finally {
      setGuardando(false);
    }
  };

  // ---------------- Clientes handlers ----------------
  const abrirNuevoCliente = () => {
    setEditandoCliente(null);
    setNombreClienteInput('');
    setTelefonoClienteInput('');
    setDistritoClienteInput('Santiago de Surco');
    setDireccionClienteInput('');
    setMostrarModalCliente(true);
  };

  const abrirEditarCliente = (cli: Cliente) => {
    setEditandoCliente(cli);
    setNombreClienteInput(cli.nombre || '');
    setTelefonoClienteInput(cli.telefono || '');
    setDistritoClienteInput(cli.distrito || 'Santiago de Surco');
    setDireccionClienteInput(cli.direccion || '');
    setMostrarModalCliente(true);
  };

  const handleGuardarCliente = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nombreClienteInput.trim() || !telefonoClienteInput.trim()) {
      alert('Por favor ingresa nombre y teléfono del cliente');
      return;
    }

    setGuardandoCliente(true);
    try {
      await saveCliente({
        id: editandoCliente ? editandoCliente.id : undefined,
        nombre: nombreClienteInput.trim(),
        telefono: telefonoClienteInput.trim(),
        distrito: distritoClienteInput.trim(),
        direccion: direccionClienteInput.trim()
      });

      setMostrarModalCliente(false);
      const updated = await fetchClientes();
      setClientes(updated);
    } catch (err) {
      console.error('Error guardando cliente:', err);
    } finally {
      setGuardandoCliente(false);
    }
  };

  const handleEliminarCliente = async (cli: Cliente, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    const conf = window.confirm(`¿Estás seguro de eliminar al cliente "${cli.nombre}"?`);
    if (!conf) return;

    try {
      await deleteCliente(cli.id, cli.telefono);
      if (editandoCliente?.id === cli.id) {
        setMostrarModalCliente(false);
      }
      const updated = await fetchClientes();
      setClientes(updated);
    } catch (err) {
      console.error('Error eliminando cliente:', err);
    }
  };

  const clientesFiltrados = clientes.filter(c => {
    if (!busquedaCliente.trim()) return true;
    const term = busquedaCliente.toLowerCase().trim();
    return (
      (c.nombre && c.nombre.toLowerCase().includes(term)) ||
      (c.telefono && c.telefono.includes(term)) ||
      (c.distrito && c.distrito.toLowerCase().includes(term)) ||
      (c.direccion && c.direccion.toLowerCase().includes(term))
    );
  });
  if (ordenClientes === 'servicios') clientesFiltrados.sort((a, b) => vecesDe(b) - vecesDe(a));

  // ---------------- Vans handlers ----------------
  const handleGuardarVan = (e: React.FormEvent) => {
    e.preventDefault();
    if (!nombreVanInput.trim()) return;

    const updated = addVanToFlota(nombreVanInput.trim());
    setVans(updated);
    setNombreVanInput('');
    setMostrarModalVan(false);
  };

  const handleEliminarVan = (van: Vehiculo) => {
    const conf = window.confirm(`¿Estás seguro de eliminar la "${van.nombre}" de la flota?`);
    if (!conf) return;

    const updated = deleteVanFromFlota(van.id);
    setVans(updated);
  };

  return (
    <div className="pb-28 max-w-2xl mx-auto">
      {/* Header móvil */}
      <div className="sticky top-13 z-20 bg-[#0A0E11]/95 backdrop-blur-md px-4 py-3.5 border-b border-[#252D38] flex items-center justify-between">
        <div>
          <h2 className="text-base font-extrabold text-[#F0F4F8] flex items-center gap-1.5">
            {subtab === 'colaboradores' && (
              <>
                <Users className="w-4 h-4 text-[#00CED1]" />
                <span>Colaboradores / Personal</span>
              </>
            )}
            {subtab === 'clientes' && (
              <>
                <User className="w-4 h-4 text-emerald-400" />
                <span>Directorio de Clientes</span>
              </>
            )}
            {subtab === 'vans' && (
              <>
                <Truck className="w-4 h-4 text-amber-400" />
                <span>Vans de la Flota (Choferes)</span>
              </>
            )}
            {subtab === 'asistencia' && (
              <>
                <QrCode className="w-4 h-4 text-sky-400" />
                <span>Asistencia del personal</span>
              </>
            )}
            {subtab === 'logistica' && (
              <>
                <ClipboardList className="w-4 h-4 text-rose-400" />
                <span>Logística</span>
              </>
            )}
          </h2>
          <p className="text-[10px] text-[#8A9BB0]">
            {subtab === 'colaboradores' && 'Gestión de Operarios SUMAQ'}
            {subtab === 'clientes' && 'Agenda y Directorio de Clientes registrados'}
            {subtab === 'vans' && 'Vans asignables a los servicios (ej. VAN Manuel)'}
            {subtab === 'asistencia' && 'QR, accesos de operarios y llegadas del día'}
            {subtab === 'logistica' && 'Descuentos automáticos, tardanzas y reglas'}
          </p>
        </div>

        {subtab === 'colaboradores' && (
          <button
            onClick={abrirNuevoColaborador}
            className="py-2 px-3 bg-[#00CED1] hover:brightness-110 active:scale-95 text-slate-950 text-xs font-black rounded-xl flex items-center gap-1.5 shadow-md shadow-[#00CED1]/20 transition"
          >
            <Plus className="w-4 h-4 stroke-[3]" />
            <span>Nuevo</span>
          </button>
        )}

        {subtab === 'clientes' && (
          <button
            onClick={abrirNuevoCliente}
            className="py-2 px-3 bg-emerald-500 hover:brightness-110 active:scale-95 text-slate-950 text-xs font-black rounded-xl flex items-center gap-1.5 shadow-md shadow-emerald-500/20 transition"
          >
            <Plus className="w-4 h-4 stroke-[3]" />
            <span>Nuevo Cliente</span>
          </button>
        )}

        {subtab === 'vans' && (
          <button
            onClick={() => {
              setNombreVanInput('');
              setMostrarModalVan(true);
            }}
            className="py-2 px-3 bg-amber-500 hover:brightness-110 active:scale-95 text-slate-950 text-xs font-black rounded-xl flex items-center gap-1.5 shadow-md shadow-amber-500/20 transition"
          >
            <Plus className="w-4 h-4 stroke-[3]" />
            <span>Nueva Van</span>
          </button>
        )}
      </div>

      <div className="p-4 space-y-3.5">
        {/* Selector de Subpestañas: Colaboradores vs Clientes vs Vans */}
        <div className="flex bg-[#111418] p-1 rounded-2xl border border-[#252D38] gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <button
            type="button"
            onClick={() => setSubtab('colaboradores')}
            className={`flex-1 shrink-0 whitespace-nowrap py-2 px-2.5 rounded-xl text-xs font-black transition flex items-center justify-center gap-1 ${
              subtab === 'colaboradores'
                ? 'bg-[#181D22] text-[#00CED1] shadow-xs border border-[#2E3847]'
                : 'text-[#8A9BB0] hover:text-[#F0F4F8]'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            <span className="truncate">Personal<span className="hidden sm:inline"> ({personas.length})</span></span>
          </button>

          <button
            type="button"
            onClick={() => setSubtab('clientes')}
            className={`flex-1 shrink-0 whitespace-nowrap py-2 px-2.5 rounded-xl text-xs font-black transition flex items-center justify-center gap-1 ${
              subtab === 'clientes'
                ? 'bg-[#181D22] text-emerald-400 shadow-xs border border-[#2E3847]'
                : 'text-[#8A9BB0] hover:text-[#F0F4F8]'
            }`}
          >
            <User className="w-3.5 h-3.5" />
            <span className="truncate">Clientes<span className="hidden sm:inline"> ({clientes.length})</span></span>
          </button>

          <button
            type="button"
            onClick={() => setSubtab('vans')}
            className={`flex-1 shrink-0 whitespace-nowrap py-2 px-2.5 rounded-xl text-xs font-black transition flex items-center justify-center gap-1 ${
              subtab === 'vans'
                ? 'bg-[#181D22] text-amber-400 shadow-xs border border-[#2E3847]'
                : 'text-[#8A9BB0] hover:text-[#F0F4F8]'
            }`}
          >
            <Truck className="w-3.5 h-3.5" />
            <span className="truncate">Vans<span className="hidden sm:inline"> ({vans.length})</span></span>
          </button>

          <button
            type="button"
            onClick={() => setSubtab('asistencia')}
            className={`flex-1 shrink-0 whitespace-nowrap py-2 px-2.5 rounded-xl text-xs font-black transition flex items-center justify-center gap-1 ${
              subtab === 'asistencia'
                ? 'bg-[#181D22] text-sky-400 shadow-xs border border-[#2E3847]'
                : 'text-[#8A9BB0] hover:text-[#F0F4F8]'
            }`}
          >
            <QrCode className="w-3.5 h-3.5" />
            <span className="truncate">Asistencia</span>
          </button>

          <button
            type="button"
            onClick={() => setSubtab('logistica')}
            className={`flex-1 shrink-0 whitespace-nowrap py-2 px-2.5 rounded-xl text-xs font-black transition flex items-center justify-center gap-1 ${
              subtab === 'logistica'
                ? 'bg-[#181D22] text-rose-400 shadow-xs border border-[#2E3847]'
                : 'text-[#8A9BB0] hover:text-[#F0F4F8]'
            }`}
          >
            <ClipboardList className="w-3.5 h-3.5" />
            <span className="truncate">Logística</span>
          </button>
        </div>

        {subtab === 'asistencia' && <AsistenciaView personas={personas} />}
        {subtab === 'logistica' && <LogisticaView />}

        {/* ---------------- PESTAÑA: COLABORADORES ---------------- */}
        {subtab === 'colaboradores' && (
          <div className="space-y-3.5">
            {!isOpsSupa && (
              <div className="p-3 bg-[#181D22] border border-[#2E3847] rounded-2xl flex items-center gap-3">
                <div className="w-2.5 h-2.5 rounded-full bg-emerald-400 shrink-0 animate-pulse" />
                <div className="text-xs">
                  <span className="font-bold text-[#F0F4F8] block">Directorio de Operarios Activo</span>
                  <span className="text-[11px] text-[#8A9BB0]">
                    Registra o elimina colaboradores. Los cambios se sincronizan en tiempo real con la asignación de servicios.
                  </span>
                </div>
              </div>
            )}

            {cargando ? (
              <div className="py-20 text-center text-xs text-[#8A9BB0]">Cargando personal...</div>
            ) : personas.length === 0 ? (
              <div className="text-center py-16 bg-[#181D22] rounded-3xl border border-[#252D38] p-6 space-y-3">
                <Users className="w-12 h-12 text-[#4A5A70] mx-auto" />
                <p className="text-sm font-bold text-[#F0F4F8]">No hay colaboradores registrados</p>
                <p className="text-xs text-[#8A9BB0]">Agrega a las personas que atenderán las órdenes con "+ Nuevo".</p>
              </div>
            ) : (
              ordenarOperarios(personas).map(p => (
                <div
                  key={p.id}
                  onClick={() => abrirEditarColaborador(p)}
                  className="bg-[#181D22] hover:bg-[#1E2530] rounded-2xl p-3.5 border border-[#252D38] hover:border-[#3D4E63] shadow-sm flex items-center justify-between gap-3 cursor-pointer transition active:scale-[0.99] group"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className="w-11 h-11 rounded-2xl flex items-center justify-center text-slate-950 font-black text-sm shrink-0 shadow-sm"
                      style={{ backgroundColor: p.color || '#00CED1' }}
                    >
                      {p.numero ? p.numero : p.nombres.charAt(0)}
                    </div>

                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <h4 className="font-extrabold text-[#F0F4F8] text-sm truncate">
                          {p.nombres} {p.apellidos}
                        </h4>
                        {p.en_capacitacion && (
                          <span className="text-[9px] font-black px-1.5 py-0.2 rounded bg-amber-950 text-amber-400 border border-amber-800">
                            CAPACITACIÓN
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-2 text-xs text-[#8A9BB0] flex-wrap">
                        <span className="font-bold text-[#00CED1]">{p.rol || 'Operario'}</span>
                        <span>•</span>
                        <span>{p.sucursal || 'Santa Anita'}</span>
                        {p.dni && (
                          <>
                            <span>•</span>
                            <span className="text-[11px] text-[#4A5A70]">DNI: {p.dni}</span>
                          </>
                        )}
                      </div>

                      {p.telefono && (
                        <p className="text-[11px] text-[#8A9BB0]">📞 {p.telefono}</p>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <div className="text-right">
                      <span className="text-[10px] text-[#8A9BB0] block">Sueldo / svc</span>
                      <span className="text-xs font-black text-emerald-400">
                        S/ {formatMontoSoles(p.sueldo_por_servicio || 0)}
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={(e) => handleEliminarColaborador(p, e)}
                      className="p-2 text-[#4A5A70] hover:text-rose-400 hover:bg-rose-950/40 rounded-xl transition ml-1"
                      title="Eliminar colaborador"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {/* ---------------- PESTAÑA: CLIENTES ---------------- */}
        {subtab === 'clientes' && (
          <div className="space-y-3.5">
            {/* Buscador de clientes */}
            <div className="relative">
              <Search className="w-4 h-4 text-[#8A9BB0] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Buscar cliente por nombre, teléfono o distrito..."
                value={busquedaCliente}
                onChange={(e) => setBusquedaCliente(e.target.value)}
                className="w-full pl-9 pr-8 py-2.5 text-xs font-semibold bg-[#181D22] border border-[#252D38] focus:border-emerald-500 rounded-xl text-[#F0F4F8] placeholder-[#5A6D82] focus:outline-none transition"
              />
              {busquedaCliente && (
                <button
                  type="button"
                  onClick={() => setBusquedaCliente('')}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-[#8A9BB0] hover:text-white"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Orden: por nombre o por los que más agendaron */}
            <div className="flex items-center gap-1.5 text-[11px] font-bold">
              <span className="text-[#8A9BB0]">Ordenar:</span>
              {([['nombre', 'A – Z'], ['servicios', '⭐ Más servicios']] as const).map(([k, t]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setOrdenClientes(k)}
                  className={`px-2.5 py-1 rounded-lg border cursor-pointer ${ordenClientes === k ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300' : 'bg-[#181D22] border-[#252D38] text-[#8A9BB0]'}`}
                >
                  {t}
                </button>
              ))}
            </div>

            {cargandoClientes ? (
              <div className="py-20 text-center text-xs text-[#8A9BB0]">Cargando directorio de clientes...</div>
            ) : clientesFiltrados.length === 0 ? (
              <div className="text-center py-16 bg-[#181D22] rounded-3xl border border-[#252D38] p-6 space-y-3">
                <User className="w-12 h-12 text-[#4A5A70] mx-auto" />
                <p className="text-sm font-bold text-[#F0F4F8]">
                  {busquedaCliente ? 'No se encontraron clientes' : 'No hay clientes registrados'}
                </p>
                <p className="text-xs text-[#8A9BB0]">
                  {busquedaCliente 
                    ? 'Intenta con otro término o número de teléfono.' 
                    : 'Los clientes se guardan automáticamente al agendar o puedes agregar uno nuevo con "+ Nuevo Cliente".'}
                </p>
              </div>
            ) : (
              clientesFiltrados.map(c => {
                const cleanTel = (c.telefono || '').replace(/\D/g, '');
                return (
                  <div
                    key={c.id || c.telefono}
                    onClick={() => abrirEditarCliente(c)}
                    className="bg-[#181D22] hover:bg-[#1E2530] rounded-2xl p-3.5 border border-[#252D38] hover:border-[#3D4E63] shadow-sm flex items-center justify-between gap-3 cursor-pointer transition active:scale-[0.99] group"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-11 h-11 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 flex items-center justify-center font-black text-sm shrink-0">
                        {c.nombre ? c.nombre.trim().charAt(0).toUpperCase() : 'C'}
                      </div>

                      <div className="min-w-0 space-y-0.5">
                        <h4 className="font-extrabold text-[#F0F4F8] text-sm truncate">
                          {c.nombre || 'Cliente sin nombre'}
                        </h4>

                        <div className="flex items-center gap-1.5 text-xs text-[#8A9BB0] flex-wrap">
                          {/* Veces que agendó (sin contar cancelados) */}
                          <span
                            className={`shrink-0 px-1.5 py-0.5 rounded-md text-[10px] font-black border ${vecesDe(c) >= 3 ? 'bg-amber-500/15 border-amber-500/40 text-amber-300' : vecesDe(c) > 0 ? 'bg-[#00CED1]/10 border-[#00CED1]/30 text-[#00CED1]' : 'bg-[#13171C] border-[#252D38] text-[#4A5A70]'}`}
                            title="Veces que agendó un servicio"
                          >
                            {vecesDe(c) >= 3 ? '⭐ ' : ''}{vecesDe(c)} {vecesDe(c) === 1 ? 'servicio' : 'servicios'}
                          </span>
                          {c.distrito && (
                            <span className="font-bold text-emerald-400 flex items-center gap-1">
                              <MapPin className="w-3 h-3 shrink-0" />
                              {c.distrito}
                            </span>
                          )}
                          {c.distrito && c.direccion && <span>•</span>}
                          {c.direccion && (
                            <span className="truncate max-w-[170px] text-[#8A9BB0]">{c.direccion}</span>
                          )}
                        </div>

                        {c.telefono && (
                          <p className="text-[11px] text-[#8A9BB0] font-mono">
                            📞 {c.telefono}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                      {cleanTel && (
                        <a
                          href={`https://wa.me/51${cleanTel}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="p-2 text-emerald-400 hover:bg-emerald-500/20 rounded-xl transition"
                          title="Enviar WhatsApp"
                        >
                          <MessageCircle className="w-4 h-4" />
                        </a>
                      )}
                      {cleanTel && (
                        <a
                          href={`tel:${cleanTel}`}
                          className="p-2 text-sky-400 hover:bg-sky-500/20 rounded-xl transition"
                          title="Llamar por teléfono"
                        >
                          <Phone className="w-4 h-4" />
                        </a>
                      )}
                      <button
                        type="button"
                        onClick={() => abrirEditarCliente(c)}
                        className="p-2 text-[#8A9BB0] hover:text-[#F0F4F8] hover:bg-[#252D38] rounded-xl transition"
                        title="Editar cliente"
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => handleEliminarCliente(c, e)}
                        className="p-2 text-[#4A5A70] hover:text-rose-400 hover:bg-rose-950/40 rounded-xl transition"
                        title="Eliminar cliente"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}

        {/* ---------------- PESTAÑA: VANS DE LA FLOTA ---------------- */}
        {subtab === 'vans' && (
          <div className="space-y-3.5">
            <div className="p-3 bg-[#181D22] border border-[#2E3847] rounded-2xl flex items-center justify-between gap-3">
              <div className="text-xs space-y-0.5">
                <span className="font-bold text-[#F0F4F8] block">Vans Registradas para la Agenda</span>
                <span className="text-[11px] text-[#8A9BB0]">
                  Los taxis son automáticos (TAXI 1 al 5). Aquí puedes agregar Vans con el nombre de su chofer (ej. <strong>VAN Manuel</strong>).
                </span>
              </div>
            </div>

            {vans.length === 0 ? (
              <div className="text-center py-16 bg-[#181D22] rounded-3xl border border-[#252D38] p-6 space-y-3">
                <Truck className="w-12 h-12 text-[#4A5A70] mx-auto" />
                <p className="text-sm font-bold text-[#F0F4F8]">No hay Vans agregadas</p>
                <p className="text-xs text-[#8A9BB0]">Toca el botón "+ Nueva Van" para registrar una.</p>
              </div>
            ) : (
              vans.map(v => (
                <div
                  key={v.id}
                  className="bg-[#181D22] rounded-2xl p-3.5 border border-[#252D38] flex items-center justify-between gap-3 shadow-sm"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-11 h-11 rounded-2xl bg-amber-500/15 border border-amber-500/30 text-amber-400 flex items-center justify-center font-bold text-lg shrink-0">
                      🚐
                    </div>
                    <div>
                      <h4 className="font-extrabold text-[#F0F4F8] text-sm">{v.nombre}</h4>
                      <span className="text-[10px] text-emerald-400 font-bold flex items-center gap-1">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 inline-block" />
                        Disponible en agenda
                      </span>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleEliminarVan(v)}
                    className="p-2 text-[#4A5A70] hover:text-rose-400 hover:bg-rose-950/40 rounded-xl transition"
                    title="Eliminar Van de la flota"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))
            )}
          </div>
        )}
      </div>

      {/* Modal para Crear / Editar Colaborador */}
      {mostrarModal && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/80 backdrop-blur-xs p-0 sm:p-4 animate-in fade-in">
          <div className="w-full max-w-md bg-[#181D22] rounded-t-3xl sm:rounded-2xl border border-[#252D38] p-5 shadow-2xl space-y-4 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-[#252D38] pb-3">
              <h3 className="font-extrabold text-[#F0F4F8] text-sm">
                {editando ? 'Editar Colaborador' : 'Nuevo Colaborador'}
              </h3>
              <button
                onClick={() => setMostrarModal(false)}
                className="w-8 h-8 rounded-full bg-[#111418] flex items-center justify-center text-[#8A9BB0]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleGuardarColaborador} className="space-y-3.5">
              <div className="flex items-center gap-2">
                <label className="text-[10px] font-bold text-[#8A9BB0] shrink-0">N° de operario</label>
                <input
                  type="number"
                  inputMode="numeric"
                  min="1"
                  placeholder="Ej. 1"
                  value={numero}
                  onChange={(e) => setNumero(e.target.value.replace(/\D/g, '').slice(0, 3))}
                  className="w-20 px-3 py-2 text-sm font-black bg-[#111418] border border-[#2E3847] rounded-xl text-[#00CED1] focus:outline-none"
                />
                <span className="text-[10px] text-[#5A6D82]">Ordena la lista y el tablero (1, 2, 3…)</span>
              </div>
              {(() => {
                const otro = personas.find(p => p.id !== editando?.id && p.numero && p.numero === Number(numero));
                return otro ? <p className="text-[10px] font-bold text-amber-400 -mt-2">El N° {numero} ya lo tiene {otro.nombres}.</p> : null;
              })()}
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[10px] font-bold text-[#8A9BB0] mb-1 block">Nombres *</label>
                  <input
                    type="text"
                    required
                    placeholder="Ej. Juan"
                    value={nombres}
                    onChange={(e) => setNombres(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-bold bg-[#111418] border border-[#2E3847] rounded-xl text-[#F0F4F8] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="text-[10px] font-bold text-[#8A9BB0] mb-1 block">Apellidos</label>
                  <input
                    type="text"
                    placeholder="Ej. Pérez Quispe"
                    value={apellidos}
                    onChange={(e) => setApellidos(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-bold bg-[#111418] border border-[#2E3847] rounded-xl text-[#F0F4F8] focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[10px] font-bold text-[#8A9BB0] mb-1 block">DNI (8 dígitos)</label>
                  <input
                    type="text"
                    maxLength={8}
                    placeholder="71234567"
                    value={dni}
                    onChange={(e) => setDni(e.target.value.replace(/\D/g, '').slice(0, 8))}
                    className="w-full px-3 py-2 text-xs font-bold bg-[#111418] border border-[#2E3847] rounded-xl text-[#F0F4F8] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="text-[10px] font-bold text-[#8A9BB0] mb-1 block">Teléfono móvil</label>
                  <input
                    type="tel"
                    placeholder="987654321"
                    value={telefono}
                    onChange={(e) => setTelefono(e.target.value.replace(/\D/g, '').slice(0, 9))}
                    className="w-full px-3 py-2 text-xs font-bold bg-[#111418] border border-[#2E3847] rounded-xl text-[#F0F4F8] focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[10px] font-bold text-[#8A9BB0] mb-1 block">Rol / Cargo</label>
                  <select
                    value={rol}
                    onChange={(e) => setRol(e.target.value)}
                    className="w-full px-2.5 py-2 text-xs font-bold bg-[#111418] border border-[#2E3847] rounded-xl text-[#F0F4F8] focus:outline-none"
                  >
                    <option value="Operario">Operario</option>
                    <option value="Líder">Líder</option>
                    <option value="Técnico">Técnico</option>
                    <option value="Apoyo">Apoyo</option>
                    <option value="Conductor">Conductor</option>
                  </select>
                </div>

                <div>
                  <label className="text-[10px] font-bold text-[#8A9BB0] mb-1 block">Sucursal</label>
                  <select
                    value={sucursal}
                    onChange={(e) => setSucursal(e.target.value)}
                    className="w-full px-2.5 py-2 text-xs font-bold bg-[#111418] border border-[#2E3847] rounded-xl text-[#F0F4F8] focus:outline-none"
                  >
                    <option value="Santa Anita">Santa Anita</option>
                    <option value="Surco">Surco</option>
                    <option value="Miraflores">Miraflores</option>
                    <option value="San Isidro">San Isidro</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="text-[10px] font-bold text-[#8A9BB0] mb-1 block">Sueldo por Servicio (S/)</label>
                <input
                  type="number"
                  step="1"
                  value={sueldo}
                  onChange={(e) => setSueldo(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-black bg-[#111418] border border-[#2E3847] rounded-xl text-emerald-400 focus:outline-none"
                />
              </div>

              {/* En Capacitación */}
              <div className="bg-[#111418] p-3 rounded-xl border border-[#252D38]">
                <label className="flex items-center justify-between text-xs text-[#F0F4F8] font-bold cursor-pointer">
                  <span>¿Está en capacitación?</span>
                  <input
                    type="checkbox"
                    checked={enCapacitacion}
                    onChange={(e) => setEnCapacitacion(e.target.checked)}
                    className="w-4 h-4 rounded text-amber-500 bg-[#1E2530]"
                  />
                </label>
              </div>

              {/* Color distintivo */}
              <div className="space-y-1">
                <label className="text-[10px] font-bold text-[#8A9BB0] block">Color de identificación</label>
                <div className="flex flex-wrap gap-2">
                  {COLORES.map(c => {
                    // Quién ya usa este color (para no repetir)
                    const usadoPor = personas.find(p => p.id !== editando?.id && (p.color || '').toLowerCase() === c.toLowerCase());
                    return (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setColor(c)}
                        title={usadoPor ? `Ya lo usa ${usadoPor.nombres || usadoPor.nombre_completo}` : 'Libre'}
                        aria-label={`Color ${c}${usadoPor ? ' (en uso)' : ''}`}
                        className={`relative w-7 h-7 rounded-full transition ${color === c ? 'ring-2 ring-offset-2 ring-[#00CED1] scale-110' : usadoPor ? 'opacity-30' : 'opacity-80'}`}
                        style={{ backgroundColor: c }}
                      >
                        {usadoPor && color !== c && <span className="absolute inset-0 flex items-center justify-center text-[9px] font-black text-black/70">{(usadoPor.nombres || usadoPor.nombre_completo || '?').charAt(0)}</span>}
                      </button>
                    );
                  })}
                  <label className="relative w-7 h-7 rounded-full border-2 border-dashed border-[#4A5A70] flex items-center justify-center text-[#8A9BB0] text-sm font-black cursor-pointer" title="Otro color">
                    +
                    <input type="color" value={color} onChange={e => setColor(e.target.value)} className="absolute inset-0 opacity-0 cursor-pointer" aria-label="Elegir otro color" />
                  </label>
                </div>
                <p className="text-[10px] text-[#4A5A70]">Los colores apagados ya los usa otro operario (con su inicial). "+" para elegir cualquier otro.</p>
              </div>

              {/* Botón de eliminar si está editando */}
              {editando && (
                <div className="pt-2">
                  <button
                    type="button"
                    onClick={() => handleEliminarColaborador(editando)}
                    className="w-full py-2 bg-rose-950/40 hover:bg-rose-950/80 text-rose-400 border border-rose-800/60 font-bold text-xs rounded-xl flex items-center justify-center gap-1.5 transition"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Eliminar Colaborador</span>
                  </button>
                </div>
              )}

              <div className="pt-2 flex gap-2">
                <button
                  type="button"
                  onClick={() => setMostrarModal(false)}
                  className="flex-1 py-2.5 bg-[#111418] text-[#8A9BB0] font-bold text-xs rounded-xl border border-[#252D38]"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={guardando}
                  className="flex-1 py-2.5 bg-[#00CED1] hover:brightness-110 text-slate-950 font-black text-xs rounded-xl shadow-md shadow-[#00CED1]/25"
                >
                  {guardando ? 'Guardando...' : (editando ? 'Guardar Cambios' : 'Registrar Colaborador')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal para Crear / Editar Cliente */}
      {mostrarModalCliente && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/80 backdrop-blur-xs p-0 sm:p-4 animate-in fade-in">
          <div className="w-full max-w-md bg-[#181D22] rounded-t-3xl sm:rounded-2xl border border-[#252D38] p-5 shadow-2xl space-y-4 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-[#252D38] pb-3">
              <div className="flex items-center gap-2">
                <User className="w-5 h-5 text-emerald-400" />
                <h3 className="font-extrabold text-[#F0F4F8] text-sm">
                  {editandoCliente ? 'Editar Cliente' : 'Nuevo Cliente'}
                </h3>
              </div>
              <button
                onClick={() => setMostrarModalCliente(false)}
                className="w-8 h-8 rounded-full bg-[#111418] flex items-center justify-center text-[#8A9BB0]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleGuardarCliente} className="space-y-3.5">
              <div>
                <label className="text-[10px] font-bold text-[#8A9BB0] mb-1 block">Nombre completo *</label>
                <input
                  type="text"
                  required
                  placeholder="Ej. María Pérez"
                  value={nombreClienteInput}
                  onChange={(e) => setNombreClienteInput(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-bold bg-[#111418] border border-[#2E3847] rounded-xl text-[#F0F4F8] focus:border-emerald-500 focus:outline-none"
                  autoFocus
                />
              </div>

              <div>
                <label className="text-[10px] font-bold text-[#8A9BB0] mb-1 block">Teléfono móvil *</label>
                <input
                  type="tel"
                  required
                  placeholder="Ej. 999888777"
                  value={telefonoClienteInput}
                  onChange={(e) => setTelefonoClienteInput(e.target.value.replace(/\D/g, '').slice(0, 9))}
                  className="w-full px-3 py-2 text-xs font-bold bg-[#111418] border border-[#2E3847] rounded-xl text-[#F0F4F8] focus:border-emerald-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="text-[10px] font-bold text-[#8A9BB0] mb-1 block">Distrito</label>
                <select
                  value={distritoClienteInput}
                  onChange={(e) => setDistritoClienteInput(e.target.value)}
                  className="w-full px-2.5 py-2 text-xs font-bold bg-[#111418] border border-[#2E3847] rounded-xl text-[#F0F4F8] focus:border-emerald-500 focus:outline-none"
                >
                  {DISTRITOS_LIMA.map(d => (
                    <option key={d} value={d}>{d}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="text-[10px] font-bold text-[#8A9BB0] mb-1 block">Dirección completa</label>
                <input
                  type="text"
                  placeholder="Ej. Av. Benavides 1234, Dpto 501"
                  value={direccionClienteInput}
                  onChange={(e) => setDireccionClienteInput(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-bold bg-[#111418] border border-[#2E3847] rounded-xl text-[#F0F4F8] focus:border-emerald-500 focus:outline-none"
                />
              </div>

              {/* Botón de eliminar si está editando */}
              {editandoCliente && (
                <div className="pt-2">
                  <button
                    type="button"
                    onClick={() => handleEliminarCliente(editandoCliente)}
                    className="w-full py-2 bg-rose-950/40 hover:bg-rose-950/80 text-rose-400 border border-rose-800/60 font-bold text-xs rounded-xl flex items-center justify-center gap-1.5 transition"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Eliminar Cliente</span>
                  </button>
                </div>
              )}

              <div className="pt-2 flex gap-2">
                <button
                  type="button"
                  onClick={() => setMostrarModalCliente(false)}
                  className="flex-1 py-2.5 bg-[#111418] text-[#8A9BB0] font-bold text-xs rounded-xl border border-[#252D38]"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={guardandoCliente}
                  className="flex-1 py-2.5 bg-emerald-500 hover:brightness-110 text-slate-950 font-black text-xs rounded-xl shadow-md shadow-emerald-500/25 transition"
                >
                  {guardandoCliente ? 'Guardando...' : (editandoCliente ? 'Guardar Cambios' : 'Registrar Cliente')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal para Crear Nueva Van */}
      {mostrarModalVan && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-xs p-4 animate-in fade-in">
          <div className="w-full max-w-sm bg-[#181D22] rounded-2xl border border-[#252D38] p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-[#252D38] pb-3">
              <div className="flex items-center gap-2">
                <span className="text-xl">🚐</span>
                <h3 className="font-extrabold text-[#F0F4F8] text-sm">Registrar Nueva Van</h3>
              </div>
              <button
                onClick={() => setMostrarModalVan(false)}
                className="w-8 h-8 rounded-full bg-[#111418] flex items-center justify-center text-[#8A9BB0]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleGuardarVan} className="space-y-3.5">
              <div>
                <label className="text-[10px] font-bold text-[#8A9BB0] mb-1 block">
                  Nombre de la Van o Chofer *
                </label>
                <input
                  type="text"
                  required
                  placeholder="Ej. Manuel (se guardará como VAN Manuel)"
                  value={nombreVanInput}
                  onChange={(e) => setNombreVanInput(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-bold bg-[#111418] border border-[#2E3847] rounded-xl text-[#F0F4F8] focus:border-amber-400 focus:outline-none"
                  autoFocus
                />
                <p className="text-[10px] text-[#8A9BB0] mt-1">
                  Esta Van aparecerá en el menú de movilidad de la agenda.
                </p>
              </div>

              <div className="pt-2 flex gap-2">
                <button
                  type="button"
                  onClick={() => setMostrarModalVan(false)}
                  className="flex-1 py-2 bg-[#111418] text-[#8A9BB0] font-bold text-xs rounded-xl border border-[#252D38]"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2 bg-amber-500 hover:brightness-110 text-slate-950 font-black text-xs rounded-xl shadow-md shadow-amber-500/25"
                >
                  Guardar Van
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
