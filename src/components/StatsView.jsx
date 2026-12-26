import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Award,
  ChevronRight,
  Flame,
  History,
  TrendingDown,
  Trophy,
  X,
} from 'lucide-react';
import { isSupabaseConfigured, supabase } from '../lib/supabase.js';
import { computeLocalLeaderboard, getLocalMatches } from '../lib/localPractice.js';
import { SUITS } from '../game/rules.js';

export function StatsView({ currentUserId, onBack, forceLocal = false }) {
  const [modeFilter, setModeFilter] = useState(0); // 0: Tümü, 3: 3'lü, 4: 4'lü
  const [tab, setTab] = useState('records'); // 'mine' | 'records' | 'history'
  const [boardSort, setBoardSort] = useState('wins'); // 'wins' | 'sinks' | 'records'
  const [rows, setRows] = useState([]);
  const [matches, setMatches] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selectedMatch, setSelectedMatch] = useState(null);

  const useOnline = isSupabaseConfigured && !forceLocal;

  useEffect(() => {
    let active = true;
    const load = async () => {
      setLoading(true);
      try {
        if (useOnline) {
          const [lbRes, mRes] = await Promise.all([
            supabase
              .from('leaderboard_stats')
              .select('*')
              .eq('mode_filter', modeFilter),
            supabase.rpc('get_recent_matches', {
              p_mode: modeFilter === 0 ? null : modeFilter,
              p_limit: 25,
            }),
          ]);
          if (!active) return;
          setRows(lbRes.data || []);
          setMatches(Array.isArray(mRes.data) ? mRes.data : []);
        } else {
          setRows(computeLocalLeaderboard(modeFilter));
          const allLocal = getLocalMatches();
          setMatches(
            modeFilter === 0
              ? allLocal
              : allLocal.filter((m) => m.mode === modeFilter)
          );
        }
      } catch {
        if (active) {
          setRows([]);
          setMatches([]);
        }
      } finally {
        if (active) setLoading(false);
      }
    };

    load();
    return () => {
      active = false;
    };
  }, [modeFilter, useOnline]);

  const myStats = useMemo(() => {
    const targetId = useOnline ? currentUserId : 'local-player';
    return (
      rows.find((r) => r.user_id === targetId) || {
        matches_played: 0,
        matches_won: 0,
        win_rate: 0,
        total_rounds: 0,
        total_score: 0,
        bids_won: 0,
        bids_succeeded: 0,
        bid_success_rate: 0,
        total_sinks: 0,
        highest_bid_made: 0,
        highest_match_score: 0,
      }
    );
  }, [rows, currentUserId, useOnline]);

  const sortedLeaderboard = useMemo(() => {
    const list = [...rows];
    if (boardSort === 'sinks') {
      return list.sort(
        (a, b) => b.total_sinks - a.total_sinks || b.matches_played - a.matches_played
      );
    }
    if (boardSort === 'records') {
      return list.sort(
        (a, b) =>
          b.highest_bid_made - a.highest_bid_made ||
          b.highest_match_score - a.highest_match_score
      );
    }
    return list.sort(
      (a, b) => b.matches_won - a.matches_won || b.total_score - a.total_score
    );
  }, [rows, boardSort]);

  return (
    <main className="felt safe-shell h-full w-full max-w-[480px] mx-auto flex flex-col px-4 py-3 overflow-hidden sm:border-x sm:border-white/10">
      {/* ÜST BAŞLIK */}
      <header className="flex items-center justify-between mb-3">
        <button
          type="button"
          onClick={onBack}
          className="glass rounded-xl px-3 py-2 text-xs font-semibold flex items-center gap-1.5"
        >
          <ArrowLeft className="w-4 h-4" />
          Geri
        </button>
        <h1 className="font-serif text-lg">İstatistik & Ekip Rekorları</h1>
        <span className="w-12" />
      </header>

      {/* MOD FİLTRESİ (Tümü / 3'lü Gömmeli / 4'lü İhaleli) */}
      <div className="grid grid-cols-3 gap-1 glass rounded-xl p-1 text-xs font-semibold mb-2.5">
        {[
          { id: 0, label: 'Tümü' },
          { id: 3, label: "3'lü Gömmeli" },
          { id: 4, label: "4'lü İhaleli" },
        ].map((m) => (
          <button
            key={m.id}
            type="button"
            onClick={() => setModeFilter(m.id)}
            className={`py-1.5 rounded-lg transition-colors ${
              modeFilter === m.id ? 'go' : 'text-white/75'
            }`}
          >
            {m.label}
          </button>
        ))}
      </div>

      {/* ALT SEKMELER */}
      <div className="grid grid-cols-3 gap-1.5 mb-3 text-xs font-semibold">
        <button
          type="button"
          onClick={() => setTab('records')}
          className={`rounded-xl py-2 flex items-center justify-center gap-1 ${
            tab === 'records' ? 'glass-strong border-white/35 text-emerald-200' : 'glass text-white/70'
          }`}
        >
          <Trophy className="w-3.5 h-3.5" />
          Liderlik
        </button>
        <button
          type="button"
          onClick={() => setTab('mine')}
          className={`rounded-xl py-2 flex items-center justify-center gap-1 ${
            tab === 'mine' ? 'glass-strong border-white/35 text-emerald-200' : 'glass text-white/70'
          }`}
        >
          <Award className="w-3.5 h-3.5" />
          Karnem
        </button>
        <button
          type="button"
          onClick={() => setTab('history')}
          className={`rounded-xl py-2 flex items-center justify-center gap-1 ${
            tab === 'history' ? 'glass-strong border-white/35 text-emerald-200' : 'glass text-white/70'
          }`}
        >
          <History className="w-3.5 h-3.5" />
          Maç Geçmişi
        </button>
      </div>

      {/* İÇERİK ALANI */}
      <div className="thin-scroll flex-1 pb-3">
        {loading ? (
          <div className="glass rounded-2xl p-8 text-center text-xs text-white/65">
            Kayıtlar yükleniyor…
          </div>
        ) : tab === 'mine' ? (
          <div className="grid grid-cols-2 gap-2.5">
            <StatCard
              label="Oynanan / Kazanılan Maç"
              value={`${myStats.matches_won} / ${myStats.matches_played}`}
              sub={`%${myStats.win_rate} Kazanma Oranı`}
            />
            <StatCard
              label="Toplam Kümülatif Puan"
              value={myStats.total_score}
              sub={`${myStats.total_rounds} Toplam El`}
            />
            <StatCard
              label="İhale Başarı Oranı"
              value={`%${myStats.bid_success_rate}`}
              sub={`${myStats.bids_succeeded} / ${myStats.bids_won} İhale Tuttu`}
            />
            <StatCard
              label="Toplam Batma Sayısı"
              value={myStats.total_sinks}
              sub="Batan eller toplamı"
              highlight="rose"
            />
            <StatCard
              label="En Yüksek Tutturulan İhale"
              value={myStats.highest_bid_made || '—'}
              sub="Kişisel İhale Rekoru"
              highlight="emerald"
            />
            <StatCard
              label="Tek Maç Puan Rekoru"
              value={myStats.matches_played ? myStats.highest_match_score : '—'}
              sub="En Yüksek Maç Skoru"
              highlight="emerald"
            />
          </div>
        ) : tab === 'records' ? (
          <div>
            <div className="flex gap-1.5 mb-2.5 text-[11px] font-semibold">
              <button
                type="button"
                onClick={() => setBoardSort('wins')}
                className={`flex-1 rounded-lg py-1.5 px-2 flex items-center justify-center gap-1 ${
                  boardSort === 'wins' ? 'go' : 'glass text-white/70'
                }`}
              >
                <Trophy className="w-3 h-3" />
                En Çok Kazanan
              </button>
              <button
                type="button"
                onClick={() => setBoardSort('sinks')}
                className={`flex-1 rounded-lg py-1.5 px-2 flex items-center justify-center gap-1 ${
                  boardSort === 'sinks' ? 'go' : 'glass text-white/70'
                }`}
              >
                <TrendingDown className="w-3 h-3" />
                En Çok Batanlar
              </button>
              <button
                type="button"
                onClick={() => setBoardSort('records')}
                className={`flex-1 rounded-lg py-1.5 px-2 flex items-center justify-center gap-1 ${
                  boardSort === 'records' ? 'go' : 'glass text-white/70'
                }`}
              >
                <Flame className="w-3 h-3" />
                İhale Rekoru
              </button>
            </div>

            {sortedLeaderboard.length === 0 ? (
              <div className="glass rounded-2xl p-8 text-center text-xs text-white/60">
                Henüz tamamlanmış maç kaydı bulunmuyor. İlk maçı bitirip rekor tablosunu başlatın!
              </div>
            ) : (
              <div className="space-y-2">
                {sortedLeaderboard.map((r, idx) => (
                  <div
                    key={r.user_id}
                    className="glass rounded-2xl p-3 flex items-center justify-between gap-2"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="text-xs font-extrabold w-5 text-center text-white/65">
                        #{idx + 1}
                      </span>
                      <span
                        className="w-8 h-8 rounded-full grid place-items-center font-bold text-xs shrink-0"
                        style={{ backgroundColor: r.avatar_color || '#245c4a' }}
                      >
                        {(r.username || '?')[0]?.toUpperCase()}
                      </span>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold truncate">{r.username}</p>
                        <p className="text-[11px] text-white/60">
                          {r.matches_played} maç • {r.total_rounds} el • İhale %{r.bid_success_rate}
                        </p>
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      {boardSort === 'sinks' ? (
                        <>
                          <p className="text-sm font-extrabold text-rose-300">
                            {r.total_sinks} Batma
                          </p>
                          <p className="text-[11px] text-white/55">
                            Top: {r.total_score}p
                          </p>
                        </>
                      ) : boardSort === 'records' ? (
                        <>
                          <p className="text-sm font-extrabold text-emerald-200">
                            {r.highest_bid_made ? `${r.highest_bid_made} İhale` : '—'}
                          </p>
                          <p className="text-[11px] text-white/55">
                            Maks Maç: {r.highest_match_score}p
                          </p>
                        </>
                      ) : (
                        <>
                          <p className="text-sm font-extrabold text-emerald-200">
                            {r.matches_won} Galibiyet
                          </p>
                          <p className="text-[11px] text-white/55">
                            %{r.win_rate} • {r.total_score}p
                          </p>
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : (
          /* MAÇ GEÇMİŞİ */
          <div className="space-y-2">
            {matches.length === 0 ? (
              <div className="glass rounded-2xl p-8 text-center text-xs text-white/60">
                Henüz kayıtlı maç geçmişi bulunmuyor.
              </div>
            ) : (
              matches.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setSelectedMatch(m)}
                  className="glass w-full rounded-2xl p-3 text-left hover:bg-white/10 transition-colors"
                >
                  <div className="flex items-center justify-between text-xs text-white/65 mb-1.5">
                    <span>
                      {m.mode === 3 ? "3'lü Gömmeli" : "4'lü İhaleli"} •{' '}
                      {m.rounds_played} El
                    </span>
                    <span className="flex items-center gap-1">
                      {new Date(m.created_at).toLocaleDateString('tr-TR', {
                        day: '2-digit',
                        month: 'short',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                      <ChevronRight className="w-3.5 h-3.5" />
                    </span>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {(m.participants || []).map((p) => (
                      <span
                        key={p.seat}
                        className={`text-xs px-2 py-1 rounded-lg ${
                          p.is_winner
                            ? 'bg-emerald-400/20 text-emerald-200 font-bold'
                            : 'bg-white/5 text-white/80'
                        }`}
                      >
                        {p.display_name}: {p.final_score}
                      </span>
                    ))}
                  </div>
                </button>
              ))
            )}
          </div>
        )}
      </div>

      {/* TIKLANAN MAÇIN EL EL YAZBOZ DETAY MODALI */}
      {selectedMatch && (
        <div
          className="fixed inset-0 z-50 bg-black/65 flex items-end justify-center"
          onClick={() => setSelectedMatch(null)}
        >
          <div
            className="glass-strong w-full max-w-md rounded-t-2xl p-4 max-h-[80dvh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-white/10">
              <div>
                <h3 className="font-serif text-lg">
                  Maç Yazboz Detayı ({selectedMatch.room_code})
                </h3>
                <p className="text-xs text-white/60">
                  Kazanan: <strong>{selectedMatch.winner_name}</strong> •{' '}
                  {selectedMatch.rounds_played} El
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedMatch(null)}
                className="glass rounded-lg p-1.5"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="thin-scroll flex-1 my-3">
              <table className="w-full text-center text-xs">
                <thead>
                  <tr className="border-b border-white/15 text-white/70">
                    <th className="py-2 px-1 text-left">El</th>
                    {(selectedMatch.participants || []).map((p) => (
                      <th key={p.seat} className="py-2 px-1 truncate max-w-[76px]">
                        {p.display_name}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {(selectedMatch.rounds || []).map((r) => (
                    <tr key={r.round_no} className="border-b border-white/5">
                      <td className="py-2 px-1 text-left text-white/65 whitespace-nowrap">
                        #{r.round_no} ({r.bid}
                        {SUITS[r.trump]})
                      </td>
                      {(r.scores || []).map((sc, sIdx) => (
                        <td
                          key={sIdx}
                          className={`py-2 px-1 font-semibold ${
                            r.sank?.[sIdx]
                              ? 'text-rose-300'
                              : r.bidder_seat === sIdx
                                ? 'text-emerald-200'
                                : 'text-white/90'
                          }`}
                        >
                          {sc > 0 ? `+${sc}` : sc}
                          {r.bidder_seat === sIdx && '★'}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-white/25 font-extrabold text-sm">
                    <td className="py-2 px-1 text-left text-xs text-white/70">Final</td>
                    {(selectedMatch.participants || []).map((p) => (
                      <td
                        key={p.seat}
                        className={`py-2 px-1 ${
                          p.is_winner ? 'text-emerald-300' : 'text-white'
                        }`}
                      >
                        {p.final_score}
                      </td>
                    ))}
                  </tr>
                </tfoot>
              </table>
            </div>

            <button
              type="button"
              onClick={() => setSelectedMatch(null)}
              className="go w-full rounded-xl py-2.5 text-sm"
            >
              Kapat
            </button>
          </div>
        </div>
      )}
    </main>
  );
}

function StatCard({ label, value, sub, highlight }) {
  const valueColor =
    highlight === 'rose'
      ? 'text-rose-300'
      : highlight === 'emerald'
        ? 'text-emerald-200'
        : 'text-white';
  return (
    <div className="glass rounded-2xl p-3.5">
      <p className="text-[11px] text-white/65 mb-1">{label}</p>
      <p className={`font-serif text-2xl ${valueColor}`}>{value}</p>
      <p className="text-[11px] text-white/50 mt-0.5">{sub}</p>
    </div>
  );
}
