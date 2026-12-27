import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowUp,
  Check,
  ClipboardList,
  Copy,
  EyeOff,
  Flag,
  Lock,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Target,
  Trophy,
  Unlock,
  Volume2,
  VolumeX,
  WifiOff,
} from 'lucide-react';
import {
  SUITS,
  SUIT_NAMES,
  computeSinkCounts,
  computeTotals,
  forcedMinBid,
  formatRank,
  isRedSuit,
  legalCards,
  maxBid,
  minBid,
} from '../game/rules.js';
import { PlayingCard } from './PlayingCard.jsx';
import { HandFan } from './HandFan.jsx';
import { ScoreboardDrawer } from './ScoreboardDrawer.jsx';
import { TableChatWidget } from './TableChatDrawer.jsx';
import { sound } from '../utils/sound.js';

// Göreli koltuk koordinatları — SAAT YÖNÜNÜN TERSİ (Sağdan Sola Dönüş):
// rel = 0: Alt (Sen)
// rel = 1: Sağ / Sağ Üst (Senin sağındaki oyuncu — senden hemen sonra oynar!)
// 3'lüde rel = 2: Sol Üst (Senin solundaki oyuncu — senden önce oynar)
// 4'lüde rel = 2: Karşı/Üst, rel = 3: Sol (Senin solundaki oyuncu — senden önce oynar)
const FROM_VECTORS = {
  3: [
    [0, 155],
    [145, -105],
    [-145, -105],
  ],
  4: [
    [0, 155],
    [165, -20],
    [0, -155],
    [-165, -20],
  ],
};

const TABLE_SPOTS = {
  3: [
    [0, 44, -2],
    [48, -28, 7],
    [-48, -28, -8],
  ],
  4: [
    [0, 56, -2],
    [64, 0, 8],
    [0, -56, 3],
    [-64, 0, -9],
  ],
};

const SWEEP_VECTORS = {
  3: [
    [0, 175],
    [145, -145],
    [-145, -145],
  ],
  4: [
    [0, 175],
    [155, -125],
    [0, -175],
    [-155, -125],
  ],
};

