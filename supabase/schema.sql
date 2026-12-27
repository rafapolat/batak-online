-- ============================================================================
-- BATAK CANLI ÇOK OYUNCULU — SUPABASE VERİTABANI ŞEMASI, RLS VE ATOMİK RPC'LER
-- ============================================================================
-- Bu dosyayı Supabase Dashboard -> SQL Editor ekranına yapıştırıp "Run" deyin.
-- Tekrar çalıştırılabilir (idempotent) yapıda tasarlanmıştır.
-- ============================================================================

create extension if not exists pgcrypto;

-- ----------------------------------------------------------------------------
-- 1. TABLOLAR
-- ----------------------------------------------------------------------------

-- 1.1 Kullanıcı Profilleri
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text not null,
  avatar_color text not null default '#245c4a',
  auth_email text null,
  created_at timestamptz not null default now(),
  constraint profiles_username_len check (char_length(trim(username)) between 2 and 24)
);

alter table public.profiles add column if not exists auth_email text null;

create unique index if not exists profiles_username_lower_idx
  on public.profiles (lower(username));

-- Auth kaydı sonrası otomatik profil oluşturucu trigger
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_raw_name text;
  v_candidate text;
  v_color text;
  v_suffix int := 0;
begin
  v_raw_name := coalesce(
    nullif(trim(new.raw_user_meta_data->>'username'), ''),
    nullif(split_part(new.email, '@', 1), ''),
    'Oyuncu'
  );
  v_raw_name := left(v_raw_name, 20);
  if char_length(v_raw_name) < 2 then
    v_raw_name := 'Oyuncu';
  end if;

  v_color := coalesce(nullif(new.raw_user_meta_data->>'avatar_color', ''), '#245c4a');
  v_candidate := v_raw_name;

  while exists (select 1 from public.profiles where lower(username) = lower(v_candidate)) loop
    v_suffix := v_suffix + 1;
    v_candidate := left(v_raw_name, 18) || '_' || (100 + floor(random() * 900)::int)::text;
    exit when v_suffix > 10;
  end loop;

  insert into public.profiles (id, username, avatar_color, auth_email)
  values (new.id, v_candidate, v_color, new.email)
  on conflict (id) do update
    set auth_email = coalesce(public.profiles.auth_email, excluded.auth_email);

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

-- 1.2 Oyun Odaları
create table if not exists public.rooms (
  id uuid primary key default gen_random_uuid(),
  code text unique not null,
  host_id uuid not null references public.profiles(id) on delete cascade,
  mode smallint not null check (mode in (3, 4)),
  max_rounds int null check (max_rounds is null or (max_rounds between 1 and 50)),
  settings jsonb not null default '{"forceLastBidderMin": true, "mustUndertrump": true}'::jsonb,
  status text not null default 'lobby' check (status in ('lobby', 'playing', 'finished')),
  public_state jsonb not null default '{}'::jsonb,
  version int not null default 1,
  recorded_match_id uuid null,
  created_at timestamptz not null default now(),
  finished_at timestamptz null
);

create index if not exists rooms_code_idx on public.rooms (code);
create index if not exists rooms_status_created_idx on public.rooms (status, created_at desc);

-- 1.3 Oda Koltukları (Gerçek Oyuncular + Akıllı Botlar)
create table if not exists public.room_players (
  room_id uuid not null references public.rooms(id) on delete cascade,
  seat smallint not null check (seat between 0 and 3),
  user_id uuid null references public.profiles(id) on delete set null,
  is_bot boolean not null default false,
  display_name text not null,
  avatar_color text not null default '#245c4a',
  is_ready boolean not null default true,
  last_seen_at timestamptz not null default now(),
  primary key (room_id, seat)
);

create index if not exists room_players_user_idx on public.room_players (user_id);

-- 1.4 Gizli El / Yer / Gömülen Kartlar / Gizli Maç İçi Skor Geçmişi (CLIENT'LARA %100 KAPALI!)
create table if not exists public.room_secrets (
  room_id uuid primary key references public.rooms(id) on delete cascade,
  round_no int not null default 0,
  hands jsonb not null default '[]'::jsonb,
  kitty jsonb not null default '[]'::jsonb,
  buried jsonb not null default '[]'::jsonb,
  history jsonb not null default '[]'::jsonb,
  no_face_seats jsonb not null default '[]'::jsonb
);

alter table public.room_secrets add column if not exists history jsonb not null default '[]'::jsonb;
alter table public.room_secrets add column if not exists no_face_seats jsonb not null default '[]'::jsonb;

-- 1.5 Resmi Maç Kayıtları ve Yazboz Geçmişi
create table if not exists public.matches (
  id uuid primary key default gen_random_uuid(),
  room_id uuid unique null references public.rooms(id) on delete set null,
  room_code text not null,
  mode smallint not null check (mode in (3, 4)),
  max_rounds int null,
  rounds_played int not null,
  winner_user_id uuid null references public.profiles(id) on delete set null,
  winner_name text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.match_participants (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null references public.matches(id) on delete cascade,
  seat smallint not null,
  user_id uuid null references public.profiles(id) on delete set null,
  is_bot boolean not null default false,
  display_name text not null,
  avatar_color text not null default '#245c4a',
  final_score int not null,
  rank smallint not null,
  is_winner boolean not null default false,
  rounds_played int not null default 0,
  bids_won int not null default 0,
  bids_succeeded int not null default 0,
  sinks_count int not null default 0,
  highest_successful_bid int not null default 0
);

create index if not exists match_participants_user_idx on public.match_participants (user_id);
create index if not exists match_participants_match_idx on public.match_participants (match_id);

create table if not exists public.match_rounds (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null references public.matches(id) on delete cascade,
  round_no int not null,
  bidder_seat smallint not null,
  bid int not null,
  trump smallint not null,
  won jsonb not null,
  scores jsonb not null,
  sank jsonb not null
);

create index if not exists match_rounds_match_idx on public.match_rounds (match_id, round_no);

-- ----------------------------------------------------------------------------
-- 2. LİDERLİK TABLOSU VE İSTATİSTİK GÖRÜNÜMÜ (Tümü: 0, 3'lü: 3, 4'lü: 4)
-- ----------------------------------------------------------------------------

create or replace view public.leaderboard_stats as
with expanded as (
  select
    mp.user_id,
    0 as mode_filter,
    mp.final_score,
    mp.is_winner,
    mp.rounds_played,
    mp.bids_won,
    mp.bids_succeeded,
    mp.sinks_count,
    mp.highest_successful_bid
  from public.match_participants mp
  where mp.user_id is not null
  union all
  select
    mp.user_id,
    m.mode::int as mode_filter,
    mp.final_score,
    mp.is_winner,
    mp.rounds_played,
    mp.bids_won,
    mp.bids_succeeded,
    mp.sinks_count,
    mp.highest_successful_bid
  from public.match_participants mp
  join public.matches m on m.id = mp.match_id
  where mp.user_id is not null
)
select
  p.id as user_id,
  p.username,
  p.avatar_color,
  e.mode_filter,
  count(*)::int as matches_played,
  count(*) filter (where e.is_winner)::int as matches_won,
  round(
    100.0 * count(*) filter (where e.is_winner) / greatest(count(*), 1),
    1
  )::numeric(5,1) as win_rate,
  coalesce(sum(e.rounds_played), 0)::int as total_rounds,
  coalesce(sum(e.final_score), 0)::int as total_score,
  coalesce(sum(e.bids_won), 0)::int as bids_won,
  coalesce(sum(e.bids_succeeded), 0)::int as bids_succeeded,
  case
    when coalesce(sum(e.bids_won), 0) = 0 then 0::numeric(5,1)
    else round(100.0 * sum(e.bids_succeeded) / sum(e.bids_won), 1)::numeric(5,1)
  end as bid_success_rate,
  coalesce(sum(e.sinks_count), 0)::int as total_sinks,
  coalesce(max(e.highest_successful_bid), 0)::int as highest_bid_made,
  coalesce(max(e.final_score), 0)::int as highest_match_score
from public.profiles p
join expanded e on e.user_id = p.id
group by p.id, p.username, p.avatar_color, e.mode_filter;

-- ----------------------------------------------------------------------------
-- 3. ROW LEVEL SECURITY (RLS) KURALLARI
-- ----------------------------------------------------------------------------

alter table public.profiles enable row level security;
alter table public.rooms enable row level security;
alter table public.room_players enable row level security;
alter table public.room_secrets enable row level security;
alter table public.matches enable row level security;
alter table public.match_participants enable row level security;
alter table public.match_rounds enable row level security;

-- KRİTİK HİLE & F12 KORUMASI: room_secrets (hands, kitty, buried, history) client erişimine %100 kapalı!
revoke all on table public.room_secrets from anon, authenticated;

-- Profiles politikaları
drop policy if exists "Profiles herkes okuyabilir" on public.profiles;
create policy "Profiles herkes okuyabilir"
  on public.profiles for select
  to authenticated, anon
  using (true);

drop policy if exists "Kullanıcı kendi profilini ekleyebilir" on public.profiles;
create policy "Kullanıcı kendi profilini ekleyebilir"
  on public.profiles for insert
  to authenticated
  with check (auth.uid() = id);

drop policy if exists "Kullanıcı kendi profilini güncelleyebilir" on public.profiles;
create policy "Kullanıcı kendi profilini güncelleyebilir"
  on public.profiles for update
  to authenticated
  using (auth.uid() = id)
  with check (auth.uid() = id);

-- Rooms & Room Players (public_state içinde geçmiş skorlar asla tutulmaz; yazma yalnızca RPC üzerinden!)
drop policy if exists "Oda genel bilgisi okunabilir" on public.rooms;
create policy "Oda genel bilgisi okunabilir"
  on public.rooms for select
  to authenticated
  using (true);

drop policy if exists "Oda koltukları okunabilir" on public.room_players;
create policy "Oda koltukları okunabilir"
  on public.room_players for select
  to authenticated
  using (true);

-- Maç geçmişi ve istatistikler (sadece bitmiş maçlar buraya yazılır)
drop policy if exists "Maçlar okunabilir" on public.matches;
create policy "Maçlar okunabilir"
  on public.matches for select
  to authenticated, anon
  using (true);

drop policy if exists "Maç katılımcıları okunabilir" on public.match_participants;
create policy "Maç katılımcıları okunabilir"
  on public.match_participants for select
  to authenticated, anon
  using (true);

drop policy if exists "Maç elleri okunabilir" on public.match_rounds;
create policy "Maç elleri okunabilir"
  on public.match_rounds for select
  to authenticated, anon
  using (true);

grant select on public.leaderboard_stats to authenticated, anon;

-- Realtime yayınına yalnızca rooms tablosunu ekle (koltuk/isim değişimleri de rooms.version'ı artırır;
-- room_players heartbeat yazımlarının Realtime fırtınası yaratmasını tamamen engeller)
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'rooms'
  ) then
    alter publication supabase_realtime add table public.rooms;
  end if;

  if exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'room_players'
  ) then
    alter publication supabase_realtime drop table public.room_players;
  end if;
