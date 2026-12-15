-- House of Doms: Getragene Wäsche pro Domina (wie bei Lady Vanillaice)
--   * Jede Domina schaltet das Angebot auf ihrer Homepage ein (/d/<slug>/waesche) und kann einen eigenen Text hinterlegen.
--   * Kund:innen schicken ohne Konto eine Anfrage (Name, E-Mail oder WhatsApp, Stücke, Farbe, Material, Wünsche).
--   * Die Domina antwortet unter /waesche mit einem Preisvorschlag (volle 5 €) per E-Mail oder WhatsApp
--     und trägt die Zahlung ein; dann entsteht automatisch ein Eintrag im Kassenbuch.

alter table public.domina_sites add column if not exists worn_items_enabled boolean not null default false;
alter table public.domina_sites add column if not exists worn_items_text text not null default ''
  check (char_length(worn_items_text) <= 3000);

create table if not exists public.worn_item_requests (
  id uuid primary key default gen_random_uuid(),
  creator_id uuid not null references public.profiles(id) on delete cascade,
  site_id uuid not null references public.domina_sites(id) on delete cascade,
  name text not null check (char_length(name) between 2 and 100),
  email text check (email is null or (char_length(email) <= 200 and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$')),
  whatsapp text check (whatsapp is null or whatsapp ~ '^[+0-9][0-9 ()/.-]{5,39}$'),
  items text[] not null default '{}',
  color text check (color is null or char_length(color) <= 100),
  material text check (material is null or char_length(material) <= 100),
  wishes text not null check (char_length(wishes) between 5 and 2000),
  status text not null default 'open' check (status in ('open','offered','paid','declined')),
  offer_price_cents integer check (offer_price_cents is null or offer_price_cents >= 0),
  offer_text text check (offer_text is null or char_length(offer_text) <= 3000),
  offered_at timestamptz,
  offered_via text check (offered_via is null or offered_via in ('email','whatsapp')),
  paid_at date,
  paid_amount_cents integer check (paid_amount_cents is null or paid_amount_cents >= 0),
  cashbook_entry_id uuid references public.dom_cashbook_entries(id) on delete set null,
  created_at timestamptz not null default now(),
  check (email is not null or whatsapp is not null)
);
create index if not exists worn_item_requests_creator_idx on public.worn_item_requests(creator_id, created_at desc);
alter table public.worn_item_requests enable row level security;
revoke all on public.worn_item_requests from anon, authenticated;
grant select, delete on public.worn_item_requests to authenticated;
drop policy if exists "creator reads own worn item requests" on public.worn_item_requests;
create policy "creator reads own worn item requests" on public.worn_item_requests for select to authenticated using (creator_id = auth.uid());
drop policy if exists "creator deletes own worn item requests" on public.worn_item_requests;
create policy "creator deletes own worn item requests" on public.worn_item_requests for delete to authenticated using (creator_id = auth.uid());

-- Öffentliche Angaben für die Wäsche-Seite einer Domina (null = nicht angeboten)
create or replace function public.get_worn_items_page(p_slug text)
returns jsonb language sql stable security definer set search_path=public as $$
  select jsonb_build_object('display_name', s.display_name, 'slug', s.slug, 'text', s.worn_items_text, 'theme', s.theme)
  from public.domina_sites s
  where s.slug = lower(coalesce(p_slug,'')) and s.is_published and s.worn_items_enabled
$$;
revoke all on function public.get_worn_items_page(text) from public;
grant execute on function public.get_worn_items_page(text) to anon, authenticated;

-- Kund:in: Anfrage schicken
create or replace function public.submit_worn_item_request(
  p_slug text, p_name text, p_email text, p_whatsapp text, p_items text[], p_color text, p_material text,
  p_wishes text, p_adult boolean, p_website text default null)
returns void language plpgsql security definer set search_path=public as $$
declare s public.domina_sites; v_email text; v_wa text; v_items text[]; v_id uuid;
begin
  select * into s from public.domina_sites where slug = lower(coalesce(p_slug,'')) and is_published and worn_items_enabled;
  if s.id is null then raise exception 'Dieses Angebot gibt es hier nicht.'; end if;
  if not coalesce(p_adult, false) then raise exception 'Nur ab 18 Jahren.'; end if;
  perform public._rate_limit('worn-items', 5, 60);
  if nullif(trim(coalesce(p_website,'')),'') is not null then return; end if; -- Honeypot
  if char_length(trim(coalesce(p_name,''))) < 2 then raise exception 'Bitte gib deinen Namen oder ein Pseudonym an.'; end if;
  if char_length(trim(coalesce(p_wishes,''))) < 5 then raise exception 'Bitte schreib kurz deine Wünsche.'; end if;
  v_email := nullif(lower(trim(coalesce(p_email,''))), '');
  v_wa := nullif(trim(coalesce(p_whatsapp,'')), '');
  if v_email is null and v_wa is null then raise exception 'Bitte gib deine E-Mail oder deine WhatsApp-Nummer an.'; end if;
  if v_email is not null and (char_length(v_email) > 200 or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$') then raise exception 'E-Mail ungültig.'; end if;
  if v_wa is not null and v_wa !~ '^[+0-9][0-9 ()/.-]{5,39}$' then raise exception 'WhatsApp-Nummer ungültig.'; end if;
  select coalesce(array_agg(left(trim(x), 40)) filter (where nullif(trim(x),'') is not null), '{}') into v_items
    from unnest(coalesce(p_items, '{}')) with ordinality u(x, n) where n <= 10;
  if (select count(*) from public.worn_item_requests where creator_id = s.owner_id and status = 'open') >= 300 then
    raise exception 'Gerade sind zu viele Anfragen offen. Bitte versuch es später.';
  end if;
  insert into public.worn_item_requests(creator_id, site_id, name, email, whatsapp, items, color, material, wishes)
  values (s.owner_id, s.id, left(trim(p_name), 100), v_email, v_wa, v_items,
          nullif(left(trim(coalesce(p_color,'')), 100), ''), nullif(left(trim(coalesce(p_material,'')), 100), ''), left(trim(p_wishes), 2000))
  returning id into v_id;
  insert into public.notifications(recipient_id, kind, title, body, target_path)
  values (s.owner_id, 'session', 'Neue Anfrage: Getragene Wäsche',
          left(trim(p_name), 100) || case when cardinality(v_items) > 0 then ' · ' || array_to_string(v_items, ', ') else '' end,
          '/waesche');
end $$;
revoke all on function public.submit_worn_item_request(text,text,text,text,text[],text,text,text,boolean,text) from public;
grant execute on function public.submit_worn_item_request(text,text,text,text,text[],text,text,text,boolean,text) to anon, authenticated;

-- Domina: Preisvorschlag (immer volle 5 €). Per E-Mail -> email_outbox; per WhatsApp öffnet die Seite den Link.
create or replace function public.offer_worn_item_request(p_id uuid, p_price_eur numeric, p_text text, p_via text)
returns integer language plpgsql security definer set search_path=public as $$
declare r public.worn_item_requests; v_cents integer; v_name text;
begin
  if auth.uid() is null then raise exception 'Bitte zuerst anmelden.'; end if;
  select * into r from public.worn_item_requests where id = p_id and creator_id = auth.uid();
  if r.id is null then raise exception 'Anfrage nicht gefunden.'; end if;
  if p_via not in ('email','whatsapp') then raise exception 'Ungültiger Weg.'; end if;
  if coalesce(p_price_eur, 0) < 5 or p_price_eur > 100000 then raise exception 'Bitte gib einen Preis ab 5 € an.'; end if;
  if char_length(trim(coalesce(p_text,''))) < 1 then raise exception 'Bitte schreib, was machbar ist.'; end if;
  v_cents := (round(p_price_eur / 5) * 5 * 100)::integer;
  if p_via = 'email' then
    if r.email is null then raise exception 'Für diese Anfrage gibt es keine E-Mail-Adresse.'; end if;
    select display_name into v_name from public.domina_sites where id = r.site_id;
    insert into public.email_outbox(to_email, subject, body_text, link)
    values (r.email, 'Dein Preisvorschlag von ' || coalesce(v_name, 'deiner Domina'),
            'Hallo ' || r.name || ',' || E'\n\n' || 'danke für deine Anfrage zu meiner getragenen Wäsche.' || E'\n\n'
            || left(trim(p_text), 3000) || E'\n\n' || 'Mein Preis für dich: ' || (v_cents / 100) || ' €' || E'\n\n'
            || 'Wenn du einverstanden bist, antworte mir kurz, dann bekommst du die Zahlungsinfos.' || E'\n\n' || coalesce(v_name, ''),
            null);
  end if;
  update public.worn_item_requests set
    status = case when status = 'paid' then status else 'offered' end,
    offer_price_cents = v_cents, offer_text = left(trim(p_text), 3000), offered_at = now(), offered_via = p_via
   where id = r.id;
  return v_cents;
end $$;
revoke all on function public.offer_worn_item_request(uuid,numeric,text,text) from public, anon;
grant execute on function public.offer_worn_item_request(uuid,numeric,text,text) to authenticated;

-- Domina: Status setzen. "paid" legt einen Kassenbuch-Eintrag an (oder aktualisiert ihn).
create or replace function public.set_worn_item_status(p_id uuid, p_status text, p_paid_at date default null, p_paid_eur numeric default null, p_payment_method text default null)
returns void language plpgsql security definer set search_path=public as $$
declare r public.worn_item_requests; v_cents integer; v_entry uuid;
begin
  if auth.uid() is null then raise exception 'Bitte zuerst anmelden.'; end if;
  select * into r from public.worn_item_requests where id = p_id and creator_id = auth.uid();
  if r.id is null then raise exception 'Anfrage nicht gefunden.'; end if;
  if p_status not in ('open','offered','paid','declined') then raise exception 'Ungültiger Status.'; end if;
  if p_status = 'paid' then
    v_cents := coalesce((round(p_paid_eur * 100))::integer, r.offer_price_cents, 0);
    if v_cents <= 0 then raise exception 'Bitte gib den bezahlten Betrag an.'; end if;
    if r.cashbook_entry_id is not null and exists (select 1 from public.dom_cashbook_entries where id = r.cashbook_entry_id) then
      update public.dom_cashbook_entries set amount_cents = v_cents, planned_amount_cents = v_cents,
        payment_date = coalesce(p_paid_at, current_date), payment_method = coalesce(nullif(trim(p_payment_method),''), payment_method),
        status = 'completed', updated_at = now()
       where id = r.cashbook_entry_id returning id into v_entry;
    else
      insert into public.dom_cashbook_entries(owner_id, entry_type, source, payment_date, customer, category, payment_method,
                                              planned_amount_cents, amount_cents, status, note)
      values (auth.uid(), 'income', 'store', coalesce(p_paid_at, current_date), r.name, 'Getragene Wäsche',
              nullif(trim(coalesce(p_payment_method,'')), ''), v_cents, v_cents, 'completed',
              nullif(array_to_string(r.items, ', '), ''))
      returning id into v_entry;
    end if;
    update public.worn_item_requests set status = 'paid', paid_at = coalesce(p_paid_at, current_date), paid_amount_cents = v_cents, cashbook_entry_id = v_entry
     where id = r.id;
  else
    -- Zurück von "bezahlt": Kassenbuch-Eintrag stornieren, damit die Summe stimmt.
    if r.status = 'paid' and r.cashbook_entry_id is not null then
      update public.dom_cashbook_entries set status = 'cancelled', updated_at = now() where id = r.cashbook_entry_id;
    end if;
    update public.worn_item_requests set status = p_status, paid_at = null, paid_amount_cents = null where id = r.id;
  end if;
end $$;
revoke all on function public.set_worn_item_status(uuid,text,date,numeric,text) from public, anon;
grant execute on function public.set_worn_item_status(uuid,text,date,numeric,text) to authenticated;

create or replace function public.set_my_worn_items(p_enabled boolean, p_text text)
returns void language plpgsql security definer set search_path=public as $$
begin
  if auth.uid() is null then raise exception 'Bitte zuerst anmelden.'; end if;
  update public.domina_sites set worn_items_enabled = coalesce(p_enabled, false), worn_items_text = left(coalesce(p_text,''), 3000), updated_at = now()
   where owner_id = auth.uid();
  if not found then raise exception 'Lege zuerst deine Homepage an.'; end if;
end $$;
revoke all on function public.set_my_worn_items(boolean,text) from public, anon;
grant execute on function public.set_my_worn_items(boolean,text) to authenticated;

notify pgrst, 'reload schema';
