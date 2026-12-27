import { describe, it, expect } from 'vitest';
import {
  applyAction,
  cardId,
  createDeck,
  cryptoRandomInt,
  dealRound,
  hasNoFaceCards,
  legalCards,
  makeCard,
  maskStateForSeat,
  scoreRound,
  shuffleDeck,
} from './rules.js';
import { decideBotAction } from './bot.js';

// Her koltuğa harfli kart düşen deterministik deste (ihale testlerinde %100 determinizm için)
function makeStandardTestDeck() {
  return createDeck();
}

// Yalnızca targetSeat koltuğuna sadece sayı (2..10, harf yok) düşüren özel test destesi
function makeNoFaceDeckForSeat(n = 3, targetSeat = 1) {
  const k = n === 3 ? 16 : 13;
  const all = createDeck();
  const numbersOnly = all.filter((c) => c.r <= 10); // 36 adet sayı kartı
  const faceCards = all.filter((c) => c.r >= 11); // 16 adet harf (J, Q, K, A)

  const targetCards = numbersOnly.slice(0, k);
  const remainingNumbers = numbersOnly.slice(k);

  // Diğer her koltuğa mutlaka harfli kart dağıt ki yalnızca targetSeat harfsiz olsun
  const otherSeatsCount = n - 1;
  const facesPerOther = Math.floor(faceCards.length / (otherSeatsCount + 1));
  let faceIdx = 0;
  let numIdx = 0;

  const deck = [];
  for (let s = 0; s < n; s++) {
    if (s === targetSeat) {
      deck.push(...targetCards);
    } else {
      const seatFaces = faceCards.slice(faceIdx, faceIdx + facesPerOther);
      faceIdx += facesPerOther;
      const neededNums = k - seatFaces.length;
      const seatNums = remainingNumbers.slice(numIdx, numIdx + neededNums);
      numIdx += neededNums;
      deck.push(...seatFaces, ...seatNums);
    }
  }
  if (n === 3) {
    const leftover = [
      ...faceCards.slice(faceIdx),
      ...remainingNumbers.slice(numIdx),
    ];
    deck.push(...leftover.slice(0, 4));
  }
  return deck;
}