exception when others then
  null;
end $$;

-- ----------------------------------------------------------------------------
-- 4. SAF KRİPTOGRAFİK KART KARMA VE KURAL YARDIMCI FONKSİYONLARI
-- ----------------------------------------------------------------------------

-- pgcrypto (gen_random_bytes) + Rejection Sampling ile %100 yansız (unbiased) [0, p_range - 1] üretici
create or replace function public.batak_crypto_random_int(p_range int)
returns int
language plpgsql
volatile
security definer
set search_path = public, extensions
as $$
declare
  v_bytes bytea;
  v_val bigint;
  v_limit bigint;
begin
  if p_range <= 1 then
    return 0;
  end if;

  v_limit := 4294967296::bigint - (4294967296::bigint % p_range::bigint);

  loop
    v_bytes := gen_random_bytes(4);
    v_val := (get_byte(v_bytes, 0)::bigint << 24)
           | (get_byte(v_bytes, 1)::bigint << 16)
           | (get_byte(v_bytes, 2)::bigint << 8)
           | get_byte(v_bytes, 3)::bigint;
    exit when v_val < v_limit;
  end loop;

  return (v_val % p_range::bigint)::int;
end;
$$;

-- Saf Fisher-Yates (Dengeleme / Yumuşatma / Ağırlıklandırma YOK — 52! permütasyon birebir eşit olasılıklı)
create or replace function public.batak_crypto_shuffle_deck()
returns jsonb[]
language plpgsql
volatile
security definer
set search_path = public, extensions
as $$
declare
  v_deck jsonb[] := array[]::jsonb[];
  v_tmp jsonb;
  s int;
  r int;
  i int;
  j int;
begin
  for s in 0..3 loop
    for r in 2..14 loop
      v_deck := array_append(v_deck, jsonb_build_object('s', s, 'r', r, 'id', s * 100 + r));
    end loop;
  end loop;

  for i in reverse 52..2 loop
    j := public.batak_crypto_random_int(i) + 1; -- [1..i] aralığında yansız indeks
    if i <> j then
      v_tmp := v_deck[i];
      v_deck[i] := v_deck[j];
      v_deck[j] := v_tmp;
    end if;
  end loop;

  return v_deck;
end;
$$;

-- Bir elde hiç harf (J=11, Q=12, K=13, A=14) olup olmadığını kontrol eder
create or replace function public.batak_hand_has_no_face(p_hand jsonb)
returns boolean
language sql
immutable
as $$
  select jsonb_array_length(coalesce(p_hand, '[]'::jsonb)) > 0
     and not exists (
       select 1
       from jsonb_array_elements(coalesce(p_hand, '[]'::jsonb)) c
       where (c->>'r')::int >= 11
     );
$$;

-- Eli renk (0..3) artan, değer (14..2) azalan sıraya dizer
create or replace function public.batak_sort_hand(p_hand jsonb)
returns jsonb
language sql
immutable
as $$
  select coalesce(
    jsonb_agg(elem order by (elem->>'s')::int asc, (elem->>'r')::int desc),
    '[]'::jsonb
  )
  from jsonb_array_elements(coalesce(p_hand, '[]'::jsonb)) as elem;
$$;

-- Masadaki kartlar içinden eli kazanan {p, c} kaydını bulur
create or replace function public.batak_best_play(p_trick jsonb, p_trump int)
returns jsonb
language plpgsql
immutable
as $$
declare
  v_len int := jsonb_array_length(coalesce(p_trick, '[]'::jsonb));
  v_best jsonb;
  v_curr jsonb;
  v_best_s int;
  v_best_r int;
  v_curr_s int;
  v_curr_r int;
  i int;
begin
  if v_len = 0 then
    return null;
  end if;

  v_best := p_trick->0;
  v_best_s := (v_best->'c'->>'s')::int;
  v_best_r := (v_best->'c'->>'r')::int;

  for i in 1..(v_len - 1) loop
    v_curr := p_trick->i;
    v_curr_s := (v_curr->'c'->>'s')::int;
    v_curr_r := (v_curr->'c'->>'r')::int;

    if (v_curr_s = v_best_s and v_curr_r > v_best_r)
       or (v_curr_s <> v_best_s and v_curr_s = p_trump) then
      v_best := v_curr;
      v_best_s := v_curr_s;
      v_best_r := v_curr_r;
    end if;
  end loop;

  return v_best;
end;
$$;

-- Oynanabilecek yasal kart ID listesini hesaplar (src/game/rules.js ile %100 birebir)
create or replace function public.batak_legal_ids(
  p_hand jsonb,
  p_trick jsonb,
  p_trump int,
  p_broken boolean,
  p_must_undertrump boolean default true
)
returns int[]
language plpgsql
immutable
as $$
declare
  v_all int[];
  v_non_trump int[];
  v_same int[];
  v_higher_same int[];
  v_trumps int[];
  v_higher_trumps int[];
  v_lead_suit int;
  v_top jsonb;
  v_top_s int;
  v_top_r int;
begin
  select coalesce(array_agg((c->>'id')::int), array[]::int[])
  into v_all
  from jsonb_array_elements(coalesce(p_hand, '[]'::jsonb)) c;

  if coalesce(array_length(v_all, 1), 0) = 0 then
    return array[]::int[];
  end if;

  -- 1) Eli ilk açan oyuncu
  if jsonb_array_length(coalesce(p_trick, '[]'::jsonb)) = 0 then
    if not coalesce(p_broken, false) then
      select coalesce(array_agg((c->>'id')::int), array[]::int[])
      into v_non_trump
      from jsonb_array_elements(p_hand) c
      where (c->>'s')::int <> p_trump;

      if coalesce(array_length(v_non_trump, 1), 0) > 0 then
        return v_non_trump;
      end if;
    end if;
    return v_all;
  end if;

  v_lead_suit := (p_trick->0->'c'->>'s')::int;
  v_top := public.batak_best_play(p_trick, p_trump)->'c';
  v_top_s := (v_top->>'s')::int;
  v_top_r := (v_top->>'r')::int;

  -- 2) Açılan renkten kart varsa: takip et (henüz koz çakılmadıysa mümkünse yükselt)
  select coalesce(array_agg((c->>'id')::int), array[]::int[])
  into v_same
  from jsonb_array_elements(p_hand) c
  where (c->>'s')::int = v_lead_suit;

  if coalesce(array_length(v_same, 1), 0) > 0 then
    if v_top_s = v_lead_suit then
      select coalesce(array_agg((c->>'id')::int), array[]::int[])
      into v_higher_same
      from jsonb_array_elements(p_hand) c
      where (c->>'s')::int = v_lead_suit and (c->>'r')::int > v_top_r;

      if coalesce(array_length(v_higher_same, 1), 0) > 0 then
        return v_higher_same;
      end if;
    end if;
    return v_same;
  end if;

  -- 3) Açılan renk yoksa: koz varsa çak ve mümkünse masadaki kozu yükselt
  select coalesce(array_agg((c->>'id')::int), array[]::int[])
  into v_trumps
  from jsonb_array_elements(p_hand) c
  where (c->>'s')::int = p_trump;

  if coalesce(array_length(v_trumps, 1), 0) = 0 then
    return v_all;
  end if;

  if v_top_s <> p_trump then
    return v_trumps;
  end if;

  select coalesce(array_agg((c->>'id')::int), array[]::int[])
  into v_higher_trumps
  from jsonb_array_elements(p_hand) c
  where (c->>'s')::int = p_trump and (c->>'r')::int > v_top_r;

  if coalesce(array_length(v_higher_trumps, 1), 0) > 0 then
    return v_higher_trumps;
  end if;

  if coalesce(p_must_undertrump, true) then
    return v_trumps;
  end if;

  return v_all;
end;
$$;

