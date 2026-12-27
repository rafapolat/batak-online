export const SUITS = ['♠', '♥', '♣', '♦'].map((s) => s + '\uFE0E');
export const SUIT_RAW = ['♠', '♥', '♣', '♦'];
export const SUIT_NAMES = ['Maça', 'Kupa', 'Sinek', 'Karo'];
export const RANK_LABELS = { 11: 'J', 12: 'Q', 13: 'K', 14: 'A' };

export const DEFAULT_SETTINGS = {
  forceLastBidderMin: true, // true (varsayılan): herkes pas derse son kişiye 3'lüde 7'den (4'lüde 5'ten) kalır
  mustUndertrump: true, // true: yükseltemiyorsa bile koz atma zorunluluğu açık
};

export const isRedSuit = (suit) => suit % 2 === 1;

export const formatRank = (rank) => RANK_LABELS[rank] || String(rank);

export const cardId = (s, r) => s * 100 + r;

export const makeCard = (s, r) => ({ s, r, id: cardId(s, r) });

export const sortHand = (hand) =>
  [...hand].sort((a, b) => a.s - b.s || b.r - a.r);

// İhalenin son kişiye kalma alt sınırı (3'lü Gömmeli'de 7, 4'lü İhaleli'de 5)
export const forcedMinBid = (n) => (n === 3 ? 7 : 5);
// İhaleye kendi isteğinle girme alt sınırı (3'lü Gömmeli'de min 8, 4'lü İhaleli'de min 5)
export const minBid = (n) => (n === 3 ? 8 : 5);
export const maxBid = (n) => (n === 3 ? 16 : 13);
export const cardsPerPlayer = (n) => (n === 3 ? 16 : 13);

/**
 * Bir elde hiç harf (J=11, Q=12, K=13, A=14) olup olmadığını kontrol eder.
 * Sadece sayılardan (2..10) oluşuyorsa true döner.
 */
export function hasNoFaceCards(hand) {
  return Array.isArray(hand) && hand.length > 0 && hand.every((c) => c.r < 11);
}

export function findNoFaceSeats(hands) {
  const seats = [];
  for (let i = 0; i < (hands?.length || 0); i++) {
    if (hasNoFaceCards(hands[i])) {
      seats.push(i);
    }
  }
  return seats;
}

export function createDeck() {
  const deck = [];
  for (let s = 0; s < 4; s++) {
    for (let r = 2; r <= 14; r++) {
      deck.push(makeCard(s, r));
    }
  }
  return deck;
}

/**
 * crypto.getRandomValues + Rejection Sampling ile %100 yansız (unbiased) [0, range - 1] tam sayı üretir.
 * Modulo bias içermez; 52! permütasyonun her biri matematiksel olarak eşit olasılıklıdır.
 */
export function cryptoRandomInt(range) {
  if (!Number.isInteger(range) || range <= 0) {
    throw new Error('Geçersiz rastgele aralık.');
  }
  if (range === 1) return 0;

  const cryptoObj = globalThis.crypto;
  if (!cryptoObj || typeof cryptoObj.getRandomValues !== 'function') {
    throw new Error('Güvenli CSPRNG (crypto.getRandomValues) kullanılamıyor.');
  }

  const maxUint32Plus1 = 0x100000000; // 2^32
  const limit = maxUint32Plus1 - (maxUint32Plus1 % range);
  const buf = new Uint32Array(1);

  let val;
  do {
    cryptoObj.getRandomValues(buf);
    val = buf[0];
  } while (val >= limit);

  return val % range;
}

/**
 * Saf, dengesizleştirme/ağırlıklandırma içermeyen kriptografik Fisher-Yates karıştırma motoru.
 */
