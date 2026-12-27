import { beats, bestPlay, legalCards, maxBid, minBid } from './rules.js';

const suitLength = (hand, suit) => hand.filter((c) => c.s === suit).length;

export function pickBestTrumpSuit(hand) {
  return [0, 1, 2, 3]
    .map((s) => {
      const cards = hand.filter((c) => c.s === s);
      const score = cards.reduce(
        (sum, c) => sum + 10 + Math.max(0, c.r - 9) * 2 + (c.r === 14 ? 4 : 0),
        0
      );
      return [s, score];
    })
    .sort((a, b) => b[1] - a[1])[0][0];
}

export function estimateTricks(hand, n) {
  const trump = pickBestTrumpSuit(hand);
  const trumpLen = suitLength(hand, trump);
  let est = Math.max(0, trumpLen - 3) * 0.92 + (n === 3 ? 1.85 : 0.55);

  for (const c of hand) {
    const len = suitLength(hand, c.s);
    if (c.r === 14) est += 1.0;
    else if (c.r === 13 && len > 1) est += 0.72;
    else if (c.r === 12 && len > 2) est += 0.42;
    else if (c.s === trump && c.r >= 11 && trumpLen >= 4) est += 0.35;
  }

  return Math.min(maxBid(n), Math.floor(est));
}

/**
 * Bot yalnızca kendi koltuğundaki (`seat`) elini ve masadaki açık bilgileri görür.
 * Harfsiz el (J, Q, K, A yok) gelirse bot eli otomatik bozar (`cancelHand: true`).
 */
export function decideBotAction(state, seat = state.turn) {
  const hand = state.hands[seat];
  const trump = state.trump;

  if (state.phase === 'no_face_check') {
    return {
      type: 'resolveNoFace',
      p: seat,
      cancelHand: true,
    };
  }

  if (state.phase === 'bid') {
    const est = estimateTricks(hand, state.n);
    // Diğer herkes pas geçtiyse ve ihale son kişi olarak botta 7'den kalacaksa,
    // çok büyük bir el (10+) yoksa gereksiz yere 8'e yükseltmeyip 7'den alır (v: 0)
    if (
      state.high === 0 &&
      state.passed.length === state.n - 1 &&
      state.settings?.forceLastBidderMin !== false &&
      est < 10
    ) {
      return {
        type: 'placeBid',
        p: seat,
        v: 0,
      };
    }

    const nextMin = state.high > 0 ? state.high + 1 : minBid(state.n);
    const shouldBid = nextMin <= maxBid(state.n) && nextMin <= est;
    return {
      type: 'placeBid',
      p: seat,
      v: shouldBid ? nextMin : 0,
    };
  }

  if (state.phase === 'trump') {
    return {
      type: 'selectTrump',
      p: seat,
      s: pickBestTrumpSuit(hand),
    };
  }

  if (state.phase === 'bury') {
    const keepValue = (c) => {
      if (c.s === trump) return 200 + c.r;
      if (c.r === 14) return 150;
      const len = suitLength(hand, c.s);
      if (c.r === 13 && len >= 2) return 115;
      if (len === 1 && c.r <= 12) return c.r - 10;
      if (len === 2 && c.r <= 11) return c.r;
      return c.r + len * 4;
    };

    const toBury = [...hand]
      .sort((a, b) => keepValue(a) - keepValue(b))
      .slice(0, 4)
      .map((c) => c.id);

    return {
      type: 'buryCards',
      p: seat,
      ids: toBury,
    };
  }

  if (state.phase === 'reveal') {
    return { type: 'takeKitty', p: seat };
  }

  if (state.phase === 'play') {
    const cost = (c) => c.r + (c.s === trump ? 22 : 0);
    const options = [...legalCards(state, seat)].sort((a, b) => cost(a) - cost(b));
    let chosen = options[0];

    if (state.trick.length === 0) {
      const offAce = options.find((c) => c.r === 14 && c.s !== trump);
      chosen = offAce || options[0];
    } else {
      const topCard = bestPlay(state.trick, trump).c;
      const winners = options.filter((c) => beats(c, topCard, trump));
      if (winners.length > 0) {
        const isLastInTrick = state.trick.length === state.n - 1;
        chosen = isLastInTrick ? winners[0] : winners[winners.length - 1];
      } else {
        chosen = options[0];
      }
    }

    return {
      type: 'playCard',
      p: seat,
      id: chosen.id,
    };
  }

  return null;
}
