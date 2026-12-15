-- VA Tracker: profiles with a photo and a favourite anime (run once, after messages.sql).
--
-- Photo: the Google one by default (google_avatar, kept up to date from the Google account),
-- or one chosen in the app (avatar_url), stored in the "avatars" bucket in the user's own
-- folder. Favourite anime: shown to friends on the profile. Images only from these places:
-- no link to any other site (a friend's app would load it).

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
