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

const META_RE = /\s*\[#([A-Z]+)(?::(\d+))?(?::[\d.]+)*\]\s*$/;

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
// VENTAS DE ESPUMADORAS: entrada de Caja con "[#ESPUMA:cantidad:precio:comision]".
// No va al Excel de servicios. El precio por unidad y la comisión (lo que gana el dueño
// por cada espumadora) se pueden cambiar en cada venta. Las ventas antiguas solo tenían
// "[#ESPUMA:cantidad]": su precio sale del monto y su comisión es la de por defecto.
// ---------------------------------------------------------------------------
export const PRECIO_ESPUMA = 5;
export const COMISION_ESPUMA = 1;

const num = (n: number) => String(Math.round(n * 100) / 100);

export const armarConceptoEspuma = (cantidad: number, nota = '', precio = PRECIO_ESPUMA, comision = COMISION_ESPUMA): string =>
  `Venta de espumadora${cantidad > 1 ? `s x${cantidad}` : ''}${nota.trim() ? ` · ${nota.trim()}` : ''} [#ESPUMA:${cantidad}:${num(precio)}:${num(comision)}]`;

const ESPUMA_RE = /\[#ESPUMA:(\d+)(?::([\d.]+))?(?::([\d.]+))?\]\s*$/;

/** Cantidad de espumadoras de un movimiento (0 si no es una venta de espumadoras) */
export const cantidadEspuma = (concepto: string): number => {
  const m = (concepto || '').match(ESPUMA_RE);
  return m ? Number(m[1]) : 0;
};

/** Datos de una venta de espumadoras: cantidad, precio por unidad y comisión por unidad */
export const datosEspuma = (concepto: string, monto = 0): { cantidad: number; precio: number; comision: number } => {
  const m = (concepto || '').match(ESPUMA_RE);
  if (!m) return { cantidad: 0, precio: 0, comision: 0 };
  const cantidad = Number(m[1]);
  const precio = m[2] !== undefined ? Number(m[2]) : cantidad > 0 && monto > 0 ? monto / cantidad : PRECIO_ESPUMA;
  const comision = m[3] !== undefined ? Number(m[3]) : COMISION_ESPUMA;
  return { cantidad, precio, comision };
};
