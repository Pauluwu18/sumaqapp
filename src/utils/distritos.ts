// Distritos de Lima que maneja SUMAQ (archivo aparte para que también lo use el bot de WhatsApp)

const DISTRITOS_BASE = [
  'San Martín de Porres', 'Callao', 'San Juan de Lurigancho', 'La Victoria',
  'Ate', 'Lima', 'Santiago de Surco', 'Miraflores', 'San Isidro', 'San Borja',
  'La Molina', 'Magdalena del Mar', 'Jesús María', 'Lince', 'Surquillo',
  'Barranco', 'San Miguel', 'Pueblo Libre', 'Chorrillos', 'Los Olivos',
  'Independencia', 'San Juan de Miraflores', 'Bellavista', 'La Perla',
  'Rímac', 'Breña', 'Comas', 'Carabayllo', 'Puente Piedra', 'El Agustino', 'Santa Anita',
  'San Luis', 'Villa El Salvador', 'Villa María del Triunfo', 'Chaclacayo', 'Ventanilla'
];

// Orden alfabético (ignorando tildes), con 'Otro' siempre al final
export const DISTRITOS_LIMA: string[] = [
  ...[...DISTRITOS_BASE].sort((a, b) => a.localeCompare(b, 'es')),
  'Otro'
];
