import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Bot,
  ChevronDown,
  ChevronUp,
  LogIn,
  Play,
  Plus,
  Radio,
  RefreshCw,
  Settings2,
  SlidersHorizontal,
  Trophy,
  Users,
} from 'lucide-react';
import { isSupabaseConfigured, supabase } from './lib/supabase.js';
import {
  getLocalProfile,
  recordLocalMatch,
  saveLocalProfile,
} from './lib/localPractice.js';
import {
  DEFAULT_SETTINGS,
  applyAction,
  bestPlay,
  dealRound,
  maskStateForSeat,
} from './game/rules.js';
import { decideBotAction } from './game/bot.js';
import { AuthScreen } from './components/AuthScreen.jsx';
import { ProfileModal } from './components/ProfileModal.jsx';
import { RoomLobby } from './components/RoomLobby.jsx';
import { GameTable } from './components/GameTable.jsx';
import { StatsView } from './components/StatsView.jsx';
import { sound } from './utils/sound.js';

function parseRoomCodeFromLocation() {
  if (typeof window === 'undefined') return null;
  const match = window.location.pathname.match(/^\/room\/([a-zA-Z0-9]{4,10})\/?$/);
  return match ? match[1].toUpperCase() : null;
}

const ROUND_PRESETS = [
  { label: 'Ucu Açık', value: 'open' },
  { label: '5 El', value: 5 },
  { label: '7 El', value: 7 },
  { label: '9 El', value: 9 },
  { label: '11 El', value: 11 },
  { label: '13 El', value: 13 },
  { label: 'Özel', value: 'custom' },
];

const BOT_PROFILES = [
  { display_name: 'Ayşe (Bot)', avatar_color: '#3b6b5c' },
  { display_name: 'Kerem (Bot)', avatar_color: '#4a5878' },
  { display_name: 'Mehmet (Bot)', avatar_color: '#6b4c52' },
];