describe("Batak Kural Motoru (3'lü Gömmeli & 4'lü İhaleli)", () => {
  describe('0. Saf Kriptografik Fisher-Yates Kart Karma Motoru', () => {
    it('crypto.getRandomValues tabanlı shuffleDeck 52 benzersiz kartı eksiksiz ve dengesizleştirme olmadan karıştırır', () => {
      const base = createDeck();
      const s1 = shuffleDeck(base);
      const s2 = shuffleDeck(base);

      expect(s1).toHaveLength(52);
      expect(new Set(s1.map((c) => c.id)).size).toBe(52);
      // İki bağımsız 52! karıştırmanın birebir aynı çıkma ihtimali 1 / 8e67
      expect(s1.map((c) => c.id)).not.toEqual(s2.map((c) => c.id));
    });

    it('Rejection sampling kullanan Fisher-Yates küçük destede tüm permütasyonları eşit olasılıkla üretir', () => {
      const mini = [1, 2, 3];
      const counts = {};
      const trials = 6000;

      for (let i = 0; i < trials; i++) {
        const key = shuffleDeck(mini).join(',');
        counts[key] = (counts[key] || 0) + 1;
      }

      // 3! = 6 permütasyonun hepsi ~1000 civarında gözlenmeli
      expect(Object.keys(counts)).toHaveLength(6);
      for (const c of Object.values(counts)) {
        expect(c).toBeGreaterThan(800);
        expect(c).toBeLessThan(1200);
      }

      // Sınır kontrolü
      expect(cryptoRandomInt(1)).toBe(0);
    });
  });

  describe('1. İhale, Saat Yönü Tersi Dönüş ve Kalacak Kişi (Gömmelide Giriş Min 8, Kalma 7)', () => {
    it("3'lü Gömmeli'de ihale kalacak kişi (staySeat) baştan bellidir ve her el sağındakine (+1) kayar", () => {
      const r0 = dealRound({ n: 3, round: 0, deck: makeStandardTestDeck() });
      expect(r0.staySeat).toBe(0);
      expect(r0.turn).toBe(1); // Kalacak kişinin sağındaki oyuncu konuşmaya başlar

      const r1 = dealRound({ n: 3, round: 1, deck: makeStandardTestDeck() });
      expect(r1.staySeat).toBe(1);
      expect(r1.turn).toBe(2);

      const r2 = dealRound({ n: 3, round: 2, deck: makeStandardTestDeck() });
      expect(r2.staySeat).toBe(2);
      expect(r2.turn).toBe(0);
    });

    it("3'lü Gömmeli'de ihaleye girmek için min 8 söylenmelidir (7 söyleyerek girilemez)", () => {
      const g = dealRound({ n: 3, round: 0, deck: makeStandardTestDeck() });
      expect(g.phase).toBe('bid');
      expect(g.turn).toBe(1);

      // 7 ile kendi isteğinle ihale açılamaz
      const bad7 = applyAction(g, { type: 'placeBid', p: 1, v: 7 });
      expect(bad7.ok).toBe(false);

      // 8 ile ihale açılabilir
      const ok8 = applyAction(g, { type: 'placeBid', p: 1, v: 8 });
      expect(ok8.ok).toBe(true);
      expect(ok8.state.high).toBe(8);
    });

    it("Diğer oyuncular pas derse ihale otomatik 7'den kalacak kişiye (staySeat) kalır; biri 8+ derse staySeat de konuşabilir", () => {
      // El 1 (round: 0) -> Kalacak kişi: Koltuk 0, İlk konuşan: Koltuk 1, Sonra: Koltuk 2
      let g = dealRound({ n: 3, round: 0, deck: makeStandardTestDeck() });
      expect(g.staySeat).toBe(0);
      expect(g.turn).toBe(1);

      // Senaryo A: Koltuk 1 Pas -> Koltuk 2 Pas -> Otomatik 7'den Koltuk 0'a kalır ve koz seçimine geçilir!
      const afterP1Pass = applyAction(g, { type: 'placeBid', p: 1, v: 0 }).state;
      expect(afterP1Pass.turn).toBe(2);

      const stayRes = applyAction(afterP1Pass, { type: 'placeBid', p: 2, v: 0 });
      expect(stayRes.ok).toBe(true);
      expect(stayRes.state.phase).toBe('trump');
      expect(stayRes.state.bidder).toBe(0);
      expect(stayRes.state.high).toBe(7);
      expect(stayRes.state.stayedByAllPass).toBe(true);

      // Senaryo B: Koltuk 1 '8' diyerek girerse -> Koltuk 2 Pas -> Sıra Koltuk 0'a (staySeat) gelir, 9 diyebilir!
      let g2 = applyAction(g, { type: 'placeBid', p: 1, v: 8 }).state;
      expect(g2.turn).toBe(2);
      g2 = applyAction(g2, { type: 'placeBid', p: 2, v: 0 }).state;
      expect(g2.phase).toBe('bid');
      expect(g2.turn).toBe(0); // staySeat savunma/yükseltme hakkını alır
      g2 = applyAction(g2, { type: 'placeBid', p: 0, v: 9 }).state;
      expect(g2.turn).toBe(1);
      g2 = applyAction(g2, { type: 'placeBid', p: 1, v: 0 }).state;
      expect(g2.phase).toBe('trump');
      expect(g2.bidder).toBe(0);
      expect(g2.high).toBe(9);
      expect(g2.stayedByAllPass).toBe(false);
    });

    it('Oda ayarında forceLastBidderMin özel olarak kapatılırsa herkes pas geçtiğinde el yeniden dağıtılır', () => {
      let g = dealRound({
        n: 3,
        round: 0,
        deck: makeStandardTestDeck(),
        settings: { forceLastBidderMin: false, mustUndertrump: true },
      });
      expect(g.staySeat).toBeNull();
      expect(g.turn).toBe(0);
      g = applyAction(g, { type: 'placeBid', p: 0, v: 0 }).state;
      g = applyAction(g, { type: 'placeBid', p: 1, v: 0 }).state;

      const res = applyAction(g, {
        type: 'placeBid',
        p: 2,
        v: 0,
        redealDeck: makeStandardTestDeck(),
      });
      expect(res.ok).toBe(true);
      expect(res.meta?.redealt).toBe(true);
      expect(res.state.phase).toBe('bid');
      expect(res.state.redealCount).toBe(1);
    });

    it('Bir oyuncu 16 söylediğinde ihale anında o oyuncuda biter', () => {
      let g = dealRound({ n: 3, round: 0, deck: makeStandardTestDeck() });
      g = applyAction(g, { type: 'placeBid', p: 1, v: 16 }).state;
      expect(g.phase).toBe('trump');
      expect(g.bidder).toBe(1);
      expect(g.high).toBe(16);
    });
  });

  describe('2. Harfsiz El (Sadece Sayı Gelirse El Bozma Kuralı)', () => {
    it('Elinde J, Q, K, A olmayan oyuncu "Eli Boz" derse aynı el numarasıyla yeniden dağıtılır; "Devam Et" derse ihaleye geçilir', () => {
      const noFaceDeck = makeNoFaceDeckForSeat(3, 1); // Koltuk 1 sadece 2..10 alıyor
      const g = dealRound({ n: 3, round: 2, deck: noFaceDeck });

      expect(hasNoFaceCards(g.hands[1])).toBe(true);
      expect(hasNoFaceCards(g.hands[0])).toBe(false);
      expect(g.phase).toBe('no_face_check');
      expect(g.turn).toBe(1);

      // Başka bir koltuk karar veremez
      expect(
        applyAction(g, { type: 'resolveNoFace', p: 0, cancelHand: true }).ok
      ).toBe(false);

      // 1) "Eli Boz (Yeniden Dağıt)" seçildiğinde: el numarası (round: 2) korunur, yeni deste dağıtılır
      const brokenRes = applyAction(g, {
        type: 'resolveNoFace',
        p: 1,
        cancelHand: true,
        redealDeck: makeStandardTestDeck(),
      });
      expect(brokenRes.ok).toBe(true);
      expect(brokenRes.meta?.redealt).toBe(true);
      expect(brokenRes.meta?.reason).toBe('no_face');
      expect(brokenRes.state.round).toBe(2); // El sayacı kesinlikle artmaz!
      expect(brokenRes.state.redealCount).toBe(1);
      expect(brokenRes.state.lastRedealReason).toEqual({
        type: 'no_face',
        seat: 1,
      });
      expect(brokenRes.state.phase).toBe('bid');

      // 2) "Devam Et" seçildiğinde: kartlar bozulmadan ihale başlar
      const contRes = applyAction(g, {
        type: 'resolveNoFace',
        p: 1,
        cancelHand: false,
      });
      // round: 2 -> staySeat = 2, konuşma onun sağındaki Koltuk 0'dan başlar!
      expect(contRes.ok).toBe(true);
      expect(contRes.state.round).toBe(2);
      expect(contRes.state.staySeat).toBe(2);
      expect(contRes.state.phase).toBe('bid');
      expect(contRes.state.turn).toBe(0);
    });

    it('Botun elinde hiç harf yoksa bot otomatik olarak eli bozar', () => {
      const noFaceDeck = makeNoFaceDeckForSeat(4, 2);
      const g = dealRound({ n: 4, round: 0, deck: noFaceDeck });
      expect(g.phase).toBe('no_face_check');
      expect(g.turn).toBe(2);

      const botDecision = decideBotAction(g, 2);
      expect(botDecision).toEqual({
        type: 'resolveNoFace',
        p: 2,
        cancelHand: true,
      });
    });
  });

  describe("3. 3'lü Gömmeli Akış Sırası ve Maç Sonuna Kadar Gizli Skor (Anti-F12)", () => {
    it('Koz seçimi ve gömme sırasında yerdeki 4 kart gizlidir; gömme sonrası yer açılır ve gömülenler maskelenir', () => {
      const deck = makeStandardTestDeck();
      let g = dealRound({ n: 3, round: 0, deck });

      expect(g.hands[0]).toHaveLength(16);
      expect(g.kitty).toHaveLength(4);

      // round: 0 -> staySeat = 0, ilk konuşan = 1; Koltuk 1 ve 2 pas geçince ihale 7'den Koltuk 0'a kalır!
      g = applyAction(g, { type: 'placeBid', p: 1, v: 0 }).state;
      g = applyAction(g, { type: 'placeBid', p: 2, v: 0 }).state;
      expect(g.phase).toBe('trump');
      expect(g.bidder).toBe(0);
      expect(g.high).toBe(7);

      expect(maskStateForSeat(g, 0).kitty).toEqual([]);
      expect(maskStateForSeat(g, 1).kitty).toEqual([]);

      g = applyAction(g, { type: 'selectTrump', p: 0, s: 0 }).state;
      expect(g.phase).toBe('bury');
      expect(maskStateForSeat(g, 0).kitty).toEqual([]);

      const buryIds = g.hands[0].slice(0, 4).map((c) => c.id);
      g = applyAction(g, { type: 'buryCards', p: 0, ids: buryIds }).state;
      expect(g.phase).toBe('reveal');
      expect(g.hands[0]).toHaveLength(12);
      expect(g.buried).toHaveLength(4);

      const view0 = maskStateForSeat(g, 0);
      const view1 = maskStateForSeat(g, 1);
      expect(view0.kitty).toHaveLength(4);
      expect(view1.kitty).toHaveLength(4);
      expect(view1.buried).toBeUndefined();
      const serializedForOpponent = JSON.stringify(view1);
      for (const bId of buryIds) {
        expect(serializedForOpponent).not.toContain(`"id":${bId}}`);
      }

      g = applyAction(g, { type: 'takeKitty', p: 0 }).state;
      expect(g.phase).toBe('play');
      expect(g.hands[0]).toHaveLength(16);
    });

    it('Maç devam ederken maskStateForSeat geçmiş el skorlarını (history) kesinlikle gizler; sadece maç bittiğinde açar', () => {
      const ongoingState = {
        ...dealRound({ n: 3, round: 1, maxRounds: 5, deck: makeStandardTestDeck() }),
        history: [
          {
            round: 1,
            bidder: 0,
            bid: 8,
            trump: 0,
            won: [8, 5, 3],
            scores: [80, 50, 30],
            sank: [false, false, false],
          },
        ],
        isMatchOver: false,
      };

      const duringMatchView = maskStateForSeat(ongoingState, 0);
      expect(duringMatchView.history).toBeUndefined();
      expect(duringMatchView.completedRoundsCount).toBe(1);

      const finishedMatchView = maskStateForSeat(ongoingState, 0, {
        revealHistory: true,
      });
      expect(finishedMatchView.history).toHaveLength(1);
      expect(finishedMatchView.history[0].scores).toEqual([80, 50, 30]);
    });
  });

  describe('4. Kart Oynama Kuralları (Koz Yasağı, Renk Takibi, Yükseltme, Koz Çakma)', () => {
    it('Koz kırılmadan koz çıkılamaz; ancak elde sadece koz kaldıysa koz çıkılabilir', () => {
      const stateLocked = {
        n: 3,
        phase: 'play',
        trump: 0,
        broken: false,
        turn: 0,
        trick: [],
        settings: { mustUndertrump: true },
        hands: [[makeCard(0, 14), makeCard(1, 5)], [], []],
      };

      expect(legalCards(stateLocked, 0).map((c) => c.id)).toEqual([cardId(1, 5)]);

      const onlyTrumps = {
        ...stateLocked,
        hands: [[makeCard(0, 14), makeCard(0, 9)], [], []],
      };
      expect(legalCards(onlyTrumps, 0)).toHaveLength(2);
    });

    it('Açılan rengi takip etmek ve henüz koz çakılmadıysa yükseltmek zorunludur', () => {
      const state = {
        n: 3,
        phase: 'play',
        trump: 0,
        broken: false,
        turn: 1,
        trick: [{ p: 0, c: makeCard(1, 10) }],
        settings: { mustUndertrump: true },
        hands: [[], [makeCard(1, 4), makeCard(1, 12), makeCard(0, 14)], []],
      };

      expect(legalCards(state, 1).map((c) => c.id)).toEqual([cardId(1, 12)]);

      const trumpedTrickState = {
        ...state,
        n: 4,
        turn: 2,
        trick: [
          { p: 0, c: makeCard(1, 10) },
          { p: 1, c: makeCard(0, 3) },
        ],
        hands: [[], [], [makeCard(1, 4), makeCard(1, 12), makeCard(2, 8)], []],
      };
      expect(legalCards(trumpedTrickState, 2).map((c) => c.id)).toEqual([
        cardId(1, 4),
        cardId(1, 12),
      ]);
    });

    it('Açılan renk yoksa koz çakmak ve mümkünse masadaki kozu yükseltmek zorunludur (mustUndertrump ayarı dahil)', () => {
      const baseState = {
        n: 3,
        phase: 'play',
        trump: 0,
        broken: true,
        turn: 2,
        trick: [
          { p: 0, c: makeCard(1, 10) },
          { p: 1, c: makeCard(0, 8) },
        ],
        settings: { mustUndertrump: true },
        hands: [[], [], [makeCard(0, 5), makeCard(0, 11), makeCard(2, 14)]],
      };

      expect(legalCards(baseState, 2).map((c) => c.id)).toEqual([cardId(0, 11)]);

      const cantOvertrumpHands = [[], [], [makeCard(0, 5), makeCard(2, 14)]];
      expect(
        legalCards({ ...baseState, hands: cantOvertrumpHands }, 2).map((c) => c.id)
      ).toEqual([cardId(0, 5)]);

      expect(
        legalCards(
          {
            ...baseState,
            settings: { mustUndertrump: false },
            hands: cantOvertrumpHands,
          },
          2
        )
      ).toHaveLength(2);
    });
  });

  describe("5. Puanlama ve Batma Senaryoları (3'lü vs 4'lü)", () => {
    it("3'lü Gömmeli: İhaleci ihale altı batar; diğerleri 2 el altında (0 veya 1 el) batar", () => {
      const res1 = scoreRound({
        n: 3,
        bidder: 0,
        high: 8,
        won: [8, 1, 7],
      });
      expect(res1.sank).toEqual([false, true, false]);
      expect(res1.scores).toEqual([80, -80, 70]);

      const res2 = scoreRound({
        n: 3,
        bidder: 0,
        high: 8,
        won: [7, 2, 7],
      });
      expect(res2.sank).toEqual([true, false, false]);
      expect(res2.scores).toEqual([-80, 20, 70]);
    });

    it("4'lü İhaleli: İhaleci ihale altı batar; diğerlerinde yalnızca 0 el alan batar, 1 el alan kurtarır", () => {
      const res = scoreRound({
        n: 4,
        bidder: 1,
        high: 6,
        won: [1, 6, 0, 6],
      });
      expect(res.sank).toEqual([false, false, true, false]);
      expect(res.scores).toEqual([10, 60, -60, 60]);
    });
  });

  describe("6. Botlarla Tam El Simülasyonu (3'lü ve 4'lü)", () => {
    it("3'lü gömmeli tam bir eli baştan sona sıfır kural hatasıyla tamamlar", () => {
      let g = dealRound({ n: 3, round: 0, maxRounds: 1 });
      let safety = 0;

      while (g.phase !== 'done' && safety < 350) {
        safety++;
        if (g.phase === 'play' && g.trick.length === g.n) {
          const r = applyAction(g, { type: 'collect' });
          expect(r.ok).toBe(true);
          g = r.state;
        } else if (g.phase === 'reveal') {
          const r = applyAction(g, { type: 'takeKitty' });
          expect(r.ok).toBe(true);
          g = r.state;
        } else {
          const seat = ['trump', 'bury'].includes(g.phase) ? g.bidder : g.turn;
          const act = decideBotAction(g, seat);
          const r = applyAction(g, act);
          expect(r.ok).toBe(true);
          g = r.state;
        }
      }

      expect(g.phase).toBe('done');
      expect(g.won.reduce((a, b) => a + b, 0)).toBe(16);
      expect(g.history).toHaveLength(1);
      expect(g.isMatchOver).toBe(true);
    });

    it("4'lü ihaleli tam bir eli baştan sona sıfır kural hatasıyla tamamlar", () => {
      let g = dealRound({ n: 4, round: 0 });
      let safety = 0;

      while (g.phase !== 'done' && safety < 350) {
        safety++;
        if (g.phase === 'play' && g.trick.length === g.n) {
          const r = applyAction(g, { type: 'collect' });
          expect(r.ok).toBe(true);
          g = r.state;
        } else {
          const seat = g.phase === 'trump' ? g.bidder : g.turn;
          const act = decideBotAction(g, seat);
          const r = applyAction(g, act);
          expect(r.ok).toBe(true);
          g = r.state;
        }
      }

      expect(g.phase).toBe('done');
      expect(g.won.reduce((a, b) => a + b, 0)).toBe(13);
      expect(g.history).toHaveLength(1);
    });
  });
});
