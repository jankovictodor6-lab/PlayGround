-- Supabase schema for the Mini Restaurante cloud saves.
-- Run this once in the project's SQL Editor (SQL Editor -> New query -> Run).

create table if not exists public.cloud_saves (
  code text primary key,
  payload jsonb not null,
  saved_at bigint not null default 0,
  updated_at timestamptz not null default now()
);

-- No policies on purpose: the table is only reachable through the
-- security definer functions below. Direct anon access returns no rows.
alter table public.cloud_saves enable row level security;

drop function if exists public.cloud_get(text);
drop function if exists public.cloud_put(text, jsonb, bigint);
drop function if exists public.cloud_put(text, jsonb, bigint, boolean);
drop function if exists public.cloud_delete(text);

create function public.cloud_get(p_code text)
returns table (payload jsonb, saved_at bigint)
language sql
security definer
set search_path = public
as $$
  select s.payload, s.saved_at
  from public.cloud_saves s
  where s.code = upper(trim(p_code))
  limit 1;
$$;

-- Returns the saved_at that is actually stored. A normal push never moves the
-- cloud copy back in time, so an old autosave cannot overwrite a newer save
-- made on another device. The player can still force the local copy after
-- resolving a conflict (p_force = true).
create function public.cloud_put(
  p_code text,
  p_payload jsonb,
  p_saved_at bigint,
  p_force boolean default false
)
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  v_saved bigint;
begin
  insert into public.cloud_saves (code, payload, saved_at, updated_at)
  values (upper(trim(p_code)), p_payload, coalesce(p_saved_at, 0), now())
  on conflict (code) do update
    set payload = excluded.payload,
        saved_at = excluded.saved_at,
        updated_at = now()
    where p_force or excluded.saved_at >= public.cloud_saves.saved_at
  returning saved_at into v_saved;

  if v_saved is null then
    select saved_at into v_saved
    from public.cloud_saves
    where code = upper(trim(p_code));
  end if;
  return coalesce(v_saved, 0);
end;
$$;

create function public.cloud_delete(p_code text)
returns void
language sql
security definer
set search_path = public
as $$
  delete from public.cloud_saves where code = upper(trim(p_code));
$$;

revoke all on function public.cloud_get(text) from public;
revoke all on function public.cloud_put(text, jsonb, bigint, boolean) from public;
revoke all on function public.cloud_delete(text) from public;

grant execute on function public.cloud_get(text) to anon;
grant execute on function public.cloud_put(text, jsonb, bigint, boolean) to anon;
grant execute on function public.cloud_delete(text) to anon;

-- Ask PostgREST to pick up the new functions immediately.
notify pgrst, 'reload schema';
