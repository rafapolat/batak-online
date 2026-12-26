// Çevrimdışı / Hızlı Botlarla Pratik Modu için yerel maç geçmişi & istatistik deposu
const LOCAL_MATCHES_KEY = 'batak_local_matches_v1';
const LOCAL_PROFILE_KEY = 'batak_local_profile_v1';

export function getLocalProfile() {
  try {
    const raw = localStorage.getItem(LOCAL_PROFILE_KEY);
    if (raw) return JSON.parse(raw);
  } catch {
    // ignore
  }
  return {
    id: 'local-player',
    username: 'Sen',
    avatar_color: '#245c4a',
  };
}

export function saveLocalProfile(profile) {
  const next = { ...getLocalProfile(), ...profile };
  try {
    localStorage.setItem(LOCAL_PROFILE_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}

export function getLocalMatches() {
  try {
    const raw = localStorage.getItem(LOCAL_MATCHES_KEY);
    if (raw) return JSON.parse(raw);
  } catch {
    // ignore
  }
  return [];
}

export function recordLocalMatch({ mode, maxRounds, players, history }) {
  if (!history || history.length < 1) return null;
  const totals = Array(mode).fill(0);
  for (const r of history) {
    for (let i = 0; i < mode; i++) {
      totals[i] += r.scores[i] || 0;
    }
  }
  const maxScore = Math.max(...totals);
  const winnerIdx = totals.findIndex((s) => s === maxScore);

  const participants = players.map((pl, seat) => {
    const finalScore = totals[seat];
    const rank = 1 + totals.filter((s) => s > finalScore).length;
    let bidsWon = 0;
    let bidsSucceeded = 0;
    let sinksCount = 0;
    let highestSuccessfulBid = 0;

    for (const r of history) {
      if (r.sank?.[seat]) sinksCount++;
      if (r.bidder === seat) {
        bidsWon++;
        if (!r.sank?.[seat]) {
          bidsSucceeded++;
          if (r.bid > highestSuccessfulBid) highestSuccessfulBid = r.bid;
        }
      }
    }

    return {
      seat,
      user_id: pl.is_bot ? null : 'local-player',
      is_bot: pl.is_bot,
      display_name: pl.display_name,
      avatar_color: pl.avatar_color,
      final_score: finalScore,
      rank,
      is_winner: finalScore === maxScore,
      bids_won: bidsWon,
      bids_succeeded: bidsSucceeded,
      sinks_count: sinksCount,
      highest_successful_bid: highestSuccessfulBid,
    };
  });

  const rounds = history.map((r, idx) => ({
    round_no: r.round || idx + 1,
    bidder_seat: r.bidder,
    bid: r.bid,
    trump: r.trump,
    won: r.won,
    scores: r.scores,
    sank: r.sank,
  }));

  const match = {
    id: `local-${Date.now()}`,
    room_code: 'PRATİK',
    mode,
    max_rounds: maxRounds,
    rounds_played: history.length,
    winner_user_id: players[winnerIdx]?.is_bot ? null : 'local-player',
    winner_name: players[winnerIdx]?.display_name || 'Kazanan',
    created_at: new Date().toISOString(),
    participants,
    rounds,
  };

  const existing = getLocalMatches();
  const updated = [match, ...existing].slice(0, 30);
  try {
    localStorage.setItem(LOCAL_MATCHES_KEY, JSON.stringify(updated));
  } catch {
    // ignore
  }
  return match;
}

export function computeLocalLeaderboard(modeFilter = 0) {
  const matches = getLocalMatches().filter((m) =>
    modeFilter === 0 ? true : m.mode === modeFilter
  );
  const byName = new Map();

  for (const m of matches) {
    for (const p of m.participants) {
      const key = p.is_bot ? `bot:${p.display_name}` : 'local-player';
      const prev = byName.get(key) || {
        user_id: key,
        username: p.display_name,
        avatar_color: p.avatar_color,
        matches_played: 0,
        matches_won: 0,
        total_rounds: 0,
        total_score: 0,
        bids_won: 0,
        bids_succeeded: 0,
        total_sinks: 0,
        highest_bid_made: 0,
        highest_match_score: -999999,
      };
      prev.matches_played += 1;
      if (p.is_winner) prev.matches_won += 1;
      prev.total_rounds += m.rounds_played;
      prev.total_score += p.final_score;
      prev.bids_won += p.bids_won;
      prev.bids_succeeded += p.bids_succeeded;
      prev.total_sinks += p.sinks_count;
      prev.highest_bid_made = Math.max(prev.highest_bid_made, p.highest_successful_bid);
      prev.highest_match_score = Math.max(prev.highest_match_score, p.final_score);
      byName.set(key, prev);
    }
  }

  return Array.from(byName.values()).map((row) => ({
    ...row,
    highest_match_score: row.highest_match_score === -999999 ? 0 : row.highest_match_score,
    win_rate: ((row.matches_won / Math.max(row.matches_played, 1)) * 100).toFixed(1),
    bid_success_rate:
      row.bids_won === 0
        ? '0.0'
        : ((row.bids_succeeded / row.bids_won) * 100).toFixed(1),
  }));
}
