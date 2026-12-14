-- House of Doms: Sicherheit wie bei Lady Vanillaice (Stand 2026-12-11)
--   * Spam-/Angriffsschutz: begrenzt pro Internet-Adresse, wie oft öffentliche Formulare benutzt werden.
--     Die IP wird nur als nicht umkehrbarer Hash gespeichert (gesalzen, Salz liegt nur in der Datenbank).
--   * Duo-Antwortlinks laufen nach 30 Tagen ab.
--   * Tabellenliste für die tägliche Datensicherung (nur service_role).

-- ---------------------------------------------------------------------------
-- 1. Sperre pro Internet-Adresse
-- ---------------------------------------------------------------------------
create table if not exists public.private_settings (
  key text primary key,
  value text not null,
  created_at timestamptz not null default now()
);
alter table public.private_settings enable row level security;
revoke all on public.private_settings from anon, authenticated;

create table if not exists public.rate_limit_hits (
  id bigserial primary key,
  scope text not null,
  key_hash text not null,
  hit_at timestamptz not null default now()
);
create index if not exists rate_limit_hits_lookup_idx on public.rate_limit_hits(scope, key_hash, hit_at desc);
alter table public.rate_limit_hits enable row level security;
revoke all on public.rate_limit_hits from anon, authenticated;

-- IP aus den Kopfzeilen der Anfrage (Supabase/PostgREST stellt sie bereit). Ohne IP: null.
create or replace function public._request_ip()
returns text language plpgsql stable set search_path=public as $$
declare h json; v text;
begin
  begin
    h := nullif(current_setting('request.headers', true), '')::json;
  exception when others then return null;
  end;
  if h is null then return null; end if;
  v := coalesce(h->>'cf-connecting-ip', h->>'x-real-ip', h->>'x-forwarded-for');
  v := trim(split_part(coalesce(v,''), ',', 1));
  return nullif(v, '');
end $$;

-- Wirft einen Fehler, wenn diese IP in p_window_minutes schon p_max Mal p_scope benutzt hat.
-- Kein IP-Kopf (z. B. Aufruf aus der Datenbank selbst) = keine Sperre.
create or replace function public._rate_limit(p_scope text, p_max integer, p_window_minutes integer)
returns void language plpgsql security definer set search_path=public as $$
declare v_ip text; v_salt text; v_hash text; v_count integer;
begin
  v_ip := public._request_ip();
  if v_ip is null then return; end if;
  select value into v_salt from public.private_settings where key = 'rate_limit_salt';
  if v_salt is null then
    insert into public.private_settings(key, value) values ('rate_limit_salt', encode(gen_random_uuid()::text::bytea, 'hex'))
    on conflict (key) do nothing;
    select value into v_salt from public.private_settings where key = 'rate_limit_salt';
  end if;
  v_hash := left(encode(sha256(convert_to(v_salt || ':' || v_ip, 'UTF8')), 'hex'), 40);
  select count(*) into v_count from public.rate_limit_hits
   where scope = p_scope and key_hash = v_hash and hit_at > now() - make_interval(mins => p_window_minutes);
  if v_count >= p_max then
    raise exception 'Zu viele Anfragen von deiner Verbindung. Bitte versuch es später noch einmal.'
      using errcode = 'P0429';
  end if;
  insert into public.rate_limit_hits(scope, key_hash) values (p_scope, v_hash);
  -- Ab und zu aufräumen: Einträge älter als 1 Tag löschen.
  if random() < 0.02 then
    delete from public.rate_limit_hits where hit_at < now() - interval '1 day';
  end if;
end $$;
revoke all on function public._rate_limit(text, integer, integer) from public, anon, authenticated;

-- Buchungsanfragen von Kund:innen: höchstens 6 pro Stunde.
create or replace function public.slot_bookings_rate_limit()
returns trigger language plpgsql security definer set search_path=public as $$
begin
  if new.requester_id is not null and new.requester_id = auth.uid() and new.creator_id is distinct from auth.uid() then
    perform public._rate_limit('booking', 6, 60);
  end if;
  return new;
end $$;
drop trigger if exists slot_bookings_rate_limit on public.slot_bookings;
create trigger slot_bookings_rate_limit before insert on public.slot_bookings
  for each row execute function public.slot_bookings_rate_limit();

-- Warteliste: höchstens 5 Einträge pro Stunde.
create or replace function public.calendar_waitlist_rate_limit()
returns trigger language plpgsql security definer set search_path=public as $$
begin
  perform public._rate_limit('waitlist', 5, 60);
  return new;
end $$;
drop trigger if exists calendar_waitlist_rate_limit on public.calendar_waitlist;
create trigger calendar_waitlist_rate_limit before insert on public.calendar_waitlist
  for each row execute function public.calendar_waitlist_rate_limit();

