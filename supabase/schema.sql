-- VA Tracker: friends and their messages (Supabase).
--
-- Run once in the project's SQL editor (Dashboard → SQL Editor → New query → paste → Run).
-- Every table has row level security: a signed-in user only sees what concerns them, and the
-- anonymous key alone sees nothing. Changes go through the policies below or the functions,
-- which check who is asking (auth.uid()).
--
-- profiles         one per Google account, created at the first sign-in: pseudo + friend code
-- friendships      a request (pending) or a friendship (accepted), one per pair of people
-- messages         friends write to each other; a message can carry an anime (recommendation)

-- ---- Profiles ----

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 2 and 24),
  code text not null unique check (code ~ '^[A-HJ-NP-Z2-9]{3}-[A-HJ-NP-Z2-9]{3}$'),
  created_at timestamptz not null default now()
);

-- Friend code like "K7P-2QX": no 0/O nor 1/I, easy to read out and type
create function public.new_friend_code() returns text
language plpgsql set search_path = '' as $$
declare
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  c text;
begin
  loop
    c := '';
    for i in 1..6 loop
      c := c || substr(alphabet, 1 + floor(random() * 32)::int, 1);
      if i = 3 then c := c || '-'; end if;
    end loop;
    exit when not exists (select 1 from public.profiles where code = c);
  end loop;
  return c;
end $$;

