create table public.runs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid(),
  nickname text not null check (char_length(nickname) between 1 and 16),
  course text not null,
  time_ms integer not null check (time_ms between 30000 and 600000),
  created_at timestamptz not null default now()
);
alter table public.runs enable row level security;
create policy "runs are readable by everyone" on public.runs for select using (true);
create policy "players insert their own runs" on public.runs for insert to authenticated with check (user_id = auth.uid());
alter publication supabase_realtime add table public.runs;
