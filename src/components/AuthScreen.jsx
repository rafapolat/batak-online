import React, { useState } from 'react';
import { Bot, KeyRound, ShieldCheck, User } from 'lucide-react';
import { AVATAR_COLORS, supabase } from '../lib/supabase.js';

// Kullanıcı adından deterministik ve geçerli bir sentetik e-posta üretir (e-posta yazma zorunluluğunu kaldırır)
function usernameToSyntheticEmail(username) {
  const normalized = username.trim().toLocaleLowerCase('tr-TR');
  const bytes = new TextEncoder().encode(normalized);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0'))
    .join('')
    .slice(0, 40);
  return `p_${hex}@batakgame.com`;
}

export function AuthScreen({ pendingRoomCode, onStartPractice, onAuthSuccess }) {
  // İlk kez linke tıklayan arkadaş doğrudan ismini seçip girebilsin diye varsayılan 'register'
  const [mode, setMode] = useState('register');
  const [identifier, setIdentifier] = useState(''); // Oyuncu adı (veya e-posta)
  const [password, setPassword] = useState('');
  const [avatarColor, setAvatarColor] = useState(AVATAR_COLORS[0]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!supabase) return;
    setError('');
    setInfo('');
    setLoading(true);

    try {
      const cleanInput = identifier.trim();

      if (mode === 'register') {
        if (cleanInput.includes('@')) {
          throw new Error('Lütfen buraya e-posta değil, masada görünecek Oyuncu Adınızı yazın.');
        }
        if (cleanInput.length < 2 || cleanInput.length > 24) {
          throw new Error('Oyuncu adı 2 ile 24 karakter arasında olmalıdır.');
        }

        // Benzersiz oyuncu adı kontrolü
        const { data: existing } = await supabase
          .from('profiles')
          .select('id')
          .ilike('username', cleanInput)
          .maybeSingle();

        if (existing) {
          throw new Error(
            'Bu oyuncu adı zaten kayıtlı. Zaten sizin hesabınızsa üstten "Giriş Yap" sekmesine geçin.'
          );
        }

        const synthEmail = usernameToSyntheticEmail(cleanInput);
        const { data, error: signUpErr } = await supabase.auth.signUp({
          email: synthEmail,
          password,
          options: {
            data: {
              username: cleanInput,
              avatar_color: avatarColor,
            },
          },
        });

        if (signUpErr) throw signUpErr;

        if (data?.session) {
          await supabase
            .rpc('update_my_profile', {
              p_username: cleanInput,
              p_avatar_color: avatarColor,
            })
            .catch(() => {});
          onAuthSuccess?.(data.session);
        } else {
          setInfo(
            'Hesap oluşturuldu fakat Supabase panelinde "Confirm email" açık kalmış. Supabase -> Authentication -> Providers -> Email altından "Confirm email" ayarını kapatıp tekrar deneyin.'
          );
        }
      } else {
        // Giriş Yap: Oyuncu adından e-postasını bul (bulunamazsa sentetik e-posta dene)
        let targetEmail = cleanInput.includes('@') ? cleanInput : null;
        if (!targetEmail) {
          const { data: resolved } = await supabase.rpc('resolve_login_email', {
            p_identifier: cleanInput,
          });
          targetEmail = resolved || usernameToSyntheticEmail(cleanInput);
        }

        const { data, error: signInErr } = await supabase.auth.signInWithPassword({
          email: targetEmail,
          password,
        });

        if (signInErr) throw signInErr;
        if (data?.session) {
          onAuthSuccess?.(data.session);
        }
      }
    } catch (err) {
      const msg = err?.message || 'İşlem sırasında bir hata oluştu.';
      if (msg.includes('Invalid login credentials')) {
        setError('Oyuncu adı veya şifre hatalı.');
      } else if (msg.includes('User already registered')) {
        setError('Bu oyuncu adı zaten kayıtlı. "Giriş Yap" sekmesinden şifrenizle girebilirsiniz.');
      } else {
        setError(msg);
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="felt safe-shell h-full w-full max-w-[480px] mx-auto flex flex-col justify-between px-6 py-5 thin-scroll sm:border-x sm:border-white/10">
      <div className="my-auto py-2">
        <div className="mb-5">
          <div className="inline-flex items-center gap-1.5 glass rounded-full px-3 py-1 text-[11px] text-emerald-200 font-semibold mb-3">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Canlı Çok Oyunculu Batak Masası</span>
          </div>
          <h1 className="font-serif text-5xl tracking-tight mb-1.5">Batak</h1>
          <p className="text-sm text-white/70">
            İsmini seçip giriş yap; arkadaşlarının lobisine katıl veya yeni masa kur.
          </p>
        </div>

        {pendingRoomCode && (
          <div className="glass rounded-xl p-3 mb-4 border-emerald-300/35 text-xs text-emerald-100">
            <strong>{pendingRoomCode}</strong> kodlu canlı masaya davet edildin! İsmini belirleyip girdiğin an doğrudan arkadaşlarının masasına oturacaksın.
          </div>
        )}

        <div className="glass rounded-2xl p-4">
          <div className="grid grid-cols-2 gap-1 bg-black/25 p-1 rounded-xl mb-4 text-xs font-semibold">
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setError('');
              }}
              className={`py-2 rounded-lg transition-colors ${
                mode === 'register' ? 'go' : 'text-white/75'
              }`}
            >
              İsmini Seç (Yeni)
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError('');
              }}
              className={`py-2 rounded-lg transition-colors ${
                mode === 'login' ? 'go' : 'text-white/75'
              }`}
            >
              Giriş Yap
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-3">
            <div>
              <label className="block text-xs text-white/75 mb-1">
                {mode === 'register' ? 'Masada Görünecek Oyuncu Adın' : 'Oyuncu Adın'}
              </label>
              <div className="relative">
                <User className="w-4 h-4 text-white/45 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={24}
                  placeholder="Örn: Ahmet"
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  className="w-full bg-black/30 border border-white/15 rounded-xl pl-9 pr-3 py-2.5 text-sm text-white placeholder:text-white/35 focus:outline-none focus:border-emerald-300/70"
                />
              </div>
            </div>

            {mode === 'register' && (
              <div>
                <label className="block text-xs text-white/75 mb-1.5">
                  Avatar Rengin
                </label>
                <div className="flex items-center gap-2">
                  <span
                    className="w-9 h-9 rounded-full grid place-items-center font-bold text-sm shrink-0 border border-white/25"
                    style={{ backgroundColor: avatarColor }}
                  >
                    {(identifier.trim()[0] || 'O').toUpperCase()}
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {AVATAR_COLORS.map((col) => (
                      <button
                        key={col}
                        type="button"
                        onClick={() => setAvatarColor(col)}
                        className={`w-6 h-6 rounded-full transition-transform ${
                          avatarColor === col
                            ? 'scale-110 ring-2 ring-white'
                            : 'opacity-75'
                        }`}
                        style={{ backgroundColor: col }}
                        aria-label="Renk seç"
                      />
                    ))}
                  </div>
                </div>
              </div>
            )}

            <div>
              <label className="block text-xs text-white/75 mb-1">
                Şifre <span className="text-white/45">(İstatistiklerin bu şifreyle korunur)</span>
              </label>
              <div className="relative">
                <KeyRound className="w-4 h-4 text-white/45 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="password"
                  required
                  minLength={6}
                  placeholder="En az 6 karakter (Örn: 123456)"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full bg-black/30 border border-white/15 rounded-xl pl-9 pr-3 py-2.5 text-sm text-white placeholder:text-white/35 focus:outline-none focus:border-emerald-300/70"
                />
              </div>
            </div>

            {error && (
              <p className="text-xs text-rose-300 bg-rose-950/40 border border-rose-400/25 rounded-xl px-3 py-2">
                {error}
              </p>
            )}

            {info && (
              <p className="text-xs text-emerald-200 bg-emerald-950/40 border border-emerald-400/25 rounded-xl px-3 py-2">
                {info}
              </p>
            )}

            <button
              type="submit"
              disabled={loading}
              className="go w-full rounded-xl py-3 text-sm mt-1"
            >
              {loading
                ? 'Bağlanıyor…'
                : pendingRoomCode
                  ? `Kaydet & ${pendingRoomCode} Masasına Otur`
                  : mode === 'register'
                    ? 'İsmimi Kaydet & Lobiye Gir'
                    : 'Canlı Lobiye Giriş Yap'}
            </button>
          </form>
        </div>

        <button
          type="button"
          onClick={onStartPractice}
          className="w-full py-2.5 mt-3 text-[11px] font-medium flex items-center justify-center gap-1.5 text-white/50 hover:text-white/80"
        >
          <Bot className="w-3.5 h-3.5" />
          Tek Kişilik Çevrimdışı Bot Antrenmanı (Çok oyunculu değildir)
        </button>
      </div>
    </main>
  );
}
