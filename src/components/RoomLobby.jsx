import React, { useState } from 'react';
import {
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  Bot,
  Check,
  Copy,
  Crown,
  Pencil,
  Play,
  RotateCcw,
  Share2,
  UserPlus,
  X,
} from 'lucide-react';
import { TableChatWidget } from './TableChatDrawer.jsx';

export function RoomLobby({
  room,
  players = [],
  currentUserId,
  mySeat = 0,
  chatMessages = [],
  chatOpen = false,
  unreadChatCount = 0,
  chatPreviewToast = null,
  onOpenChat,
  onCloseChat,
  onSendChatMessage,
  onEditProfile,
  onSwitchSeat,
  onToggleBot,
  onFillBots,
  onStartGame,
  onLeave,
  busy = false,
  error = '',
}) {
  const [copied, setCopied] = useState(false);
  const mode = room?.mode || 3;
  const isHost = room?.host_id === currentUserId;
  const inviteUrl = `${window.location.origin}/room/${room?.code}`;

  const seatPlayer = (seat) => players.find((p) => p.seat === seat) || null;
  const filledCount = players.length;
  const emptySeats = Array.from({ length: mode }, (_, i) => i).filter(
    (s) => !seatPlayer(s)
  );

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore
    }
  };

  const handleShare = async () => {
    if (navigator.share) {
      try {
        await navigator.share({
          title: 'Batak Masasına Katıl',
          text: `Batak masamız hazır! Oda kodu: ${room?.code}`,
          url: inviteUrl,
        });
        return;
      } catch {
        // user cancelled share
      }
    }
    handleCopy();
  };

  return (
    <main className="felt safe-shell h-full w-full max-w-[480px] mx-auto flex flex-col px-5 py-4 thin-scroll sm:border-x sm:border-white/10">
      <header className="flex items-center justify-between mb-3.5">
        <button
          type="button"
          onClick={onLeave}
          className="glass rounded-xl px-3 py-2 text-xs font-semibold flex items-center gap-1.5"
        >
          <ArrowLeft className="w-4 h-4" />
          Lobiye Dön
        </button>

        <div className="flex items-center gap-1.5">
          {onEditProfile && (
            <button
              type="button"
              onClick={onEditProfile}
              className="glass rounded-xl px-2.5 py-2 text-xs font-semibold flex items-center gap-1 text-white/85 hover:text-white"
              title="Masadaki ismini veya rengini düzenle"
            >
              <Pencil className="w-3.5 h-3.5 text-emerald-300" />
              <span>İsim</span>
            </button>
          )}
          <TableChatWidget
            messages={chatMessages}
            unreadCount={unreadChatCount}
            previewToast={chatPreviewToast}
            open={chatOpen}
            onOpen={onOpenChat}
            onClose={onCloseChat}
            onSendMessage={onSendChatMessage}
            myUserId={currentUserId}
            mySeat={mySeat}
          />
        </div>
      </header>

      {/* ODA KODU VE DAVET KARTI */}
      <div className="glass rounded-2xl p-4 text-center mb-3.5">
        <p className="text-[11px] uppercase tracking-widest text-white/60 mb-1">
          Oda Davet Kodu
        </p>
        <p className="font-serif text-4xl tracking-widest mb-3">{room?.code}</p>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={handleCopy}
            className="glass rounded-xl py-2.5 px-3 text-xs font-semibold flex items-center justify-center gap-1.5 hover:bg-white/10"
          >
            {copied ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-300" />
                <span>Link Kopyalandı</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" />
                <span>Linki Kopyala</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={handleShare}
            className="go rounded-xl py-2.5 px-3 text-xs flex items-center justify-center gap-1.5"
          >
            <Share2 className="w-3.5 h-3.5" />
            <span>Arkadaşını Çağır</span>
          </button>
        </div>

        <p className="text-[11px] text-white/55 mt-2.5">
          {room?.max_rounds ? `Hedef ${room.max_rounds} El` : 'Ucu Açık (Sonsuz El)'} •{' '}
          {room?.settings?.forceLastBidderMin !== false
            ? mode === 3
              ? "Giriş min 8 • Kalma 7"
              : "Son kişiye 5'ten kalır"
            : 'Herkes pas derse yeniden dağıtılır'}{' '}
          •{' '}
          {room?.settings?.mustUndertrump !== false
            ? 'Küçük koz zorunlu'
            : 'Küçük koz serbest'}
        </p>
      </div>

      {/* MASA OTURMA VE SAAT YÖNÜ TERSİ (SAĞDAN) DÖNÜŞ SIRASI ÖNİZLEMESİ */}
      <div className="glass rounded-xl px-3 py-2 mb-3 flex items-center justify-between text-[11px] text-white/75">
        <span className="text-emerald-200 font-semibold shrink-0 mr-2 flex items-center gap-1">
          <RotateCcw className="w-3 h-3" />
          Sağdan Döner:
        </span>
        <div className="flex items-center gap-1 overflow-x-auto">
          {Array.from({ length: mode }, (_, idx) => {
            const sp = seatPlayer(idx);
            const label = sp ? sp.display_name.split(' ')[0] : `Koltuk ${idx + 1}`;
            return (
              <React.Fragment key={idx}>
                <span
                  className={`px-2 py-0.5 rounded-md font-semibold truncate max-w-[76px] ${
                    idx === mySeat
                      ? 'bg-emerald-400/20 text-emerald-200'
                      : 'bg-white/5 text-white/85'
                  }`}
                >
                  {idx + 1}. {label}
                </span>
                {idx < mode - 1 && (
                  <ArrowRight className="w-3 h-3 text-white/40 shrink-0" />
                )}
              </React.Fragment>
            );
          })}
        </div>
      </div>

      {/* KOLTUKLAR, YER SEÇME VE AKILLI BOT DOLDURMA */}
      <div className="flex items-center justify-between mb-2">
        <h2 className="text-xs uppercase tracking-wider text-white/70 font-semibold">
          Masa Koltukları ({filledCount}/{mode})
        </h2>
        {isHost && emptySeats.length > 0 && (
          <button
            type="button"
            disabled={busy}
            onClick={() => onFillBots?.(emptySeats)}
            className="text-xs text-emerald-200 font-semibold flex items-center gap-1 hover:underline"
          >
            <Bot className="w-3.5 h-3.5" />
            Boşları Botla Doldur
          </button>
        )}
      </div>

      <div className="space-y-2.5 flex-1">
        {Array.from({ length: mode }, (_, seat) => {
          const p = seatPlayer(seat);
          const isMe = seat === mySeat;
          const seatIsHost = p && !p.is_bot && p.user_id === room?.host_id;
          const canMoveHere = !isMe && (!p || p.is_bot);
          const canHostSwapHuman = isHost && !isMe && p && !p.is_bot;

          return (
            <div
              key={seat}
              className={`glass rounded-2xl p-3 flex items-center justify-between gap-2 ${
                isMe ? 'border-emerald-300/45' : ''
              }`}
            >
              {p ? (
                <div className="flex items-center gap-3 min-w-0">
                  <div className="relative shrink-0">
                    <div
                      className="w-10 h-10 rounded-full grid place-items-center font-bold text-sm border border-white/20"
                      style={{ backgroundColor: p.avatar_color || '#245c4a' }}
                    >
                      {p.is_bot ? (
                        <Bot className="w-5 h-5 text-white" />
                      ) : (
                        (p.display_name || '?')[0]?.toUpperCase()
                      )}
                    </div>
                    <span className="absolute -bottom-1 -right-1 bg-black/75 border border-white/20 rounded-full px-1.5 text-[10px] font-bold text-white/85">
                      #{seat + 1}
                    </span>
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold truncate flex items-center gap-1.5">
                      <span className="truncate">{p.display_name}</span>
                      {isMe && (
                        <span className="text-[10px] bg-emerald-400/20 text-emerald-200 px-1.5 py-0.5 rounded font-bold shrink-0">
                          Sen
                        </span>
                      )}
                      {seatIsHost && (
                        <Crown className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
                      )}
                    </p>
                    <p className="text-xs text-white/60 truncate">
                      {(() => {
                        const rel =
                          mySeat !== null && mySeat !== undefined
                            ? (seat - mySeat + mode) % mode
                            : 0;
                        const relLabel =
                          rel === 1
                            ? 'Sağında (Senden Sonra)'
                            : mode === 3 && rel === 2
                              ? 'Solunda (Senden Önce)'
                              : mode === 4 && rel === 2
                                ? 'Karşında'
                                : mode === 4 && rel === 3
                                  ? 'Solunda (Senden Önce)'
                                  : seat === 0
                                    ? 'İlk El 7/5 Adayı'
                                    : 'Koltuğun';
                        return `${p.is_bot ? 'Bot' : seatIsHost ? 'Kurucu' : 'Hazır'} • ${relLabel}`;
                      })()}
                    </p>
                  </div>
                </div>
              ) : (
                <div className="flex items-center gap-3 text-white/55 min-w-0">
                  <div className="relative shrink-0">
                    <div className="w-10 h-10 rounded-full border border-dashed border-white/25 grid place-items-center">
                      <UserPlus className="w-4 h-4" />
                    </div>
                    <span className="absolute -bottom-1 -right-1 bg-black/75 border border-white/20 rounded-full px-1.5 text-[10px] font-bold text-white/75">
                      #{seat + 1}
                    </span>
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-medium truncate">Boş Koltuk #{seat + 1}</p>
                    <p className="text-xs text-white/40 truncate">Oturmak için seçilebilir</p>
                  </div>
                </div>
              )}

              {/* Sağ Taraf Aksiyonları: Buraya Geç / Yer Değiş / Bot Ekle-Çıkar */}
              <div className="flex items-center gap-1.5 shrink-0">
                {canMoveHere && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => onSwitchSeat?.(seat)}
                    className="glass rounded-xl px-2.5 py-1.5 text-xs font-semibold text-white/90 flex items-center gap-1 hover:bg-white/10"
                    title="Bu koltuğa geç"
                  >
                    <ArrowLeftRight className="w-3.5 h-3.5 text-emerald-300" />
                    <span>Buraya Geç</span>
                  </button>
                )}

                {canHostSwapHuman && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => onSwitchSeat?.(seat)}
                    className="glass rounded-xl px-2.5 py-1.5 text-xs font-semibold text-emerald-200 flex items-center gap-1 hover:bg-white/10"
                    title="Bu oyuncuyla koltuk değiştir"
                  >
                    <ArrowLeftRight className="w-3.5 h-3.5" />
                    <span>Yer Değiş</span>
                  </button>
                )}

                {isHost && !p && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => onToggleBot?.(seat)}
                    className="glass rounded-xl px-2.5 py-1.5 text-xs font-semibold text-emerald-200 flex items-center gap-1 hover:bg-white/10"
                  >
                    <Bot className="w-3.5 h-3.5" />
                    <span>Bot</span>
                  </button>
                )}

                {isHost && p?.is_bot && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => onToggleBot?.(seat)}
                    className="glass rounded-xl p-1.5 text-xs text-white/75 hover:bg-white/10"
                    title="Botu Çıkar"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {error && (
        <p className="text-xs text-rose-300 bg-rose-950/40 border border-rose-400/25 rounded-xl px-3 py-2 mt-3">
          {error}
        </p>
      )}

      <div className="pt-4 mt-2">
        {isHost ? (
          <button
            type="button"
            disabled={filledCount !== mode || busy}
            onClick={onStartGame}
            className="go w-full rounded-xl py-3.5 text-sm flex items-center justify-center gap-2 shadow-lg"
          >
            <Play className="w-4 h-4" />
            {filledCount === mode
              ? 'Kartları Dağıt & Oyunu Başlat'
              : `Başlamak İçin ${mode - filledCount} Koltuk Daha Doldurun`}
          </button>
        ) : (
          <div className="glass rounded-xl py-3 text-center text-xs text-white/75">
            Koltuk seçiminiz tamamsa masa kurucusunun oyunu başlatması bekleniyor…
          </div>
        )}
      </div>
    </main>
  );
}
