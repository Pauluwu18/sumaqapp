import React, { useState } from 'react';
import { 
  X, Calendar, Clock, MapPin, DollarSign, 
  Save, AlertTriangle, Truck, Sparkles, Trash2 
} from 'lucide-react';
import { ServicioAgenda, TurnoHorario, Vehiculo } from '../../types';
import { updateServicio, getVansPersonalizadas, VANS_DEFAULT, getCatalogoPersonalizado, getPagoPorPunto, DISTRITOS_LIMA } from '../../integrations/supabase-main/services';
import { puntosDeServicio } from '../../utils/puntos';
import { eliminarServicio } from '../../utils/estadoAgenda';
import { extraerLinkMaps } from '../../utils/agendaRapida';
import { HORAS_POR_TURNO, HORA_TURNO, TURNOS, normalizarTurno, problemaHoraTurno } from '../../utils/businessRules';

interface EditServiceModalProps {
  servicio: ServicioAgenda;
  onClose: () => void;
  onSuccess: () => void;
}

export const EditServiceModal: React.FC<EditServiceModalProps> = ({
  servicio,
  onClose,
  onSuccess
}) => {
  const [fecha, setFecha] = useState<string>(servicio.fecha);
  const [horario, setHorario] = useState<TurnoHorario>(normalizarTurno(servicio.horario, servicio.hora_estimada));
  const [horaEstimada, setHoraEstimada] = useState<string>(servicio.hora_estimada || '');
  const [direccion, setDireccion] = useState<string>(servicio.direccion);
  const [distrito, setDistrito] = useState<string>(servicio.distrito || '');
  // Si el distrito guardado no está en la lista (escrito a mano antes), se mantiene como opción
  const opcionesDistrito = distrito && !DISTRITOS_LIMA.includes(distrito) ? [distrito, ...DISTRITOS_LIMA] : DISTRITOS_LIMA;
  const [linkMaps, setLinkMaps] = useState<string>(servicio.link_maps || '');
  // Referencia escrita guardada (cuando no hay link, la columna "referencia" la guarda)
  const refTextoActual = servicio.link_maps ? '' : (servicio.referencia || '').trim();
  const [precioFinal, setPrecioFinal] = useState<string>(String(servicio.precio_final));
  // Puntos para el sueldo del operario: los fijados a mano o, si no hay, los del catálogo
  const puntosCalculados = puntosDeServicio({ ...servicio, puntos_manual: undefined }, getCatalogoPersonalizado());
  const [puntos, setPuntos] = useState<string>(String(servicio.puntos_manual ?? puntosCalculados));
  const [puntosEditados, setPuntosEditados] = useState<'igual' | 'manual' | 'auto'>('igual');
  const [comentarios, setComentarios] = useState<string>(servicio.comentarios || '');
  const [telefono, setTelefono] = useState<string>(servicio.telefono || '');
  const [telefonoSecundario, setTelefonoSecundario] = useState<string>(servicio.telefono_secundario || '');
  const [servicioDetalle, setServicioDetalle] = useState<string>(servicio.servicio_detalle || '');
  const [esTaxi, setEsTaxi] = useState<boolean>(servicio.es_taxi);
  const [movilidad, setMovilidad] = useState<string>(
    servicio.van_nombre || (servicio.es_taxi ? 'TAXI 1' : 'Sin movilidad')
  );
  const [vans, setVans] = useState<Vehiculo[]>(() => getVansPersonalizadas());
  const [vehiculoId, setVehiculoId] = useState<string>(servicio.vehiculo_id || '');
  
  // Regla original de SUMAQ para rectificación
  const [esRectificacion, setEsRectificacion] = useState<boolean>(Boolean(servicio.es_rectificacion));
  const [guardando, setGuardando] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [confirmarEliminar, setConfirmarEliminar] = useState<boolean>(false);

  // Cliente que canceló: se borra el servicio de la agenda (y su ingreso en Caja si ya estaba terminado)
  const handleEliminar = async () => {
    setGuardando(true);
    setErrorMsg('');
    try {
      await eliminarServicio(servicio);
      onSuccess();
      onClose();
    } catch (err: any) {
      setErrorMsg(err.message || 'No se pudo eliminar el servicio');
      setGuardando(false);
    }
  };

  const handleToggleRectificacion = (checked: boolean) => {
    setEsRectificacion(checked);
    if (checked) {
      setPrecioFinal('0.00');
    } else {
      setPrecioFinal(String(servicio.precio_final || '75.00'));
    }
  };

  const handleGuardar = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    if (!direccion.trim()) {
      setErrorMsg('La dirección es obligatoria');
      return;
    }
    if (!distrito.trim()) {
      setErrorMsg('Elige el distrito');
      return;
    }
    const malHora = problemaHoraTurno(horario, horaEstimada);
    if (malHora) {
      setErrorMsg(malHora);
      return;
    }

    setGuardando(true);
    try {
      const van = VANS_DEFAULT.find(v => v.id === vehiculoId);

      await updateServicio(servicio.id, {
        telefono: telefono.trim(),
        telefono_secundario: telefonoSecundario.trim(),
        servicio_detalle: servicioDetalle.trim(),
        fecha,
        horario,
        hora_estimada: horaEstimada,
        direccion: direccion.trim(),
        distrito: distrito.trim(),
        link_maps: linkMaps.trim(),
        // Sin link, la columna "referencia" guarda la referencia escrita: se conserva tal cual
        // (antes se enviaba vacía y la referencia se borraba al editar).
        ...(!linkMaps.trim() ? { referencia: refTextoActual } : {}),
        precio_final: esRectificacion ? 0 : (Number(precioFinal) || 0),
        es_rectificacion: esRectificacion,
        es_taxi: movilidad.toUpperCase().includes('TAXI'),
        vehiculo_id: undefined,
        van_nombre: movilidad === 'Sin movilidad' ? '' : movilidad,
        // Si recién se pone un link, la referencia escrita pasa a los comentarios para no perderla
        comentarios: linkMaps.trim() && refTextoActual && !comentarios.includes(refTextoActual)
          ? [`Ref: ${refTextoActual}`, comentarios.trim()].filter(Boolean).join(' · ')
          : comentarios.trim(),
        // Solo se tocan los puntos si se cambiaron aquí ('auto' = volver a calcularlos)
        ...(puntosEditados === 'manual' ? { puntos_manual: Math.max(0, Number(puntos) || 0) } : {}),
        ...(puntosEditados === 'auto' ? { puntos_manual: undefined } : {})
      });

      onSuccess();
      onClose();
    } catch (err: any) {
      setErrorMsg(err.message || 'Error al actualizar el servicio');
    } finally {
      setGuardando(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/80 backdrop-blur-xs p-0 sm:p-4 animate-in fade-in">
      <div className="w-full max-w-md bg-[#181D22] rounded-t-3xl sm:rounded-2xl border border-[#252D38] shadow-2xl flex flex-col max-h-[92vh] overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-[#252D38] flex items-center justify-between bg-[#111418]">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-[#00CED1]/15 text-[#00CED1] flex items-center justify-center font-bold">
              <Sparkles className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-extrabold text-[#F0F4F8] text-sm">Editar / Reprogramar</h3>
              <p className="text-[11px] text-[#8A9BB0] truncate max-w-[220px]">
                {servicio.cliente_nombre} • {distrito || servicio.distrito}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-[#1E2530] hover:bg-[#252D38] flex items-center justify-center text-[#8A9BB0] transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Formulario */}
        <form onSubmit={handleGuardar} className="p-5 overflow-y-auto space-y-4">
          {errorMsg && (
            <div className="p-2.5 bg-rose-950/80 border border-rose-800 text-rose-300 text-xs rounded-xl">
              {errorMsg}
            </div>
          )}

          {/* Opción de Rectificación (Original de SUMAQ) */}
          <div className="bg-[#111418] p-3 rounded-xl border border-[#252D38] space-y-2">
            <label className="flex items-center justify-between text-xs font-bold text-[#F0F4F8] cursor-pointer">
              <span>¿Es una Rectificación (Garantía)?</span>
              <input
                type="checkbox"
                checked={esRectificacion}
                onChange={(e) => handleToggleRectificacion(e.target.checked)}
                className="w-4 h-4 rounded text-[#00CED1] bg-[#1E2530] border-[#2E3847]"
              />
            </label>
            {esRectificacion && (
              <p className="text-[11px] text-cyan-400 bg-cyan-950/40 p-2 rounded-lg border border-cyan-800/60 leading-relaxed">
                ℹ️ Al marcar rectificación, el precio se fijará en <strong>S/ 0.00</strong> y se conservará el mismo personal técnico asignado.
              </p>
            )}
          </div>

          {/* Detalle del Servicio */}
          <div className="space-y-1">
            <label className="text-[10px] font-bold text-[#8A9BB0] flex items-center gap-1">
              <Sparkles className="w-3 h-3 text-[#00CED1]" />
              <span>Servicio / Ítems:</span>
            </label>
            <input
              type="text"
              required
              value={servicioDetalle}
              onChange={(e) => setServicioDetalle(e.target.value)}
              placeholder="Ej. 6 sillas + 6 sillas + butaca"
              className="w-full px-3 py-2 text-xs font-bold bg-[#111418] border border-[#2E3847] rounded-xl text-[#F0F4F8] focus:border-[#00CED1] focus:outline-none"
            />
          </div>

          {/* Teléfonos de Contacto (Principal + Secundario Opcional) */}
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <label className="text-[10px] font-bold text-[#8A9BB0]">Teléfono Principal:</label>
              <input
                type="tel"
                required
                value={telefono}
                onChange={(e) => setTelefono(e.target.value)}
                className="w-full px-3 py-2 text-xs font-bold bg-[#111418] border border-[#2E3847] rounded-xl text-[#F0F4F8] focus:outline-none"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[10px] font-bold text-[#8A9BB0]">Teléfono 2 (opcional):</label>
              <input
                type="tel"
                placeholder="Opcional"
                value={telefonoSecundario}
                onChange={(e) => setTelefonoSecundario(e.target.value)}
                className="w-full px-3 py-2 text-xs font-bold bg-[#111418] border border-[#2E3847] rounded-xl text-[#F0F4F8] focus:outline-none"
              />
            </div>
          </div>

          {/* Fecha */}
          <div className="space-y-1">
            <label className="text-[10px] font-bold text-[#8A9BB0] flex items-center gap-1">
              <Calendar className="w-3 h-3 text-[#00CED1]" />
              <span>Fecha del Servicio:</span>
            </label>
            <input
              type="date"
              required
              value={fecha}
              onChange={(e) => setFecha(e.target.value)}
              className="w-full px-3 py-2 text-xs font-bold bg-[#111418] border border-[#2E3847] rounded-xl text-[#F0F4F8] focus:outline-none"
            />
          </div>

          {/* Horario y Hora Estimada */}
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <label className="text-[10px] font-bold text-[#8A9BB0]">Turno:</label>
              <select
                value={horario}
                onChange={(e) => {
                  const t = e.target.value as TurnoHorario;
                  setHorario(t);
                  setHoraEstimada(HORA_TURNO[t]);
                }}
                className="w-full px-2.5 py-2 text-xs font-bold bg-[#111418] border border-[#2E3847] rounded-xl text-[#F0F4F8]"
              >
                {TURNOS.map(t => (<option key={t} value={t}>{t}</option>))}
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-[10px] font-bold text-[#8A9BB0]">Hora Estimada:</label>
              <select
                value={HORAS_POR_TURNO[horario].includes(horaEstimada) ? horaEstimada : ''}
                onChange={(e) => {
                  if (e.target.value) setHoraEstimada(e.target.value);
                }}
                className="w-full px-2 py-2 text-xs font-bold bg-[#111418] border border-[#2E3847] rounded-xl text-[#00CED1]"
              >
                {HORAS_POR_TURNO[horario].map(h => (
                  <option key={h} value={h}>{h}</option>
                ))}
              </select>
            </div>
          </div>

          {/* Input manual de hora de llegada */}
          <div className="space-y-1">
            <label className="text-[10px] font-bold text-[#8A9BB0] flex items-center gap-1">
              <Clock className="w-3 h-3 text-[#00CED1]" />
              <span>Hora / Rango de Llegada (editable):</span>
            </label>
            <input
              type="text"
              placeholder="Ej. 1:30pm - 2:30pm Aprox"
              value={horaEstimada}
              onChange={(e) => setHoraEstimada(e.target.value)}
              className="w-full px-3 py-2 text-xs bg-[#111418] border border-[#2E3847] rounded-xl text-[#F0F4F8] focus:outline-none"
            />
          </div>

          {/* Distrito */}
          <div className="space-y-1">
            <label className="text-[10px] font-bold text-[#8A9BB0] flex items-center gap-1">
              <MapPin className="w-3 h-3 text-[#00CED1]" />
              <span>Distrito:</span>
            </label>
            <select
              value={distrito}
              onChange={(e) => setDistrito(e.target.value)}
              aria-label="Distrito"
              className="w-full px-3 py-2 text-xs font-bold bg-[#111418] border border-[#2E3847] rounded-xl text-[#F0F4F8] focus:border-[#00CED1] focus:outline-none cursor-pointer"
            >
              {!distrito && <option value="">-- Elige el distrito --</option>}
              {opcionesDistrito.map(d => (<option key={d} value={d}>{d}</option>))}
            </select>
          </div>

          {/* Dirección */}
          <div className="space-y-1">
            <label className="text-[10px] font-bold text-[#8A9BB0] flex items-center gap-1">
              <MapPin className="w-3 h-3 text-[#00CED1]" />
              <span>Dirección:</span>
            </label>
            <input
              type="text"
              required
              value={direccion}
              onChange={(e) => setDireccion(e.target.value)}
              className="w-full px-3 py-2 text-xs bg-[#111418] border border-[#2E3847] rounded-xl text-[#F0F4F8] focus:outline-none"
            />
          </div>

          {/* Link de Google Maps / GPS */}
          <div className="space-y-1">
            <label className="text-[10px] font-bold text-[#8A9BB0]">Link Google Maps (opcional):</label>
            <input
              type="url"
              placeholder="https://maps.app.goo.gl/... o https://maps.google.com/..."
              value={linkMaps}
              onChange={(e) => setLinkMaps(extraerLinkMaps(e.target.value))}
              className="w-full px-3 py-2 text-xs bg-[#111418] border border-[#252D38] rounded-xl text-[#F0F4F8] focus:outline-none"
            />
          </div>

          {/* Precio Final (Editable salvo rectificación) */}
          <div className="space-y-1">
            <label className="text-[10px] font-bold text-[#8A9BB0] flex items-center gap-1">
              <DollarSign className="w-3 h-3 text-[#00CED1]" />
              <span>Precio Final (S/):</span>
            </label>
            <input
              type="number"
              step="1"
              disabled={esRectificacion}
              value={precioFinal}
              onChange={(e) => setPrecioFinal(e.target.value)}
              className="w-full px-3 py-2 text-xs font-black bg-[#111418] border border-[#2E3847] rounded-xl text-[#00CED1] disabled:opacity-50 focus:outline-none"
            />
          </div>

          {/* Puntos para el operario (sueldo = puntos × pago por punto) */}
          <div className="space-y-1">
            <label className="text-[10px] font-bold text-[#8A9BB0] flex items-center gap-1">
              <Sparkles className="w-3 h-3 text-amber-400" />
              <span>Puntos para el operario:</span>
              <span className="ml-auto text-amber-400">= S/ {((Number(puntos) || 0) * getPagoPorPunto()).toFixed(2)} de sueldo</span>
            </label>
            <input
              type="number"
              inputMode="decimal"
              min="0"
              step="0.5"
              value={puntos}
              onChange={(e) => { setPuntos(e.target.value); setPuntosEditados('manual'); }}
              className="w-full px-3 py-2 text-xs font-black bg-[#111418] border border-[#2E3847] rounded-xl text-amber-400 focus:outline-none"
            />
            {(puntosEditados === 'manual' || (puntosEditados === 'igual' && typeof servicio.puntos_manual === 'number')) && (
              <button
                type="button"
                onClick={() => { setPuntos(String(puntosCalculados)); setPuntosEditados('auto'); }}
                className="text-[10px] font-bold text-[#8A9BB0] underline cursor-pointer"
              >
                Puntos puestos a mano · volver al calculado ({puntosCalculados})
              </button>
            )}
          </div>

                    {/* Movilidad Asignada (Taxi o Van) */}
          <div className="space-y-1.5">
            <label className="text-[10px] font-bold text-[#8A9BB0] flex items-center gap-1">
              <Truck className="w-3 h-3 text-[#00CED1]" />
              <span>Movilidad Asignada (Taxi o Van):</span>
            </label>
            <select
              value={movilidad}
              onChange={(e) => setMovilidad(e.target.value)}
              className="w-full px-3 py-2 text-xs font-black bg-[#111418] border border-[#2E3847] rounded-xl text-[#F0F4F8] focus:border-[#00CED1] focus:outline-none cursor-pointer"
            >
              <option value="">-- Sin movilidad asignada --</option>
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

          {/* Observaciones */}
          <div className="space-y-1">
            <label className="text-[10px] font-bold text-[#8A9BB0]">Observaciones:</label>
            <input
              type="text"
              value={comentarios}
              onChange={(e) => setComentarios(e.target.value)}
              className="w-full px-3 py-2 text-xs bg-[#111418] border border-[#2E3847] rounded-xl text-[#F0F4F8] focus:outline-none"
            />
          </div>

          {/* Botones de acción */}
          <div className="pt-2 flex gap-2">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 py-3 bg-[#111418] hover:bg-[#1E2530] text-[#8A9BB0] font-bold text-xs rounded-xl border border-[#2E3847]"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={guardando}
              className="flex-1 py-3 bg-[#00CED1] hover:brightness-110 active:scale-95 text-slate-950 font-black text-xs rounded-xl shadow-lg shadow-[#00CED1]/25 flex items-center justify-center gap-1.5"
            >
              <Save className="w-4 h-4" />
              <span>{guardando ? 'Guardando...' : 'Guardar Cambios'}</span>
            </button>
          </div>

          {/* Eliminar: cuando el cliente cancela */}
          {!confirmarEliminar ? (
            <button
              type="button"
              onClick={() => setConfirmarEliminar(true)}
              className="w-full py-2.5 bg-rose-950/40 hover:bg-rose-950/70 text-rose-300 font-bold text-xs rounded-xl border border-rose-900/70 flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Trash2 className="w-4 h-4" />
              <span>Eliminar servicio (cliente canceló)</span>
            </button>
          ) : (
            <div className="p-3 rounded-xl bg-rose-950/60 border border-rose-800 space-y-2">
              <p className="text-xs font-bold text-rose-200">
                ¿Eliminar el servicio de {servicio.cliente_nombre}? Se quita de la agenda y del tablero{servicio.estado === 'COMPLETADO' ? ', y su ingreso de Caja' : ''}. No se puede deshacer.
              </p>
              <div className="flex gap-2">
                <button type="button" onClick={() => setConfirmarEliminar(false)} className="flex-1 py-2 bg-[#111418] text-[#8A9BB0] font-bold text-xs rounded-lg border border-[#2E3847] cursor-pointer">No, volver</button>
                <button type="button" disabled={guardando} onClick={handleEliminar} className="flex-1 py-2 bg-rose-600 hover:bg-rose-500 text-white font-black text-xs rounded-lg flex items-center justify-center gap-1 cursor-pointer disabled:opacity-60">
                  <Trash2 className="w-3.5 h-3.5" /> {guardando ? 'Eliminando…' : 'Sí, eliminar'}
                </button>
              </div>
            </div>
          )}
        </form>
      </div>
    </div>
  );
};

