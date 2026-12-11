// Preferencia de Modo PRO guardada por usuario (no toca datos del negocio).
// Se conserva al cerrar sesión porque la clave depende del nombre de usuario.
const clave = (usuario: string) => `sumaq_modo_pro:${usuario.trim().toLowerCase()}`;

export const leerModoPro = (usuario?: string | null): boolean => {
  if (!usuario) return false;
  try {
    return localStorage.getItem(clave(usuario)) === '1';
  } catch {
    return false;
  }
};

export const guardarModoPro = (usuario: string, activo: boolean) => {
  try {
    localStorage.setItem(clave(usuario), activo ? '1' : '0');
  } catch {}
};
