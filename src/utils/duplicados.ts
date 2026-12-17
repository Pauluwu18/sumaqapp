import type { ServicioAgenda } from '../types';

// =========================================================================
// SERVICIOS DUPLICADOS
// Mismo día y mismo cliente: mismo celular, o mismo nombre en la misma dirección.
// (Pasa al pegar dos veces la misma plantilla o al agendar desde dos celulares.)
// =========================================================================

const sinTildes = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const tel9 = (t?: string) => (t || '').replace(/\D/g, '').slice(-9);
const texto = (t?: string) => sinTildes((t || '').toLowerCase()).replace(/[^a-z0-9]+/g, ' ').trim();

export const esMismoCliente = (
  a: { telefono?: string; cliente_nombre?: string; direccion?: string },
  b: { telefono?: string; cliente_nombre?: string; direccion?: string }
): boolean => {
  const ta = tel9(a.telefono);
  if (ta.length === 9 && ta === tel9(b.telefono)) return true;
  const na = texto(a.cliente_nombre);
  const da = texto(a.direccion);
  return Boolean(na && da && na === texto(b.cliente_nombre) && da === texto(b.direccion));
};

/** Servicios (no cancelados) que ya están agendados ese día para el mismo cliente. */
export const buscarDuplicados = (
  nuevo: { id?: string; fecha: string; telefono?: string; cliente_nombre?: string; direccion?: string },
  servicios: ServicioAgenda[]
): ServicioAgenda[] =>
  servicios.filter(s => s.id !== nuevo.id && s.fecha === nuevo.fecha && s.estado !== 'CANCELADO' && esMismoCliente(nuevo, s));