export function GameTable({
  room,
  players = [],
  state,
  mySeat = 0,
  currentUserId,
  isPractice = false,
  chatMessages = [],
  chatOpen = false,
  unreadChatCount = 0,
  chatPreviewToast = null,
  onOpenChat,
  onCloseChat,
  onSendChatMessage,
  onResolveNoFace,
  onPlaceBid,
  onSelectTrump,
  onBuryCards,
  onTakeKitty,
  onPlayCard,
  onNextRound,
  onFinishMatch,
  onLeave,
  busy = false,
}) {
  const [selectedIds, setSelectedIds] = useState([]);
  const [showYazboz, setShowYazboz] = useState(false);
  const [copied, setCopied] = useState(false);
  const [muted, setMuted] = useState(sound.muted);
  const [sweeping, setSweeping] = useState(false);
  const [nowTs, setNowTs] = useState(Date.now());
  const [redealBannerText, setRedealBannerText] = useState('');

  const prevTrickLenRef = useRef(0);
  const prevTurnKeyRef = useRef('');
  const prevPhaseRef = useRef('');
  const prevRedealKeyRef = useRef(`${state?.round || 0}-${state?.redealCount || 0}`);

  const n = state?.n || room?.mode || 3;
  const viewSeat = mySeat !== null && mySeat >= 0 ? mySeat : 0;
  const isHost = isPractice || room?.host_id === currentUserId;
  const isFinished =
    room?.status === 'finished' ||
    Boolean(state?.isMatchOver && room?.recorded_match_id);

  const toRel = (seat) => (seat - viewSeat + n) % n;

  const playerBySeat = (seat) =>
    players.find((p) => p.seat === seat) || {
      seat,
      display_name: `Oyuncu ${seat + 1}`,
      avatar_color: '#245c4a',
      is_bot: false,
    };

  // Bağlantı rozetleri için 10 saniyede bir zaman kontrolü
  useEffect(() => {
    const t = setInterval(() => setNowTs(Date.now()), 10000);
    return () => clearInterval(t);
  }, []);

  // Faz/el değiştiğinde seçili kartları temizle
  useEffect(() => {
    setSelectedIds([]);
  }, [state?.phase, state?.round, state?.redealCount]);

  // Herkes pas geçip ihale kalacak kişiye (staySeat) 7/5'ten kaldığında net bildirim göster
  const prevTrumpStayedKeyRef = useRef('');
  useEffect(() => {
    if (!state) return;
    const key = `${state.round}-${state.redealCount}-${state.phase}`;
    if (
      state.phase === 'trump' &&
      state.stayedByAllPass &&
      prevTrumpStayedKeyRef.current !== key
    ) {
      prevTrumpStayedKeyRef.current = key;
      const who =
        state.bidder === viewSeat
          ? 'sana'
          : `${playerBySeat(state.bidder).display_name} oyuncusuna`;
      setRedealBannerText(`Herkes pas geçti — İhale ${state.high}'den ${who} kaldı!`);
      const timer = setTimeout(() => setRedealBannerText(''), 2800);
      return () => clearTimeout(timer);
    }
  }, [state?.round, state?.redealCount, state?.phase, state?.stayedByAllPass, state?.bidder, state?.high, viewSeat]);

  // Harfsiz el bozma veya herkes pas nedeniyle yeniden dağıtım olduğunda 2.5 sn bildirim
  useEffect(() => {
    const rc = state?.redealCount || 0;
    const key = `${state?.round || 0}-${rc}`;
    if (key !== prevRedealKeyRef.current) {
      prevRedealKeyRef.current = key;
      if (rc > 0) {
        const reason = state?.lastRedealReason;
        const msg =
          reason?.type === 'no_face'
            ? `${playerBySeat(reason.seat).display_name}'in elinde harf olmadığı için el yeniden dağıtılıyor...`
            : 'Herkes pas geçti — el yeniden dağıtılıyor...';
        setRedealBannerText(msg);
        sound.playCardSnap();
        const timer = setTimeout(() => setRedealBannerText(''), 2500);
        return () => clearTimeout(timer);
      }
    }
  }, [state?.round, state?.redealCount, state?.lastRedealReason, players]);

  // Ses efektleri ve el toplama (sweep) animasyonu tetikleyicisi
  useEffect(() => {
    if (!state) return;

    const trickLen = state.trick?.length || 0;
    if (trickLen > prevTrickLenRef.current) {
      const latest = state.trick[trickLen - 1];
      const leadSuit = state.trick[0]?.c?.s;
      if (latest?.c?.s === state.trump && trickLen > 1 && leadSuit !== state.trump) {
        sound.playTrumpCut();
      } else {
        sound.playCardSnap();
      }
    }
    prevTrickLenRef.current = trickLen;

    if (state.phase === 'play' && trickLen === n) {
      const sweepTimer = setTimeout(() => {
        setSweeping(true);
        if (state.trickWinner === viewSeat) {
          sound.playTrickWin();
        }
      }, 740);
      return () => {
        clearTimeout(sweepTimer);
        setSweeping(false);
      };
    } else {
      setSweeping(false);
    }
  }, [state?.trick?.length, state?.phase, n, state?.trump, state?.trickWinner, viewSeat]);

  // El bittiğinde batma veya kazanma sesi; sıra bana geldiğinde bildirim sesi
  useEffect(() => {
    if (!state) return;

    if (state.phase === 'done' && prevPhaseRef.current !== 'done') {
      const minSafe = n === 3 ? 2 : 1;
      const myWon = state.won?.[viewSeat] ?? 0;
      const iSank =
        viewSeat === state.bidder ? myWon < state.high : myWon < minSafe;
      if (iSank) {
        sound.playSink();
      } else {
        sound.playTrickWin();
      }
    }
    prevPhaseRef.current = state.phase;

    const myActiveTurn =
      (['no_face_check', 'bid', 'play'].includes(state.phase) &&
        state.turn === viewSeat &&
        (state.trick?.length || 0) < n) ||
      (['trump', 'bury'].includes(state.phase) && state.bidder === viewSeat);

    const turnKey = `${state.round}-${state.redealCount}-${state.phase}-${state.turn}-${state.trick?.length || 0}`;
    if (myActiveTurn && prevTurnKeyRef.current !== turnKey) {
      sound.playTurnPing();
    }
    prevTurnKeyRef.current = turnKey;
  }, [state, viewSeat, n]);

  const myHand = state?.myHand || [];
  const isMyPlayTurn =
    state?.phase === 'play' &&
    state?.turn === viewSeat &&
    (state?.trick?.length || 0) < n;
  const isBurying = state?.phase === 'bury' && state?.bidder === viewSeat;

  const allowedIds = useMemo(() => {
    if (!isMyPlayTurn || !state) return [];
    const pseudoState = {
      ...state,
      hands: Array.from({ length: n }, (_, i) => (i === viewSeat ? myHand : [])),
    };
    return legalCards(pseudoState, viewSeat).map((c) => c.id);
  }, [isMyPlayTurn, state, n, viewSeat, myHand]);

  const handleToggleCard = (cardId) => {
    if (isBurying) {
      setSelectedIds((prev) =>
        prev.includes(cardId)
          ? prev.filter((id) => id !== cardId)
          : prev.length < 4
            ? [...prev, cardId]
            : prev
      );
    } else {
      setSelectedIds([cardId]);
    }
  };

  const handlePlayCard = (cardId) => {
    if (!allowedIds.includes(cardId)) return;
    setSelectedIds([]);
    onPlayCard?.(cardId);
  };

  const selectedPlayableCard = useMemo(() => {
    if (!isMyPlayTurn || !selectedIds.length) return null;
    const cid = selectedIds[0];
    if (!allowedIds.includes(cid)) return null;
    return myHand.find((c) => c.id === cid) || null;
  }, [isMyPlayTurn, selectedIds, allowedIds, myHand]);

  const handleCopyInvite = async () => {
    const code = room?.code || 'PRATİK';
    const text = isPractice
      ? code
      : `${window.location.origin}/room/${code}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore
    }
  };

  const staySeat =
    state?.staySeat !== undefined
      ? state.staySeat
      : (room?.settings?.forceLastBidderMin ?? state?.settings?.forceLastBidderMin) !== false
        ? (state?.round || 0) % n
        : null;

  const seatBadgeText = (seat) => {
    if (!state) return '';
    if (state.phase === 'no_face_check') {
      return seat === staySeat ? `${forcedMinBid(n)} Adayı` : 'Hazırlık';
    }
    if (state.phase === 'bid') {
      const b = state.bids?.[seat] ?? state.bids?.[String(seat)];
      if (b) return String(b);
      if (state.turn === seat) return 'Düşünüyor…';
      if (seat === staySeat && (state.high || 0) === 0) {
        return `${forcedMinBid(n)} Kalır`;
      }
      return 'Bekliyor';
    }
    const tricks = state.won?.[seat] || 0;
    if (seat === state.bidder) {
      return `${tricks} / ${state.high}`;
    }
    return `${tricks} el`;
  };

  const isPlayerDisconnected = (p) => {
    if (isPractice || !p || p.is_bot || !p.last_seen_at) return false;
    return nowTs - new Date(p.last_seen_at).getTime() > 38000;
  };

  // Ekranda sol -> orta -> sağ yerleşimi:
  // Saat yönünün tersine dönmesi için SAĞ koltukta rel=1 (senden sonraki), SOL koltukta rel=n-1 (senden önceki) oturur!
  const opponentSeats = useMemo(() => {
    const rels = n === 3 ? [2, 1] : [3, 2, 1];
    return rels.map((rel) => (viewSeat + rel) % n);
  }, [n, viewSeat]);

  // Toplam puanlar ve batma sayıları YALNIZCA maç resmi olarak bittiğinde mevcuttur
  const finalHistory = isFinished ? state?.history || [] : [];
  const finalTotals = useMemo(
    () => (isFinished ? computeTotals(finalHistory, n) : []),
    [isFinished, finalHistory, n]
  );
  const finalSinks = useMemo(
    () => (isFinished ? computeSinkCounts(finalHistory, n) : []),
    [isFinished, finalHistory, n]
  );

  const completedRoundsCount =
    state?.completedRoundsCount ?? finalHistory.length ?? 0;

  const roundLabel = room?.max_rounds
    ? `El ${(state?.round || 0) + 1} / ${room.max_rounds}`
    : `El ${(state?.round || 0) + 1} • Ucu Açık`;

  const activeSeat =
    state?.phase === 'trump' || state?.phase === 'bury' || state?.phase === 'reveal'
      ? state?.bidder
      : state?.turn;

  const winnerRel =
    state?.trickWinner !== null && state?.trickWinner !== undefined
      ? toRel(state.trickWinner)
      : 0;

  return (
    <main className="felt safe-shell h-full w-full max-w-[480px] mx-auto flex flex-col relative overflow-hidden sm:border-x sm:border-white/10 sm:shadow-2xl">
      {/* ÜST İNCE ŞIK BAR */}
      <header className="flex items-center justify-between gap-1.5 px-2.5 py-1.5 text-xs z-20">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onLeave}
            className="glass rounded-lg p-2 text-white/85 hover:text-white active:scale-95"
            aria-label="Masadan Ayrıl"
            title="Lobiye Dön"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>

          {!isPractice ? (
            <button
              type="button"
              onClick={handleCopyInvite}
              className="glass rounded-lg px-2.5 py-1.5 flex items-center gap-1.5 font-semibold tracking-wider text-[11px] hover:bg-white/10"
              title="Davet linkini kopyala"
            >
              <span>{room?.code}</span>
              {copied ? (
                <Check className="w-3.5 h-3.5 text-emerald-300" />
              ) : (
                <Copy className="w-3.5 h-3.5 text-white/65" />
              )}
            </button>
          ) : (
            <span className="glass rounded-lg px-2.5 py-1.5 font-semibold text-[11px] text-emerald-200">
              Pratik Masa
            </span>
          )}
        </div>

        <div className="glass rounded-full px-3 py-1 font-semibold text-[11px] text-white/90 whitespace-nowrap">
          {roundLabel}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setMuted(sound.toggleMute())}
            className="glass rounded-lg p-2 text-white/85 hover:text-white"
            aria-label={muted ? 'Sesi Aç' : 'Sesi Kapat'}
          >
            {muted ? <VolumeX className="w-4 h-4 text-white/50" /> : <Volume2 className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={() => setShowYazboz(true)}
            className="glass rounded-lg px-2.5 py-1.5 flex items-center gap-1 font-semibold text-white/90 hover:bg-white/10"
          >
            <ClipboardList className="w-3.5 h-3.5" />
            <span>Yazboz</span>
          </button>
        </div>
      </header>

      {copied && (
        <div className="absolute top-12 left-3 z-50 go rounded-lg px-2.5 py-1 text-[11px] shadow-lg">
          Davet linki kopyalandı!
        </div>
      )}

      {/* RAKİP KOLTUKLAR */}
      <div className="grid grid-cols-3 gap-1.5 px-2.5 pt-0.5 z-10">
        {opponentSeats.map((seat, idx) => {
          const p = playerBySeat(seat);
          const isTurn = activeSeat === seat && state?.phase !== 'done';
          const count = state?.handCounts?.[seat] ?? 0;
          const disconnected = isPlayerDisconnected(p);
          const colClass =
            n === 3
              ? idx === 0
                ? 'col-start-1'
                : 'col-start-3'
              : '';

          return (
            <div
              key={seat}
              className={`glass rounded-xl p-2 relative transition-all ${colClass} ${
                isTurn ? 'seat-active' : ''
              }`}
            >
              <div className="flex items-center gap-1.5 min-w-0">
                <span
                  className="w-7 h-7 rounded-full grid place-items-center font-bold text-xs shrink-0 text-white shadow-inner"
                  style={{ backgroundColor: p.avatar_color || '#245c4a' }}
                >
                  {(p.display_name || '?')[0]?.toUpperCase()}
                </span>
                <div className="min-w-0 leading-tight">
                  <p className="text-[11px] font-medium truncate text-white/90">
                    {p.display_name}
                  </p>
                  <p className="text-xs font-extrabold text-emerald-200 truncate">
                    {seatBadgeText(seat)}
                  </p>
                </div>
              </div>

              <div className="flex items-center justify-between mt-1.5">
                <div className="flex items-center pl-1 overflow-hidden">
                  {Array.from({ length: Math.min(count, 10) }).map((_, ci) => (
                    <span
                      key={ci}
                      className="w-2 h-3.5 -ml-[3px] first:ml-0 rounded-[2px] card-back !border-[1px]"
                    />
                  ))}
                </div>
                <span className="text-[10px] text-white/60 font-medium ml-1 shrink-0">
                  {count}
                </span>
              </div>

              {staySeat === seat &&
                ['no_face_check', 'bid'].includes(state?.phase) &&
                (state?.high || 0) === 0 && (
                  <div className="mt-1 flex items-center justify-center gap-1 text-[10px] font-bold text-emerald-200 bg-emerald-400/15 border border-emerald-300/25 rounded-md px-1.5 py-0.5">
                    <Target className="w-2.5 h-2.5 shrink-0" />
                    <span className="truncate">Pas Kalırsa: {forcedMinBid(n)}</span>
                  </div>
                )}

              {disconnected && (
                <div className="mt-1 flex items-center gap-1 text-[10px] text-amber-200/90 bg-black/35 rounded px-1.5 py-0.5">
                  <WifiOff className="w-2.5 h-2.5 shrink-0" />
                  <span className="truncate">Bağlanıyor...</span>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* İHALE SIRASINDA DÖNÜŞ YÖNÜ & KİME KALACAĞI BİLGİ ŞERİDİ */}
      {(state?.trump === null || state?.trump === undefined) &&
        ['no_face_check', 'bid'].includes(state?.phase) && (
          <div className="flex justify-center items-center gap-1.5 px-3 pt-1.5 z-10">
            <div className="glass rounded-full px-3 py-1 text-[11px] flex items-center gap-1.5 text-white/85">
              <RotateCcw className="w-3 h-3 text-emerald-300 shrink-0" />
              <span>Sağdan Döner</span>
              {staySeat !== null && (state?.high || 0) === 0 && (
                <>
                  <span className="text-white/30">•</span>
                  <span>
                    Pas kalırsa <strong>{forcedMinBid(n)}</strong>:{' '}
                    <strong className="text-emerald-200">
                      {staySeat === viewSeat
                        ? 'Sana Kalır'
                        : playerBySeat(staySeat).display_name}
                    </strong>
                  </span>
                </>
              )}
            </div>
          </div>
        )}

      {/* KOZ + İHALE + KOZ KIRILDI/KİLİTLİ MİNİ ROZETİ */}
      {state?.trump !== null && state?.trump !== undefined && (
        <div className="flex justify-center items-center gap-1.5 px-3 pt-1.5 z-10">
          <div className="glass rounded-full px-3 py-1 text-xs flex items-center gap-2">
            <span className="font-semibold">
              Koz{' '}
              <strong className={isRedSuit(state.trump) ? 'text-rose-300' : 'text-white'}>
                {SUITS[state.trump]} {SUIT_NAMES[state.trump]}
              </strong>
            </span>
            <span className="text-white/30">•</span>
            <span>
              İhale <strong>{state.high}</strong> ({playerBySeat(state.bidder).display_name})
            </span>
          </div>

          <div
            className={`glass rounded-full px-2.5 py-1 text-[11px] font-semibold flex items-center gap-1 ${
              state.broken ? 'text-emerald-200' : 'text-white/65'
            }`}
          >
            {state.broken ? (
              <>
                <Unlock className="w-3 h-3 text-emerald-300" />
                <span>Koz Kırıldı</span>
              </>
            ) : (
              <>
                <Lock className="w-3 h-3 text-white/60" />
                <span>Koz Kilitli</span>
              </>
            )}
          </div>
        </div>
      )}

      {/* ORTA ÇUHA SAHNESİ */}
      <section className="flex-1 min-h-0 relative flex items-center justify-center px-3">
        {redealBannerText && (
          <div className="glass-strong absolute top-3 rounded-2xl px-4 py-2 text-xs font-semibold text-emerald-200 z-40 shadow-xl text-center max-w-[90%]">
            {redealBannerText}
          </div>
        )}

        {/* 3'lü Modda Kapalı Yer Kartları */}
        {n === 3 &&
          ['bid', 'trump', 'bury'].includes(state?.phase) &&
          !(viewSeat === state?.turn && state?.phase === 'bid') &&
          !(viewSeat === state?.bidder && state?.phase === 'trump') && (
            <div className="absolute top-3 flex items-center gap-1.5 glass rounded-full px-3 py-1 text-[11px] text-white/75">
              <div className="flex">
                {[0, 1, 2, 3].map((k) => (
                  <span
                    key={k}
                    className="w-3 h-4 -ml-1 first:ml-0 rounded-[2px] card-back !border-[1px]"
                  />
                ))}
              </div>
              <span>Yerde 4 kapalı kart</span>
            </div>
          )}

        {/* MASAYA ATILAN KARTLAR + KAZANANA SÜPÜRÜLME ANİMASYONU */}
        <div
          className={`relative w-56 h-48 flex items-center justify-center ${
            sweeping ? 'sweep-to-winner' : ''
          }`}
          style={
            sweeping
              ? {
                  '--wx': `${SWEEP_VECTORS[n][winnerRel][0]}px`,
                  '--wy': `${SWEEP_VECTORS[n][winnerRel][1]}px`,
                }
              : undefined
          }
        >
          {(state?.trick || []).map(({ p, c }) => {
            const rel = toRel(p);
            const [sx, sy, rot] = TABLE_SPOTS[n][rel];
            const [fx, fy] = FROM_VECTORS[n][rel];
            return (
              <div
                key={c.id}
                className="absolute"
                style={{
                  transform: `translate(${sx}px, ${sy}px) rotate(${rot}deg)`,
                }}
              >
                <PlayingCard
                  card={c}
                  className="fly-in"
                  style={{
                    '--fx': `${fx}px`,
                    '--fy': `${fy}px`,
                    '--rot': '0deg',
                  }}
                />
              </div>
            );
          })}
        </div>

        {/* HARFSİZ EL (SADECE SAYI GELİRSE EL BOZMA) MODALI */}
        {state?.phase === 'no_face_check' &&
          (state.turn === viewSeat ? (
            <div className="glass-strong rounded-2xl p-4 text-center w-[90%] max-w-sm z-30 shadow-2xl">
              <div className="w-10 h-10 rounded-full bg-white/10 grid place-items-center mx-auto mb-2">
                <RefreshCw className="w-5 h-5 text-emerald-200" />
              </div>
              <p className="font-serif text-base mb-1">
                Elinde hiç harf yok (sadece sayı).
              </p>
              <p className="text-xs text-white/70 mb-3.5">
                Eli bozmak ister misin? (El sayacı artmadan yeni kart dağıtılır.)
              </p>
              <div className="space-y-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onResolveNoFace?.(true)}
                  className="go rounded-xl w-full py-2.5 text-sm"
                >
                  Eli Boz (Yeniden Dağıt)
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onResolveNoFace?.(false)}
                  className="glass rounded-xl w-full py-2.5 text-xs font-semibold text-white/85 hover:bg-white/10"
                >
                  Devam Et
                </button>
              </div>
            </div>
          ) : (
            <div className="glass rounded-full px-4 py-2 text-xs font-medium text-white/85">
              Dağıtılan eller kontrol ediliyor…
            </div>
          ))}

        {/* İHALE AŞAMASI */}
        {state?.phase === 'bid' &&
          (state.turn === viewSeat ? (
            (() => {
              const stayRuleOn = staySeat !== null && staySeat !== undefined;
              const stayBidVal = forcedMinBid(n);
              const stayOwnerName =
                staySeat === viewSeat
                  ? 'Sana'
                  : `${playerBySeat(staySeat).display_name} oyuncusuna`;

              return (
                <div className="glass-strong rounded-2xl p-4 text-center w-[90%] max-w-sm z-30 shadow-2xl">
                  <p className="font-serif text-base mb-0.5">
                    {state.high > 0
                      ? `En Yüksek İhale: ${state.high} (${playerBySeat(state.bidder).display_name})`
                      : stayRuleOn && staySeat === viewSeat
                        ? `İlk Söz Sende — İhaleye Gir (Min ${minBid(n)})`
                        : `İhaleye Gir (Min ${minBid(n)})`}
                  </p>
                  <p className="text-xs text-white/65 mb-3">
                    {state.high === 0 && stayRuleOn && staySeat === viewSeat
                      ? `Pas dersen söz hakkın biter; ancak diğer herkes de pas derse ihale ${stayBidVal}'den sana kalır.`
                      : state.high === 0 && stayRuleOn
                        ? `Pas dersen söz hakkın biter. Herkes pas derse ihale ${stayBidVal}'den ${stayOwnerName} kalır.`
                        : 'İhaleyi yükseltebilir veya Pas diyerek çekilebilirsin (Pas dersen tekrar söz gelmez).'}
                  </p>
                  <div className="grid grid-cols-5 gap-1.5">
                    {Array.from(
                      {
                        length:
                          maxBid(n) -
                          Math.max(minBid(n), (state.high || 0) + 1) +
                          1,
                      },
                      (_, idx) =>
                        Math.max(minBid(n), (state.high || 0) + 1) + idx
                    ).map((val) => (
                      <button
                        key={val}
                        type="button"
                        disabled={busy}
                        onClick={() => onPlaceBid?.(val)}
                        className="glass rounded-xl py-2.5 font-bold text-sm hover:bg-white/15 active:scale-95"
                      >
                        {val}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => onPlaceBid?.(0)}
                    className="go rounded-xl w-full py-2.5 mt-2.5 text-sm"
                  >
                    Pas Geç
                  </button>
                </div>
              );
            })()
          ) : (
            <div className="glass rounded-2xl px-4 py-2.5 text-xs font-medium text-white/90 text-center space-y-1">
              <p>
                <strong>{playerBySeat(state.turn).display_name}</strong> ihale düşünüyor…
              </p>
              {staySeat !== null && (state.high || 0) === 0 && (
                <p className="text-[11px] text-emerald-200/90">
                  Herkes pas derse {forcedMinBid(n)}’den{' '}
                  <strong>
                    {staySeat === viewSeat
                      ? 'Sana'
                      : playerBySeat(staySeat).display_name}
                  </strong>{' '}
                  alır
                </p>
              )}
            </div>
          ))}

        {/* KOZ SEÇİMİ AŞAMASI */}
        {state?.phase === 'trump' &&
          (state.bidder === viewSeat ? (
            <div className="glass-strong rounded-2xl p-4 text-center w-[90%] max-w-sm z-30 shadow-2xl">
              <p className="font-serif text-base mb-1">
                {state.stayedByAllPass
                  ? `İhale ${state.high}'den Sana Kaldı — Kozu Seç`
                  : `Kozu Seç (${state.high} İhale)`}
              </p>
              <p className="text-xs text-white/65 mb-3">
                {n === 3
                  ? 'Yerdeki 4 kapalı kartı görmeden önce kozu belirle.'
                  : 'Bu elin koz rengini belirle.'}
              </p>
              <div className="grid grid-cols-4 gap-2">
                {[0, 1, 2, 3].map((suit) => (
                  <button
                    key={suit}
                    type="button"
                    disabled={busy}
                    onClick={() => onSelectTrump?.(suit)}
                    className={`playing-card !w-full !h-20 flex flex-col items-center justify-center gap-0.5 hover:scale-[1.03] active:scale-95 transition-transform ${
                      isRedSuit(suit) ? 'red' : ''
                    }`}
                  >
                    <span className="text-3xl leading-none">{SUITS[suit]}</span>
                    <span className="text-[11px] font-sans font-bold tracking-tight">
                      {SUIT_NAMES[suit]}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="glass rounded-full px-4 py-2 text-xs font-medium text-white/90">
              <strong>{playerBySeat(state.bidder).display_name}</strong> kozu seçiyor…
            </div>
          ))}

        {/* BAŞKASI KART GÖMERKEN BİLGİ */}
        {state?.phase === 'bury' && state.bidder !== viewSeat && (
          <div className="glass rounded-full px-4 py-2 text-xs font-medium text-white/90">
            <strong>{playerBySeat(state.bidder).display_name}</strong> elinden 4 kart gömüyor…
          </div>
        )}

        {/* YERDEKİ 4 KARTIN AÇILMA VİTRİNİ (REVEAL - 4.5 SN GERİ SAYIM) */}
        {n === 3 && state?.phase === 'reveal' && (
          <div className="glass-strong rounded-2xl p-4 text-center w-[92%] max-w-sm z-30 shadow-2xl">
            <p className="text-xs uppercase tracking-wider text-emerald-200 font-semibold mb-1">
              Yerdeki 4 Kart Açıldı
            </p>
            <p className="text-xs text-white/70 mb-3">
              Bu 4 kart{' '}
              <strong>{playerBySeat(state.bidder).display_name}</strong> oyuncusunun eline geçiyor
            </p>

            <div className="flex justify-center gap-2 my-2">
              {(state.kitty || []).map((c, idx) => (
                <PlayingCard
                  key={c.id}
                  card={c}
                  className="fly-in"
                  style={{
                    '--fx': '0px',
                    '--fy': '-24px',
                    animationDelay: `${idx * 60}ms`,
                  }}
                />
              ))}
            </div>

            <div className="w-full h-1.5 bg-white/15 rounded-full overflow-hidden mt-3.5">
              <div
                key={`${state.round}-${state.redealCount}-reveal`}
                className="h-full bg-emerald-300 countdown-bar"
              />
            </div>

            {state.bidder === viewSeat && (
              <button
                type="button"
                disabled={busy}
                onClick={onTakeKitty}
                className="go rounded-xl w-full py-2.5 mt-3 text-sm"
              >
                Eline Al & Başla
              </button>
            )}
          </div>
        )}

        {/* EL SONU (SKORLAR GİZLİ) & RESMİ MAÇ BİTİŞİ (TÜM YAZBOZ VE SKORLAR AÇIK) */}
        {(state?.phase === 'done' || isFinished) && (
          <div className="glass-strong rounded-2xl p-4 w-[92%] max-w-sm z-30 shadow-2xl">
            {isFinished ? (
              (() => {
                const ranked = players
                  .slice(0, n)
                  .map((p) => ({
                    ...p,
                    total: finalTotals[p.seat] || 0,
                    sinks: finalSinks[p.seat] || 0,
                  }))
                  .sort((a, b) => b.total - a.total);

                const winner = ranked[0];

                return (
                  <>
                    <div className="flex items-center justify-center gap-2 text-emerald-200 mb-0.5">
                      <Trophy className="w-5 h-5" />
                      <h3 className="font-serif text-xl">
                        Kazanan: {winner?.display_name}
                      </h3>
                    </div>
                    <p className="text-center text-xs text-white/65 mb-3">
                      {finalHistory.length} el tamamlandı • Gizli Yazboz ve genel puanlar açıldı
                    </p>

                    <div className="space-y-1.5 mb-3">
                      {ranked.map((p, idx) => (
                        <div
                          key={p.seat}
                          className={`flex items-center justify-between rounded-xl px-3 py-2 text-sm ${
                            idx === 0
                              ? 'bg-emerald-400/15 border border-emerald-300/35'
                              : 'bg-white/5'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="font-extrabold text-xs w-5 text-white/75">
                                #{idx + 1}
                              </span>
                              <span className="font-semibold truncate">
                                {p.display_name}
                              </span>
                            </div>
                            <p className="text-[11px] text-white/55 ml-7">
                              {p.sinks > 0 ? `${p.sinks} kez battı` : 'Hiç batmadı'}
                            </p>
                          </div>
                          <strong className="text-base shrink-0">{p.total}p</strong>
                        </div>
                      ))}
                    </div>

                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => setShowYazboz(true)}
                        className="glass rounded-xl flex-1 py-2.5 text-xs font-semibold text-emerald-200"
                      >
                        Tüm Yazboz’u Gör
                      </button>
                      <button
                        type="button"
                        onClick={onLeave}
                        className="go rounded-xl flex-1 py-2.5 text-xs"
                      >
                        Ana Lobiye Dön
                      </button>
                    </div>
                  </>
                );
              })()
            ) : (
              /* MAÇ DEVAM EDERKEN EL SONU: YALNIZCA BU ELİN ALINAN EL SAYISI VE BATMA DURUMU */
              (() => {
                const bidderSeat = state?.bidder ?? 0;
                const bidVal = state?.high ?? 0;
                const minSafe = n === 3 ? 2 : 1;
                const bidderTricks = state?.won?.[bidderSeat] ?? 0;
                const bidderMadeIt = bidderTricks >= bidVal;

                return (
                  <>
                    <h3 className="font-serif text-lg text-center mb-0.5">
                      {bidderMadeIt
                        ? 'İhale Tuttu!'
                        : `${playerBySeat(bidderSeat).display_name} Battı!`}
                    </h3>
                    <p className="text-center text-xs text-white/60 mb-3">
                      {(state?.round || 0) + 1}. El Sonucu • İhale {bidVal}{' '}
                      {state?.trump !== null && state?.trump !== undefined
                        ? SUITS[state.trump]
                        : ''}
                    </p>

                    <div className="space-y-1.5 mb-2.5 text-sm">
                      {players.slice(0, n).map((p) => {
                        const rWon = state?.won?.[p.seat] ?? 0;
                        const isBidder = p.seat === bidderSeat;
                        const sank = isBidder ? rWon < bidVal : rWon < minSafe;

                        return (
                          <div
                            key={p.seat}
                            className="flex items-center justify-between bg-white/5 rounded-xl px-3 py-1.5"
                          >
                            <span className="font-semibold truncate mr-2">
                              {p.display_name}
                              {isBidder && (
                                <span className="text-xs text-white/55 ml-1">
                                  (İhaleci)
                                </span>
                              )}
                            </span>
                            <div className="flex items-center gap-2 shrink-0">
                              <span className="text-xs text-white/80 font-medium">
                                {rWon} el
                              </span>
                              <span
                                className={`text-[11px] font-bold px-2 py-0.5 rounded-md ${
                                  sank
                                    ? 'bg-rose-500/20 text-rose-300'
                                    : 'bg-emerald-400/15 text-emerald-200'
                                }`}
                              >
                                {sank ? 'Battı' : isBidder ? 'Tuttu' : 'Kurtardı'}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    <p className="text-[11px] text-white/50 text-center flex items-center justify-center gap-1 mb-3">
                      <EyeOff className="w-3 h-3" />
                      <span>Genel toplam puanlar maç bitene kadar gizlidir</span>
                    </p>

                    <button
                      type="button"
                      disabled={busy}
                      onClick={onNextRound}
                      className="go rounded-xl w-full py-3 text-sm"
                    >
                      Yeni El Dağıt
                    </button>

                    {isHost && !room?.max_rounds && completedRoundsCount >= 1 && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={onFinishMatch}
                        className="glass rounded-xl w-full py-2.5 mt-2 text-xs font-semibold text-emerald-200 flex items-center justify-center gap-1.5 hover:bg-white/10"
                      >
                        <Flag className="w-3.5 h-3.5" />
                        Masayı Bitir & Rekorlara İşle
                      </button>
                    )}
                  </>
                );
              })()
            )}
          </div>
        )}
      </section>

      {/* ALT DURUM ÇUBUĞU + KOMPAKT MASA SOHBETİ (CHAT) BUTONU */}
      <div className="px-3 flex items-center justify-between gap-2 relative z-20">
        <div
          className={`glass rounded-xl px-3 py-1.5 flex items-center gap-2 text-xs transition-all ${
            activeSeat === viewSeat && state?.phase !== 'done' ? 'seat-active' : ''
          }`}
        >
          <span
            className="w-6 h-6 rounded-full grid place-items-center font-bold text-[11px]"
            style={{ backgroundColor: playerBySeat(viewSeat).avatar_color || '#245c4a' }}
          >
            {(playerBySeat(viewSeat).display_name || 'S')[0]?.toUpperCase()}
          </span>
          <div>
            <span className="font-semibold">{playerBySeat(viewSeat).display_name}: </span>
            <strong className="text-emerald-200">{seatBadgeText(viewSeat)}</strong>
            {isBurying && (
              <span className="ml-2 text-white/75">
                • Gömülecek: <strong>{selectedIds.length}/4</strong>
              </span>
            )}
            {isMyPlayTurn && !selectedPlayableCard && (
              <span className="ml-1.5 text-emerald-200 font-semibold">
                • Yukarı sürükle veya çift dokun
              </span>
            )}
          </div>
        </div>

        {/* Kompakt Masa Sohbeti (Chat) Butonu + Çekmecesi */}
        <TableChatWidget
          messages={chatMessages}
          unreadCount={unreadChatCount}
          previewToast={chatPreviewToast}
          open={chatOpen}
          onOpen={onOpenChat}
          onClose={onCloseChat}
          onSendMessage={onSendChatMessage}
          myUserId={currentUserId}
          mySeat={viewSeat}
        />
      </div>

      {/* SEÇİLİ KARTI TEK DOKUNUŞLA MASAYA ATMA BUTONU */}
      {selectedPlayableCard && (
        <div className="px-3 pt-1.5 z-20">
          <button
            type="button"
            onClick={() => handlePlayCard(selectedPlayableCard.id)}
            className="go w-full rounded-xl py-2.5 text-sm flex items-center justify-center gap-1.5 shadow-lg"
          >
            <ArrowUp className="w-4 h-4" />
            <span>
              {SUITS[selectedPlayableCard.s]} {SUIT_NAMES[selectedPlayableCard.s]}{' '}
              {formatRank(selectedPlayableCard.r)} — Masaya At
            </span>
          </button>
        </div>
      )}

      {/* GİZLİ 4 KART GÖMME BUTONU */}
      {isBurying && (
        <div className="px-3 pt-2 z-20">
          <button
            type="button"
            disabled={selectedIds.length !== 4 || busy}
            onClick={() => {
              const ids = [...selectedIds];
              setSelectedIds([]);
              onBuryCards?.(ids);
            }}
            className="go w-full rounded-xl py-2.5 text-sm flex items-center justify-center gap-1.5 shadow-lg"
          >
            <Sparkles className="w-4 h-4" />4 Kartı Gizlice Göm ({selectedIds.length}/4)
          </button>
        </div>
      )}

      {/* 2 SATIRLI AKILLI KART YELPAZESİ */}
      <footer className="z-10">
        <HandFan
          hand={myHand}
          legalIds={allowedIds}
          isMyPlayTurn={isMyPlayTurn}
          isBurying={isBurying}
          selectedIds={selectedIds}
          onToggleSelect={handleToggleCard}
          onPlayCard={handlePlayCard}
        />
      </footer>

      {/* YAZBOZ ÇEKMECESİ */}
      <ScoreboardDrawer
        open={showYazboz}
        onClose={() => setShowYazboz(false)}
        players={players}
        state={state}
        history={finalHistory}
        mode={n}
        maxRounds={room?.max_rounds}
        settings={room?.settings || state?.settings}
        isHost={isHost}
        isFinished={isFinished}
        onFinishMatch={() => {
          setShowYazboz(false);
          onFinishMatch?.();
        }}
        busy={busy}
      />
    </main>
  );
}
