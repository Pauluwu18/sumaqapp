import React, { useState } from 'react';
import { Check, X } from 'lucide-react';
import { fetchPerfiles, cambiarClavePerfil } from '../../integrations/supabase-main/perfiles';

interface ChangePasswordModalProps {
  username: string;
  onClose: () => void;
}

// Ventana para cambiar la contraseña (usada por el diseño original y por el Modo PRO)
export const ChangePasswordModal: React.FC<ChangePasswordModalProps> = ({ username, onClose }) => {
  const [newPass, setNewPass] = useState('');
  const [confirmPass, setConfirmPass] = useState('');
  const [passError, setPassError] = useState('');
  const [passSuccess, setPassSuccess] = useState(false);

  const handleGuardarContrasena = async (e: React.FormEvent) => {
    e.preventDefault();
    setPassError('');
    if (!newPass.trim()) {
      setPassError('Ingresa una contraseña válida');
      return;
    }
    if (newPass !== confirmPass) {
      setPassError('Las contraseñas no coinciden');
      return;
    }
    if (username.toUpperCase() === 'ADMIN') {
      localStorage.setItem('sumaq_admin_password', newPass);
    } else {
      // Perfiles creados por el administrador: la clave se actualiza en la base de datos (con hash)
      try {
        const perfil = (await fetchPerfiles()).find(p => p.username === username.toLowerCase());
        if (!perfil) throw new Error('No se encontró tu perfil.');
        await cambiarClavePerfil(perfil.id, newPass);
      } catch (err) {
        setPassError((err as Error).message || 'No se pudo cambiar la contraseña');
        return;
      }
    }
    setPassSuccess(true);
    setTimeout(() => {
      setPassSuccess(false);
      onClose();
    }, 1200);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 animate-in fade-in">
      <form 
        onSubmit={handleGuardarContrasena}
        className="w-full max-w-sm bg-[#181D22] border border-[#2E3847] rounded-2xl p-5 space-y-3.5 shadow-2xl text-left"
      >
        <div className="flex items-center justify-between border-b border-[#252D38] pb-2">
          <h4 className="text-xs font-black text-[#F0F4F8] uppercase tracking-wide">
            Cambiar Contraseña — {username}
          </h4>
          <button
            type="button"
            onClick={onClose}
            className="text-[#8A9BB0] hover:text-[#F0F4F8] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {passError && (
          <p className="p-2 rounded-lg bg-rose-950/70 border border-rose-800 text-rose-300 text-[11px] font-bold">
            {passError}
          </p>
        )}

        {passSuccess && (
          <p className="p-2 rounded-lg bg-emerald-950/70 border border-emerald-800 text-emerald-300 text-[11px] font-bold flex items-center gap-1.5">
            <Check className="w-4 h-4" /> ¡Contraseña actualizada con éxito!
          </p>
        )}

        <div className="space-y-1">
          <label className="text-[10px] font-bold text-[#8A9BB0] uppercase">
            Nueva Contraseña
          </label>
          <input
            type="password"
            required
            value={newPass}
            onChange={(e) => setNewPass(e.target.value)}
            placeholder="Ingresa nueva contraseña"
            className="w-full px-3 py-2 text-xs font-bold bg-[#111418] border border-[#2E3847] rounded-xl text-[#F0F4F8] focus:border-[#00CED1] focus:outline-none"
          />
        </div>

        <div className="space-y-1">
          <label className="text-[10px] font-bold text-[#8A9BB0] uppercase">
            Confirmar Contraseña
          </label>
          <input
            type="password"
            required
            value={confirmPass}
            onChange={(e) => setConfirmPass(e.target.value)}
            placeholder="Repite la contraseña"
            className="w-full px-3 py-2 text-xs font-bold bg-[#111418] border border-[#2E3847] rounded-xl text-[#F0F4F8] focus:border-[#00CED1] focus:outline-none"
          />
        </div>

        <div className="flex gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 py-2 bg-[#111418] hover:bg-[#252D38] text-[#8A9BB0] text-xs font-bold rounded-xl border border-[#252D38] cursor-pointer"
          >
            Cancelar
          </button>
          <button
            type="submit"
            className="flex-1 py-2 bg-[#00CED1] hover:brightness-110 text-slate-950 text-xs font-black rounded-xl cursor-pointer"
          >
            Guardar
          </button>
        </div>
      </form>
    </div>
  );
};