export default function App() {
  const [authReady, setAuthReady] = useState(!isSupabaseConfigured);
  const [session, setSession] = useState(null);
  const [profile, setProfile] = useState(() => getLocalProfile());
  const [guestPracticeMode, setGuestPracticeMode] = useState(!isSupabaseConfigured);

  // Görünüm yönlendirme: 'home' | 'stats' | 'online_room' | 'practice_game'
  const [screen, setScreen] = useState('home');
  const [showProfileModal, setShowProfileModal] = useState(false);

  // Davet linki (/room/ABC123) ve açık lobiler listesi
  const [pendingRoomCode, setPendingRoomCode] = useState(() => parseRoomCodeFromLocation());
  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [myActiveRooms, setMyActiveRooms] = useState([]);
  const [openLobbies, setOpenLobbies] = useState([]);
  const [loadingLobbies, setLoadingLobbies] = useState(false);

  // Oda kurulum ayarları
  const [setupMode, setSetupMode] = useState(3);
  const [roundPreset, setRoundPreset] = useState('open');
  const [customRounds, setCustomRounds] = useState(7);
  const [showRuleOptions, setShowRuleOptions] = useState(false);
  const [forceLastBidderMin, setForceLastBidderMin] = useState(true);
  const [mustUndertrump, setMustUndertrump] = useState(true);

  // Online oda durumu ve tek-uçuşlu (single-flight) ağ koruma referansları
  const [onlineBundle, setOnlineBundle] = useState(null);
  const [busy, setBusy] = useState(false);
  const [bannerError, setBannerError] = useState('');
  const channelRef = useRef(null);
  const latestVersionRef = useRef(0);
  const lastSyncTsRef = useRef(0);
  const refreshInFlightRef = useRef(false);
  const refreshQueuedRef = useRef(false);

  // Masa Sohbeti (Chat) durumu
  const [chatMessages, setChatMessages] = useState([]);
  const [chatOpen, setChatOpen] = useState(false);
  const [unreadChatCount, setUnreadChatCount] = useState(0);
  const [chatPreviewToast, setChatPreviewToast] = useState(null);
  const chatOpenRef = useRef(false);
  const toastTimerRef = useRef(null);

  // Yerel pratik masa durumu
  const [practiceGame, setPracticeGame] = useState(null);

  const applyOnlineBundle = useCallback((bundle) => {
    if (!bundle) return;
    if (bundle.room?.version) {
      latestVersionRef.current = Math.max(latestVersionRef.current, bundle.room.version);
    }
    lastSyncTsRef.current = Date.now();
    setOnlineBundle(bundle);
  }, []);

  useEffect(() => {
    chatOpenRef.current = chatOpen;
    if (chatOpen) {
      setUnreadChatCount(0);
      setChatPreviewToast(null);
    }
  }, [chatOpen]);

  const resetChatState = useCallback(() => {
    setChatMessages([]);
    setChatOpen(false);
    setUnreadChatCount(0);
    setChatPreviewToast(null);
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
  }, []);

  const pushIncomingChatMessage = useCallback((msg, isOwnMessage = false) => {
    setChatMessages((prev) => {
      if (prev.some((m) => m.id === msg.id)) return prev;
      return [...prev, msg];
    });

    if (!isOwnMessage && !chatOpenRef.current) {
      sound.playChatTick();
      setUnreadChatCount((c) => c + 1);
      setChatPreviewToast(msg);
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
      }
      toastTimerRef.current = setTimeout(() => {
        setChatPreviewToast(null);
      }, 2000);
    }
  }, []);

  const broadcastRoomSync = useCallback((version = 0) => {
    channelRef.current?.send({
      type: 'broadcast',
      event: 'sync',
      payload: { version, ts: Date.now() },
    });
  }, []);

  const resolvedMaxRounds = useMemo(() => {
    if (roundPreset === 'open') return null;
    if (roundPreset === 'custom') {
      const parsed = Number(customRounds);
      return Number.isInteger(parsed) && parsed >= 1 && parsed <= 50 ? parsed : 7;
    }
    return Number(roundPreset);
  }, [roundPreset, customRounds]);

  const resolvedSettings = useMemo(
    () => ({
      ...DEFAULT_SETTINGS,
      forceLastBidderMin,
      mustUndertrump,
    }),
    [forceLastBidderMin, mustUndertrump]
  );

  // Supabase Auth oturum dinleyicisi:
  // KRİTİK: onAuthStateChange içinde ASLA doğrudan supabase.rpc/from çağrısı yapılmaz (kilitlenme önlemi)!
  useEffect(() => {
    if (!isSupabaseConfigured || !supabase) {
      setAuthReady(true);
      return;
    }

    supabase.auth.getSession().then(({ data }) => {
      const sess = data?.session || null;
      setSession(sess);
      if (sess?.user) setGuestPracticeMode(false);
      setAuthReady(true);
    });

    const { data: sub } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      if (nextSession?.user) {
        setGuestPracticeMode(false);
      }
    });

    return () => {
      sub?.subscription?.unsubscribe();
    };
  }, []);

  // Oturum değiştikçe profil bilgisini kilit dışında asenkron yükle
  useEffect(() => {
    if (!isSupabaseConfigured || !supabase || !session?.user) return;
    let active = true;
    const user = session.user;

    (async () => {
      try {
        const { data } = await supabase
          .from('profiles')
          .select('*')
          .eq('id', user.id)
          .maybeSingle();

        if (!active) return;
        if (data) {
          setProfile(data);
        } else {
          const fallbackName =
            user.user_metadata?.username ||
            user.email?.split('@')[0] ||
            `Oyuncu_${user.id.slice(0, 4)}`;
          const fallbackColor = user.user_metadata?.avatar_color || '#245c4a';
          const { data: created } = await supabase.rpc('update_my_profile', {
            p_username: fallbackName.slice(0, 22),
            p_avatar_color: fallbackColor,
          });
          if (active && created) setProfile(created);
        }
      } catch {
        // ignore transient fetch errors
      }
    })();

    return () => {
      active = false;
    };
  }, [session?.user?.id]);

  // Ana Lobideyken Açık Masaları Listele (Tek-uçuş korumalı)
  const lobbyFetchLockRef = useRef(false);
  const fetchLobbyRooms = useCallback(async () => {
    if (!supabase || !session?.user || lobbyFetchLockRef.current) return;
    lobbyFetchLockRef.current = true;
    setLoadingLobbies(true);
    try {
      const { data, error } = await supabase.rpc('list_lobby_rooms');
      if (!error && data) {
        setMyActiveRooms(Array.isArray(data.myRooms) ? data.myRooms : []);
        setOpenLobbies(Array.isArray(data.openLobbies) ? data.openLobbies : []);
      }
    } catch {
      // ignore
    } finally {
      lobbyFetchLockRef.current = false;
      setLoadingLobbies(false);
    }
  }, [session?.user]);

  useEffect(() => {
    if (screen !== 'home' || !isSupabaseConfigured || !session?.user) return;
    fetchLobbyRooms();
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') {
        fetchLobbyRooms();
      }
    }, 7000);
    return () => clearInterval(timer);
  }, [screen, session?.user, fetchLobbyRooms]);

  useEffect(() => {
    const onPop = () => {
      const code = parseRoomCodeFromLocation();
      if (code) {
        setPendingRoomCode(code);
      } else if (screen === 'online_room') {
        setOnlineBundle(null);
        latestVersionRef.current = 0;
        resetChatState();
        setScreen('home');
      }
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [screen, resetChatState]);

  // Tek-Uçuşlu (Single-Flight) Oda Yenileyici:
  // Aynı anda birden fazla get_my_room_state isteğinin kuyruğa girip telefonu tıkamasını %100 engeller!
  const refreshOnlineRoom = useCallback(
    async (roomId, minExpectedVersion = 0) => {
      if (!supabase || !roomId) return null;
      if (minExpectedVersion > 0 && minExpectedVersion <= latestVersionRef.current) {
        return null;
      }

      if (refreshInFlightRef.current) {
        refreshQueuedRef.current = true;
        return null;
      }

      refreshInFlightRef.current = true;
      try {
        const { data, error } = await supabase.rpc('get_my_room_state', {
          p_room_id: roomId,
        });
        if (error) throw error;
        applyOnlineBundle(data);
        return data;
      } finally {
        refreshInFlightRef.current = false;
        if (refreshQueuedRef.current) {
          refreshQueuedRef.current = false;
          setTimeout(() => {
            refreshOnlineRoom(roomId).catch(() => {});
          }, 60);
        }
      }
    },
    [applyOnlineBundle]
  );

  const handleJoinRoomByCode = useCallback(
    async (rawCode) => {
      if (!supabase) return;
      const clean = (rawCode || '').trim().toUpperCase();
      if (!clean) return;

      setBusy(true);
      setBannerError('');
      try {
        const { data, error } = await supabase.rpc('join_room_by_code', {
          p_code: clean,
        });
        if (error) throw error;

        latestVersionRef.current = 0;
        const bundle = await refreshOnlineRoom(data.room_id);
        if (bundle?.room?.code) {
          window.history.replaceState({}, '', `/room/${bundle.room.code}`);
        }
        resetChatState();
        setScreen('online_room');
      } catch (err) {
        setBannerError(err?.message || 'Odaya katılırken hata oluştu.');
        if (window.location.pathname.startsWith('/room/')) {
          window.history.replaceState({}, '', '/');
        }
      } finally {
        setBusy(false);
      }
    },
    [refreshOnlineRoom, resetChatState]
  );

  useEffect(() => {
    if (authReady && session?.user && pendingRoomCode) {
      const codeToJoin = pendingRoomCode;
      setPendingRoomCode(null);
      handleJoinRoomByCode(codeToJoin);
    }
  }, [authReady, session, pendingRoomCode, handleJoinRoomByCode]);

  // Online Oda Hafif ve Fırtınasız Realtime Senkronizasyonu:
  // YALNIZCA rooms tablosunu (ve version artışını) dinler; room_players heartbeat döngüsü tamamen kaldırıldı!
  const activeOnlineRoomId =
    screen === 'online_room' ? onlineBundle?.room?.id : null;

  useEffect(() => {
    if (!supabase || !activeOnlineRoomId) return;

    const channel = supabase
      .channel(`batak-room-${activeOnlineRoomId}`)
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'rooms',
          filter: `id=eq.${activeOnlineRoomId}`,
        },
        (payload) => {
          const incomingVer = payload?.new?.version || 0;
          if (incomingVer > latestVersionRef.current) {
            refreshOnlineRoom(activeOnlineRoomId, incomingVer).catch(() => {});
          }
        }
      )
      .on('broadcast', { event: 'sync' }, ({ payload }) => {
        const incomingVer = payload?.version || 0;
        if (!incomingVer || incomingVer > latestVersionRef.current) {
          refreshOnlineRoom(activeOnlineRoomId, incomingVer).catch(() => {});
        }
      })
      .on('broadcast', { event: 'chat' }, ({ payload }) => {
        if (payload && payload.id && payload.text) {
          const isMine = payload.senderId && payload.senderId === session?.user?.id;
          pushIncomingChatMessage(payload, isMine);
        }
      })
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          channel.send({
            type: 'broadcast',
            event: 'sync',
            payload: { version: latestVersionRef.current, ts: Date.now() },
          });
        }
      });

    channelRef.current = channel;

    // Yalnızca uzun süre (10 sn+) hiç olay gelmediyse çalışan hafif emniyet kontrolü
    const safetySync = setInterval(() => {
      if (
        document.visibilityState === 'visible' &&
        Date.now() - lastSyncTsRef.current > 10000
      ) {
        refreshOnlineRoom(activeOnlineRoomId).catch(() => {});
      }
    }, 12000);

    const hb = setInterval(() => {
      if (document.visibilityState === 'visible') {
        supabase.rpc('heartbeat_room', { p_room_id: activeOnlineRoomId }).catch(() => {});
      }
    }, 25000);

    const handleReconnect = () => {
      if (document.visibilityState === 'visible') {
        refreshOnlineRoom(activeOnlineRoomId).catch(() => {});
      }
    };

    window.addEventListener('online', handleReconnect);
    document.addEventListener('visibilitychange', handleReconnect);

    return () => {
      clearInterval(safetySync);
      clearInterval(hb);
      window.removeEventListener('online', handleReconnect);
      document.removeEventListener('visibilitychange', handleReconnect);
      channelRef.current = null;
      supabase.removeChannel(channel);
    };
  }, [
    activeOnlineRoomId,
    refreshOnlineRoom,
    pushIncomingChatMessage,
    session?.user?.id,
  ]);

  // Online Masada Otomatik Zamanlayıcılar (1.1sn El Toplama, 4.5sn Reveal, 0.68sn Akıllı Bot)
  useEffect(() => {
    if (
      !supabase ||
      screen !== 'online_room' ||
      !onlineBundle?.room ||
      onlineBundle.room.status !== 'playing' ||
      !onlineBundle.state
    ) {
      return;
    }

    const { room, players, state, mySeat } = onlineBundle;
    const isHost = room.host_id === session?.user?.id;
    let timerId = null;

    if (state.phase === 'play' && (state.trick?.length || 0) === room.mode) {
      const delay = isHost ? 1100 : 2300;
      timerId = setTimeout(() => {
        supabase
          .rpc('collect_trick', { p_room_id: room.id })
          .then(({ data }) => {
            if (data?.room) {
              applyOnlineBundle(data);
              broadcastRoomSync(data.room.version);
            }
          })
          .catch(() => {});
      }, delay);
      return () => clearTimeout(timerId);
    }

    if (state.phase === 'reveal') {
      const isPrimary = state.bidder === mySeat || isHost;
      const delay = isPrimary ? 4500 : 5600;
      timerId = setTimeout(() => {
        supabase
          .rpc('take_kitty', { p_room_id: room.id })
          .then(({ data }) => {
            if (data?.room) {
              applyOnlineBundle(data);
              broadcastRoomSync(data.room.version);
            }
          })
          .catch(() => {});
      }, delay);
      return () => clearTimeout(timerId);
    }

    const actorSeat = ['trump', 'bury'].includes(state.phase)
      ? state.bidder
      : ['no_face_check', 'bid', 'play'].includes(state.phase)
        ? state.turn
        : null;

    if (actorSeat !== null && actorSeat !== undefined) {
      const actorPlayer = players.find((p) => p.seat === actorSeat);
      if (actorPlayer?.is_bot) {
        const delay = isHost ? 650 : 1900;
        timerId = setTimeout(() => {
          supabase
            .rpc('run_bot_step', { p_room_id: room.id })
            .then(({ data }) => {
              if (data?.room) {
                applyOnlineBundle(data);
                broadcastRoomSync(data.room.version);
              }
            })
            .catch(() => {});
        }, delay);
        return () => clearTimeout(timerId);
      }
    }
  }, [
    screen,
    onlineBundle?.room?.id,
    onlineBundle?.room?.version,
    onlineBundle?.room?.status,
    onlineBundle?.state?.phase,
    onlineBundle?.state?.turn,
    onlineBundle?.state?.trick?.length,
    session?.user?.id,
    applyOnlineBundle,
    broadcastRoomSync,
  ]);

  // --------------------------------------------------------------------------
  // YEREL BOTLARLA PRATİK MODU KONTROLCÜSÜ
  // --------------------------------------------------------------------------
  const startPracticeMatch = useCallback(
    (overrideMode) => {
      const mode = overrideMode || setupMode;
      const me = profile || getLocalProfile();
      const players = [
        {
          seat: 0,
          user_id: 'local-player',
          is_bot: false,
          display_name: me.username || 'Sen',
          avatar_color: me.avatar_color || '#245c4a',
        },
        ...BOT_PROFILES.slice(0, mode - 1).map((b, i) => ({
          seat: i + 1,
          user_id: null,
          is_bot: true,
          display_name: b.display_name,
          avatar_color: b.avatar_color,
        })),
      ];

      const rawState = dealRound({
        n: mode,
        round: 0,
        history: [],
        settings: resolvedSettings,
        maxRounds: resolvedMaxRounds,
      });

      resetChatState();
      setPracticeGame({
        rawState,
        players,
        room: {
          id: 'practice',
          code: 'PRATİK',
          host_id: 'local-player',
          mode,
          max_rounds: resolvedMaxRounds,
          settings: resolvedSettings,
          status: 'playing',
          recorded_match_id: null,
        },
      });
      setScreen('practice_game');
    },
    [setupMode, profile, resolvedSettings, resolvedMaxRounds, resetChatState]
  );

  const dispatchPracticeAction = useCallback((action) => {
    setPracticeGame((prev) => {
      if (!prev) return prev;
      const res = applyAction(prev.rawState, action);
      if (!res.ok) return prev;

      const nextRaw = res.state;
      let nextRoom = prev.room;

      if (nextRaw.isMatchOver && !prev.room.recorded_match_id) {
        const rec = recordLocalMatch({
          mode: prev.room.mode,
          maxRounds: prev.room.max_rounds,
          players: prev.players,
          history: nextRaw.history,
        });
        nextRoom = {
          ...prev.room,
          status: 'finished',
          recorded_match_id: rec?.id || 'local-done',
        };
      }

      return {
        ...prev,
        rawState: nextRaw,
        room: nextRoom,
      };
    });
  }, []);

  useEffect(() => {
    if (screen !== 'practice_game' || !practiceGame || practiceGame.room.status === 'finished') {
      return;
    }

    const g = practiceGame.rawState;
    let timer = null;

    if (g.phase === 'play' && g.trick.length === g.n) {
      timer = setTimeout(() => dispatchPracticeAction({ type: 'collect' }), 1120);
      return () => clearTimeout(timer);
    }

    if (g.phase === 'reveal') {
      timer = setTimeout(() => dispatchPracticeAction({ type: 'takeKitty', p: g.bidder }), 4500);
      return () => clearTimeout(timer);
    }

    const actor = ['trump', 'bury'].includes(g.phase)
      ? g.bidder
      : ['no_face_check', 'bid', 'play'].includes(g.phase)
        ? g.turn
        : null;

    if (actor !== null && actor !== 0) {
      timer = setTimeout(() => {
        const botAct = decideBotAction(g, actor);
        if (botAct) dispatchPracticeAction(botAct);
      }, 650);
      return () => clearTimeout(timer);
    }
  }, [screen, practiceGame, dispatchPracticeAction]);

  // --------------------------------------------------------------------------
  // ONLINE ODA & 0ms OPTİMİSTİK KART OYNAMA AKSİYONLARI
  // --------------------------------------------------------------------------
  const runOnlineRpc = async (fnName, params = {}) => {
    if (!supabase) return null;
    setBusy(true);
    setBannerError('');
    try {
      const { data, error } = await supabase.rpc(fnName, params);
      if (error) throw error;
      if (data?.room) {
        applyOnlineBundle(data);
        broadcastRoomSync(data.room.version);
      }
      return data;
    } catch (err) {
      setBannerError(err?.message || 'İşlem başarısız oldu.');
      return null;
    } finally {
      setBusy(false);
    }
  };

  // 0ms Optimistik Kart Atışı: Parmağını çektiğin salisede kart elinden çıkıp masaya uçar!
  const handleOnlinePlayCard = async (cardId) => {
    if (!supabase || !onlineBundle?.room || !onlineBundle?.state) return;
    const prevBundle = onlineBundle;
    const { room, state, mySeat } = prevBundle;
    const card = (state.myHand || []).find((c) => c.id === cardId);
    if (!card) return;

    const nextMyHand = state.myHand.filter((c) => c.id !== cardId);
    const nextTrick = [...(state.trick || []), { p: mySeat, c: card }];
    const full = nextTrick.length === room.mode;
    const winner = full ? bestPlay(nextTrick, state.trump)?.p ?? mySeat : null;
    const nextCounts = [...(state.handCounts || [])];
    nextCounts[mySeat] = nextMyHand.length;

    setOnlineBundle({
      ...prevBundle,
      state: {
        ...state,
        myHand: nextMyHand,
        handCounts: nextCounts,
        trick: nextTrick,
        trickWinner: winner,
        broken: Boolean(state.broken || card.s === state.trump),
        turn: full ? winner : (mySeat + 1) % room.mode,
      },
    });

    try {
      const { data, error } = await supabase.rpc('play_card', {
        p_room_id: room.id,
        p_card_id: cardId,
      });
      if (error) throw error;
      if (data?.room) {
        applyOnlineBundle(data);
        broadcastRoomSync(data.room.version);
      }
    } catch (err) {
      // Sunucu reddederse (örn. internet koptuysa) kartı eline geri koy
      setOnlineBundle(prevBundle);
      setBannerError(err?.message || 'Kart oynanamadı, bağlantınızı kontrol edin.');
    }
  };

  const handleCreateOnlineRoom = async () => {
    if (!supabase) return;
    setBusy(true);
    setBannerError('');
    try {
      const { data, error } = await supabase.rpc('create_room', {
        p_mode: setupMode,
        p_max_rounds: resolvedMaxRounds,
        p_settings: resolvedSettings,
      });
      if (error) throw error;

      latestVersionRef.current = 0;
      const bundle = await refreshOnlineRoom(data.room_id);
      if (bundle?.room?.code) {
        window.history.pushState({}, '', `/room/${bundle.room.code}`);
      }
      resetChatState();
      setScreen('online_room');
    } catch (err) {
      setBannerError(err?.message || 'Oda kurulamadı.');
    } finally {
      setBusy(false);
    }
  };

  const handleFillEmptySeatsWithBots = async (emptySeats) => {
    if (!onlineBundle?.room?.id) return;
    setBusy(true);
    try {
      let latest = null;
      for (const seat of emptySeats) {
        const { data, error } = await supabase.rpc('toggle_bot_seat', {
          p_room_id: onlineBundle.room.id,
          p_seat: seat,
        });
        if (error) throw error;
        latest = data;
      }
      if (latest?.room) {
        applyOnlineBundle(latest);
        broadcastRoomSync(latest.room.version);
      }
    } catch (err) {
      setBannerError(err?.message || 'Bot eklenemedi.');
    } finally {
      setBusy(false);
    }
  };

  const handleSendOnlineChat = (text) => {
    const clean = text.trim().slice(0, 240);
    if (!clean) return;
    const msg = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      senderId: session?.user?.id || 'anon',
      senderSeat: onlineBundle?.mySeat ?? 0,
      senderName: profile?.username || 'Oyuncu',
      avatarColor: profile?.avatar_color || '#245c4a',
      text: clean,
      ts: Date.now(),
    };
    pushIncomingChatMessage(msg, true);
    channelRef.current?.send({
      type: 'broadcast',
      event: 'chat',
      payload: msg,
    });
  };

  const handleSendPracticeChat = (text) => {
    const clean = text.trim().slice(0, 240);
    if (!clean) return;
    const msg = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      senderId: 'local-player',
      senderSeat: 0,
      senderName: profile?.username || 'Sen',
      avatarColor: profile?.avatar_color || '#245c4a',
      text: clean,
      ts: Date.now(),
      isLocal: true,
    };
    pushIncomingChatMessage(msg, true);
  };

  const handleSaveProfile = async (updates) => {
    if (isSupabaseConfigured && session?.user && supabase) {
      const { data, error } = await supabase.rpc('update_my_profile', {
        p_username: updates.username,
        p_avatar_color: updates.avatar_color,
      });
      if (error) throw error;
      setProfile(data);
      if (activeOnlineRoomId) {
        const refreshed = await refreshOnlineRoom(activeOnlineRoomId).catch(() => null);
        broadcastRoomSync(refreshed?.room?.version || 0);
      }
    } else {
      setProfile(saveLocalProfile(updates));
    }
  };

  const handleSignOut = async () => {
    if (supabase) {
      await supabase.auth.signOut();
    }
    setShowProfileModal(false);
    setOnlineBundle(null);
    latestVersionRef.current = 0;
    resetChatState();
    setScreen('home');
    window.history.replaceState({}, '', '/');
  };

  const handleLeaveToHome = () => {
    setOnlineBundle(null);
    latestVersionRef.current = 0;
    setPracticeGame(null);
    resetChatState();
    setBannerError('');
    setScreen('home');
    if (window.location.pathname !== '/') {
      window.history.pushState({}, '', '/');
    }
  };

  // --------------------------------------------------------------------------
  // EKRAN SEÇİMİ
  // --------------------------------------------------------------------------

  if (!authReady) {
    return (
      <main className="felt h-full w-full grid place-items-center">
        <p className="font-serif text-2xl animate-pulse">Batak yükleniyor…</p>
      </main>
    );
  }

  if (isSupabaseConfigured && !session && !guestPracticeMode && screen !== 'practice_game') {
    return (
      <AuthScreen
        pendingRoomCode={pendingRoomCode}
        onStartPractice={() => {
          setGuestPracticeMode(true);
          startPracticeMatch(3);
        }}
        onAuthSuccess={(s) => setSession(s)}
      />
    );
  }

  if (screen === 'stats') {
    return (
      <StatsView
        currentUserId={session?.user?.id}
        forceLocal={!isSupabaseConfigured || !session}
        onBack={() => setScreen('home')}
      />
    );
  }

  if (screen === 'practice_game' && practiceGame) {
    const isPracticeFinished = practiceGame.room.status === 'finished';
    const masked = maskStateForSeat(practiceGame.rawState, 0, {
      revealHistory: isPracticeFinished,
    });

    return (
      <GameTable
        room={practiceGame.room}
        players={practiceGame.players}
        state={masked}
        mySeat={0}
        currentUserId="local-player"
        isPractice={true}
        chatMessages={chatMessages}
        chatOpen={chatOpen}
        unreadChatCount={unreadChatCount}
        chatPreviewToast={chatPreviewToast}
        onOpenChat={() => setChatOpen(true)}
        onCloseChat={() => setChatOpen(false)}
        onSendChatMessage={handleSendPracticeChat}
        onResolveNoFace={(cancelHand) =>
          dispatchPracticeAction({ type: 'resolveNoFace', p: 0, cancelHand })
        }
        onPlaceBid={(v) => dispatchPracticeAction({ type: 'placeBid', p: 0, v })}
        onSelectTrump={(s) => dispatchPracticeAction({ type: 'selectTrump', p: 0, s })}
        onBuryCards={(ids) => dispatchPracticeAction({ type: 'buryCards', p: 0, ids })}
        onTakeKitty={() => dispatchPracticeAction({ type: 'takeKitty', p: 0 })}
        onPlayCard={(id) => dispatchPracticeAction({ type: 'playCard', p: 0, id })}
        onNextRound={() => dispatchPracticeAction({ type: 'nextRound' })}
        onFinishMatch={() => {
          const rec = recordLocalMatch({
            mode: practiceGame.room.mode,
            maxRounds: practiceGame.room.max_rounds,
            players: practiceGame.players,
            history: practiceGame.rawState.history,
          });
          setPracticeGame((prev) =>
            prev
              ? {
                  ...prev,
                  rawState: { ...prev.rawState, isMatchOver: true },
                  room: {
                    ...prev.room,
                    status: 'finished',
                    recorded_match_id: rec?.id || 'local-done',
                  },
                }
              : prev
          );
        }}
        onLeave={handleLeaveToHome}
      />
    );
  }

  if (screen === 'online_room' && onlineBundle?.room) {
    if (onlineBundle.room.status === 'lobby') {
      return (
        <>
          <RoomLobby
            room={onlineBundle.room}
            players={onlineBundle.players}
            currentUserId={session?.user?.id}
            mySeat={onlineBundle.mySeat}
            chatMessages={chatMessages}
            chatOpen={chatOpen}
            unreadChatCount={unreadChatCount}
            chatPreviewToast={chatPreviewToast}
            onOpenChat={() => setChatOpen(true)}
            onCloseChat={() => setChatOpen(false)}
            onSendChatMessage={handleSendOnlineChat}
            onEditProfile={() => setShowProfileModal(true)}
            busy={busy}
            error={bannerError}
            onSwitchSeat={(seat) =>
              runOnlineRpc('switch_seat', {
                p_room_id: onlineBundle.room.id,
                p_target_seat: seat,
              })
            }
            onToggleBot={(seat) =>
              runOnlineRpc('toggle_bot_seat', {
                p_room_id: onlineBundle.room.id,
                p_seat: seat,
              })
            }
            onFillBots={handleFillEmptySeatsWithBots}
            onStartGame={() =>
              runOnlineRpc('start_game', {
                p_room_id: onlineBundle.room.id,
              })
            }
            onLeave={handleLeaveToHome}
          />
          <ProfileModal
            open={showProfileModal}
            onClose={() => setShowProfileModal(false)}
            profile={profile}
            isOnline={true}
            onSave={handleSaveProfile}
            onSignOut={handleSignOut}
          />
        </>
      );
    }

    return (
      <GameTable
        room={onlineBundle.room}
        players={onlineBundle.players}
        state={onlineBundle.state}
        mySeat={onlineBundle.mySeat}
        currentUserId={session?.user?.id}
        isPractice={false}
        chatMessages={chatMessages}
        chatOpen={chatOpen}
        unreadChatCount={unreadChatCount}
        chatPreviewToast={chatPreviewToast}
        onOpenChat={() => setChatOpen(true)}
        onCloseChat={() => setChatOpen(false)}
        onSendChatMessage={handleSendOnlineChat}
        busy={busy}
        onResolveNoFace={(cancelHand) =>
          runOnlineRpc('resolve_no_face', {
            p_room_id: onlineBundle.room.id,
            p_cancel: cancelHand,
          })
        }
        onPlaceBid={(v) =>
          runOnlineRpc('submit_bid', {
            p_room_id: onlineBundle.room.id,
            p_bid: v,
          })
        }
        onSelectTrump={(s) =>
          runOnlineRpc('select_trump', {
            p_room_id: onlineBundle.room.id,
            p_suit: s,
          })
        }
        onBuryCards={(ids) =>
          runOnlineRpc('bury_cards', {
            p_room_id: onlineBundle.room.id,
            p_card_ids: ids,
          })
        }
        onTakeKitty={() =>
          runOnlineRpc('take_kitty', {
            p_room_id: onlineBundle.room.id,
          })
        }
        onPlayCard={handleOnlinePlayCard}
        onNextRound={() =>
          runOnlineRpc('next_round', {
            p_room_id: onlineBundle.room.id,
          })
        }
        onFinishMatch={() =>
          runOnlineRpc('finish_match_and_record', {
            p_room_id: onlineBundle.room.id,
          })
        }
        onLeave={handleLeaveToHome}
      />
    );
  }

  return (
    <main className="felt safe-shell h-full w-full max-w-[480px] mx-auto flex flex-col px-5 py-4 thin-scroll sm:border-x sm:border-white/10">
      <header className="flex items-center justify-between gap-2 mb-3.5">
        <button
          type="button"
          onClick={() => setShowProfileModal(true)}
          className="glass rounded-full pl-1.5 pr-3 py-1.5 flex items-center gap-2 hover:bg-white/10"
          title="İsim ve avatar rengini düzenle"
        >
          <span
            className="w-7 h-7 rounded-full grid place-items-center font-bold text-xs text-white"
            style={{ backgroundColor: profile?.avatar_color || '#245c4a' }}
          >
            {(profile?.username || 'O')[0]?.toUpperCase()}
          </span>
          <span className="text-xs font-semibold truncate max-w-[120px]">
            {profile?.username || 'Oyuncu'}
          </span>
          <Settings2 className="w-3.5 h-3.5 text-white/60" />
        </button>

        <div className="flex items-center gap-1.5">
          {isSupabaseConfigured && !session && (
            <button
              type="button"
              onClick={() => setGuestPracticeMode(false)}
              className="glass rounded-full px-3 py-1.5 text-xs font-semibold flex items-center gap-1 text-emerald-200"
            >
              <LogIn className="w-3.5 h-3.5" />
              Canlı Giriş
            </button>
          )}

          <button
            type="button"
            onClick={() => setScreen('stats')}
            className="glass rounded-full px-3 py-1.5 text-xs font-semibold flex items-center gap-1.5 text-emerald-200 hover:bg-white/10"
          >
            <Trophy className="w-3.5 h-3.5" />
            <span>Rekorlar</span>
          </button>
        </div>
      </header>

      <div className="mb-3.5">
        <h1 className="font-serif text-4xl tracking-tight">Batak</h1>
        <p className="text-xs text-white/65 mt-0.5">
          Açık masalara tek tıkla otur, davet koduyla gir veya kendi masanı kur.
        </p>
      </div>

      {!isSupabaseConfigured && (
        <div className="glass rounded-2xl p-3 mb-3.5 border-emerald-300/30 flex items-start gap-2.5 text-xs">
          <AlertCircle className="w-4 h-4 text-emerald-300 shrink-0 mt-0.5" />
          <div className="text-white/80 leading-relaxed">
            <strong className="text-emerald-200">Yerel Pratik Modu Aktif:</strong>{' '}
            Canlı çok oyunculu odalar için Supabase URL ve Anon Key tanımlayın (<code>KURULUM.md</code>).
          </div>
        </div>
      )}

      {bannerError && (
        <div className="bg-rose-950/50 border border-rose-400/30 rounded-xl px-3.5 py-2.5 text-xs text-rose-200 mb-3">
          {bannerError}
        </div>
      )}

      {isSupabaseConfigured && session && myActiveRooms.length > 0 && (
        <div className="space-y-1.5 mb-3.5">
          {myActiveRooms.map((mr) => (
            <button
              key={mr.id}
              type="button"
              disabled={busy}
              onClick={() => handleJoinRoomByCode(mr.code)}
              className="glass-strong w-full rounded-2xl p-3 border-emerald-300/40 flex items-center justify-between text-left hover:bg-white/10"
            >
              <div>
                <p className="text-[11px] uppercase tracking-wider text-emerald-300 font-bold">
                  {mr.status === 'playing' ? 'Devam Eden Masan' : 'Bekleyen Lobin'}
                </p>
                <p className="text-sm font-semibold">
                  Oda {mr.code} • {mr.mode === 3 ? "3'lü Gömmeli" : "4'lü İhaleli"}
                </p>
              </div>
              <span className="go rounded-xl px-3 py-1.5 text-xs flex items-center gap-1 shrink-0">
                <span>Geri Dön</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </span>
            </button>
          ))}
        </div>
      )}

      {isSupabaseConfigured && session && (
        <div className="glass rounded-2xl p-3.5 mb-3.5">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-semibold text-emerald-200 flex items-center gap-1.5">
              <Radio className="w-3.5 h-3.5 animate-pulse" />
              Açık Canlı Lobiler
            </span>
            <button
              type="button"
              onClick={fetchLobbyRooms}
              className="text-[11px] text-white/65 flex items-center gap-1 hover:text-white"
            >
              <RefreshCw className={`w-3 h-3 ${loadingLobbies ? 'animate-spin' : ''}`} />
              Yenile
            </button>
          </div>

          {openLobbies.length === 0 ? (
            <p className="text-xs text-white/50 py-1.5">
              Şu an bekleyen açık masa yok. Aşağıdan yeni masa kurduğunda arkadaşların burada anında görür.
            </p>
          ) : (
            <div className="space-y-2 mb-2">
              {openLobbies.map((ol) => (
                <div
                  key={ol.id}
                  className="bg-white/5 rounded-xl px-3 py-2 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-bold truncate">
                      {ol.host_name ? `${ol.host_name} Masası` : `Masa ${ol.code}`}{' '}
                      <span className="text-white/50 font-normal">({ol.code})</span>
                    </p>
                    <p className="text-[11px] text-white/60">
                      {ol.mode === 3 ? "3'lü Gömmeli" : "4'lü İhaleli"} •{' '}
                      {ol.human_count}/{ol.mode} Oyuncu •{' '}
                      {ol.max_rounds ? `${ol.max_rounds} El` : 'Ucu Açık'}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleJoinRoomByCode(ol.code)}
                    className="go rounded-lg px-3 py-1.5 text-xs shrink-0"
                  >
                    Katıl
                  </button>
                </div>
              ))}
            </div>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleJoinRoomByCode(joinCodeInput);
            }}
            className="flex items-center gap-2 pt-2 border-t border-white/10"
          >
            <input
              type="text"
              maxLength={8}
              placeholder="Veya 6 haneli oda kodu gir…"
              value={joinCodeInput}
              onChange={(e) => setJoinCodeInput(e.target.value.toUpperCase())}
              className="flex-1 bg-black/30 border border-white/15 rounded-xl px-3 py-2 text-xs font-semibold tracking-wider uppercase text-white placeholder:text-white/35 placeholder:normal-case placeholder:tracking-normal focus:outline-none focus:border-emerald-300/70"
            />
            <button
              type="submit"
              disabled={!joinCodeInput.trim() || busy}
              className="glass rounded-xl px-3.5 py-2 text-xs font-semibold hover:bg-white/10 whitespace-nowrap"
            >
              Kodla Gir
            </button>
          </form>
        </div>
      )}

      <div className="glass rounded-2xl p-4 space-y-3.5">
        <div>
          <label className="block text-xs font-semibold text-white/75 mb-2 flex items-center gap-1.5">
            <Users className="w-3.5 h-3.5 text-emerald-300" />
            Yeni Masa Kur
          </label>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setSetupMode(3)}
              className={`rounded-xl p-2.5 text-left transition-all ${
                setupMode === 3
                  ? 'go shadow-md'
                  : 'glass text-white/80 hover:bg-white/10'
              }`}
            >
              <p className="text-sm font-extrabold">3’lü Gömmeli</p>
              <p
                className={`text-[11px] mt-0.5 ${
                  setupMode === 3 ? 'text-emerald-950/75' : 'text-white/55'
                }`}
              >
                16 kart • 4 gömme • Giriş 8 (Kalma 7)
              </p>
            </button>

            <button
              type="button"
              onClick={() => setSetupMode(4)}
              className={`rounded-xl p-2.5 text-left transition-all ${
                setupMode === 4
                  ? 'go shadow-md'
                  : 'glass text-white/80 hover:bg-white/10'
              }`}
            >
              <p className="text-sm font-extrabold">4’lü İhaleli</p>
              <p
                className={`text-[11px] mt-0.5 ${
                  setupMode === 4 ? 'text-emerald-950/75' : 'text-white/55'
                }`}
              >
                13 kart • Gömmesiz • Min 5
              </p>
            </button>
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-white/75 mb-1.5">
            Maç Uzunluğu
          </label>
          <div className="flex flex-wrap gap-1.5">
            {ROUND_PRESETS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setRoundPreset(opt.value)}
                className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                  roundPreset === opt.value
                    ? 'go'
                    : 'glass text-white/75 hover:bg-white/10'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {roundPreset === 'custom' && (
            <div className="mt-2 flex items-center gap-2">
              <span className="text-xs text-white/70">Hedef El Sayısı:</span>
              <input
                type="number"
                min={1}
                max={50}
                value={customRounds}
                onChange={(e) => setCustomRounds(e.target.value)}
                className="w-20 bg-black/30 border border-white/15 rounded-lg px-2.5 py-1.5 text-xs text-center text-white"
              />
            </div>
          )}
        </div>

        <div>
          <button
            type="button"
            onClick={() => setShowRuleOptions((s) => !s)}
            className="w-full flex items-center justify-between text-xs text-white/75 font-semibold py-1"
          >
            <span className="flex items-center gap-1.5">
              <SlidersHorizontal className="w-3.5 h-3.5 text-emerald-300" />
              Masa İnce Kuralları
            </span>
            {showRuleOptions ? (
              <ChevronUp className="w-4 h-4" />
            ) : (
              <ChevronDown className="w-4 h-4" />
            )}
          </button>

          {showRuleOptions && (
            <div className="mt-2 space-y-2.5 pt-2 border-t border-white/10 text-xs">
              <label className="flex items-start justify-between gap-3 cursor-pointer">
                <div>
                  <p className="font-semibold text-white/90">
                    Herkes pas derse son kişiye {setupMode === 3 ? '7’den' : '5’ten'} kalsın
                  </p>
                  <p className="text-[11px] text-white/55">
                    Açıkken (varsayılan) kimse {setupMode === 3 ? '8+' : '5+'} ile ihaleye girmezse kalacak kişiye {setupMode === 3 ? '7' : '5'} kalır.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={forceLastBidderMin}
                  onChange={(e) => setForceLastBidderMin(e.target.checked)}
                  className="mt-1 accent-emerald-400 w-4 h-4"
                />
              </label>

              <label className="flex items-start justify-between gap-3 cursor-pointer">
                <div>
                  <p className="font-semibold text-white/90">
                    Yükseltemiyorsa küçük koz atma zorunluluğu
                  </p>
                  <p className="text-[11px] text-white/55">
                    Açıkken (varsayılan) açılan renk yoksa masadaki kozu geçemeseniz bile koz atmanız gerekir.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={mustUndertrump}
                  onChange={(e) => setMustUndertrump(e.target.checked)}
                  className="mt-1 accent-emerald-400 w-4 h-4"
                />
              </label>
            </div>
          )}
        </div>

        <div className="space-y-2 pt-1">
          {isSupabaseConfigured && session ? (
            <>
              <button
                type="button"
                disabled={busy}
                onClick={handleCreateOnlineRoom}
                className="go w-full rounded-xl py-3.5 text-sm flex items-center justify-center gap-2 shadow-lg"
              >
                <Plus className="w-4 h-4" />
                {busy ? 'Masa Hazırlanıyor…' : 'Canlı Çok Oyunculu Masa Kur'}
              </button>

              <button
                type="button"
                onClick={() => startPracticeMatch()}
                className="w-full py-2 text-[11px] font-medium flex items-center justify-center gap-1.5 text-white/50 hover:text-white/80"
              >
                <Bot className="w-3.5 h-3.5" />
                Tek Kişilik Bot Antrenmanı
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => startPracticeMatch()}
              className="go w-full rounded-xl py-3.5 text-sm flex items-center justify-center gap-2 shadow-lg"
            >
              <Play className="w-4 h-4" />
              Botlarla Masayı Başlat ({setupMode === 3 ? "3'lü Gömmeli" : "4'lü İhaleli"})
            </button>
          )}
        </div>
      </div>

      <ProfileModal
        open={showProfileModal}
        onClose={() => setShowProfileModal(false)}
        profile={profile}
        isOnline={Boolean(isSupabaseConfigured && session)}
        onSave={handleSaveProfile}
        onSignOut={handleSignOut}
      />
    </main>
  );
}
