import React, { useState } from 'react';
import { Check, LogOut, X } from 'lucide-react';
import { AVATAR_COLORS } from '../lib/supabase.js';

export function ProfileModal({
  open,
  onClose,
  profile,
  onSave,
  onSignOut,
  isOnline = true,
}) {
  const [username, setUsername] = useState(profile?.username || '');
  const [avatarColor, setAvatarColor] = useState(
    profile?.avatar_color || AVATAR_COLORS[0]
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  if (!open) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    const clean = username.trim();
    if (clean.length < 2 || clean.length > 24) {
      setError('Kullanıcı adı 2-24 karakter olmalıdır.');
      return;
    }
    setSaving(true);
    try {
      await onSave?.({ username: clean, avatar_color: avatarColor });
      onClose?.();
    } catch (err) {
      setError(err?.message || 'Profil güncellenemedi.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/65 flex items-center justify-center px-5"
      onClick={onClose}
    >
      <div
        className="glass-strong w-full max-w-sm rounded-2xl p-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-4">
          <h2 className="font-serif text-xl">Profil Ayarları</h2>
          <button
            type="button"
            onClick={onClose}
            className="glass rounded-lg p-1.5 text-white/75 hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="flex flex-col items-center gap-2">
            <div
              className="w-16 h-16 rounded-full grid place-items-center font-bold text-2xl border-2 border-white/25 shadow-lg"
              style={{ backgroundColor: avatarColor }}
            >
              {(username.trim()[0] || 'O').toUpperCase()}
            </div>
            <div className="flex flex-wrap justify-center gap-2 pt-1">
              {AVATAR_COLORS.map((col) => (
                <button
                  key={col}
                  type="button"
                  onClick={() => setAvatarColor(col)}
                  className={`w-7 h-7 rounded-full grid place-items-center transition-transform ${
                    avatarColor === col ? 'scale-110 ring-2 ring-white' : 'opacity-75'
                  }`}
                  style={{ backgroundColor: col }}
                >
                  {avatarColor === col && <Check className="w-3.5 h-3.5 text-white" />}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs text-white/75 mb-1">Kullanıcı Adı</label>
            <input
              type="text"
              required
              minLength={2}
              maxLength={24}
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="w-full bg-black/30 border border-white/15 rounded-xl px-3 py-2.5 text-sm text-white focus:outline-none focus:border-emerald-300/70"
            />
          </div>

          {error && (
            <p className="text-xs text-rose-300 bg-rose-950/40 rounded-xl px-3 py-2">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={saving}
            className="go w-full rounded-xl py-2.5 text-sm"
          >
            {saving ? 'Kaydediliyor…' : 'Kaydet'}
          </button>
        </form>

        {isOnline && onSignOut && (
          <button
            type="button"
            onClick={onSignOut}
            className="glass w-full rounded-xl py-2.5 mt-3 text-xs font-semibold text-rose-200 flex items-center justify-center gap-1.5 hover:bg-white/10"
          >
            <LogOut className="w-3.5 h-3.5" />
            Oturumu Kapat
          </button>
        )}
      </div>
    </div>
  );
}
