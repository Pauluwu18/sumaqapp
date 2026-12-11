import { getMainSupabase } from './client';

// =========================================================================
// PERFILES DE USUARIO — los crea solo un Administrador (desde Configuración).
// Guardados en Supabase (tabla perfiles_usuario) y cacheados en el equipo para
// poder iniciar sesión sin conexión. La clave nunca se guarda en texto plano.
// =========================================================================

export type RolPerfil = 'Administrador' | 'Ventas';
export const ROLES: RolPerfil[] = ['Ventas', 'Administrador'];
// Perfiles creados antes del rol Ventas se llamaban Asistente
const normalizarRol = (r: string): RolPerfil => (r === 'Administrador' ? 'Administrador' : 'Ventas');
const normalizar = (p: Perfil): Perfil => ({ ...p, rol: normalizarRol(p.rol as string) });

export interface Perfil {
  id: string;
  username: string; // minúsculas, único
  nombre: string;
  rol: RolPerfil;
  password_hash: string;
  salt: string;
  activo: boolean;
  creado_por: string;
  created_at: string;
}

const TABLA = 'perfiles_usuario';
const LS_CACHE = 'sumaq_perfiles_cache';

export const USUARIO_REGEX = /^[a-z0-9._-]{3,20}$/;
export const USUARIO_RESERVADO = 'admin';

const leerCache = (): Perfil[] => {
  try {
    return (JSON.parse(localStorage.getItem(LS_CACHE) || '[]') as Perfil[]).map(normalizar);
  } catch {
    return [];
  }
};
const guardarCache = (l: Perfil[]) => {
  try {
    localStorage.setItem(LS_CACHE, JSON.stringify(l));
  } catch {
    /* sin espacio: no pasa nada */
  }
};

// ---------------- Hash de clave (SHA-256 con sal) ----------------
const aHex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
const nuevaSal = () => aHex(crypto.getRandomValues(new Uint8Array(16)).buffer);
export const hashClave = async (clave: string, sal: string): Promise<string> =>
  aHex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${sal}:${clave}`)));

// ---------------- Consultas ----------------
export const fetchPerfiles = async (): Promise<Perfil[]> => {
  const supa = getMainSupabase();
  if (!supa) return leerCache();
  const { data, error } = await supa.from(TABLA).select('*').order('created_at', { ascending: true });
  if (error) throw error;
  const lista = ((data || []) as Perfil[]).map(normalizar);
  guardarCache(lista);
  return lista;
};

export const crearPerfil = async (datos: { username: string; nombre: string; rol: RolPerfil; clave: string; creadoPor: string }): Promise<Perfil> => {
  const username = datos.username.trim().toLowerCase();
  if (!USUARIO_REGEX.test(username)) throw new Error('Usuario: 3 a 20 caracteres (letras minúsculas, números, punto, guion).');
  if (username === USUARIO_RESERVADO) throw new Error('Ese usuario está reservado.');
  if (datos.clave.length < 6) throw new Error('La contraseña debe tener al menos 6 caracteres.');
  const supa = getMainSupabase();
  if (!supa) throw new Error('Sin conexión con la base de datos.');
  const salt = nuevaSal();
  const fila: Perfil = {
    id: crypto.randomUUID(),
    username,
    nombre: datos.nombre.trim() || username,
    rol: datos.rol,
    password_hash: await hashClave(datos.clave, salt),
    salt,
    activo: true,
    creado_por: datos.creadoPor,
    created_at: new Date().toISOString()
  };
  const { error } = await supa.from(TABLA).insert(fila);
  if (error) {
    if (error.code === '23505') throw new Error('Ya existe un perfil con ese usuario.');
    throw new Error(error.message);
  }
  guardarCache([...leerCache(), fila]);
  return fila;
};

export const actualizarPerfil = async (id: string, cambios: Partial<Pick<Perfil, 'nombre' | 'rol' | 'activo'>>): Promise<void> => {
  const supa = getMainSupabase();
  if (!supa) throw new Error('Sin conexión con la base de datos.');
  const { error } = await supa.from(TABLA).update(cambios).eq('id', id);
  if (error) throw new Error(error.message);
  guardarCache(leerCache().map(p => (p.id === id ? { ...p, ...cambios } : p)));
};

export const cambiarClavePerfil = async (id: string, clave: string): Promise<void> => {
  if (clave.length < 6) throw new Error('La contraseña debe tener al menos 6 caracteres.');
  const supa = getMainSupabase();
  if (!supa) throw new Error('Sin conexión con la base de datos.');
  const salt = nuevaSal();
  const password_hash = await hashClave(clave, salt);
  const { error } = await supa.from(TABLA).update({ password_hash, salt }).eq('id', id);
  if (error) throw new Error(error.message);
  guardarCache(leerCache().map(p => (p.id === id ? { ...p, password_hash, salt } : p)));
};

export const eliminarPerfil = async (id: string): Promise<void> => {
  const supa = getMainSupabase();
  if (!supa) throw new Error('Sin conexión con la base de datos.');
  const { error } = await supa.from(TABLA).delete().eq('id', id);
  if (error) throw new Error(error.message);
  guardarCache(leerCache().filter(p => p.id !== id));
};

// ---------------- Inicio de sesión ----------------
export type ResultadoLogin =
  | { ok: true; perfil: Perfil }
  | { ok: false; motivo: 'credenciales' | 'inactivo' | 'sin-tabla' };

const buscar = async (username: string): Promise<{ perfil: Perfil | null; tabla: boolean }> => {
  try {
    const l = await fetchPerfiles();
    return { perfil: l.find(p => p.username === username) || null, tabla: true };
  } catch (e) {
    const msg = String((e as { message?: string })?.message || e);
    // Tabla inexistente (aún no ejecutaron el SQL): no es un fallo de red
    if (/perfiles_usuario|relation|schema cache/i.test(msg) && !/fetch|network|timeout|abort/i.test(msg)) return { perfil: null, tabla: false };
    // Sin red: usar la copia local
    return { perfil: leerCache().find(p => p.username === username) || null, tabla: true };
  }
};

export const autenticarPerfil = async (usuario: string, clave: string): Promise<ResultadoLogin> => {
  const username = usuario.trim().toLowerCase();
  const { perfil, tabla } = await buscar(username);
  if (!tabla) return { ok: false, motivo: 'sin-tabla' };
  if (!perfil) return { ok: false, motivo: 'credenciales' };
  if ((await hashClave(clave, perfil.salt)) !== perfil.password_hash) return { ok: false, motivo: 'credenciales' };
  if (!perfil.activo) return { ok: false, motivo: 'inactivo' };
  return { ok: true, perfil };
};

/** Revisa que una sesión guardada siga siendo válida (perfil activo y mismo rol). null = sin conexión, no se sabe. */
export const revalidarSesion = async (username: string): Promise<Perfil | 'invalido' | null> => {
  try {
    const l = await fetchPerfiles();
    const p = l.find(x => x.username === username.toLowerCase());
    return p && p.activo ? p : 'invalido';
  } catch {
    return null;
  }
};
