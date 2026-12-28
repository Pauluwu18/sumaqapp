export type TurnoHorario = '1er turno' | '2do turno' | '3er turno' | '4to turno' | '5to turno';

/** Turno disponible de un operario (para agendar desde el tablero) */
export interface TurnoLibre {
  fecha: string;
  horario: TurnoHorario;
  operarioId: string;
}
export type EstadoServicio = 'PENDIENTE' | 'EN_CAMINO' | 'COMPLETADO' | 'CANCELADO';
/** 'Yape / Plin' queda solo para servicios antiguos; ahora Yape y Plin van por separado */
export type MetodoPago = 'Yape' | 'Plin' | 'Efectivo' | 'Transferencia' | 'Tarjeta' | 'Link' | 'Yape Andrea' | 'Yape Shogui' | 'Yape / Plin';

export interface ItemServicio {
  id?: string;
  categoria_id?: string;
  categoria_nombre?: string;
  subcategoria_id?: string;
  subcategoria_nombre: string;
  tipo_medida?: 'cantidad' | 'm2' | 'asientos' | 'plazas' | 'piezas' | 'unidad';
  valor_editable?: number;
  precio_unitario?: number;
  precio: number;
  /** Solo mientras se agenda: cómo venía escrito en la plantilla y qué se reconoció (para aprender etiquetas) */
  texto_plantilla?: string;
  sub_reconocido?: string;
  /** Puntos de sueldo por unidad (se guarda al agendar para que el reporte no cambie si luego editan el catálogo) */
  puntos?: number;
}

export interface ServicioAgenda {
  id: string;
  cliente_id?: string;
  cliente_nombre: string;
  telefono: string;
  telefono_secundario?: string;
  empresa_id?: string;
  empresa_nombre?: string;
  empresa_color?: string;
  canal_origen_id?: string;
  canal_origen_nombre?: string;
  distrito: string;
  direccion: string;
  referencia?: string;
  link_maps?: string;
  /** Coordenadas exactas sacadas del link de Maps (si se pudieron leer) */
  lat?: number;
  lng?: number;
  /** Puntos de sueldo fijados a mano para este servicio (si no hay, se calculan de los ítems/catálogo) */
  puntos_manual?: number;
  fecha: string; // 'YYYY-MM-DD'
  horario: TurnoHorario;
  hora_estimada?: string; // ej. '09:30 AM'
  servicio_detalle: string;
  items?: ItemServicio[];
  precio_final: number;
  descuento?: number;
  monto_extra?: number;
  metodo_pago: MetodoPago;
  comentarios?: string;
  estado: EstadoServicio;
  es_taxi: boolean;
  es_rectificacion?: boolean;
  sucursal_id?: string;
  sucursal_nombre?: string;
  vehiculo_id?: string;
  van_nombre?: string;
  operario_id?: string; // Identificador estable hacia 2do Supabase
  operario_ids?: string[]; // IDs de colaboradores asignados
  operarios?: Operario[]; // Datos poblados de los colaboradores
  orden?: number;
  created_at?: string;
  updated_at?: string;
}

export interface Cliente {
  id: string;
  nombre: string;
  telefono: string;
  telefono_secundario?: string;
  distrito?: string;
  direccion?: string;
  empresa_id?: string;
  created_at?: string;
}

export interface Empresa {
  id: string;
  nombre: string;
  color: string;
  activo?: boolean;
}

export interface CanalOrigen {
  id: string;
  nombre: string;
  icono?: string;
  activo?: boolean;
}

export interface SubcategoriaCatalogo {
  id: string;
  categoria_id: string;
  nombre: string;
  tipo_medida?: 'cantidad' | 'm2' | 'asientos' | 'plazas' | 'piezas' | 'unidad';
  precio_sugerido: number;
  /** Puntos que vale el servicio para el sueldo del operario (editable en Servicios) */
  puntos?: number;
  /** Otras formas de escribir el servicio para reconocerlo en Agenda rápida (ej. "2plz", "matrimonial") */
  etiquetas?: string[];
  descripcion?: string;
}

export interface CategoriaCatalogo {
  id: string;
  nombre: string;
  icono?: string;
  subcategorias: SubcategoriaCatalogo[];
}

export interface Operario {
  id: string; // UUID estable
  dni?: string;
  nombres: string;
  apellidos?: string;
  nombre_completo?: string;
  telefono?: string;
  rol?: string; // 'Operario' | 'Líder' | 'Técnico' | 'Apoyo' | 'Conductor'
  sucursal?: string;
  estado: 'ACTIVO' | 'INACTIVO' | 'SUSPENDIDO';
  sueldo_por_servicio?: number;
  en_capacitacion?: boolean;
  color?: string;
  /** Número del operario (1, 2, 3…) para ordenar las listas y el tablero */
  numero?: number;
}

export interface Vehiculo {
  id: string;
  nombre: string; // ej. 'Van 01', 'Van 02'
  placa?: string;
  sucursal_id?: string;
  sucursal_nombre?: string;
  estado: 'ACTIVO' | 'MANTENIMIENTO' | 'INACTIVO';
}

export interface Sucursal {
  id: string;
  nombre: string;
  distritos_cobertura?: string[];
}

