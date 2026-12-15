-- VA Tracker: from recommendations to conversations (run once, after schema.sql).
--
-- Friends write to each other; a message can carry an anime (a recommendation), with or
-- without text. Replaces the "recommendations" table (its rows are dropped).

drop table if exists public.recommendations;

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