-- Kontaktformular der Domina-Homepage: höchstens 5 pro Stunde.
create or replace function public.domina_site_inquiries_rate_limit()
returns trigger language plpgsql security definer set search_path=public as $$
begin
  perform public._rate_limit('site-inquiry', 5, 60);
  return new;
end $$;
drop trigger if exists domina_site_inquiries_rate_limit on public.domina_site_inquiries;
create trigger domina_site_inquiries_rate_limit before insert on public.domina_site_inquiries
  for each row execute function public.domina_site_inquiries_rate_limit();

-- ---------------------------------------------------------------------------
-- 2. Duo-Antwortlinks laufen nach 30 Tagen ab
-- ---------------------------------------------------------------------------
alter table public.slot_bookings add column if not exists duo_reply_token_created_at timestamptz;
update public.slot_bookings set duo_reply_token_created_at = coalesce(duo_reply_token_created_at, now())
 where duo_reply_token is not null and duo_reply_token_created_at is null;

create or replace function public.get_duo_reply_link(p_booking_id uuid)
returns uuid language plpgsql security definer set search_path=public as $$
declare v uuid; v_created timestamptz;
begin
  select x.duo_reply_token, x.duo_reply_token_created_at into v, v_created
  from public.slot_bookings x join public.houses h on h.id = x.house_id
  where x.id = p_booking_id and h.owner_id = auth.uid();
  if not found then raise exception 'Buchung nicht gefunden.'; end if;
  -- Abgelaufener Link: neuen erzeugen.
  if v is null or v_created is null or v_created < now() - interval '30 days' then
    v := gen_random_uuid();
    update public.slot_bookings set duo_reply_token = v, duo_reply_token_created_at = now() where id = p_booking_id;
  end if;
  return v;
end $$;
grant execute on function public.get_duo_reply_link(uuid) to authenticated;

create or replace function public.get_duo_request(p_token uuid)
returns table(domina text, event_date date, starts_at time, ends_at time, duration_minutes integer, studio text,
  status text, duo_reply text, duo_reply_note text)
language plpgsql security definer set search_path=public as $$
begin
  perform public._rate_limit('duo-view', 60, 60);
  return query
  select coalesce(nullif(p.display_name,''),'Domina'), b.event_date, b.starts_at, b.ends_at, b.duration_minutes,
    coalesce(nullif(s.studio_name,''), 'Externer Termin'), b.status::text, b.duo_reply, b.duo_reply_note
  from public.slot_bookings b
  left join public.profiles p on p.id = b.creator_id
  left join public.studio_days s on s.id = b.studio_day_id
  where b.duo_reply_token = p_token
    and coalesce(b.duo_reply_token_created_at, now()) > now() - interval '30 days';
end $$;
grant execute on function public.get_duo_request(uuid) to anon, authenticated;

create or replace function public.answer_duo_request(p_token uuid, p_accept boolean, p_note text default null)
returns void language plpgsql security definer set search_path=public as $$
declare b public.slot_bookings;
begin
  perform public._rate_limit('duo-answer', 10, 60);
  select * into b from public.slot_bookings where duo_reply_token = p_token for update;
  if not found then raise exception 'Link ist ungültig.'; end if;
  if coalesce(b.duo_reply_token_created_at, now()) < now() - interval '30 days' then
    raise exception 'Dieser Link ist abgelaufen. Bitte frag nach einem neuen Link.';
  end if;
  if b.status in ('declined','cancelled','completed') then raise exception 'Diese Anfrage ist nicht mehr offen.'; end if;
  update public.slot_bookings set duo_reply = case when p_accept then 'yes' else 'no' end,
    duo_reply_note = nullif(left(trim(coalesce(p_note,'')),500),''), duo_replied_at = now()
  where id = b.id;
  insert into public.notifications(recipient_id, house_id, kind, title, body, target_path)
  select h.owner_id, b.house_id, 'session',
    case when p_accept then 'Duo-Kollegin: passt' else 'Duo-Kollegin: passt nicht' end,
    to_char(b.event_date,'DD.MM.YYYY') || ' · ' || to_char(b.starts_at,'HH24:MI') || ' Uhr' ||
      coalesce(' · ' || nullif(left(trim(coalesce(p_note,'')),200),''), ''),
    '/kalender/buchungen?id=' || b.id
  from public.houses h where h.id = b.house_id;
end $$;
grant execute on function public.answer_duo_request(uuid, boolean, text) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. Tägliche Datensicherung: welche Tabellen gesichert werden (nur Server)
-- ---------------------------------------------------------------------------
create or replace function public.backup_table_names()
returns setof text language sql security definer set search_path=public stable as $$
  select c.relname::text from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind = 'r'
    and c.relname not in ('rate_limit_hits', 'private_settings')
  order by 1;
$$;
revoke all on function public.backup_table_names() from public, anon, authenticated;
grant execute on function public.backup_table_names() to service_role;

select pg_notify('pgrst','reload schema');
