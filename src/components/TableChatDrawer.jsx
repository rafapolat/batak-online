import React, { useEffect, useRef, useState } from 'react';
import { MessageSquare, Send, X } from 'lucide-react';

/**
 * Kompakt Masa Sohbeti (Chat) Butonu + Mobil Klavye Uyumlu Cam Çekmece
 * - Kapalıyken yeni mesaj gelirse okunmamış mesaj sayacı / kırmızı nokta ve 2 sn üst önizleme toast'ı gösterir.
 * - Açılınca serbest mesajlaşma sağlar.
 */
export function TableChatWidget({
  messages = [],
  unreadCount = 0,
  previewToast = null,
  open = false,
  onOpen,
  onClose,
  onSendMessage,
  myUserId,
  mySeat,
}) {
  const [draft, setDraft] = useState('');
  const [keyboardOffset, setKeyboardOffset] = useState(0);
  const listEndRef = useRef(null);
  const inputRef = useRef(null);

  // Mobil sanal klavye açıldığında çekmecenin klavye üstünde kalmasını sağla (iOS Safari & Android Chrome)
  useEffect(() => {
    if (!open || typeof window === 'undefined' || !window.visualViewport) {
      setKeyboardOffset(0);
      return;
    }

    const vv = window.visualViewport;
    const handleViewport = () => {
      const offset = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
      setKeyboardOffset(offset);
    };

    handleViewport();
    vv.addEventListener('resize', handleViewport);
    vv.addEventListener('scroll', handleViewport);
    return () => {
      vv.removeEventListener('resize', handleViewport);
      vv.removeEventListener('scroll', handleViewport);
    };
  }, [open]);

  useEffect(() => {
    if (open) {
      listEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [open, messages.length]);

  const handleSubmit = (e) => {
    e.preventDefault();
    const clean = draft.trim();
    if (!clean) return;
    onSendMessage?.(clean);
    setDraft('');
    inputRef.current?.focus();
  };

  return (
    <>
      {/* Kapalıyken Gelen Mesaj İçin 2 Saniyelik Kısa Üst Önizleme Toast'ı */}
      {!open && previewToast && (
        <button
          type="button"
          onClick={onOpen}
          className="fixed top-14 left-1/2 -translate-x-1/2 z-40 glass-strong rounded-full px-3.5 py-1.5 max-w-[86vw] flex items-center gap-2 text-xs shadow-xl border-white/20"
        >
          <span
            className="w-5 h-5 rounded-full grid place-items-center font-bold text-[10px] text-white shrink-0"
            style={{ backgroundColor: previewToast.avatarColor || '#245c4a' }}
          >
            {(previewToast.senderName || '?')[0]?.toUpperCase()}
          </span>
          <span className="truncate text-white/90">
            <strong className="text-emerald-200">{previewToast.senderName}:</strong>{' '}
            {previewToast.text}
          </span>
        </button>
      )}

      {/* Köşede Yer Kaplamayan Kompakt Sohbet Butonu */}
      <button
        type="button"
        onClick={open ? onClose : onOpen}
        className="glass rounded-full p-2.5 text-white/85 hover:text-white active:scale-95 relative"
        aria-label="Masa Sohbeti"
        title="Masa Sohbeti"
      >
        <MessageSquare className="w-4 h-4" />
        {unreadCount > 0 && (
          <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white font-extrabold text-[10px] grid place-items-center shadow">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      {/* Açılır Yarı Saydam (.glass) Mobil Klavye Uyumlu Sohbet Çekmecesi */}
      {open && (
        <div
          className="fixed inset-0 z-50 bg-black/55 flex items-end justify-center"
          style={{ paddingBottom: keyboardOffset > 0 ? `${keyboardOffset}px` : undefined }}
          onClick={onClose}
        >
          <div
            className="glass-strong w-full max-w-[480px] rounded-t-2xl p-3.5 h-[56dvh] max-h-[440px] flex flex-col shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-2.5 border-b border-white/10">
              <div className="flex items-center gap-2">
                <MessageSquare className="w-4 h-4 text-emerald-300" />
                <h3 className="font-serif text-base">Masa Sohbeti</h3>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="glass rounded-lg p-1.5 text-white/75 hover:text-white"
                aria-label="Sohbeti Kapat"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="thin-scroll flex-1 py-2.5 space-y-2 pr-1">
              {messages.length === 0 ? (
                <div className="h-full grid place-items-center text-center text-xs text-white/50 px-6">
                  Henüz mesaj yok. Masadaki oyunculara mesaj yazabilirsiniz.
                </div>
              ) : (
                messages.map((msg) => {
                  const isMine =
                    (myUserId && msg.senderId === myUserId) ||
                    (mySeat !== null &&
                      mySeat !== undefined &&
                      msg.senderSeat === mySeat &&
                      msg.isLocal);

                  return (
                    <div
                      key={msg.id}
                      className={`flex flex-col ${
                        isMine ? 'items-end' : 'items-start'
                      }`}
                    >
                      {!isMine && (
                        <span className="text-[10px] text-white/60 ml-1 mb-0.5 font-medium">
                          {msg.senderName}
                        </span>
                      )}
                      <div
                        className={`max-w-[80%] rounded-2xl px-3 py-1.5 text-xs leading-relaxed break-words ${
                          isMine
                            ? 'bg-emerald-400/25 border border-emerald-300/30 text-white rounded-br-sm'
                            : 'glass text-white/95 rounded-bl-sm'
                        }`}
                      >
                        {msg.text}
                      </div>
                    </div>
                  );
                })
              )}
              <div ref={listEndRef} />
            </div>

            <form onSubmit={handleSubmit} className="pt-2 border-t border-white/10 flex gap-2">
              <input
                ref={inputRef}
                type="text"
                maxLength={240}
                placeholder="Mesaj yaz…"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                className="flex-1 bg-black/35 border border-white/15 rounded-xl px-3 py-2 text-xs text-white placeholder:text-white/40 focus:outline-none focus:border-emerald-300/70"
              />
              <button
                type="submit"
                disabled={!draft.trim()}
                className="go rounded-xl px-3.5 py-2 text-xs flex items-center gap-1 shrink-0"
                aria-label="Gönder"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Gönder</span>
              </button>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
