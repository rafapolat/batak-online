import React, { useState } from 'react';
import { Award, CheckCircle2, EyeOff, Flag, Lock, X } from 'lucide-react';
import { SUITS, SUIT_NAMES, computeSinkCounts, computeTotals } from '../game/rules.js';

export function ScoreboardDrawer({
  open,
  onClose,
  players = [],
  state = null,
  history = [],
  mode = 3,
  maxRounds = null,
  settings = {},
  isHost = false,
  isFinished = false,
  onFinishMatch,
  busy = false,
}) {
  const [confirmFinish, setConfirmFinish] = useState(false);

  if (!open) return null;

  const completedRoundsCount =
    state?.completedRoundsCount ?? (Array.isArray(history) ? history.length : 0);
  const currentRoundNo = (state?.round || 0) + 1;

  const totals = isFinished ? computeTotals(history, mode) : [];
  const sinkCounts = isFinished ? computeSinkCounts(history, mode) : [];
  const highest = totals.length ? Math.max(...totals) : 0;

  const playerName = (seat) =>
    players.find((p) => p.seat === seat)?.display_name || `Oyuncu ${seat + 1}`;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 flex items-end justify-center"
      onClick={onClose}
    >
      <div
        className="glass-strong w-full max-w-md rounded-t-2xl p-4 max-h-[80dvh] flex flex-col text-sm"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between pb-3 border-b border-white/10">
          <div>
            <h2 className="font-serif text-lg tracking-tight flex items-center gap-2">
              {isFinished ? (
                <Award className="w-4 h-4 text-emerald-300" />
              ) : (
                <Lock className="w-4 h-4 text-emerald-300" />
              )}
              Yazboz Tablosu
            </h2>
            <p className="text-xs text-white/60">
              {mode === 3 ? "3'lü Gömmeli" : "4'lü İhaleli"} •{' '}
              {maxRounds ? `Hedef ${maxRounds} El` : 'Ucu Açık Masa'} •{' '}
              {settings?.mustUndertrump !== false ? 'Küçük Koz Zorunlu' : 'Küçük Koz Serbest'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="glass rounded-lg p-1.5 text-white/80 hover:text-white"
            aria-label="Kapat"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* MAÇ DEVAM EDERKEN: GENEL SKOR TABLOSU KESİNLİKLE GİZLİDİR */}
        {!isFinished ? (
          <div className="my-3 space-y-3 flex-1 thin-scroll">
            <div className="glass rounded-2xl p-4 text-center border-white/15">
              <div className="w-10 h-10 rounded-full bg-white/10 grid place-items-center mx-auto mb-2">
                <EyeOff className="w-5 h-5 text-emerald-200" />
              </div>
              <p className="font-semibold text-sm text-white">
                Genel skor tablosu maç bitene kadar gizlidir
              </p>
              <p className="text-xs text-white/60 mt-1 leading-relaxed">
                Kim önde, kim geride ve geçmiş ellerin puanları rekabeti korumak için maç tamamlandığında tek seferde açılır.
              </p>
            </div>

            {/* Sadece Mevcut El Numarası ve Aktif El Bilgisi */}
            <div className="glass rounded-2xl p-3.5 space-y-2.5 text-xs">
              <div className="flex items-center justify-between border-b border-white/10 pb-2">
                <span className="text-white/65">Mevcut El</span>
                <strong className="text-white">
                  {maxRounds
                    ? `El ${currentRoundNo} / ${maxRounds}`
                    : `El ${currentRoundNo} • Ucu Açık`}
                </strong>
              </div>

              <div className="flex items-center justify-between border-b border-white/10 pb-2">
                <span className="text-white/65">Tamamlanan El Sayısı</span>
                <strong className="text-white">{completedRoundsCount}</strong>
              </div>

              <div className="flex items-center justify-between border-b border-white/10 pb-2">
                <span className="text-white/65">Aktif İhale & Koz</span>
                <strong className="text-emerald-200">
                  {state?.bidder !== null && state?.bidder !== undefined && state?.high > 0
                    ? `${state.high} İhale (${playerName(state.bidder)})${
                        state.trump !== null && state.trump !== undefined
                          ? ` • ${SUITS[state.trump]} ${SUIT_NAMES[state.trump]}`
                          : ''
                      }`
                    : 'İhale aşamasında'}
                </strong>
              </div>

              <div>
                <p className="text-white/65 mb-1.5">Bu Eldeki Anlık Alınan Eller</p>
                <div className="grid grid-cols-2 gap-1.5">
                  {players.slice(0, mode).map((p) => (
                    <div
                      key={p.seat}
                      className="bg-white/5 rounded-xl px-2.5 py-1.5 flex items-center justify-between"
                    >
                      <span className="truncate mr-1">{p.display_name}</span>
                      <strong className="text-emerald-200 shrink-0">
                        {state?.won?.[p.seat] ?? 0} el
                      </strong>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        ) : (
          /* MAÇ BİTTİĞİNDE: TÜM YAZBOZ, TOPLAM PUANLAR VE BATMA SAYILARI AÇILIR */
          <div className="thin-scroll flex-1 my-3">
            <table className="w-full text-center border-collapse">
              <thead>
                <tr className="border-b border-white/15 text-xs text-white/70">
                  <th className="py-2 px-1 text-left">El</th>
                  {players.slice(0, mode).map((p) => (
                    <th key={p.seat} className="py-2 px-1 truncate max-w-[78px]">
                      {p.display_name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {history.map((row, idx) => (
                  <tr key={idx} className="border-b border-white/5 text-xs">
                    <td className="py-2 px-1 text-left text-white/70 whitespace-nowrap">
                      #{row.round || idx + 1}{' '}
                      <span className="text-[11px] text-white/50">
                        ({row.bid}
                        {SUITS[row.trump]})
                      </span>
                    </td>
                    {row.scores.map((sc, sIdx) => {
                      const isBidder = row.bidder === sIdx;
                      const sank = row.sank?.[sIdx];
                      return (
                        <td
                          key={sIdx}
                          className={`py-2 px-1 font-semibold ${
                            sank
                              ? 'text-rose-300'
                              : isBidder
                                ? 'text-emerald-200'
                                : 'text-white/90'
                          }`}
                        >
                          {sc > 0 ? `+${sc}` : sc}
                          {isBidder && (
                            <span className="ml-0.5 text-[10px] opacity-75">★</span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t border-white/15 text-[11px] text-rose-200/85">
                  <td className="py-1.5 px-1 text-left">Batma</td>
                  {sinkCounts.map((cnt, idx) => (
                    <td key={idx} className="py-1.5 px-1 font-semibold">
                      {cnt} kez
                    </td>
                  ))}
                </tr>
                <tr className="border-t-2 border-white/25 font-extrabold text-sm">
                  <td className="py-2.5 px-1 text-left text-xs uppercase tracking-wider text-white/70">
                    Toplam
                  </td>
                  {totals.map((tot, idx) => (
                    <td
                      key={idx}
                      className={`py-2.5 px-1 ${
                        history.length > 0 && tot === highest
                          ? 'text-emerald-300'
                          : 'text-white'
                      }`}
                    >
                      {tot}
                    </td>
                  ))}
                </tr>
              </tfoot>
            </table>
          </div>
        )}

        {isHost && !isFinished && completedRoundsCount >= 1 && onFinishMatch && (
          <div className="mb-2">
            {!confirmFinish ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => setConfirmFinish(true)}
                className="w-full glass rounded-xl py-2.5 px-3 text-xs font-semibold text-emerald-200 flex items-center justify-center gap-1.5 hover:bg-white/10"
              >
                <Flag className="w-3.5 h-3.5" />
                Masayı Bitir & Rekorlara İşle
              </button>
            ) : (
              <div className="glass rounded-xl p-2.5 flex items-center justify-between gap-2">
                <span className="text-xs text-white/85">
                  Maç sonlandırılıp tüm skorlar açılsın mı?
                </span>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => setConfirmFinish(false)}
                    className="glass rounded-lg px-2.5 py-1.5 text-xs"
                  >
                    Vazgeç
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      setConfirmFinish(false);
                      onFinishMatch();
                    }}
                    className="go rounded-lg px-3 py-1.5 text-xs flex items-center gap-1"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Bitir
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        <button type="button" onClick={onClose} className="go rounded-xl w-full py-2.5">
          Kapat
        </button>
      </div>
    </div>
  );
}
