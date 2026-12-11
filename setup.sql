-- Marvel Mini Auction: Supabase SQL setup
-- Run this whole file in Supabase Dashboard > SQL Editor.
create extension if not exists pgcrypto;

create table if not exists public.auction_rooms (
  id uuid primary key default gen_random_uuid(),
  code text unique not null,
  status text not null default 'waiting' check (status in ('waiting','live','finished')),
  current_index integer not null default 0,
  highest_bid integer not null default 0,
  highest_bidder_id uuid,
  ends_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.auction_players (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.auction_rooms(id) on delete cascade,
  name text not null,
  purse integer not null default 200 check (purse >= 0),
  squad jsonb not null default '[]'::jsonb,
  joined_at timestamptz not null default now()
);
create table if not exists public.auction_room_secrets (
  room_id uuid primary key references public.auction_rooms(id) on delete cascade,
  host_token uuid not null default gen_random_uuid()
);
create table if not exists public.auction_player_secrets (
  player_id uuid primary key references public.auction_players(id) on delete cascade,
  player_token uuid not null default gen_random_uuid()
);
alter table public.auction_rooms drop constraint if exists auction_rooms_highest_bidder_fk;
alter table public.auction_rooms add constraint auction_rooms_highest_bidder_fk
  foreign key (highest_bidder_id) references public.auction_players(id) on delete set null;

create table if not exists public.auction_bids (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.auction_rooms(id) on delete cascade,
  player_id uuid not null references public.auction_players(id) on delete cascade,
  amount integer not null,
  created_at timestamptz not null default now()
);

alter table public.auction_rooms enable row level security;
alter table public.auction_players enable row level security;
alter table public.auction_bids enable row level security;
drop policy if exists "rooms readable" on public.auction_rooms;
create policy "rooms readable" on public.auction_rooms for select to anon, authenticated using (true);
drop policy if exists "players readable" on public.auction_players;
create policy "players readable" on public.auction_players for select to anon, authenticated using (true);
drop policy if exists "bids readable" on public.auction_bids;
create policy "bids readable" on public.auction_bids for select to anon, authenticated using (true);

create or replace function public.create_auction_room(p_name text)
returns jsonb language plpgsql security definer set search_path=public as $$
declare r public.auction_rooms; p public.auction_players; new_code text;
begin
  if length(trim(p_name)) < 1 or length(trim(p_name)) > 18 then raise exception 'Name must be 1–18 characters'; end if;
  loop
    new_code := upper(substr(encode(gen_random_bytes(4),'hex'),1,6));
    exit when not exists(select 1 from auction_rooms where code=new_code);
  end loop;
  insert into auction_rooms(code) values(new_code) returning * into r;
  insert into auction_room_secrets(room_id) values(r.id);
  insert into auction_players(room_id,name) values(r.id,trim(p_name)) returning * into p;
  insert into auction_player_secrets(player_id) values(p.id);
  return jsonb_build_object('room_id',r.id,'room_code',r.code,'player_id',p.id,
    'player_token',(select player_token from auction_player_secrets where player_id=p.id),
    'host_token',(select host_token from auction_room_secrets where room_id=r.id));
end $$;

create or replace function public.join_auction_room(p_code text,p_name text)
returns jsonb language plpgsql security definer set search_path=public as $$
declare r public.auction_rooms; p public.auction_players;
begin
  if length(trim(p_name)) < 1 or length(trim(p_name)) > 18 then raise exception 'Name must be 1–18 characters'; end if;
  select * into r from auction_rooms where code=upper(trim(p_code)) and status='waiting';
  if not found then raise exception 'Room not found or auction already started'; end if;
  insert into auction_players(room_id,name) values(r.id,trim(p_name)) returning * into p;
  insert into auction_player_secrets(player_id) values(p.id);
  return jsonb_build_object('room_id',r.id,'player_id',p.id,
    'player_token',(select player_token from auction_player_secrets where player_id=p.id));
end $$;

create or replace function public.start_auction(p_room_id uuid,p_host_token uuid)
returns void language plpgsql security definer set search_path=public as $$
declare r auction_rooms;
begin
  select * into r from auction_rooms where id=p_room_id for update;
  if not found or (select host_token from auction_room_secrets where room_id=p_room_id)<>p_host_token then raise exception 'Only the host can start'; end if;
  if r.status<>'waiting' then raise exception 'Auction already started'; end if;
  update auction_rooms set status='live',ends_at=now()+interval '15 seconds' where id=p_room_id;
end $$;

create or replace function public.place_auction_bid(p_room_id uuid,p_player_token uuid)
returns void language plpgsql security definer set search_path=public as $$
declare r auction_rooms; p auction_players; next_bid integer;
begin
  select * into r from auction_rooms where id=p_room_id for update;
  if not found or r.status<>'live' then raise exception 'Auction is not live'; end if;
  if r.ends_at<=now() then raise exception 'Time is up'; end if;
  select ap.* into p from auction_players ap
    join auction_player_secrets aps on aps.player_id=ap.id
    where ap.room_id=p_room_id and aps.player_token=p_player_token;
  if not found then raise exception 'Player session not found'; end if;
  if r.highest_bidder_id=p.id then raise exception 'You are already the highest bidder'; end if;
  next_bid:=r.highest_bid+1;
  if p.purse<next_bid then raise exception 'Not enough purse'; end if;
  update auction_rooms set highest_bid=next_bid,highest_bidder_id=p.id,ends_at=now()+interval '10 seconds' where id=p_room_id;
  insert into auction_bids(room_id,player_id,amount) values(p_room_id,p.id,next_bid);
end $$;

create or replace function public.sell_and_advance_lot(p_room_id uuid,p_host_token uuid)
returns void language plpgsql security definer set search_path=public as $$
declare r auction_rooms; c text; p auction_players;
begin
  select * into r from auction_rooms where id=p_room_id for update;
  if not found or (select host_token from auction_room_secrets where room_id=p_room_id)<>p_host_token then raise exception 'Only the host can close a lot'; end if;
  if r.status<>'live' then raise exception 'Auction is not live'; end if;
  if r.highest_bidder_id is not null then
    select * into p from auction_players where id=r.highest_bidder_id for update;
    if p.purse<r.highest_bid then raise exception 'Winning manager has insufficient purse'; end if;
    c := (array['Iron Man','Captain America','Thor','Hulk','Spider-Man','Black Panther','Doctor Strange','Scarlet Witch','Black Widow','Loki','Thanos','Star-Lord','Captain Marvel','Ant-Man','Wolverine','Deadpool'])[r.current_index+1];
    update auction_players set purse=purse-r.highest_bid,squad=squad||to_jsonb(c) where id=p.id;
  end if;
  if r.current_index>=15 then
    update auction_rooms set status='finished',highest_bid=0,highest_bidder_id=null,ends_at=null where id=p_room_id;
  else
    update auction_rooms set current_index=current_index+1,highest_bid=0,highest_bidder_id=null,ends_at=now()+interval '15 seconds' where id=p_room_id;
  end if;
end $$;

-- Enable realtime updates for the two tables the browser watches.
do $$ begin
  alter publication supabase_realtime add table public.auction_rooms;
exception when duplicate_object then null; when undefined_object then null; end $$;
do $$ begin
  alter publication supabase_realtime add table public.auction_players;
exception when duplicate_object then null; when undefined_object then null; end $$;

grant usage on schema public to anon, authenticated;
grant select on public.auction_rooms,public.auction_players,public.auction_bids to anon,authenticated;
revoke all on public.auction_room_secrets,public.auction_player_secrets from anon,authenticated;
grant execute on function public.create_auction_room(text) to anon,authenticated;
grant execute on function public.join_auction_room(text,text) to anon,authenticated;
grant execute on function public.start_auction(uuid,uuid) to anon,authenticated;
grant execute on function public.place_auction_bid(uuid,uuid) to anon,authenticated;
grant execute on function public.sell_and_advance_lot(uuid,uuid) to anon,authenticated;