-- Profile created with the account: the Google first name as pseudo (changeable), a new code
create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  first text := split_part(coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name', ''), ' ', 1);
begin
  insert into public.profiles (id, name, code)
  values (new.id, case when char_length(first) >= 2 then left(first, 24) else 'Otaku' end, public.new_friend_code());
  return new;
end $$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---- Friendships ----

create table public.friendships (
  requester uuid not null references public.profiles (id) on delete cascade,
  addressee uuid not null references public.profiles (id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted')),
  created_at timestamptz not null default now(),
  primary key (requester, addressee),
  check (requester <> addressee)
);
-- One link per pair, whichever asked
create unique index friendships_pair on public.friendships (least(requester, addressee), greatest(requester, addressee));
create index friendships_addressee on public.friendships (addressee);

create function public.are_friends(x uuid, y uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.friendships f
    where f.status = 'accepted'
      and ((f.requester = x and f.addressee = y) or (f.requester = y and f.addressee = x))
  );
$$;

-- Friend request by code. Answers: 'sent', 'accepted' (they had asked me already: now friends),
-- 'exists' (already friends or already asked), 'self', 'unknown' (no such code)
create function public.request_friend(friend_code text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  them uuid;
begin
  if me is null then
    raise exception 'not signed in';
  end if;
  select id into them from public.profiles where code = upper(trim(friend_code));
  if them is null then
    return 'unknown';
  end if;
  if them = me then
    return 'self';
  end if;
  update public.friendships set status = 'accepted'
    where requester = them and addressee = me and status = 'pending';
  if found then
    return 'accepted';
  end if;
  if exists (select 1 from public.friendships
             where (requester = me and addressee = them) or (requester = them and addressee = me)) then
    return 'exists';
  end if;
  insert into public.friendships (requester, addressee) values (me, them);
  return 'sent';
end $$;

-- ---- Deleting one's account (profile, friendships and messages go with it) ----

create function public.delete_me() returns void
language sql security definer set search_path = '' as $$
  delete from auth.users where id = auth.uid();
$$;

-- ---- Row level security ----

alter table public.profiles enable row level security;
alter table public.friendships enable row level security;

-- Profiles: mine, and those of the people I have a link with (friends, requests either way).
-- Nobody can list all profiles: a code is looked up only by request_friend.
create policy "profiles: me and my links" on public.profiles
  for select to authenticated
  using (
    id = (select auth.uid())
    or exists (
      select 1 from public.friendships f
      where (f.requester = (select auth.uid()) and f.addressee = profiles.id)
         or (f.addressee = (select auth.uid()) and f.requester = profiles.id)
    )
  );
create policy "profiles: rename myself" on public.profiles
  for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

create policy "friendships: mine" on public.friendships
  for select to authenticated
  using ((select auth.uid()) in (requester, addressee));
create policy "friendships: accept a request to me" on public.friendships
  for update to authenticated
  using (addressee = (select auth.uid()) and status = 'pending')
  with check (addressee = (select auth.uid()) and status = 'accepted');
create policy "friendships: refuse, cancel or remove" on public.friendships
  for delete to authenticated
  using ((select auth.uid()) in (requester, addressee));

-- ---- Privileges: only the columns meant to change ----

revoke insert, update on public.profiles from anon, authenticated;
grant update (name) on public.profiles to authenticated;
revoke insert, update on public.friendships from anon, authenticated;
grant update (status) on public.friendships to authenticated;
revoke all on public.profiles, public.friendships from anon;

revoke all on function public.new_friend_code() from public, anon, authenticated;
revoke all on function public.handle_new_user() from public, anon, authenticated;
revoke all on function public.are_friends(uuid, uuid) from public, anon;
revoke all on function public.request_friend(text) from public, anon;
revoke all on function public.delete_me() from public, anon;
grant execute on function public.are_friends(uuid, uuid) to authenticated;
grant execute on function public.request_friend(text) to authenticated;
grant execute on function public.delete_me() to authenticated;

-- ---- Messages (also supabase/messages.sql, to update a base made before them) ----

create table public.messages (
  id bigint generated always as identity primary key,
  sender uuid not null references public.profiles (id) on delete cascade,
  recipient uuid not null references public.profiles (id) on delete cascade,
  body text check (body is null or char_length(body) between 1 and 1000),
  -- The anime recommended, if any: AniList id, title and cover as sent
  anilist_id int,
  title text check (title is null or char_length(title) between 1 and 200),
  cover text check (cover is null or (char_length(cover) <= 500 and cover like 'https://%')),
  created_at timestamptz not null default now(),
  read_at timestamptz,
  check (sender <> recipient),
  check (body is not null or anilist_id is not null),
  check ((anilist_id is null) = (title is null))
);
create index messages_thread on public.messages (sender, recipient, id desc);
create index messages_inbox on public.messages (recipient, read_at, id desc);

-- My conversations: per person, the last message and how many of theirs I haven't read.
-- Runs with my rights (row level security applies).
create function public.conversations()
returns table (friend uuid, id bigint, sender uuid, body text, title text, created_at timestamptz, unread int)
language sql stable security invoker set search_path = '' as $$
  with mine as (
    select m.*, case when m.sender = (select auth.uid()) then m.recipient else m.sender end as friend
    from public.messages m
    where (select auth.uid()) in (m.sender, m.recipient)
  )
  select distinct on (c.friend) c.friend, c.id, c.sender, c.body, c.title, c.created_at,
    (select count(*)::int from mine u
      where u.friend = c.friend and u.recipient = (select auth.uid()) and u.read_at is null)
  from mine c
  order by c.friend, c.id desc;
$$;

alter table public.messages enable row level security;

create policy "messages: mine" on public.messages
  for select to authenticated
  using ((select auth.uid()) in (sender, recipient));
create policy "messages: only to a friend, as myself" on public.messages
  for insert to authenticated
  with check (sender = (select auth.uid()) and public.are_friends(sender, recipient));
create policy "messages: mark as read" on public.messages
  for update to authenticated
  using (recipient = (select auth.uid()))
  with check (recipient = (select auth.uid()));
create policy "messages: delete what I sent" on public.messages
  for delete to authenticated
  using (sender = (select auth.uid()));

revoke update on public.messages from anon, authenticated;
grant update (read_at) on public.messages to authenticated;
revoke all on public.messages from anon;
revoke all on function public.conversations() from public, anon;
grant execute on function public.conversations() to authenticated;

-- ---- Profile photo and favourite anime (also supabase/profile.sql, to update a base made before) ----

alter table public.profiles
  add column google_avatar text check (google_avatar is null or (char_length(google_avatar) <= 500 and google_avatar like 'https://%.googleusercontent.com/%')),
  add column avatar_url text,
  add column fav_anilist_id int,
  add column fav_title text check (fav_title is null or char_length(fav_title) between 1 and 200),
  add column fav_cover text check (fav_cover is null or (char_length(fav_cover) <= 500 and fav_cover like 'https://s_.anilist.co/%')),
  add constraint profiles_avatar_mine check (avatar_url is null or (char_length(avatar_url) <= 500
    and avatar_url like 'https://gltxhwsdpcvwuvdzjuoe.supabase.co/storage/v1/object/public/avatars/' || id::text || '/%')),
  add constraint profiles_fav_whole check ((fav_anilist_id is null) = (fav_title is null));

-- Covers of the anime sent in messages: AniList's only
alter table public.messages
  add constraint messages_cover_anilist check (cover is null or cover like 'https://s_.anilist.co/%') not valid;

-- The Google photo, at the sign-up and when the Google account changes
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  first text := split_part(coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name', ''), ' ', 1);
begin
  insert into public.profiles (id, name, code, google_avatar)
  values (new.id, case when char_length(first) >= 2 then left(first, 24) else 'Otaku' end, public.new_friend_code(),
          public.google_photo(new.raw_user_meta_data));
  return new;
end $$;

create function public.google_photo(meta jsonb) returns text
language sql immutable set search_path = '' as $$
  select p from (select coalesce(meta ->> 'avatar_url', meta ->> 'picture') as p) x
  where char_length(p) <= 500 and p like 'https://%.googleusercontent.com/%';
$$;

create function public.handle_user_updated() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.profiles set google_avatar = public.google_photo(new.raw_user_meta_data) where id = new.id;
  return new;
end $$;

create trigger on_auth_user_updated
  after update of raw_user_meta_data on auth.users
  for each row execute function public.handle_user_updated();

-- The accounts made before
update public.profiles p set google_avatar = public.google_photo(u.raw_user_meta_data)
from auth.users u where u.id = p.id;

revoke all on function public.google_photo(jsonb) from public, anon, authenticated;
revoke all on function public.handle_user_updated() from public, anon, authenticated;
grant update (avatar_url, fav_anilist_id, fav_title, fav_cover) on public.profiles to authenticated;

-- ---- Photos: bucket "avatars", one folder per user (their id), readable by link ----

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', true, 524288, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

create policy "avatars: see mine" on storage.objects
  for select to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "avatars: upload mine" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "avatars: replace mine" on storage.objects
  for update to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "avatars: delete mine" on storage.objects
  for delete to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- ---- Messages kept 12 months (also supabase/cleanup.sql) ----

create extension if not exists pg_cron;

-- To find the old ones without reading them all
create index if not exists messages_created on public.messages (created_at);

select cron.schedule(
  'va-delete-old-messages',
  '0 4 * * *',
  $$delete from public.messages where created_at < now() - interval '12 months'$$
);