export function shuffleDeck(deck, randomIntFn = cryptoRandomInt) {
  const copy = [...deck];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = randomIntFn(i + 1);
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function dealRound({
  n = 3,
  round = 0,
  history = [],
  settings = DEFAULT_SETTINGS,
  maxRounds = null,
  redealCount = 0,
  deck = null,
  starter = null,
  randomIntFn = cryptoRandomInt,
  lastRedealReason = null,
} = {}) {
  if (n !== 3 && n !== 4) {
    throw new Error('Geçersiz oyuncu sayısı (3 veya 4 olmalı).');
  }
  const mergedSettings = { ...DEFAULT_SETTINGS, ...(settings || {}) };
  const d = deck ? [...deck] : shuffleDeck(createDeck(), randomIntFn);
  const k = cardsPerPlayer(n);
  const hands = Array.from({ length: n }, (_, i) =>
    sortHand(d.slice(i * k, (i + 1) * k))
  );
  const kitty = n === 3 ? d.slice(n * k, n * k + 4) : [];
  const stayRuleOn = mergedSettings.forceLastBidderMin !== false;
  // Her el "herkes pas derse ihalenin 7/5'ten kalacağı kişi" bir sağdaki koltuğa (+1, saat yönünün tersine) kayar.
  // İlk söz hakkı da doğrudan bu kişidedir! İster 8+ ile girer, ister Pas der (Pas derse söz hakkı biter; herkes Pas derse 7 onda kalır).
  const staySeat = stayRuleOn ? round % n : null;
  const bidStarter =
    starter !== null
      ? starter
      : stayRuleOn
        ? staySeat
        : (round + redealCount) % n;
  const noFaceSeats = findNoFaceSeats(hands);
  const hasNoFace = noFaceSeats.length > 0;

  return {
    n,
    round,
    redealCount,
    lastRedealReason,
    maxRounds,
    settings: mergedSettings,
    history,
    phase: hasNoFace ? 'no_face_check' : 'bid',
    staySeat,
    stayedByAllPass: false,
    bidStarter,
    noFaceSeats,
    turn: hasNoFace ? noFaceSeats[0] : bidStarter,
    hands,
    kitty,
    buried: [],
    passed: [],
    bids: {},
    high: 0,
    bidder: null,
    trump: null,
    trick: [],
    trickWinner: null,
    lastTrick: null,
    lastTrickWinner: null,
    won: Array(n).fill(0),
    broken: false,
    isMatchOver: false,
  };
}

export const beats = (challenger, currentBest, trump) =>
  challenger.s === currentBest.s
    ? challenger.r > currentBest.r
    : challenger.s === trump;

export function bestPlay(trick, trump) {
  if (!trick || !trick.length) return null;
  return trick.reduce((winner, entry) =>
    beats(entry.c, winner.c, trump) ? entry : winner
  );
}

/**
 * Bir oyuncunun kurallara göre oynayabileceği yasal kartları hesaplar.
 */
export function legalCards(state, seat) {
  const hand = state?.hands?.[seat];
  if (!hand || !hand.length) return [];
  const trump = state.trump;

  // 1) Eli açan oyuncu: Koz kırılmadıysa (ve elinde koz dışı kart varsa) koz çıkamaz.
  if (!state.trick.length) {
    const nonTrump = hand.filter((c) => c.s !== trump);
    return !state.broken && nonTrump.length > 0 ? nonTrump : hand;
  }

  const leadSuit = state.trick[0].c.s;
  const topCard = bestPlay(state.trick, trump).c;
  const sameSuit = hand.filter((c) => c.s === leadSuit);

  // 2) Açılan renkten kart varsa: O rengi vermek zorunludur.
  // Eğer masadaki en büyük kart hala açılan renktense (henüz koz çakılmadıysa veya açılan renk zaten kozsa), yükseltmek zorunludur.
  if (sameSuit.length > 0) {
    if (topCard.s === leadSuit) {
      const higherSame = sameSuit.filter((c) => c.r > topCard.r);
      if (higherSame.length > 0) return higherSame;
    }
    return sameSuit;
  }

  // 3) Açılan renk elde yoksa: Koz varsa koz çakmak zorunludur.
  const trumps = hand.filter((c) => c.s === trump);
  if (!trumps.length) return hand;

  // Masada henüz koz yoksa herhangi bir koz çakabilir
  if (topCard.s !== trump) {
    return trumps;
  }

  // Masada daha önce koz çakıldıysa mümkünse kozu yükseltmek zorunludur
  const higherTrumps = trumps.filter((c) => c.r > topCard.r);
  if (higherTrumps.length > 0) {
    return higherTrumps;
  }

  // Yükseltecek koz yoksa: oda ayarına bakılır (varsayılan: küçük koz atmak zorunlu)
  const mustUndertrump = state.settings?.mustUndertrump !== false;
  return mustUndertrump ? trumps : hand;
}

/**
 * El sonu puanlarını ve batan oyuncuları hesaplar.
 */
export function scoreRound(state) {
  const minSafeTricks = state.n === 3 ? 2 : 1;
  const sank = state.won.map((tricks, seat) =>
    seat === state.bidder ? tricks < state.high : tricks < minSafeTricks
  );
  const scores = state.won.map((tricks, seat) =>
    sank[seat] ? -(state.high * 10) : tricks * 10
  );
  return { scores, sank };
}

export function computeTotals(history, n) {
  const totals = Array(n).fill(0);
  for (const row of history || []) {
    const scores = Array.isArray(row) ? row : row.scores;
    for (let i = 0; i < n; i++) {
      totals[i] += scores[i] || 0;
    }
  }
  return totals;
}

export function computeSinkCounts(history, n) {
  const sinks = Array(n).fill(0);
  for (const row of history || []) {
    if (!row?.sank) continue;
    for (let i = 0; i < n; i++) {
      if (row.sank[i]) sinks[i] += 1;
    }
  }
  return sinks;
}

function nextActiveBidder(fromSeat, n, passed) {
  let t = (fromSeat + 1) % n;
  let guard = 0;
  while (passed.includes(t) && guard < n) {
    t = (t + 1) % n;
    guard++;
  }
  return t;
}

/**
 * Tüm oyun hamlelerini doğrulayan ve yeni state üreten saf fonksiyon.
 */
export function applyAction(state, action) {
  if (action.type === 'start') {
    const next = dealRound({
      n: action.n || 3,
      round: action.round || 0,
      history: action.history || [],
      settings: action.settings || DEFAULT_SETTINGS,
      maxRounds: action.maxRounds ?? null,
      deck: action.deck || null,
    });
    return { ok: true, state: next };
  }

  if (!state) {
    return { ok: false, error: 'Oyun henüz başlamadı.', state };
  }

  switch (action.type) {
    case 'resolveNoFace': {
      const { p, cancelHand } = action;
      if (state.phase !== 'no_face_check') {
        return { ok: false, error: 'Harfsiz el kontrolü aşamasında değiliz.', state };
      }
      const pending = state.noFaceSeats || [];
      if (!pending.length || p !== pending[0]) {
        return { ok: false, error: 'Harfsiz el kararı sırası bu koltukta değil.', state };
      }
      if (!hasNoFaceCards(state.hands[p])) {
        return { ok: false, error: 'Elinizde harf bulunuyor, el bozulamaz.', state };
      }

      // Oyuncu (veya bot) "Eli Boz (Yeniden Dağıt)" seçtiyse aynı el numarasıyla sıfırdan dağıt
      if (cancelHand) {
        const redealt = dealRound({
          n: state.n,
          round: state.round, // El sayacı kesinlikle artmaz!
          history: state.history,
          settings: state.settings,
          maxRounds: state.maxRounds,
          redealCount: (state.redealCount || 0) + 1,
          starter: state.bidStarter ?? (state.round % state.n),
          deck: action.redealDeck || null,
          lastRedealReason: { type: 'no_face', seat: p },
        });
        return {
          ok: true,
          state: redealt,
          meta: { redealt: true, reason: 'no_face', seat: p },
        };
      }

      // "Devam Et" seçildiyse sıradaki harfsiz eli olan varsa ona geç, yoksa ihaleyi başlat
      const remaining = pending.slice(1);
      if (remaining.length > 0) {
        return {
          ok: true,
          state: {
            ...state,
            noFaceSeats: remaining,
            turn: remaining[0],
          },
        };
      }

      const starter =
        state.bidStarter !== undefined && state.bidStarter !== null
          ? state.bidStarter
          : (state.round + (state.redealCount || 0)) % state.n;

      return {
        ok: true,
        state: {
          ...state,
          noFaceSeats: [],
          phase: 'bid',
          turn: starter,
        },
      };
    }

    case 'placeBid': {
      const { p, v } = action;
      if (state.phase !== 'bid') {
        return { ok: false, error: 'Şu an ihale aşamasında değiliz.', state };
      }
      if (p !== state.turn) {
        return { ok: false, error: 'İhale sırası sizde değil.', state };
      }
      if (state.passed.includes(p)) {
        return { ok: false, error: 'Pas geçen oyuncu tekrar ihale veremez.', state };
      }

      const minAllowed = Math.max(minBid(state.n), state.high + 1);
      const maxAllowed = maxBid(state.n);

      if (v !== 0 && (!Number.isInteger(v) || v < minAllowed || v > maxAllowed)) {
        return {
          ok: false,
          error: `Geçersiz ihale değeri (${minAllowed}-${maxAllowed} veya Pas).`,
          state,
        };
      }

      // Pas durumu (v === 0)
      if (v === 0) {
        const passed = [...state.passed, p];
        const bids = { ...state.bids, [p]: 'Pas' };

        // Herkes (n kişinin tamamı) pas geçtiyse:
        if (passed.length === state.n) {
          // Varsayılan Kural: Kimse ihaleye girmediği için ihale ilk söz sahibi olan staySeat'e 7'den (4'lüde 5'ten) kalır!
          if (state.settings?.forceLastBidderMin !== false) {
            const targetSeat =
              state.staySeat !== null && state.staySeat !== undefined
                ? state.staySeat
                : state.round % state.n;
            const stayVal = forcedMinBid(state.n);
            return {
              ok: true,
              state: {
                ...state,
                passed,
                bids: { ...bids, [targetSeat]: stayVal },
                high: stayVal,
                bidder: targetSeat,
                turn: targetSeat,
                stayedByAllPass: true,
                phase: 'trump',
              },
            };
          }

          // Kalma kuralı ayarlardan özel olarak kapatıldıysa el yeniden dağıtılır
          const redealt = dealRound({
            n: state.n,
            round: state.round,
            history: state.history,
            settings: state.settings,
            maxRounds: state.maxRounds,
            redealCount: (state.redealCount || 0) + 1,
            deck: action.redealDeck || null,
            lastRedealReason: { type: 'all_pass' },
          });
          return { ok: true, state: redealt, meta: { redealt: true, reason: 'all_pass' } };
        }

        // n - 1 kişi pas geçtiyse:
        if (passed.length === state.n - 1) {
          // 1) Birisi zaten 8+ (4'lüde 5+) ile ihaleye girmişse diğer herkes pas dediği için ihale o oyuncuda biter
          if (state.high > 0 && state.bidder !== null) {
            return {
              ok: true,
              state: {
                ...state,
                passed,
                bids,
                turn: state.bidder,
                stayedByAllPass: false,
                phase: 'trump',
              },
            };
          }

          // 2) Henüz kimse ihaleye girmediyse henüz konuşmamış olan son oyuncuya söz hakkı verilir
          const lastSpeaker = Array.from({ length: state.n }, (_, i) => i).find(
            (i) => !passed.includes(i)
          );

          return {
            ok: true,
            state: {
              ...state,
              passed,
              bids,
              turn: lastSpeaker,
            },
          };
        }

        return {
          ok: true,
          state: {
            ...state,
            passed,
            bids,
            turn: nextActiveBidder(p, state.n, passed),
          },
        };
      }

      // Teklif verme durumu (v > 0)
      const bids = { ...state.bids, [p]: v };
      const high = v;
      const bidder = p;

      if (v === maxAllowed || state.passed.length === state.n - 1) {
        return {
          ok: true,
          state: {
            ...state,
            bids,
            high,
            bidder,
            turn: p,
            phase: 'trump',
          },
        };
      }

      return {
        ok: true,
        state: {
          ...state,
          bids,
          high,
          bidder,
          turn: nextActiveBidder(p, state.n, state.passed),
        },
      };
    }

    case 'selectTrump': {
      const { p, s } = action;
      if (state.phase !== 'trump') {
        return { ok: false, error: 'Koz seçimi aşamasında değiliz.', state };
      }
      if (p !== undefined && p !== state.bidder) {
        return { ok: false, error: 'Kozu yalnızca ihaleyi alan seçebilir.', state };
      }
      if (![0, 1, 2, 3].includes(s)) {
        return { ok: false, error: 'Geçersiz koz rengi.', state };
      }

      return {
        ok: true,
        state: {
          ...state,
          trump: s,
          turn: state.bidder,
          phase: state.n === 3 ? 'bury' : 'play',
        },
      };
    }

    case 'buryCards': {
      const { p, ids } = action;
      if (state.n !== 3 || state.phase !== 'bury') {
        return { ok: false, error: 'Kart gömme aşamasında değiliz.', state };
      }
      if (p !== undefined && p !== state.bidder) {
        return { ok: false, error: 'Yalnızca ihaleyi alan kart gömebilir.', state };
      }
      if (!Array.isArray(ids) || ids.length !== 4 || new Set(ids).size !== 4) {
        return { ok: false, error: 'Tam olarak 4 farklı kart seçmelisiniz.', state };
      }

      const bidderHand = state.hands[state.bidder];
      const handIds = new Set(bidderHand.map((c) => c.id));
      if (!ids.every((id) => handIds.has(id))) {
        return { ok: false, error: 'Seçilen kartlar elinizde bulunmuyor.', state };
      }

      const buried = bidderHand.filter((c) => ids.includes(c.id));
      const hands = state.hands.map((h, i) =>
        i === state.bidder ? h.filter((c) => !ids.includes(c.id)) : h
      );

      return {
        ok: true,
        state: {
          ...state,
          hands,
          buried,
          phase: 'reveal',
          turn: state.bidder,
        },
      };
    }

    case 'takeKitty': {
      if (state.n !== 3 || state.phase !== 'reveal') {
        return { ok: false, error: 'Yerdeki kartları alma aşamasında değiliz.', state };
      }

      const hands = state.hands.map((h, i) =>
        i === state.bidder ? sortHand([...h, ...state.kitty]) : h
      );

      return {
        ok: true,
        state: {
          ...state,
          hands,
          phase: 'play',
          turn: state.bidder,
        },
      };
    }

    case 'playCard': {
      const { p, id } = action;
      if (state.phase !== 'play') {
        return { ok: false, error: 'Kart oynama aşamasında değiliz.', state };
      }
      if (state.trick.length >= state.n) {
        return { ok: false, error: 'Önce masadaki el toplanmalı.', state };
      }
      if (p !== state.turn) {
        return { ok: false, error: 'Oynama sırası sizde değil.', state };
      }

      const allowed = legalCards(state, p);
      const card = allowed.find((c) => c.id === id);
      if (!card) {
        return { ok: false, error: 'Bu kart kurallara göre oynanamaz.', state };
      }

      const hands = state.hands.map((h, i) =>
        i === p ? h.filter((c) => c.id !== id) : h
      );
      const trick = [...state.trick, { p, c: card }];
      const broken = state.broken || card.s === state.trump;
      const full = trick.length === state.n;
      const trickWinner = full ? bestPlay(trick, state.trump).p : null;

      return {
        ok: true,
        state: {
          ...state,
          hands,
          trick,
          trickWinner,
          broken,
          turn: full ? trickWinner : (p + 1) % state.n,
        },
      };
    }

    case 'collect': {
      if (state.phase !== 'play' || state.trick.length !== state.n) {
        return { ok: false, error: 'Toplanacak tamamlanmış bir el yok.', state };
      }

      const winner = bestPlay(state.trick, state.trump).p;
      const won = state.won.map((w, i) => w + (i === winner ? 1 : 0));
      const cardsLeft = state.hands[0].length;

      const baseNext = {
        ...state,
        won,
        lastTrick: state.trick,
        lastTrickWinner: winner,
        trick: [],
        trickWinner: null,
        turn: winner,
      };

      if (cardsLeft > 0) {
        return { ok: true, state: baseNext };
      }

      const { scores, sank } = scoreRound(baseNext);
      const roundEntry = {
        round: state.round + 1,
        bidder: state.bidder,
        bid: state.high,
        trump: state.trump,
        won,
        scores,
        sank,
      };
      const history = [...state.history, roundEntry];
      const isMatchOver = Boolean(
        state.maxRounds && history.length >= state.maxRounds
      );

      return {
        ok: true,
        state: {
          ...baseNext,
          phase: 'done',
          history,
          isMatchOver,
        },
      };
    }

    case 'nextRound': {
      if (state.phase !== 'done') {
        return { ok: false, error: 'Mevcut el henüz bitmedi.', state };
      }
      if (state.isMatchOver) {
        return { ok: false, error: 'Maç tamamlandı, yeni el dağıtılamaz.', state };
      }
      const next = dealRound({
        n: state.n,
        round: state.round + 1,
        history: state.history,
        settings: state.settings,
        maxRounds: state.maxRounds,
        deck: action.deck || null,
      });
      return { ok: true, state: next };
    }

    default:
      return { ok: false, error: `Bilinmeyen aksiyon: ${action.type}`, state };
  }
}

export function reduceGame(state, action) {
  if (action.type === 'lobby') return null;
  const res = applyAction(state, action);
  return res.ok ? res.state : state;
}

/**
 * Hile korumalı görünüm maskesi:
 * - Bir oyuncuya yalnızca kendi elini ve faz 'reveal' ise açık 4 yer kartını gösterir.
 * - Maç resmi olarak bitene kadar (`revealHistory === true` veya `state.isMatchOver === true`)
 *   geçmiş ellerin skorlarını (`history`) kesinlikle gizler; yalnızca tamamlanan el adedini (`completedRoundsCount`) döner.
 */
export function maskStateForSeat(state, mySeat, options = {}) {
  if (!state) return null;
  const showHistory = Boolean(options.revealHistory || state.isMatchOver);

  return {
    n: state.n,
    round: state.round,
    redealCount: state.redealCount || 0,
    lastRedealReason: state.lastRedealReason || null,
    maxRounds: state.maxRounds,
    settings: state.settings,
    completedRoundsCount: state.history?.length || 0,
    ...(showHistory ? { history: state.history } : {}),
    phase: state.phase,
    staySeat: state.staySeat ?? null,
    stayedByAllPass: Boolean(state.stayedByAllPass),
    turn: state.turn,
    passed: state.passed,
    bids: state.bids,
    high: state.high,
    bidder: state.bidder,
    trump: state.trump,
    trick: state.trick,
    trickWinner: state.trickWinner,
    lastTrick: state.lastTrick,
    lastTrickWinner: state.lastTrickWinner,
    won: state.won,
    broken: state.broken,
    isMatchOver: state.isMatchOver,
    mySeat,
    myHand:
      mySeat !== null && mySeat >= 0 && mySeat < state.n
        ? state.hands[mySeat]
        : [],
    handCounts: state.hands.map((h) => h.length),
    kitty: state.n === 3 && state.phase === 'reveal' ? state.kitty : [],
    kittyCount:
      state.n === 3 &&
      ['no_face_check', 'bid', 'trump', 'bury', 'reveal'].includes(state.phase)
        ? state.kitty.length
        : 0,
  };
}
