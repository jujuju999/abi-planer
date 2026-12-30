-- Abi-Planer: Abgleich zwischen Mac, iPhone und iPad, dazu die Liste für das Widget auf dem iPhone.
-- Die Inhalte kommen verschlüsselt an. Die Datenbank sieht nur Kennungen und Zeitpunkte, keine Titel oder Notizen.
-- Einzige Ausnahme ist planner_widget: Titel und Zeiten der nächsten zwei Wochen.
-- Einmal komplett ausführen. Mehrmals ausführen schadet nicht.

create table if not exists public.planner_spaces (
  id text primary key check (id ~ '^[A-Za-z0-9_-]{43}$'),
  rev bigint not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.planner_items (
  space_id text not null references public.planner_spaces (id) on delete cascade,
  item_id text not null check (char_length(item_id) between 1 and 80),
  updated bigint not null check (updated > 0),
  deleted boolean not null default false,
  payload text check (char_length(payload) <= 100000),
  rev bigint not null,
  primary key (space_id, item_id),
  check (deleted or payload is not null)
);
create index if not exists planner_items_rev on public.planner_items (space_id, rev);

-- Niemand kommt direkt an die Tabellen, nur über die drei Funktionen unten.
alter table public.planner_spaces enable row level security;
alter table public.planner_items enable row level security;
revoke all on public.planner_spaces, public.planner_items from public, anon, authenticated;

-- Neuen Abgleich anlegen. Höchstens 3, damit Fremde die Datenbank nicht füllen können.
create or replace function public.planner_create(p_space text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  lock table public.planner_spaces in share row exclusive mode;
  if exists (select 1 from public.planner_spaces where id = p_space) then return; end if;
  if (select count(*) from public.planner_spaces) >= 3 then raise exception 'planner_full'; end if;
  insert into public.planner_spaces (id) values (p_space);
end $$;

-- Eigene Änderungen hochladen und alles Neue seit p_after bekommen, in einem Schritt.
-- Je Eintrag gewinnt der größere Zeitpunkt (updated).
create or replace function public.planner_sync(p_space text, p_after bigint, p_items jsonb default '[]')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_rev bigint;
  v_lost text[] := '{}';
  v_result jsonb;
begin
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) > 200 then raise exception 'planner_too_many'; end if;

  -- Die Sperre auf der Zeile sorgt dafür, dass Änderungen der Reihe nach nummeriert werden.
  select rev into v_rev from public.planner_spaces where id = p_space for update;
  if not found then raise exception 'planner_unknown_space'; end if;

  if jsonb_array_length(p_items) > 0 then
    v_rev := v_rev + 1;
    update public.planner_spaces set rev = v_rev where id = p_space;

    with incoming as (
      select distinct on (x.id) x.id, x.updated, coalesce(x.deleted, false) as deleted,
             case when coalesce(x.deleted, false) then null else x.payload end as payload
      from jsonb_to_recordset(p_items) as x(id text, updated bigint, deleted boolean, payload text)
      order by x.id, x.updated desc
    ), saved as (
      insert into public.planner_items as t (space_id, item_id, updated, deleted, payload, rev)
      select p_space, i.id, i.updated, i.deleted, i.payload, v_rev from incoming i
      on conflict (space_id, item_id) do update
        set updated = excluded.updated, deleted = excluded.deleted, payload = excluded.payload, rev = excluded.rev
        where excluded.updated > t.updated
      returning t.item_id
    )
    select coalesce(array_agg(i.id), '{}') into v_lost from incoming i where i.id not in (select item_id from saved);

    -- Grenze je Abgleich: 5000 Einträge und rund 10 MB.
    if (select count(*) > 5000 or coalesce(sum(char_length(payload)), 0) > 10000000
          from public.planner_items where space_id = p_space) then raise exception 'planner_full'; end if;
  end if;

  select jsonb_build_object('rev', v_rev, 'items', coalesce(jsonb_agg(
           jsonb_build_object('id', item_id, 'updated', updated, 'deleted', deleted, 'payload', payload) order by rev), '[]'))
    into v_result
    from public.planner_items
   where space_id = p_space
     and ((rev > p_after and (jsonb_array_length(p_items) = 0 or rev < v_rev)) or item_id = any (v_lost));
  return v_result;
end $$;

-- ---------- Widget auf dem iPhone ----------

-- Titel und Zeiten der nächsten Tage, lesbar gespeichert, damit das Widget sie zeigen kann.
-- Es gibt genau eine Zeile. `id` ist die geheime Kennung, unter der das Widget liest. Sie entsteht hier und steht nicht im Repo.
create table if not exists public.planner_widget (
  id text primary key check (id ~ '^[A-Za-z0-9_-]{43}$'),
  space_id text references public.planner_spaces (id) on delete set null,
  entries jsonb not null default '[]',
  saved_at timestamptz
);
create unique index if not exists planner_widget_single on public.planner_widget ((true));
create index if not exists planner_widget_space on public.planner_widget (space_id);
alter table public.planner_widget enable row level security;
revoke all on public.planner_widget from public, anon, authenticated;
insert into public.planner_widget (id)
select rtrim(translate(encode(extensions.gen_random_bytes(32), 'base64'), '+/', '-_'), '=')
 where not exists (select 1 from public.planner_widget);

-- Schreiben kann nur ein Gerät, das einen Abgleich hat, und nur der, der zuerst da war. Schweigt der eine Stunde
-- (beendet und neu gestartet), darf der nächste ran. false: Gerade schreibt ein anderer Abgleich.
create or replace function public.planner_widget_put(p_space text, p_entries jsonb)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(jsonb_typeof(p_entries), '') <> 'array' then raise exception 'planner_too_many'; end if;
  if jsonb_array_length(p_entries) > 200 or char_length(p_entries::text) > 60000 then raise exception 'planner_too_many'; end if;
  if not exists (select 1 from public.planner_spaces where id = p_space) then raise exception 'planner_unknown_space'; end if;
  update public.planner_widget set space_id = p_space, entries = p_entries, saved_at = now()
   where space_id is null or space_id = p_space or saved_at < now() - interval '1 hour';
  return found;
end $$;

-- Lesen kann nur, wer die geheime Kennung kennt (supabase/functions/widget-plan). Ändern lässt sich damit nichts.
create or replace function public.planner_widget_get(p_id text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('saved', floor(extract(epoch from saved_at) * 1000), 'entries', entries)
    from public.planner_widget where id = p_id;
$$;

-- ---------- Beenden und Rechte ----------

-- Abgleich beenden: löscht alles dazu aus der Datenbank, auch die lesbare Liste für das Widget.
create or replace function public.planner_delete(p_space text)
returns void language sql security definer set search_path = '' as $$
  update public.planner_widget set space_id = null, entries = '[]', saved_at = null where space_id = p_space;
  delete from public.planner_spaces where id = p_space;
$$;

revoke all on function public.planner_create(text), public.planner_sync(text, bigint, jsonb), public.planner_delete(text),
  public.planner_widget_put(text, jsonb), public.planner_widget_get(text) from public, anon, authenticated;
grant execute on function public.planner_create(text), public.planner_sync(text, bigint, jsonb), public.planner_delete(text),
  public.planner_widget_put(text, jsonb), public.planner_widget_get(text) to anon;
