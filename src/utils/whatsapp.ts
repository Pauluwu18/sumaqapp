import { cantidadYNombre } from './agendaRapida';
import { ServicioAgenda } from '../types';

/**
 * Formatea una fecha YYYY-MM-DD al formato exacto de SUMAQ:
 * Ej: "2026-11-01" -> "Domingo 1 noviembre"
 */
export const formatearFechaEspanol = (fechaStr: string): string => {
  if (!fechaStr) return '';
  const partes = fechaStr.split('-');
  if (partes.length !== 3) return fechaStr;
  const year = parseInt(partes[0], 10);
  const month = parseInt(partes[1], 10) - 1;
  const day = parseInt(partes[2], 10);
  const d = new Date(year, month, day);

  const dias = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
  const meses = [
    'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
    'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'
  ];

  const diaSemana = dias[d.getDay()] || '';
  const mesNombre = meses[d.getMonth()] || '';
  return `${diaSemana} ${day} ${mesNombre}`;
};

/**
 * Formatea un número de soles sin decimales innecesarios:
 * Ej: 140 -> "S/140", 140.5 -> "S/140.50"
 */
export const formatearPrecioLimpio = (monto: number): string => {
  const num = Number(monto) || 0;
  return num % 1 === 0 ? `S/${num.toFixed(0)}` : `S/${num.toFixed(2)}`;
};

/**
 * Genera la plantilla exacta oficial de SUMAQ para enviar al operario:
 * 
 * Fecha 📆: Domingo 1 noviembre
 * Hora de llegada⌚: 1:30pm - 2:30pm Aprox 
 * Nombre 📛: Alexandra Roulet Origgi
 * (Sin teléfono: el operario no ve el número del cliente; la gestión habla con el cliente)
 * Dirección 🧭: Clemente X 110 dpto.502 (Magdalena del Mar) 
 * Ref: Frente al parque (solo si hay referencia)
 * (Solo se incluye link si fue agendado explícitamente)
 * Servicio 🧽: 6 sillas + 6 sillas + butaca 
 * Precio 🏷️: S/140
 * Método de pago💰: Yape o Plin
 */
const armarMensajeAgenda = (svc: ServicioAgenda, destino: 'operario' | 'cliente'): string => {
  const esCliente = destino === 'cliente';
  const fechaStr = formatearFechaEspanol(svc.fecha);
  const horaStr = svc.hora_estimada || svc.horario || 'Por coordinar';

  // Dirección con distrito entre paréntesis
  let direccionCompleta = svc.direccion;
  if (svc.distrito && !svc.direccion.toLowerCase().includes(svc.distrito.toLowerCase())) {
    direccionCompleta = `${svc.direccion} (${svc.distrito})`;
  }

  // Servicio: el texto guardado al agendar (ya trae las cantidades, ej. "8 sillas + 3 puff").
  // Solo si no hay texto, o es de un servicio antiguo sin cantidades, se arma con los ítems.
  let servicioTexto = (svc.servicio_detalle || '').trim();
  const hayCantidades = (svc.items || []).some(it => (Number(it.valor_editable) || 1) > 1);
  if (svc.items && svc.items.length > 0 && (!servicioTexto || (hayCantidades && !/\d/.test(servicioTexto)))) {
    const itemsNombres = svc.items
      .map(it => {
        const cant = Number(it.valor_editable) || 1;
        if (it.tipo_medida && it.tipo_medida !== 'unidad' && it.tipo_medida !== 'cantidad') {
          return cant > 1 ? `${it.subcategoria_nombre} (${cant} ${it.tipo_medida})` : it.subcategoria_nombre;
        }
        return cantidadYNombre(cant, it.subcategoria_nombre);
      })
      .filter(Boolean);
    if (itemsNombres.length > 0) {
      servicioTexto = itemsNombres.join(' + ');
    }
  }

  // Solo el precio final: la plantilla nunca muestra el descuento (ej. "Precio 🏷️: S/180")
  const precioTexto = formatearPrecioLimpio(svc.precio_final);

  // Método de pago tal cual (Yape, Plin, Efectivo…). Solo los servicios antiguos guardados
  // como "Yape / Plin" se muestran como antes: al operario "Yape o Plin"; al cliente "Yape / Plin o efectivo"
  let metodoPago: string = svc.metodo_pago;
  if (metodoPago === 'Yape / Plin') {
    metodoPago = esCliente ? 'Yape / Plin o efectivo' : 'Yape o Plin';
  }

  const lineas = [
    `Fecha 📆: ${fechaStr}`,
    `Hora de llegada⌚: ${horaStr}`,
    `Nombre 📛: ${svc.cliente_nombre}`,
  ];

  // El cliente recibe su teléfono en la plantilla; el operario nunca lo ve
  if (esCliente) {
    const telefonoTexto = (svc.telefono_secundario && svc.telefono_secundario.trim())
      ? `${svc.telefono} / ${svc.telefono_secundario.trim()}`
      : svc.telefono;
    lineas.push(`Teléfono📱: ${telefonoTexto}`);
  }
  lineas.push(`Dirección 🧭: ${direccionCompleta}`);
  // La referencia va en su propia línea, debajo de la dirección y antes del link
  if (svc.referencia && svc.referencia.trim()) {
    lineas.push(`Ref: ${svc.referencia.trim()}`);
  }

  // REQUISITO: Que NO se genere un link de dirección si no hay uno agendado
  if (svc.link_maps && svc.link_maps.trim().startsWith('http')) {
    lineas.push(svc.link_maps.trim());
  }

  lineas.push(
    `Servicio 🧽: ${servicioTexto}`,
    `Precio 🏷️: ${precioTexto}`,
    esCliente ? `Método de pago 💰: ${metodoPago}` : `Método de pago💰: ${metodoPago}`
  );

  // Las observaciones internas solo van al operario
  if (!esCliente && svc.comentarios && svc.comentarios.trim()) {
    lineas.push(`Observaciones 📝: ${svc.comentarios.trim()}`);
  }

  return lineas.join('\n');
};

/**
 * Plantilla de confirmación para el cliente
 */
export const generarMensajeWhatsAppCliente = (svc: ServicioAgenda): string => armarMensajeAgenda(svc, 'cliente');

/** Plantilla para el operario: igual, pero sin el teléfono del cliente */
export const generarOrdenWhatsAppOperario = (svc: ServicioAgenda): string => armarMensajeAgenda(svc, 'operario');

export const abrirWhatsApp = (telefono: string, mensaje: string) => {
  const clean = telefono.replace(/\D/g, '');
  const fullNumber = clean.length === 9 ? `51${clean}` : clean;
  const url = `https://wa.me/${fullNumber}?text=${encodeURIComponent(mensaje)}`;
  window.open(url, '_blank');
};
