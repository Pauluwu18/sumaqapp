// Casillas del Excel semanal. Se guardan dentro del concepto como "[#CATEGORIA:N]" para no
// depender de columnas nuevas en Supabase (se quita al mostrar el concepto).
export type CategoriaExcel = 'TAXIS' | 'INSUMOS' | 'KITS' | 'FUNDAS' | 'ADELANTO' | 'DESCUENTO' | 'BONO';
export const CATEGORIAS_EXCEL: { id: CategoriaExcel; label: string; porServicio: boolean }[] = [
  { id: 'TAXIS', label: 'Taxis', porServicio: true },
  { id: 'INSUMOS', label: 'Insumos', porServicio: true },
  { id: 'KITS', label: 'Kits', porServicio: true },
  { id: 'FUNDAS', label: 'Fundas', porServicio: true },
  { id: 'ADELANTO', label: 'Adelanto', porServicio: false },
  { id: 'DESCUENTO', label: 'Descuento', porServicio: false },
  { id: 'BONO', label: 'Bono', porServicio: false }
];

const META_RE = /\s*\[#([A-Z]+)(?::(\d+))?\]\s*$/;

export const leerMetaConcepto = (concepto: string): { texto: string; categoria?: CategoriaExcel; nro?: number } => {
  const m = (concepto || '').match(META_RE);
  if (!m) return { texto: (concepto || '').trim() };
  const categoria = CATEGORIAS_EXCEL.find(c => c.id === m[1])?.id;
  return { texto: (concepto || '').replace(META_RE, '').trim(), categoria, nro: m[2] ? Number(m[2]) : undefined };
};

export const limpiarConcepto = (concepto: string): string => leerMetaConcepto(concepto).texto;

export const armarConcepto = (texto: string, categoria?: CategoriaExcel | '', nro?: number): string =>
  categoria ? `${texto.trim()} [#${categoria}${nro ? ':' + nro : ''}]` : texto.trim();

// ---------------------------------------------------------------------------
// VENTAS DE ESPUMADORAS: entrada de Caja con "[#ESPUMA:cantidad]". No va al Excel de servicios.
// ---------------------------------------------------------------------------
export const PRECIO_ESPUMA = 5;

export const armarConceptoEspuma = (cantidad: number, nota = ''): string =>
  `Venta de espumadora${cantidad > 1 ? `s x${cantidad}` : ''}${nota.trim() ? ` · ${nota.trim()}` : ''} [#ESPUMA:${cantidad}]`;

/** Cantidad de espumadoras de un movimiento (0 si no es una venta de espumadoras) */
export const cantidadEspuma = (concepto: string): number => {
  const m = (concepto || '').match(/\[#ESPUMA:(\d+)\]\s*$/);
  return m ? Number(m[1]) : 0;
};
