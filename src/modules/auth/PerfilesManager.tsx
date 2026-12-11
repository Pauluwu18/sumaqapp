import React, { useCallback, useEffect, useState } from 'react';
import { UserPlus, Users, Trash2, KeyRound, Power, Eye, EyeOff, ShieldCheck } from 'lucide-react';
import { Perfil, RolPerfil, ROLES, fetchPerfiles, crearPerfil, actualizarPerfil, cambiarClavePerfil, eliminarPerfil } from '../../integrations/supabase-main/perfiles';

const DESCRIPCION: Record<RolPerfil, string> = {
  Asistente: 'Agenda, Personas y Caja. Sin Servicios, Configuración ni perfiles.',
  Administrador: 'Acceso total, incluida la gestión de perfiles.'
};

const input = 'w-full px-3 py-2 rounded-xl bg-[#111418] border border-[#252D38] text-xs font-bold text-[#F0F4F8] placeholder-[#4A5A70] focus:outline-none focus:border-[#00CED1]';

/** Administración de perfiles: solo se muestra a administradores (ver SettingsView). */
export const PerfilesManager: React.FC<{ actor: string }> = ({ actor }) => {
  const [lista, setLista] = useState<Perfil[] | null>(null);
  const [error, setError] = useState('');
  const [aviso, setAviso] = useState('');
  const [abierto, setAbierto] = useState(false);

  const [usuario, setUsuario] = useState('');
  const [nombre, setNombre] = useState('');
  const [rol, setRol] = useState<RolPerfil>('Asistente');
  const [clave, setClave] = useState('');
  const [ver, setVer] = useState(false);
  const [guardando, setGuardando] = useState(false);

  const cargar = useCallback(async () => {
    try {
      setError('');
      setLista(await fetchPerfiles());
    } catch (e) {
      const m = (e as Error).message || '';
      setLista([]);
      setError(/perfiles_usuario|relation|schema cache/i.test(m) ? 'Falta crear la tabla de perfiles: ejecuta supabase_perfiles.sql en Supabase (SQL Editor).' : 'No se pudieron cargar los perfiles. Revisa tu conexión.');
    }
  }, []);

  useEffect(() => {
    cargar();
  }, [cargar]);

  const avisar = (t: string) => {
    setAviso(t);
    setTimeout(() => setAviso(''), 3000);
  };

  const accion = async (fn: () => Promise<void>, ok: string) => {
    try {
      setError('');
      await fn();
      avisar(ok);
      await cargar();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const crear = async (e: React.FormEvent) => {
    e.preventDefault();
    setGuardando(true);
    await accion(async () => {
      await crearPerfil({ username: usuario, nombre, rol, clave, creadoPor: actor });
      setUsuario(''); setNombre(''); setClave(''); setRol('Asistente'); setAbierto(false);
    }, '✅ Perfil creado');
    setGuardando(false);
  };

  const nuevaClave = (p: Perfil) => {
    const c = window.prompt(`Nueva contraseña para ${p.username} (mínimo 6 caracteres):`);
    if (c) accion(() => cambiarClavePerfil(p.id, c), '🔑 Contraseña actualizada');
  };

  return (
    <div className="bg-[#181D22] p-4 rounded-2xl border border-[#252D38] space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Users className="w-4 h-4 text-[#00CED1]" />
          <h3 className="font-extrabold text-xs text-[#F0F4F8]">Perfiles de usuario</h3>
        </div>
        <button type="button" onClick={() => setAbierto(!abierto)} className="px-3 py-1.5 rounded-lg bg-[#1E2530] border border-[#2E3847] text-[#00CED1] text-[11px] font-bold flex items-center gap-1.5 cursor-pointer">
          <UserPlus className="w-3.5 h-3.5" /> {abierto ? 'Cerrar' : 'Nuevo perfil'}
        </button>
      </div>
      <p className="text-[11px] text-[#8A9BB0] leading-relaxed">Solo los administradores crean, desactivan o eliminan perfiles. El usuario ADMIN integrado no se puede modificar desde aquí.</p>

      {error && <p className="p-2 rounded-lg bg-rose-950/70 border border-rose-800 text-rose-300 text-[11px] font-bold">{error}</p>}
      {aviso && <p className="p-2 rounded-lg bg-emerald-950/70 border border-emerald-800 text-emerald-300 text-[11px] font-bold">{aviso}</p>}

      {abierto && (
        <form onSubmit={crear} autoComplete="off" className="space-y-2.5 p-3 rounded-xl bg-[#13171C] border border-[#252D38]">
          <input className={input} placeholder="Usuario (ej. maria)" value={usuario} onChange={e => setUsuario(e.target.value)} required autoComplete="off" />
          <input className={input} placeholder="Nombre completo" value={nombre} onChange={e => setNombre(e.target.value)} autoComplete="off" />
          <div className="relative">
            <input className={input} type={ver ? 'text' : 'password'} placeholder="Contraseña (mín. 6 caracteres)" value={clave} onChange={e => setClave(e.target.value)} required autoComplete="new-password" />
            <button type="button" onClick={() => setVer(!ver)} className="absolute right-2 top-1/2 -translate-y-1/2 text-[#8A9BB0] cursor-pointer" aria-label={ver ? 'Ocultar' : 'Ver'}>
              {ver ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
          <div className="grid grid-cols-2 gap-2">
            {ROLES.map(r => (
              <button key={r} type="button" onClick={() => setRol(r)} className={`p-2 rounded-xl border text-left cursor-pointer ${rol === r ? 'border-[#00CED1] bg-[#00CED1]/10' : 'border-[#252D38] bg-[#111418]'}`}>
                <span className="block text-[11px] font-black text-[#F0F4F8]">{r}</span>
                <span className="block text-[10px] text-[#8A9BB0] leading-snug">{DESCRIPCION[r]}</span>
              </button>
            ))}
          </div>
          <button type="submit" disabled={guardando} className="w-full py-2 rounded-xl bg-[#00CED1] text-slate-950 text-xs font-black disabled:opacity-60 cursor-pointer">
            {guardando ? 'Creando…' : 'Crear perfil'}
          </button>
        </form>
      )}

      {lista === null ? (
        <p className="text-[11px] text-[#8A9BB0]">Cargando…</p>
      ) : !lista.length ? (
        !error && <p className="text-[11px] text-[#8A9BB0]">Aún no hay perfiles creados.</p>
      ) : (
        <ul className="space-y-2">
          {lista.map(p => (
            <li key={p.id} className={`p-3 rounded-xl bg-[#13171C] border border-[#252D38] space-y-2 ${p.activo ? '' : 'opacity-60'}`}>
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs font-black text-[#F0F4F8] truncate">{p.nombre}</p>
                  <p className="text-[10px] text-[#8A9BB0] truncate">@{p.username} · {p.activo ? 'Activo' : 'Desactivado'}</p>
                </div>
                <span className="shrink-0 inline-flex items-center gap-1 text-[10px] font-bold text-[#00CED1] bg-[#00CED1]/10 border border-[#00CED1]/30 rounded-full px-2 py-0.5">
                  <ShieldCheck className="w-3 h-3" />{p.rol}
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <select value={p.rol} onChange={e => accion(() => actualizarPerfil(p.id, { rol: e.target.value as RolPerfil }), 'Rol actualizado')} className="px-2 py-1 rounded-lg bg-[#111418] border border-[#252D38] text-[11px] font-bold text-[#F0F4F8] cursor-pointer">
                  {ROLES.map(r => (<option key={r} value={r}>{r}</option>))}
                </select>
                <button type="button" onClick={() => nuevaClave(p)} className="px-2.5 py-1 rounded-lg bg-[#1E2530] border border-[#2E3847] text-[11px] font-bold text-[#F0F4F8] inline-flex items-center gap-1 cursor-pointer"><KeyRound className="w-3 h-3" />Clave</button>
                <button type="button" onClick={() => accion(() => actualizarPerfil(p.id, { activo: !p.activo }), p.activo ? 'Perfil desactivado' : 'Perfil activado')} className="px-2.5 py-1 rounded-lg bg-[#1E2530] border border-[#2E3847] text-[11px] font-bold text-[#F0F4F8] inline-flex items-center gap-1 cursor-pointer"><Power className="w-3 h-3" />{p.activo ? 'Desactivar' : 'Activar'}</button>
                <button type="button" onClick={() => { if (window.confirm(`¿Eliminar el perfil ${p.username}? Esta acción no se puede deshacer.`)) accion(() => eliminarPerfil(p.id), 'Perfil eliminado'); }} className="px-2.5 py-1 rounded-lg bg-rose-950/50 border border-rose-800 text-[11px] font-bold text-rose-300 inline-flex items-center gap-1 cursor-pointer"><Trash2 className="w-3 h-3" />Eliminar</button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};