-- Yeni el dağıtıcı iç yardımcı fonksiyon:
-- * Saf pgcrypto Fisher-Yates kullanır.
-- * Harfsiz elleri (J, Q, K, A olmayan koltuklar) tespit edip no_face_check aşamasına alır.
-- * Geçmiş skorları (p_history) yalnızca room_secrets tablosunda saklar; public_state'e ASLA koymaz!
create or replace function public.batak_deal_into_room(
  p_room_id uuid,
  p_mode int,
  p_round int,
  p_redeal_count int,
  p_history jsonb,
  p_max_rounds int,
  p_settings jsonb,
  p_starter int default null,
  p_redeal_reason jsonb default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_cards jsonb[];
  v_hands jsonb := '[]'::jsonb;
  v_hand jsonb;
  v_kitty jsonb := '[]'::jsonb;
  v_no_face int[] := array[]::int[];
  v_has_no_face boolean := false;
  v_force_last boolean;
  v_stay_seat int;
  v_bid_starter int;
  v_k int := case when p_mode = 3 then 16 else 13 end;
  v_counts jsonb := case when p_mode = 3 then '[16,16,16]'::jsonb else '[13,13,13,13]'::jsonb end;
  v_won jsonb := case when p_mode = 3 then '[0,0,0]'::jsonb else '[0,0,0,0]'::jsonb end;
  v_hist jsonb := coalesce(p_history, '[]'::jsonb);
  v_public jsonb;
  i int;
begin
  v_cards := public.batak_crypto_shuffle_deck();

  for i in 0..(p_mode - 1) loop
    select public.batak_sort_hand(jsonb_agg(v_cards[idx]))
    into v_hand
    from generate_series(i * v_k + 1, (i + 1) * v_k) idx;

    v_hands := v_hands || jsonb_build_array(v_hand);

    if public.batak_hand_has_no_face(v_hand) then
      v_no_face := array_append(v_no_face, i);
    end if;
  end loop;

  if p_mode = 3 then
    select jsonb_agg(v_cards[idx])
    into v_kitty
    from generate_series(49, 52) idx;
  end if;

  v_has_no_face := coalesce(array_length(v_no_face, 1), 0) > 0;
  v_force_last := coalesce((p_settings->>'forceLastBidderMin')::boolean, true);
  -- Her el "herkes pas derse ihalenin 7/5'ten kalacağı kişi" bir sağdaki koltuğa (+1, saat yönünün tersine) kayar.
  -- İlk söz hakkı da doğrudan bu kişidedir! Pas derse söz hakkı biter; herkes Pas derse ihale 7/5'ten onda kalır.
  v_stay_seat := case when v_force_last then (p_round % p_mode) else null end;
  v_bid_starter := coalesce(
    p_starter,
    case
      when v_force_last then v_stay_seat
      else ((p_round + p_redeal_count) % p_mode)
    end
  );

  insert into public.room_secrets (room_id, round_no, hands, kitty, buried, history, no_face_seats)
  values (p_room_id, p_round, v_hands, v_kitty, '[]'::jsonb, v_hist, to_jsonb(v_no_face))
  on conflict (room_id) do update
    set round_no = excluded.round_no,
        hands = excluded.hands,
        kitty = excluded.kitty,
        buried = '[]'::jsonb,
        history = excluded.history,
        no_face_seats = excluded.no_face_seats;

  v_public := jsonb_build_object(
    'n', p_mode,
    'round', p_round,
    'redealCount', p_redeal_count,
    'lastRedealReason', p_redeal_reason,
    'maxRounds', p_max_rounds,
    'settings', coalesce(p_settings, '{"forceLastBidderMin": true, "mustUndertrump": true}'::jsonb),
    'completedRoundsCount', jsonb_array_length(v_hist),
    'phase', case when v_has_no_face then 'no_face_check' else 'bid' end,
    'staySeat', v_stay_seat,
    'stayedByAllPass', false,
    'bidStarter', v_bid_starter,
    'turn', case when v_has_no_face then v_no_face[1] else v_bid_starter end,
    'passed', '[]'::jsonb,
    'bids', '{}'::jsonb,
    'high', 0,
    'bidder', null,
    'trump', null,
    'trick', '[]'::jsonb,
    'trickWinner', null,
    'lastTrick', null,
    'lastTrickWinner', null,
    'won', v_won,
    'broken', false,
    'isMatchOver', false,
    'handCounts', v_counts,
    'kittyCount', case when p_mode = 3 then 4 else 0 end,
    'kitty', '[]'::jsonb
  );

  update public.rooms
  set status = 'playing',
      public_state = v_public,
      version = version + 1
  where id = p_room_id;

  return v_public;
end;
$$;

-- Maç bitişinde resmi istatistik ve rekor kayıtlarını room_secrets.history üzerinden oluşturur (idempotent)
create or replace function public.batak_record_match_internal(p_room_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_room public.rooms%rowtype;
  v_secrets public.room_secrets%rowtype;
  v_history jsonb;
  v_rounds_count int;
  v_match_id uuid;
  v_totals int[];
  v_max_score int := -999999;
  v_winner_user uuid := null;
  v_winner_name text := '';
  v_player record;
  v_entry jsonb;
  v_seat int;
  v_score int;
  v_rank int;
  v_bids_won int;
  v_bids_ok int;
  v_sinks int;
  v_high_bid int;
  v_round_sank boolean;
  v_round_bid int;
  i int;
begin
  select * into v_room from public.rooms where id = p_room_id;
  if not found then
    raise exception 'Oda bulunamadı.';
  end if;

  if v_room.recorded_match_id is not null then
    return v_room.recorded_match_id;
  end if;

  select * into v_secrets from public.room_secrets where room_id = p_room_id;
  v_history := coalesce(v_secrets.history, '[]'::jsonb);
  v_rounds_count := jsonb_array_length(v_history);

  if v_rounds_count < 1 then
    raise exception 'İstatistiklere işlemek için en az 1 tamamlanmış el oynanmalıdır.';
  end if;

  v_totals := array_fill(0, array[v_room.mode]);
  for i in 0..(v_rounds_count - 1) loop
    v_entry := v_history->i;
    for v_seat in 0..(v_room.mode - 1) loop
      v_totals[v_seat + 1] := v_totals[v_seat + 1] + ((v_entry->'scores'->>v_seat)::int);
    end loop;
  end loop;

  for v_seat in 0..(v_room.mode - 1) loop
    if v_totals[v_seat + 1] > v_max_score then
      v_max_score := v_totals[v_seat + 1];
    end if;
  end loop;

  select rp.user_id, rp.display_name
  into v_winner_user, v_winner_name
  from public.room_players rp
  where rp.room_id = p_room_id
    and v_totals[rp.seat + 1] = v_max_score
  order by rp.is_bot asc, rp.seat asc
  limit 1;

  insert into public.matches (
    room_id, room_code, mode, max_rounds, rounds_played, winner_user_id, winner_name
  )
  values (
    p_room_id, v_room.code, v_room.mode, v_room.max_rounds, v_rounds_count, v_winner_user, coalesce(v_winner_name, 'Kazanan')
  )
  returning id into v_match_id;

  -- Her koltuk için detaylı istatistik hesapla ve kaydet
  for v_player in
    select * from public.room_players where room_id = p_room_id order by seat asc
  loop
    v_seat := v_player.seat;
    v_score := v_totals[v_seat + 1];
    v_bids_won := 0;
    v_bids_ok := 0;
    v_sinks := 0;
    v_high_bid := 0;

    select 1 + count(*)
    into v_rank
    from generate_series(1, v_room.mode) idx
    where v_totals[idx] > v_score;

    for i in 0..(v_rounds_count - 1) loop
      v_entry := v_history->i;
      v_round_sank := coalesce((v_entry->'sank'->>v_seat)::boolean, false);
      v_round_bid := (v_entry->>'bid')::int;

      if v_round_sank then
        v_sinks := v_sinks + 1;
      end if;

      if (v_entry->>'bidder')::int = v_seat then
        v_bids_won := v_bids_won + 1;
        if not v_round_sank then
          v_bids_ok := v_bids_ok + 1;
          if v_round_bid > v_high_bid then
            v_high_bid := v_round_bid;
          end if;
        end if;
      end if;
    end loop;

    insert into public.match_participants (
      match_id, seat, user_id, is_bot, display_name, avatar_color,
      final_score, rank, is_winner, rounds_played,
      bids_won, bids_succeeded, sinks_count, highest_successful_bid
    )
    values (
      v_match_id, v_seat, v_player.user_id, v_player.is_bot, v_player.display_name, v_player.avatar_color,
      v_score, v_rank, (v_score = v_max_score), v_rounds_count,
      v_bids_won, v_bids_ok, v_sinks, v_high_bid
    );
  end loop;

  -- El el yazboz detaylarını kaydet
  for i in 0..(v_rounds_count - 1) loop
    v_entry := v_history->i;
    insert into public.match_rounds (
      match_id, round_no, bidder_seat, bid, trump, won, scores, sank
    )
    values (
      v_match_id,
      coalesce((v_entry->>'round')::int, i + 1),
      (v_entry->>'bidder')::int,
      (v_entry->>'bid')::int,
      (v_entry->>'trump')::int,
      v_entry->'won',
      v_entry->'scores',
      v_entry->'sank'
    );
  end loop;

  update public.rooms
  set status = 'finished',
      finished_at = now(),
      recorded_match_id = v_match_id,
      public_state = jsonb_set(public_state, '{isMatchOver}', 'true'::jsonb),
      version = version + 1
  where id = p_room_id;

  return v_match_id;
end;
$$;

-- İç yardımcı fonksiyonlara doğrudan client erişimini kapat
revoke all on function public.batak_crypto_random_int(int) from public, anon, authenticated;
revoke all on function public.batak_crypto_shuffle_deck() from public, anon, authenticated;
revoke all on function public.batak_deal_into_room(uuid, int, int, int, jsonb, int, jsonb, int, jsonb) from public, anon, authenticated;
revoke all on function public.batak_record_match_internal(uuid) from public, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 5. İSTEMCİYE AÇIK ATOMİK RPC FONKSİYONLARI (SECURITY DEFINER + FOR UPDATE)
-- ----------------------------------------------------------------------------

-- 5.1 Profil Güncelleme (Benzersiz kullanıcı adı kontrolü + aktif lobideki ismi anında güncelleme)
create or replace function public.update_my_profile(
  p_username text,
  p_avatar_color text
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_uid uuid := auth.uid();
  v_clean text := trim(coalesce(p_username, ''));
  v_col text := coalesce(nullif(p_avatar_color, ''), '#245c4a');
  v_email text;
begin
  if v_uid is null then
    raise exception 'Oturum açmanız gerekiyor.';
  end if;

  if char_length(v_clean) < 2 or char_length(v_clean) > 24 then
    raise exception 'Kullanıcı adı 2 ile 24 karakter arasında olmalıdır.';
  end if;

  if exists (
    select 1 from public.profiles
    where lower(username) = lower(v_clean) and id <> v_uid
  ) then
    raise exception 'Bu kullanıcı adı başka bir oyuncu tarafından kullanılıyor.';
  end if;

  select email into v_email from auth.users where id = v_uid;

  insert into public.profiles (id, username, avatar_color, auth_email)
  values (v_uid, v_clean, v_col, v_email)
  on conflict (id) do update
    set username = excluded.username,
        avatar_color = excluded.avatar_color,
        auth_email = coalesce(public.profiles.auth_email, excluded.auth_email);

  -- Oyuncu şu an açık bir lobide veya masada oturuyorsa koltuktaki adını da anında güncelle
  update public.room_players rp
  set display_name = v_clean,
      avatar_color = v_col
  from public.rooms r
  where rp.room_id = r.id
    and rp.user_id = v_uid
    and r.status in ('lobby', 'playing');

  update public.rooms r
  set version = r.version + 1
  where r.status in ('lobby', 'playing')
    and exists (
      select 1 from public.room_players rp
      where rp.room_id = r.id and rp.user_id = v_uid
    );

  return jsonb_build_object(
    'id', v_uid,
    'username', v_clean,
    'avatar_color', v_col
  );
end;
$$;

-- 5.1b Kullanıcı Adından Giriş E-postasını Bulma (E-posta yazmadan sadece Oyuncu Adı + Şifre ile giriş için)
create or replace function public.resolve_login_email(p_identifier text)
returns text
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_clean text := trim(coalesce(p_identifier, ''));
  v_email text;
begin
  if position('@' in v_clean) > 1 then
    return lower(v_clean);
  end if;

  select coalesce(p.auth_email, u.email)
  into v_email
  from public.profiles p
  left join auth.users u on u.id = p.id
  where lower(p.username) = lower(v_clean)
  limit 1;

  return v_email;
end;
$$;

-- 5.1c Açık Lobileri ve Oyuncunun Yarım Kalan Aktif Masasını Listeleme
create or replace function public.list_lobby_rooms()
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_uid uuid := auth.uid();
  v_my_rooms jsonb;
  v_open_lobbies jsonb;
begin
  if v_uid is null then
    return jsonb_build_object('myRooms', '[]'::jsonb, 'openLobbies', '[]'::jsonb);
  end if;

  -- Oyuncunun şu an koltuğunda oturduğu aktif (lobby veya playing) masalar
  select coalesce(jsonb_agg(row_to_json(mr)::jsonb), '[]'::jsonb)
  into v_my_rooms
  from (
    select
      r.id,
      r.code,
      r.mode,
      r.max_rounds,
      r.status,
      hp.username as host_name,
      (select count(*)::int from public.room_players rp2 where rp2.room_id = r.id) as player_count
    from public.rooms r
    join public.room_players rp on rp.room_id = r.id and rp.user_id = v_uid
    left join public.profiles hp on hp.id = r.host_id
    where r.status in ('lobby', 'playing')
      and r.created_at > now() - interval '12 hours'
    order by r.created_at desc
    limit 3
  ) mr;

  -- Herkesin tek tıkla katılabileceği açık bekleme lobileri
  select coalesce(jsonb_agg(row_to_json(ol)::jsonb), '[]'::jsonb)
  into v_open_lobbies
  from (
    select
      r.id,
      r.code,
      r.mode,
      r.max_rounds,
      hp.username as host_name,
      (select count(*)::int from public.room_players rp2 where rp2.room_id = r.id and not rp2.is_bot) as human_count,
      (select count(*)::int from public.room_players rp3 where rp3.room_id = r.id) as total_seated
    from public.rooms r
    left join public.profiles hp on hp.id = r.host_id
    where r.status = 'lobby'
      and r.created_at > now() - interval '3 hours'
      and (select count(*) from public.room_players rp4 where rp4.room_id = r.id and not rp4.is_bot) < r.mode
    order by r.created_at desc
    limit 10
  ) ol;

  return jsonb_build_object(
    'myRooms', v_my_rooms,
    'openLobbies', v_open_lobbies
  );
end;
$$;

-- 5.2 Hile & F12 Korumalı Durum Okuyucu:
-- * Sadece oyuncunun kendi elini + faz 'reveal' ise açık 4 yer kartını döner.
-- * Oda status <> 'finished' iken history / totals / round_scores bilgisini ASLA göndermez!
-- * Yalnızca status = 'finished' olduğunda tam el el Yazboz geçmişini (history) açar.
create or replace function public.get_my_room_state(p_room_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_uid uuid := auth.uid();
  v_room public.rooms%rowtype;
  v_secrets public.room_secrets%rowtype;
  v_my_seat int := null;
  v_my_hand jsonb := '[]'::jsonb;
  v_kitty jsonb := '[]'::jsonb;
  v_players jsonb;
  v_state jsonb;
begin
  if v_uid is null then
    raise exception 'Oturum açmanız gerekiyor.';
  end if;

  select * into v_room from public.rooms where id = p_room_id;
  if not found then
    raise exception 'Oda bulunamadı.';
  end if;

  select seat into v_my_seat
  from public.room_players
  where room_id = p_room_id and user_id = v_uid
  limit 1;

  -- NOT: get_my_room_state salt-okunur kalmalıdır (burada room_players UPDATE yapılırsa
  -- Realtime postgres_changes dinleyicileri tüm oyuncularda sonsuz döngü tetikler!).
  -- Bağlantı nabzı yalnızca heartbeat_room üzerinden aralıklı güncellenir.

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'seat', rp.seat,
        'user_id', rp.user_id,
        'is_bot', rp.is_bot,
        'display_name', rp.display_name,
        'avatar_color', rp.avatar_color,
        'is_ready', rp.is_ready,
        'last_seen_at', rp.last_seen_at
      )
      order by rp.seat asc
    ),
    '[]'::jsonb
  )
  into v_players
  from public.room_players rp
  where rp.room_id = p_room_id;

  -- Güvenlik garantisi: public_state içinde olası history/totals/scores anahtarlarını temizle
  v_state := coalesce(v_room.public_state, '{}'::jsonb) - 'history' - 'totals' - 'round_scores';

  if v_room.status in ('playing', 'finished') then
    select * into v_secrets from public.room_secrets where room_id = p_room_id;

    if v_my_seat is not null then
      v_my_hand := coalesce(v_secrets.hands->v_my_seat, '[]'::jsonb);
    end if;

    if (v_state->>'phase') = 'reveal' then
      v_kitty := coalesce(v_secrets.kitty, '[]'::jsonb);
    end if;

    v_state := v_state || jsonb_build_object(
      'mySeat', v_my_seat,
      'myHand', coalesce(v_my_hand, '[]'::jsonb),
      'kitty', coalesce(v_kitty, '[]'::jsonb),
      'completedRoundsCount', jsonb_array_length(coalesce(v_secrets.history, '[]'::jsonb))
    );

    -- YALNIZCA maç resmi olarak bittiğinde tüm el el Yazboz geçmişi gönderilir!
    if v_room.status = 'finished' then
      v_state := v_state || jsonb_build_object(
        'history', coalesce(v_secrets.history, '[]'::jsonb)
      );
    end if;
  end if;

  return jsonb_build_object(
    'room', jsonb_build_object(
      'id', v_room.id,
      'code', v_room.code,
      'host_id', v_room.host_id,
      'mode', v_room.mode,
      'max_rounds', v_room.max_rounds,
      'settings', v_room.settings,
      'status', v_room.status,
      'version', v_room.version,
      'recorded_match_id', v_room.recorded_match_id,
      'created_at', v_room.created_at,
      'finished_at', v_room.finished_at
    ),
    'players', v_players,
    'mySeat', v_my_seat,
    'state', case when v_room.status = 'lobby' then null else v_state end
  );
end;
$$;

-- 5.3 Bağlantı Nabzı (Heartbeat — gereksiz Realtime trafiğini önlemek için en az 20 sn arayla yazar)
create or replace function public.heartbeat_room(p_room_id uuid)
returns void
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  if auth.uid() is null then return; end if;
  update public.room_players
  set last_seen_at = now()
  where room_id = p_room_id
    and user_id = auth.uid()
    and last_seen_at < now() - interval '20 seconds';
end;
$$;

-- 5.4 Yeni Oda Kurma
create or replace function public.create_room(
  p_mode int default 3,
  p_max_rounds int default null,
  p_settings jsonb default '{"forceLastBidderMin": true, "mustUndertrump": true}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_uid uuid := auth.uid();
  v_profile public.profiles%rowtype;
  v_chars constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_code text;
  v_room_id uuid;
  i int;
begin
  if v_uid is null then
    raise exception 'Oda kurmak için giriş yapmalısınız.';
  end if;

  if p_mode not in (3, 4) then
    raise exception 'Oyun modu 3 veya 4 kişilik olmalıdır.';
  end if;

  select * into v_profile from public.profiles where id = v_uid;
  if not found then
    insert into public.profiles (id, username)
    values (v_uid, 'Oyuncu_' || substr(v_uid::text, 1, 4))
    returning * into v_profile;
  end if;

  loop
    v_code := '';
    for i in 1..6 loop
      v_code := v_code || substr(v_chars, 1 + public.batak_crypto_random_int(length(v_chars)), 1);
    end loop;
    exit when not exists (select 1 from public.rooms where code = v_code);
  end loop;

  insert into public.rooms (code, host_id, mode, max_rounds, settings, status)
  values (
    v_code,
    v_uid,
    p_mode,
    p_max_rounds,
    coalesce(p_settings, '{"forceLastBidderMin": true, "mustUndertrump": true}'::jsonb),
    'lobby'
  )
  returning id into v_room_id;

  insert into public.room_players (room_id, seat, user_id, is_bot, display_name, avatar_color)
  values (v_room_id, 0, v_uid, false, v_profile.username, v_profile.avatar_color);

  return jsonb_build_object('room_id', v_room_id, 'code', v_code, 'seat', 0);
end;
$$;

-- 5.5 Oda Kodu veya Davet Linkiyle Odaya Katılma / Yeniden Bağlanma
create or replace function public.join_room_by_code(p_code text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_uid uuid := auth.uid();
  v_profile public.profiles%rowtype;
  v_room public.rooms%rowtype;
  v_existing_seat int;
  v_free_seat int := null;
  v_bot_seat int := null;
  s int;
begin
  if v_uid is null then
    raise exception 'Odaya katılmak için giriş yapmalısınız.';
  end if;

  select * into v_room
  from public.rooms
  where code = upper(trim(coalesce(p_code, '')))
  for update;

  if not found then
    raise exception 'Bu koda sahip bir oda bulunamadı.';
  end if;

  select seat into v_existing_seat
  from public.room_players
  where room_id = v_room.id and user_id = v_uid
  limit 1;

  if v_existing_seat is not null then
    update public.room_players
    set last_seen_at = now()
    where room_id = v_room.id and seat = v_existing_seat;

    return jsonb_build_object('room_id', v_room.id, 'code', v_room.code, 'seat', v_existing_seat);
  end if;

  if v_room.status <> 'lobby' then
    raise exception 'Bu masada oyun çoktan başlamış.';
  end if;

  select * into v_profile from public.profiles where id = v_uid;
  if not found then
    insert into public.profiles (id, username)
    values (v_uid, 'Oyuncu_' || substr(v_uid::text, 1, 4))
    returning * into v_profile;
  end if;

  for s in 0..(v_room.mode - 1) loop
    if not exists (select 1 from public.room_players where room_id = v_room.id and seat = s) then
      v_free_seat := s;
      exit;
    end if;
  end loop;

  if v_free_seat is null then
    select seat into v_bot_seat
    from public.room_players
    where room_id = v_room.id and is_bot = true
    order by seat desc
    limit 1;

    if v_bot_seat is null then
      raise exception 'Masa tamamen dolu.';
    end if;

    delete from public.room_players where room_id = v_room.id and seat = v_bot_seat;
    v_free_seat := v_bot_seat;
  end if;

  insert into public.room_players (room_id, seat, user_id, is_bot, display_name, avatar_color)
  values (v_room.id, v_free_seat, v_uid, false, v_profile.username, v_profile.avatar_color);

  update public.rooms set version = version + 1 where id = v_room.id;

  return jsonb_build_object('room_id', v_room.id, 'code', v_room.code, 'seat', v_free_seat);
end;
$$;

-- 5.6 Koltuğa Akıllı Bot Ekle / Çıkar
create or replace function public.toggle_bot_seat(p_room_id uuid, p_seat int)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_uid uuid := auth.uid();
  v_room public.rooms%rowtype;
  v_seat_row public.room_players%rowtype;
  v_bot_names text[] := array['Selin (Bot)', 'Ayşe (Bot)', 'Kerem (Bot)', 'Mehmet (Bot)'];
  v_bot_colors text[] := array['#2f6668', '#3b6b5c', '#4a5878', '#6b4c52'];
begin
  select * into v_room from public.rooms where id = p_room_id for update;
  if not found then raise exception 'Oda bulunamadı.'; end if;
  if v_room.host_id <> v_uid then raise exception 'Sadece oda kurucusu bot ekleyip çıkarabilir.'; end if;
  if v_room.status <> 'lobby' then raise exception 'Oyun başladıktan sonra koltuk değiştirilemez.'; end if;
  if p_seat < 0 or p_seat >= v_room.mode then raise exception 'Geçersiz koltuk numarası.'; end if;

  select * into v_seat_row from public.room_players where room_id = p_room_id and seat = p_seat;

  if not found then
    insert into public.room_players (room_id, seat, user_id, is_bot, display_name, avatar_color)
    values (p_room_id, p_seat, null, true, v_bot_names[p_seat + 1], v_bot_colors[p_seat + 1]);
  elsif v_seat_row.is_bot then
    delete from public.room_players where room_id = p_room_id and seat = p_seat;
  else
    raise exception 'Bu koltukta gerçek bir oyuncu oturuyor.';
  end if;

  update public.rooms set version = version + 1 where id = p_room_id;
  return public.get_my_room_state(p_room_id);
end;
$$;

-- 5.6b Masada Yer Seçme / Koltuk Değiştirme (Lobide)
-- * Her oyuncu boş bir koltuğa veya botun oturduğu koltuğa (botla yer değiştirerek) geçebilir.
-- * Masa dolu olduğunda oda kurucusu (host) istediği gerçek oyuncuyla da koltuk takası yapıp oturma sırasını düzenleyebilir.
create or replace function public.switch_seat(p_room_id uuid, p_target_seat int)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_uid uuid := auth.uid();
  v_room public.rooms%rowtype;
  v_my_row public.room_players%rowtype;
  v_target_row public.room_players%rowtype;
begin
  if v_uid is null then raise exception 'Oturum açmalısınız.'; end if;

  select * into v_room from public.rooms where id = p_room_id for update;
  if not found then raise exception 'Oda bulunamadı.'; end if;
  if v_room.status <> 'lobby' then raise exception 'Oyun başladıktan sonra yer değiştirilemez.'; end if;
  if p_target_seat < 0 or p_target_seat >= v_room.mode then raise exception 'Geçersiz koltuk numarası.'; end if;

  select * into v_my_row from public.room_players where room_id = p_room_id and user_id = v_uid;
  if not found then raise exception 'Bu odada koltuğunuz bulunmuyor.'; end if;

  if v_my_row.seat = p_target_seat then
    return public.get_my_room_state(p_room_id);
  end if;

  select * into v_target_row from public.room_players where room_id = p_room_id and seat = p_target_seat;

  if not found then
    -- Hedef koltuk boş: doğrudan oraya geç
    update public.room_players
    set seat = p_target_seat, last_seen_at = now()
    where room_id = p_room_id and seat = v_my_row.seat;
  elsif v_target_row.is_bot or v_room.host_id = v_uid then
    -- Hedef koltukta bot varsa herkes; gerçek oyuncu varsa oda kurucusu karşılıklı yer değiştirebilir
    -- Primary key (room_id, seat) çakışmasını önlemek için geçici koltuk (-1 yerine sil-ekle veya negatif değer yerine constraint uyumlu takas)
    delete from public.room_players where room_id = p_room_id and seat in (v_my_row.seat, p_target_seat);

    insert into public.room_players (room_id, seat, user_id, is_bot, display_name, avatar_color, is_ready, last_seen_at)
    values
      (p_room_id, p_target_seat, v_my_row.user_id, v_my_row.is_bot, v_my_row.display_name, v_my_row.avatar_color, v_my_row.is_ready, now()),
      (p_room_id, v_my_row.seat, v_target_row.user_id, v_target_row.is_bot, v_target_row.display_name, v_target_row.avatar_color, v_target_row.is_ready, v_target_row.last_seen_at);
  else
    raise exception 'Bu koltuk dolu. Boş bir koltuk seçin veya kurucudan sıra değişimi isteyin.';
  end if;

  update public.rooms set version = version + 1 where id = p_room_id;
  return public.get_my_room_state(p_room_id);
end;
$$;

-- 5.7 Oyunu Başlat
create or replace function public.start_game(p_room_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_uid uuid := auth.uid();
  v_room public.rooms%rowtype;
  v_player_count int;
begin
  select * into v_room from public.rooms where id = p_room_id for update;
  if not found then raise exception 'Oda bulunamadı.'; end if;
  if v_room.host_id <> v_uid then raise exception 'Oyunu yalnızca oda kurucusu başlatabilir.'; end if;
  if v_room.status <> 'lobby' then raise exception 'Oyun zaten başlamış.'; end if;

  select count(*) into v_player_count from public.room_players where room_id = p_room_id;
  if v_player_count <> v_room.mode then
    raise exception 'Masada boş koltuk var. Arkadaşınızı davet edin veya boş koltuklara bot ekleyin.';
  end if;

  perform public.batak_deal_into_room(
    p_room_id,
    v_room.mode,
    0,
    0,
    '[]'::jsonb,
    v_room.max_rounds,
    v_room.settings,
    null,
    null
  );

  return public.get_my_room_state(p_room_id);
end;
$$;

-- 5.7b Harfsiz El Kararı ("Eli Boz (Yeniden Dağıt)" veya "Devam Et")
create or replace function public.batak_apply_no_face_for_seat(
  p_room_id uuid,
  p_seat int,
  p_cancel boolean
)
returns void
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_room public.rooms%rowtype;
  v_secrets public.room_secrets%rowtype;
  v_st jsonb;
  v_pending int[];
  v_remaining int[];
  v_bid_starter int;
begin
  select * into v_room from public.rooms where id = p_room_id;
  v_st := v_room.public_state;

  if (v_st->>'phase') <> 'no_face_check' then
    raise exception 'Harfsiz el kontrolü aşamasında değiliz.';
  end if;

  select * into v_secrets from public.room_secrets where room_id = p_room_id for update;

  select coalesce(array_agg(val::int order by ord), array[]::int[])
  into v_pending
  from jsonb_array_elements_text(coalesce(v_secrets.no_face_seats, '[]'::jsonb)) with ordinality as t(val, ord);

  if coalesce(array_length(v_pending, 1), 0) = 0 or v_pending[1] <> p_seat then
    raise exception 'Harfsiz el kararı sırası bu koltukta değil.';
  end if;

  if not public.batak_hand_has_no_face(v_secrets.hands->p_seat) then
    raise exception 'Elinizde harf bulunuyor, el bozulamaz.';
  end if;

  v_bid_starter := coalesce(
    (v_st->>'bidStarter')::int,
    ((v_st->>'round')::int + coalesce((v_st->>'redealCount')::int, 0)) % v_room.mode
  );

  -- "Eli Boz" seçildiyse aynı el numarasıyla sıfırdan kart dağıt (el sayacı artmaz!)
  if coalesce(p_cancel, false) then
    perform public.batak_deal_into_room(
      p_room_id,
      v_room.mode,
      (v_st->>'round')::int,
      coalesce((v_st->>'redealCount')::int, 0) + 1,
      coalesce(v_secrets.history, '[]'::jsonb),
      v_room.max_rounds,
      v_room.settings,
      v_bid_starter,
      jsonb_build_object('type', 'no_face', 'seat', p_seat)
    );
    return;
  end if;

  -- "Devam Et" seçildiyse sıradaki harfsiz el varsa ona geç, yoksa ihaleye başla
  v_remaining := v_pending[2:coalesce(array_length(v_pending, 1), 1)];

  if coalesce(array_length(v_remaining, 1), 0) > 0 then
    update public.room_secrets
    set no_face_seats = to_jsonb(v_remaining)
    where room_id = p_room_id;

    v_st := v_st || jsonb_build_object('turn', v_remaining[1]);
    update public.rooms set public_state = v_st, version = version + 1 where id = p_room_id;
    return;
  end if;

  update public.room_secrets
  set no_face_seats = '[]'::jsonb
  where room_id = p_room_id;

  v_st := v_st || jsonb_build_object(
    'phase', 'bid',
    'turn', v_bid_starter
  );
  update public.rooms set public_state = v_st, version = version + 1 where id = p_room_id;
end;
$$;

revoke all on function public.batak_apply_no_face_for_seat(uuid, int, boolean) from public, anon, authenticated;

create or replace function public.resolve_no_face(p_room_id uuid, p_cancel boolean)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_uid uuid := auth.uid();
  v_room public.rooms%rowtype;
  v_seat int;
begin
  select * into v_room from public.rooms where id = p_room_id for update;
  if not found then raise exception 'Oda bulunamadı.'; end if;

  select seat into v_seat from public.room_players where room_id = p_room_id and user_id = v_uid;
  if v_seat is null then raise exception 'Bu masada oyuncu değilsiniz.'; end if;

  perform public.batak_apply_no_face_for_seat(p_room_id, v_seat, p_cancel);
  return public.get_my_room_state(p_room_id);
end;
$$;

-- 5.8 İhale Ver / Pas Geç (İç doğrulama fonksiyonu + RPC sarmalayıcı)
create or replace function public.batak_apply_bid_for_seat(
  p_room_id uuid,
  p_seat int,
  p_bid int
)
returns void
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_room public.rooms%rowtype;
  v_secrets public.room_secrets%rowtype;
  v_st jsonb;
  v_n int;
  v_turn int;
  v_high int;
  v_bidder int;
  v_min_bid int;
  v_max_bid int;
  v_min_allowed int;
  v_passed int[];
  v_bids jsonb;
  v_force_last boolean;
  v_last_seat int;
  v_next_turn int;
  i int;
begin
  select * into v_room from public.rooms where id = p_room_id;
  v_st := v_room.public_state;
  v_n := v_room.mode;

  if (v_st->>'phase') <> 'bid' then
    raise exception 'Şu an ihale aşamasında değiliz.';
  end if;

  v_turn := (v_st->>'turn')::int;
  if p_seat <> v_turn then
    raise exception 'İhale sırası bu koltukta değil.';
  end if;

  select coalesce(array_agg(val::int order by ord), array[]::int[])
  into v_passed
  from jsonb_array_elements_text(coalesce(v_st->'passed', '[]'::jsonb)) with ordinality as t(val, ord);

  if p_seat = any(v_passed) then
    raise exception 'Pas geçen oyuncu tekrar konuşamaz.';
  end if;

  v_high := coalesce((v_st->>'high')::int, 0);
  v_bidder := case when v_st->'bidder' = 'null'::jsonb or v_st->>'bidder' is null then null else (v_st->>'bidder')::int end;
  -- 3'lü Gömmeli'de kalma alt sınırı 7, ihaleye kendi isteğinle girme alt sınırı min 8! (4'lüde 5)
  v_min_bid := case when v_n = 3 then 8 else 5 end;
  v_max_bid := case when v_n = 3 then 16 else 13 end;
  v_min_allowed := greatest(v_min_bid, v_high + 1);
  v_bids := coalesce(v_st->'bids', '{}'::jsonb);

  if p_bid <> 0 and (p_bid < v_min_allowed or p_bid > v_max_bid) then
    raise exception 'Geçersiz ihale değeri.';
  end if;

  -- PAS DURUMU
  if p_bid = 0 then
    v_passed := array_append(v_passed, p_seat);
    v_bids := jsonb_set(v_bids, array[p_seat::text], '"Pas"'::jsonb);

    -- Herkes (n oyuncunun tamamı) pas geçtiyse:
    if array_length(v_passed, 1) = v_n then
      v_force_last := coalesce((v_room.settings->>'forceLastBidderMin')::boolean, true);
      if v_force_last then
        -- Varsayılan kural: Kimse 8+ (4'lüde 5+) demediği için ihale ilk söz sahibi olan staySeat'e 7/5'ten kalır!
        v_last_seat := coalesce(
          case when v_st->'staySeat' = 'null'::jsonb or v_st->>'staySeat' is null then null else (v_st->>'staySeat')::int end,
          ((v_st->>'round')::int % v_n)
        );
        v_bids := jsonb_set(v_bids, array[v_last_seat::text], to_jsonb(case when v_n = 3 then 7 else 5 end));
        v_st := v_st || jsonb_build_object(
          'passed', to_jsonb(v_passed),
          'bids', v_bids,
          'high', case when v_n = 3 then 7 else 5 end,
          'bidder', v_last_seat,
          'turn', v_last_seat,
          'stayedByAllPass', true,
          'phase', 'trump'
        );
        update public.rooms set public_state = v_st, version = version + 1 where id = p_room_id;
        return;
      end if;

      -- Kalma kuralı ayarlardan özel olarak kapatıldıysa el yeniden dağıtılır
      select * into v_secrets from public.room_secrets where room_id = p_room_id;
      perform public.batak_deal_into_room(
        p_room_id,
        v_n,
        (v_st->>'round')::int,
        coalesce((v_st->>'redealCount')::int, 0) + 1,
        coalesce(v_secrets.history, '[]'::jsonb),
        v_room.max_rounds,
        v_room.settings,
        null,
        jsonb_build_object('type', 'all_pass')
      );
      return;
    end if;

    -- n - 1 kişi pas geçtiyse:
    if array_length(v_passed, 1) = v_n - 1 then
      -- 1) Birisi zaten 8+ (4'lüde 5+) ile ihaleye girmişse diğer herkes pas dediği için ihale onda kalır
      if v_high > 0 and v_bidder is not null then
        v_st := v_st || jsonb_build_object(
          'passed', to_jsonb(v_passed),
          'bids', v_bids,
          'turn', v_bidder,
          'stayedByAllPass', false,
          'phase', 'trump'
        );
        update public.rooms set public_state = v_st, version = version + 1 where id = p_room_id;
        return;
      end if;

      -- 2) Henüz kimse ihaleye girmediyse henüz konuşmamış son oyuncuya söz hakkı verilir
      select s into v_last_seat
      from generate_series(0, v_n - 1) s
      where not (s = any(v_passed))
      limit 1;

      v_st := v_st || jsonb_build_object(
        'passed', to_jsonb(v_passed),
        'bids', v_bids,
        'turn', v_last_seat
      );

      update public.rooms set public_state = v_st, version = version + 1 where id = p_room_id;
      return;
    end if;

    v_next_turn := (p_seat + 1) % v_n;
    for i in 1..v_n loop
      exit when not (v_next_turn = any(v_passed));
      v_next_turn := (v_next_turn + 1) % v_n;
    end loop;

    v_st := v_st || jsonb_build_object(
      'passed', to_jsonb(v_passed),
      'bids', v_bids,
      'turn', v_next_turn
    );
    update public.rooms set public_state = v_st, version = version + 1 where id = p_room_id;
    return;
  end if;

  -- TEKLİF DURUMU (p_bid > 0)
  v_bids := jsonb_set(v_bids, array[p_seat::text], to_jsonb(p_bid));

  if p_bid = v_max_bid or coalesce(array_length(v_passed, 1), 0) = v_n - 1 then
    v_st := v_st || jsonb_build_object(
      'bids', v_bids,
      'high', p_bid,
      'bidder', p_seat,
      'turn', p_seat,
      'phase', 'trump'
    );
    update public.rooms set public_state = v_st, version = version + 1 where id = p_room_id;
    return;
  end if;

  v_next_turn := (p_seat + 1) % v_n;
  for i in 1..v_n loop
    exit when not (v_next_turn = any(v_passed));
    v_next_turn := (v_next_turn + 1) % v_n;
  end loop;

  v_st := v_st || jsonb_build_object(
    'bids', v_bids,
    'high', p_bid,
    'bidder', p_seat,
    'turn', v_next_turn
  );
  update public.rooms set public_state = v_st, version = version + 1 where id = p_room_id;
end;
$$;

revoke all on function public.batak_apply_bid_for_seat(uuid, int, int) from public, anon, authenticated;

create or replace function public.submit_bid(p_room_id uuid, p_bid int)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_uid uuid := auth.uid();
  v_room public.rooms%rowtype;
  v_seat int;
begin
  select * into v_room from public.rooms where id = p_room_id for update;
  if not found then raise exception 'Oda bulunamadı.'; end if;

  select seat into v_seat from public.room_players where room_id = p_room_id and user_id = v_uid;
  if v_seat is null then raise exception 'Bu masada oyuncu değilsiniz.'; end if;

  perform public.batak_apply_bid_for_seat(p_room_id, v_seat, p_bid);
  return public.get_my_room_state(p_room_id);
end;
$$;

-- 5.9 Koz Seçimi
create or replace function public.batak_apply_trump_for_seat(
  p_room_id uuid,
  p_seat int,
  p_suit int
)
returns void
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_room public.rooms%rowtype;
  v_st jsonb;
  v_bidder int;
begin
  select * into v_room from public.rooms where id = p_room_id;
  v_st := v_room.public_state;

  if (v_st->>'phase') <> 'trump' then
    raise exception 'Koz seçimi aşamasında değiliz.';
  end if;

  v_bidder := (v_st->>'bidder')::int;
  if p_seat <> v_bidder then
    raise exception 'Kozu yalnızca ihaleyi kazanan oyuncu seçebilir.';
  end if;

  if p_suit not in (0, 1, 2, 3) then
    raise exception 'Geçersiz koz rengi.';
  end if;

  v_st := v_st || jsonb_build_object(
    'trump', p_suit,
    'turn', v_bidder,
    'phase', case when v_room.mode = 3 then 'bury' else 'play' end
  );

  update public.rooms set public_state = v_st, version = version + 1 where id = p_room_id;
end;
$$;

revoke all on function public.batak_apply_trump_for_seat(uuid, int, int) from public, anon, authenticated;

create or replace function public.select_trump(p_room_id uuid, p_suit int)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_uid uuid := auth.uid();
  v_room public.rooms%rowtype;
  v_seat int;
begin
  select * into v_room from public.rooms where id = p_room_id for update;
  if not found then raise exception 'Oda bulunamadı.'; end if;

  select seat into v_seat from public.room_players where room_id = p_room_id and user_id = v_uid;
  if v_seat is null then raise exception 'Bu masada oyuncu değilsiniz.'; end if;

  perform public.batak_apply_trump_for_seat(p_room_id, v_seat, p_suit);
  return public.get_my_room_state(p_room_id);
end;
$$;

-- 5.10 Gizli 4 Kart Gömme (3'lü Mod)
create or replace function public.batak_apply_bury_for_seat(
  p_room_id uuid,
  p_seat int,
  p_card_ids int[]
)
returns void
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_room public.rooms%rowtype;
  v_secrets public.room_secrets%rowtype;
  v_st jsonb;
  v_bidder int;
  v_distinct_count int;
  v_bidder_hand jsonb;
  v_matched_count int;
  v_remaining jsonb;
  v_buried jsonb;
  v_hands jsonb;
  v_counts jsonb;
begin
  select * into v_room from public.rooms where id = p_room_id;
  v_st := v_room.public_state;

  if v_room.mode <> 3 or (v_st->>'phase') <> 'bury' then
    raise exception 'Kart gömme aşamasında değiliz.';
  end if;

  v_bidder := (v_st->>'bidder')::int;
  if p_seat <> v_bidder then
    raise exception 'Sadece ihaleyi alan oyuncu kart gömebilir.';
  end if;

  select count(distinct x) into v_distinct_count from unnest(p_card_ids) x;
  if coalesce(array_length(p_card_ids, 1), 0) <> 4 or v_distinct_count <> 4 then
    raise exception 'Tam olarak 4 farklı kart seçmelisiniz.';
  end if;

  select * into v_secrets from public.room_secrets where room_id = p_room_id for update;
  v_bidder_hand := v_secrets.hands->v_bidder;

  select count(*)
  into v_matched_count
  from jsonb_array_elements(v_bidder_hand) c
  where ((c->>'id')::int) = any(p_card_ids);

  if v_matched_count <> 4 then
    raise exception 'Gömülmek istenen kartlar elinizde bulunmuyor.';
  end if;

  select public.batak_sort_hand(coalesce(jsonb_agg(c), '[]'::jsonb))
  into v_remaining
  from jsonb_array_elements(v_bidder_hand) c
  where not (((c->>'id')::int) = any(p_card_ids));

  select coalesce(jsonb_agg(c), '[]'::jsonb)
  into v_buried
  from jsonb_array_elements(v_bidder_hand) c
  where ((c->>'id')::int) = any(p_card_ids);

  v_hands := jsonb_set(v_secrets.hands, array[v_bidder::text], v_remaining);

  update public.room_secrets
  set hands = v_hands,
      buried = v_buried
  where room_id = p_room_id;

  v_counts := jsonb_set(
    v_st->'handCounts',
    array[v_bidder::text],
    to_jsonb(jsonb_array_length(v_remaining))
  );

  v_st := v_st || jsonb_build_object(
    'handCounts', v_counts,
    'phase', 'reveal',
    'turn', v_bidder,
    'kitty', v_secrets.kitty
  );

  update public.rooms set public_state = v_st, version = version + 1 where id = p_room_id;
end;
$$;

revoke all on function public.batak_apply_bury_for_seat(uuid, int, int[]) from public, anon, authenticated;

create or replace function public.bury_cards(p_room_id uuid, p_card_ids int[])
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_uid uuid := auth.uid();
  v_room public.rooms%rowtype;
  v_seat int;
begin
  select * into v_room from public.rooms where id = p_room_id for update;
  if not found then raise exception 'Oda bulunamadı.'; end if;

  select seat into v_seat from public.room_players where room_id = p_room_id and user_id = v_uid;
  if v_seat is null then raise exception 'Bu masada oyuncu değilsiniz.'; end if;

  perform public.batak_apply_bury_for_seat(p_room_id, v_seat, p_card_ids);
  return public.get_my_room_state(p_room_id);
end;
$$;

-- 5.11 Açılan 4 Yer Kartını Eline Al ('reveal' -> 'play')
create or replace function public.take_kitty(p_room_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_uid uuid := auth.uid();
  v_room public.rooms%rowtype;
  v_secrets public.room_secrets%rowtype;
  v_st jsonb;
  v_bidder int;
  v_merged jsonb;
  v_hands jsonb;
  v_counts jsonb;
begin
  if v_uid is null then raise exception 'Oturum açmalısınız.'; end if;

  select * into v_room from public.rooms where id = p_room_id for update;
  if not found then raise exception 'Oda bulunamadı.'; end if;

  if not exists (select 1 from public.room_players where room_id = p_room_id and user_id = v_uid) then
    raise exception 'Bu masada oyuncu değilsiniz.';
  end if;

  v_st := v_room.public_state;
  if (v_st->>'phase') <> 'reveal' then
    return public.get_my_room_state(p_room_id);
  end if;

  v_bidder := (v_st->>'bidder')::int;
  select * into v_secrets from public.room_secrets where room_id = p_room_id for update;

  v_merged := public.batak_sort_hand((v_secrets.hands->v_bidder) || v_secrets.kitty);
  v_hands := jsonb_set(v_secrets.hands, array[v_bidder::text], v_merged);

  update public.room_secrets set hands = v_hands where room_id = p_room_id;

  v_counts := jsonb_set(v_st->'handCounts', array[v_bidder::text], to_jsonb(jsonb_array_length(v_merged)));

  v_st := v_st || jsonb_build_object(
    'handCounts', v_counts,
    'kitty', '[]'::jsonb,
    'kittyCount', 0,
    'phase', 'play',
    'turn', v_bidder
  );

  update public.rooms set public_state = v_st, version = version + 1 where id = p_room_id;
  return public.get_my_room_state(p_room_id);
end;
$$;

-- 5.12 Kart Oynama
create or replace function public.batak_apply_play_for_seat(
  p_room_id uuid,
  p_seat int,
  p_card_id int
)
returns void
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_room public.rooms%rowtype;
  v_secrets public.room_secrets%rowtype;
  v_st jsonb;
  v_n int;
  v_turn int;
  v_trump int;
  v_broken boolean;
  v_must_undertrump boolean;
  v_trick jsonb;
  v_hand jsonb;
  v_legal int[];
  v_card jsonb;
  v_new_hand jsonb;
  v_hands jsonb;
  v_counts jsonb;
  v_full boolean;
  v_winner int := null;
begin
  select * into v_room from public.rooms where id = p_room_id;
  v_st := v_room.public_state;
  v_n := v_room.mode;

  if (v_st->>'phase') <> 'play' then
    raise exception 'Kart oynama aşamasında değiliz.';
  end if;

  v_trick := coalesce(v_st->'trick', '[]'::jsonb);
  if jsonb_array_length(v_trick) >= v_n then
    raise exception 'Önce masadaki tamamlanan el toplanmalı.';
  end if;

  v_turn := (v_st->>'turn')::int;
  if p_seat <> v_turn then
    raise exception 'Oynama sırası sizde değil.';
  end if;

  v_trump := (v_st->>'trump')::int;
  v_broken := coalesce((v_st->>'broken')::boolean, false);
  v_must_undertrump := coalesce((v_room.settings->>'mustUndertrump')::boolean, true);

  select * into v_secrets from public.room_secrets where room_id = p_room_id for update;
  v_hand := v_secrets.hands->p_seat;

  v_legal := public.batak_legal_ids(v_hand, v_trick, v_trump, v_broken, v_must_undertrump);
  if not (p_card_id = any(v_legal)) then
    raise exception 'Bu kart Batak kurallarına göre oynanamaz.';
  end if;

  select c into v_card
  from jsonb_array_elements(v_hand) c
  where (c->>'id')::int = p_card_id
  limit 1;

  select public.batak_sort_hand(coalesce(jsonb_agg(c), '[]'::jsonb))
  into v_new_hand
  from jsonb_array_elements(v_hand) c
  where (c->>'id')::int <> p_card_id;

  v_hands := jsonb_set(v_secrets.hands, array[p_seat::text], v_new_hand);
  update public.room_secrets set hands = v_hands where room_id = p_room_id;

  v_trick := v_trick || jsonb_build_array(jsonb_build_object('p', p_seat, 'c', v_card));
  v_broken := v_broken or ((v_card->>'s')::int = v_trump);
  v_full := (jsonb_array_length(v_trick) = v_n);

  if v_full then
    v_winner := (public.batak_best_play(v_trick, v_trump)->>'p')::int;
  end if;

  v_counts := jsonb_set(
    v_st->'handCounts',
    array[p_seat::text],
    to_jsonb(jsonb_array_length(v_new_hand))
  );

  v_st := v_st || jsonb_build_object(
    'handCounts', v_counts,
    'trick', v_trick,
    'trickWinner', v_winner,
    'broken', v_broken,
    'turn', case when v_full then v_winner else (p_seat + 1) % v_n end
  );

  update public.rooms set public_state = v_st, version = version + 1 where id = p_room_id;
end;
$$;

revoke all on function public.batak_apply_play_for_seat(uuid, int, int) from public, anon, authenticated;

create or replace function public.play_card(p_room_id uuid, p_card_id int)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_uid uuid := auth.uid();
  v_room public.rooms%rowtype;
  v_seat int;
begin
  select * into v_room from public.rooms where id = p_room_id for update;
  if not found then raise exception 'Oda bulunamadı.'; end if;

  select seat into v_seat from public.room_players where room_id = p_room_id and user_id = v_uid;
  if v_seat is null then raise exception 'Bu masada oyuncu değilsiniz.'; end if;

  perform public.batak_apply_play_for_seat(p_room_id, v_seat, p_card_id);
  return public.get_my_room_state(p_room_id);
end;
$$;

-- 5.13 Tamamlanan Eli Masadan Topla (Skor kaydı yalnızca gizli room_secrets.history'ye yazılır!)
create or replace function public.collect_trick(p_room_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_uid uuid := auth.uid();
  v_room public.rooms%rowtype;
  v_secrets public.room_secrets%rowtype;
  v_st jsonb;
  v_n int;
  v_trick jsonb;
  v_trump int;
  v_winner int;
  v_won int[];
  v_cards_left int;
  v_bidder int;
  v_high int;
  v_min_safe int;
  v_sank boolean[];
  v_scores int[];
  v_round_entry jsonb;
  v_history jsonb;
  v_is_match_over boolean := false;
  i int;
begin
  if v_uid is null then raise exception 'Oturum açmalısınız.'; end if;

  select * into v_room from public.rooms where id = p_room_id for update;
  if not found then raise exception 'Oda bulunamadı.'; end if;

  if not exists (select 1 from public.room_players where room_id = p_room_id and user_id = v_uid) then
    raise exception 'Bu masada oyuncu değilsiniz.';
  end if;

  v_st := v_room.public_state;
  v_n := v_room.mode;
  v_trick := coalesce(v_st->'trick', '[]'::jsonb);

  if (v_st->>'phase') <> 'play' or jsonb_array_length(v_trick) <> v_n then
    return public.get_my_room_state(p_room_id);
  end if;

  v_trump := (v_st->>'trump')::int;
  v_winner := (public.batak_best_play(v_trick, v_trump)->>'p')::int;

  select array_agg(val::int order by ord)
  into v_won
  from jsonb_array_elements_text(v_st->'won') with ordinality as t(val, ord);

  v_won[v_winner + 1] := v_won[v_winner + 1] + 1;
  v_cards_left := (v_st->'handCounts'->>0)::int;

  if v_cards_left > 0 then
    v_st := v_st || jsonb_build_object(
      'won', to_jsonb(v_won),
      'lastTrick', v_trick,
      'lastTrickWinner', v_winner,
      'trick', '[]'::jsonb,
      'trickWinner', null,
      'turn', v_winner
    );
    update public.rooms set public_state = v_st, version = version + 1 where id = p_room_id;
    return public.get_my_room_state(p_room_id);
  end if;

  -- El tamamlandı -> Puanlama ve Batma hesabı (GİZLİ room_secrets.history tablosuna!)
  select * into v_secrets from public.room_secrets where room_id = p_room_id for update;

  v_bidder := (v_st->>'bidder')::int;
  v_high := (v_st->>'high')::int;
  v_min_safe := case when v_n = 3 then 2 else 1 end;
  v_sank := array_fill(false, array[v_n]);
  v_scores := array_fill(0, array[v_n]);

  for i in 0..(v_n - 1) loop
    if i = v_bidder then
      v_sank[i + 1] := (v_won[i + 1] < v_high);
    else
      v_sank[i + 1] := (v_won[i + 1] < v_min_safe);
    end if;

    if v_sank[i + 1] then
      v_scores[i + 1] := -(v_high * 10);
    else
      v_scores[i + 1] := v_won[i + 1] * 10;
    end if;
  end loop;

  v_round_entry := jsonb_build_object(
    'round', (v_st->>'round')::int + 1,
    'bidder', v_bidder,
    'bid', v_high,
    'trump', v_trump,
    'won', to_jsonb(v_won),
    'scores', to_jsonb(v_scores),
    'sank', to_jsonb(v_sank)
  );

  v_history := coalesce(v_secrets.history, '[]'::jsonb) || jsonb_build_array(v_round_entry);

  update public.room_secrets
  set history = v_history
  where room_id = p_room_id;

  if v_room.max_rounds is not null and jsonb_array_length(v_history) >= v_room.max_rounds then
    v_is_match_over := true;
  end if;

  -- public_state'e history/scores/totals YAZILMAZ; yalnızca bu elin alınan el sayısı (won) ve tamamlanan el adedi yazılır!
  v_st := (v_st - 'history' - 'totals' - 'round_scores') || jsonb_build_object(
    'won', to_jsonb(v_won),
    'lastTrick', v_trick,
    'lastTrickWinner', v_winner,
    'trick', '[]'::jsonb,
    'trickWinner', null,
    'turn', v_winner,
    'phase', 'done',
    'completedRoundsCount', jsonb_array_length(v_history),
    'isMatchOver', v_is_match_over
  );

  update public.rooms set public_state = v_st, version = version + 1 where id = p_room_id;

  if v_is_match_over then
    perform public.batak_record_match_internal(p_room_id);
  end if;

  return public.get_my_room_state(p_room_id);
end;
$$;

-- 5.14 Sıradaki Eli Dağıt
create or replace function public.next_round(p_room_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_uid uuid := auth.uid();
  v_room public.rooms%rowtype;
  v_secrets public.room_secrets%rowtype;
  v_st jsonb;
begin
  if v_uid is null then raise exception 'Oturum açmalısınız.'; end if;

  select * into v_room from public.rooms where id = p_room_id for update;
  if not found then raise exception 'Oda bulunamadı.'; end if;

  if not exists (select 1 from public.room_players where room_id = p_room_id and user_id = v_uid) then
    raise exception 'Bu masada oyuncu değilsiniz.';
  end if;

  v_st := v_room.public_state;
  if (v_st->>'phase') <> 'done' then
    return public.get_my_room_state(p_room_id);
  end if;

  if coalesce((v_st->>'isMatchOver')::boolean, false) or v_room.status = 'finished' then
    raise exception 'Bu maç tamamlandı.';
  end if;

  select * into v_secrets from public.room_secrets where room_id = p_room_id;

  perform public.batak_deal_into_room(
    p_room_id,
    v_room.mode,
    (v_st->>'round')::int + 1,
    0,
    coalesce(v_secrets.history, '[]'::jsonb),
    v_room.max_rounds,
    v_room.settings,
    null,
    null
  );

  return public.get_my_room_state(p_room_id);
end;
$$;

-- 5.15 Ucu Açık Masayı Bitir & Rekorlara İşle
create or replace function public.finish_match_and_record(p_room_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_uid uuid := auth.uid();
  v_room public.rooms%rowtype;
  v_match_id uuid;
begin
  if v_uid is null then raise exception 'Oturum açmalısınız.'; end if;

  select * into v_room from public.rooms where id = p_room_id for update;
  if not found then raise exception 'Oda bulunamadı.'; end if;

  if v_room.host_id <> v_uid then
    raise exception 'Masayı yalnızca oda kurucusu sonlandırabilir.';
  end if;

  v_match_id := public.batak_record_match_internal(p_room_id);
  return public.get_my_room_state(p_room_id);
end;
$$;

-- 5.16 Sunucu Taraflı Akıllı Bot Hamlesi (Harfsiz elde bot otomatik eli bozar!)
create or replace function public.run_bot_step(p_room_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_uid uuid := auth.uid();
  v_room public.rooms%rowtype;
  v_secrets public.room_secrets%rowtype;
  v_st jsonb;
  v_phase text;
  v_actor int;
  v_is_bot boolean := false;
  v_hand jsonb;
  v_best_suit int := 0;
  v_best_suit_score int := -1;
  v_suit_score int;
  v_trump_len int;
  v_est numeric;
  v_high int;
  v_next_bid int;
  v_min_bid int;
  v_max_bid int;
  v_trump int;
  v_bury_ids int[];
  v_trick jsonb;
  v_legal int[];
  v_top jsonb;
  v_top_s int;
  v_top_r int;
  v_chosen_id int;
  s int;
begin
  if v_uid is null then raise exception 'Oturum açmalısınız.'; end if;

  select * into v_room from public.rooms where id = p_room_id for update;
  if not found or v_room.status <> 'playing' then
    return public.get_my_room_state(p_room_id);
  end if;

  if not exists (select 1 from public.room_players where room_id = p_room_id and user_id = v_uid) then
    raise exception 'Bu masada oyuncu değilsiniz.';
  end if;

  v_st := v_room.public_state;
  v_phase := v_st->>'phase';

  if v_phase in ('no_face_check', 'bid', 'play') then
    v_actor := (v_st->>'turn')::int;
  elsif v_phase in ('trump', 'bury') then
    v_actor := (v_st->>'bidder')::int;
  else
    return public.get_my_room_state(p_room_id);
  end if;

  if v_phase = 'play' and jsonb_array_length(coalesce(v_st->'trick', '[]'::jsonb)) >= v_room.mode then
    return public.get_my_room_state(p_room_id);
  end if;

  select rp.is_bot into v_is_bot
  from public.room_players rp
  where rp.room_id = p_room_id and rp.seat = v_actor;

  if not coalesce(v_is_bot, false) then
    return public.get_my_room_state(p_room_id);
  end if;

  -- Harfsiz el geldiyse bot otomatik olarak eli bozar
  if v_phase = 'no_face_check' then
    perform public.batak_apply_no_face_for_seat(p_room_id, v_actor, true);
    return public.get_my_room_state(p_room_id);
  end if;

  -- Bot yalnızca kendi elini (rs.hands->v_actor) okur!
  select * into v_secrets from public.room_secrets where room_id = p_room_id;
  v_hand := coalesce(v_secrets.hands->v_actor, '[]'::jsonb);

  for s in 0..3 loop
    select coalesce(
      sum(10 + greatest(0, (c->>'r')::int - 9) * 2 + case when (c->>'r')::int = 14 then 4 else 0 end),
      0
    )
    into v_suit_score
    from jsonb_array_elements(v_hand) c
    where (c->>'s')::int = s;

    if v_suit_score > v_best_suit_score then
      v_best_suit_score := v_suit_score;
      v_best_suit := s;
    end if;
  end loop;

  if v_phase = 'bid' then
    select count(*) into v_trump_len
    from jsonb_array_elements(v_hand) c
    where (c->>'s')::int = v_best_suit;

    select
      greatest(0, v_trump_len - 3) * 0.92
      + (case when v_room.mode = 3 then 1.85 else 0.55 end)
      + coalesce(sum(
          case
            when (c->>'r')::int = 14 then 1.0
            when (c->>'r')::int = 13 then 0.65
            when (c->>'r')::int = 12 then 0.35
            else 0
          end
        ), 0)
    into v_est
    from jsonb_array_elements(v_hand) c;

    v_high := coalesce((v_st->>'high')::int, 0);
    v_min_bid := case when v_room.mode = 3 then 8 else 5 end;
    v_max_bid := case when v_room.mode = 3 then 16 else 13 end;
    v_next_bid := case when v_high > 0 then v_high + 1 else v_min_bid end;

    if v_next_bid <= v_max_bid and v_next_bid <= floor(v_est)::int then
      perform public.batak_apply_bid_for_seat(p_room_id, v_actor, v_next_bid);
    else
      perform public.batak_apply_bid_for_seat(p_room_id, v_actor, 0);
    end if;

    return public.get_my_room_state(p_room_id);
  end if;

  if v_phase = 'trump' then
    perform public.batak_apply_trump_for_seat(p_room_id, v_actor, v_best_suit);
    return public.get_my_room_state(p_room_id);
  end if;

  if v_phase = 'bury' then
    v_trump := (v_st->>'trump')::int;

    select array_agg(cid)
    into v_bury_ids
    from (
      select (c->>'id')::int as cid
      from jsonb_array_elements(v_hand) c
      order by
        (case when (c->>'s')::int = v_trump then 200 else 0 end)
        + (case when (c->>'r')::int = 14 then 150 else 0 end)
        + (c->>'r')::int asc
      limit 4
    ) sub;

    perform public.batak_apply_bury_for_seat(p_room_id, v_actor, v_bury_ids);
    return public.get_my_room_state(p_room_id);
  end if;

  if v_phase = 'play' then
    v_trump := (v_st->>'trump')::int;
    v_trick := coalesce(v_st->'trick', '[]'::jsonb);
    v_legal := public.batak_legal_ids(
      v_hand,
      v_trick,
      v_trump,
      coalesce((v_st->>'broken')::boolean, false),
      coalesce((v_room.settings->>'mustUndertrump')::boolean, true)
    );

    if jsonb_array_length(v_trick) = 0 then
      select (c->>'id')::int
      into v_chosen_id
      from jsonb_array_elements(v_hand) c
      where ((c->>'id')::int) = any(v_legal)
      order by
        case when (c->>'r')::int = 14 and (c->>'s')::int <> v_trump then 0 else 1 end asc,
        ((c->>'r')::int + case when (c->>'s')::int = v_trump then 22 else 0 end) asc
      limit 1;
    else
      v_top := public.batak_best_play(v_trick, v_trump)->'c';
      v_top_s := (v_top->>'s')::int;
      v_top_r := (v_top->>'r')::int;

      select (c->>'id')::int
      into v_chosen_id
      from jsonb_array_elements(v_hand) c
      where ((c->>'id')::int) = any(v_legal)
        and (
          ((c->>'s')::int = v_top_s and (c->>'r')::int > v_top_r)
          or ((c->>'s')::int <> v_top_s and (c->>'s')::int = v_trump)
        )
      order by
        case
          when jsonb_array_length(v_trick) = v_room.mode - 1
            then ((c->>'r')::int + case when (c->>'s')::int = v_trump then 22 else 0 end)
          else -((c->>'r')::int + case when (c->>'s')::int = v_trump then 22 else 0 end)
        end asc
      limit 1;

      if v_chosen_id is null then
        select (c->>'id')::int
        into v_chosen_id
        from jsonb_array_elements(v_hand) c
        where ((c->>'id')::int) = any(v_legal)
        order by ((c->>'r')::int + case when (c->>'s')::int = v_trump then 22 else 0 end) asc
        limit 1;
      end if;
    end if;

    perform public.batak_apply_play_for_seat(p_room_id, v_actor, v_chosen_id);
    return public.get_my_room_state(p_room_id);
  end if;

  return public.get_my_room_state(p_room_id);
end;
$$;

-- 5.17 Maç Geçmişi Detayı (Son Maçlar + El El Yazboz)
create or replace function public.get_recent_matches(
  p_mode int default null,
  p_limit int default 20
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  return coalesce(
    (
      select jsonb_agg(row_to_json(m_data)::jsonb)
      from (
        select
          m.id,
          m.room_code,
          m.mode,
          m.max_rounds,
          m.rounds_played,
          m.winner_user_id,
          m.winner_name,
          m.created_at,
          (
            select coalesce(
              jsonb_agg(
                jsonb_build_object(
                  'seat', mp.seat,
                  'user_id', mp.user_id,
                  'is_bot', mp.is_bot,
                  'display_name', mp.display_name,
                  'avatar_color', mp.avatar_color,
                  'final_score', mp.final_score,
                  'rank', mp.rank,
                  'is_winner', mp.is_winner,
                  'bids_won', mp.bids_won,
                  'bids_succeeded', mp.bids_succeeded,
                  'sinks_count', mp.sinks_count,
                  'highest_successful_bid', mp.highest_successful_bid
                )
                order by mp.seat asc
              ),
              '[]'::jsonb
            )
            from public.match_participants mp
            where mp.match_id = m.id
          ) as participants,
          (
            select coalesce(
              jsonb_agg(
                jsonb_build_object(
                  'round_no', mr.round_no,
                  'bidder_seat', mr.bidder_seat,
                  'bid', mr.bid,
                  'trump', mr.trump,
                  'won', mr.won,
                  'scores', mr.scores,
                  'sank', mr.sank
                )
                order by mr.round_no asc
              ),
              '[]'::jsonb
            )
            from public.match_rounds mr
            where mr.match_id = m.id
          ) as rounds
        from public.matches m
        where (p_mode is null or p_mode = 0 or m.mode = p_mode)
        order by m.created_at desc
        limit greatest(1, least(coalesce(p_limit, 20), 50))
      ) m_data
    ),
    '[]'::jsonb
  );
end;
$$;
