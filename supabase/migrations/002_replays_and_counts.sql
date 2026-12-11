-- Storage: public-read bucket for replays; a player may only add files to their own folder.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('replays', 'replays', true, 262144, array['application/json'])
on conflict (id) do nothing;

create policy "players upload replays into their own folder" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'replays' and (storage.foldername(name))[1] = (select auth.uid())::text);

create index runs_course_time_idx on public.runs (course, time_ms);

-- Counts for the "Live on Supabase" panel: numbers only, no rows.
create or replace function public.room_counts()
returns json
language sql
stable
security definer
set search_path = ''
as $$
  select json_build_object(
    'players_today', (select count(*) from auth.users where coalesce(last_sign_in_at, created_at) >= date_trunc('day', now())),
    'players_total', (select count(distinct user_id) from public.runs),
    'runs', (select count(*) from public.runs),
    'replays', (select count(*) from storage.objects where bucket_id = 'replays'),
    'best_ms', (select min(time_ms) from public.runs)
  );
$$;
revoke all on function public.room_counts() from public;
grant execute on function public.room_counts() to anon, authenticated;
