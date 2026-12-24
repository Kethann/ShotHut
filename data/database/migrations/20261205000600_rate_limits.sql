-- Shared rate limiter: one fixed-window counter per key, updated atomically, so every app
-- instance (web replicas, indexer workers) sees the same counts. Server-only (no RLS policies).

create table public.rate_limits (
  key          text primary key check (length(key) <= 200),
  window_start timestamptz not null default now(),
  hits         int not null default 1
);
alter table public.rate_limits enable row level security;
create index rate_limits_window_idx on public.rate_limits (window_start);

-- true = allowed. A window that has passed restarts at 1.
create function public.hit_rate_limit(p_key text, p_max int, p_window_ms int) returns boolean
language sql volatile security definer set search_path = public as $$
  insert into rate_limits as r (key, window_start, hits) values (p_key, now(), 1)
  on conflict (key) do update set
    hits = case when r.window_start <= now() - make_interval(secs => p_window_ms / 1000.0) then 1 else r.hits + 1 end,
    window_start = case when r.window_start <= now() - make_interval(secs => p_window_ms / 1000.0) then now() else r.window_start end
  returning hits <= p_max;
$$;
revoke all on function public.hit_rate_limit(text, int, int) from public, anon, authenticated;
