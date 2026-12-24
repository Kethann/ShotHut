-- Views by device: how many visits came from phones, tablets and computers, and on which system,
-- for each AR album (once per visit, with the scan count) and each event gallery (once per visit).
-- Only daily counts are stored: no IP address, no browser details, nothing that identifies a person.
-- Rows go away with their album or event. Server-only (no RLS policies).

create table public.view_device_stats (
  tenant_id  uuid not null references public.tenants(id) on delete cascade,
  project_id uuid references public.projects(id) on delete cascade,
  event_id   uuid references public.live_events(id) on delete cascade,
  target_id  uuid generated always as (coalesce(project_id, event_id)) stored,
  day        date not null,
  device     text not null check (device in ('phone', 'tablet', 'desktop')),
  os         text not null check (os in ('iOS', 'iPadOS', 'Android', 'Windows', 'macOS', 'ChromeOS', 'Linux', 'Other')),
  views      int not null default 1 check (views >= 0),
  check ((project_id is null) <> (event_id is null)),
  primary key (target_id, day, device, os)
);
alter table public.view_device_stats enable row level security;
create index view_device_stats_tenant_idx on public.view_device_stats (tenant_id);

-- Counts one visit. Only published albums and open galleries count; anything else is ignored (false).
create function public.record_view_device(p_kind text, p_id uuid, p_day date, p_device text, p_os text) returns boolean
language plpgsql volatile security definer set search_path = public as $$
declare
  v_tenant uuid;
begin
  if p_kind = 'project' then
    select tenant_id into v_tenant from projects where id = p_id and status = 'published';
  elsif p_kind = 'event' then
    select tenant_id into v_tenant from live_events where id = p_id and live_event_is_public(id);
  else
    raise exception 'INVALID_KIND' using errcode = '22023';
  end if;
  if v_tenant is null then
    return false;
  end if;
  insert into view_device_stats as s (tenant_id, project_id, event_id, day, device, os, views)
  values (v_tenant,
          case when p_kind = 'project' then p_id end,
          case when p_kind = 'event' then p_id end,
          p_day, p_device, p_os, 1)
  on conflict (target_id, day, device, os) do update set views = s.views + 1;
  return true;
end $$;

revoke all on function public.record_view_device(text, uuid, date, text, text) from public, anon, authenticated;
grant execute on function public.record_view_device(text, uuid, date, text, text) to service_role;
