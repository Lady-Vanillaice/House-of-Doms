-- Nachfass-Mail: Gäste, die über den Homepage-Chat geschrieben (und eine E-Mail angegeben) haben,
-- aber danach nicht gebucht haben, bekommen nach X Tagen einmalig eine freundliche Mail.
-- Jedes Member of the House schaltet das selbst ein und schreibt den Text. Gäste können sich abmelden.

create table if not exists public.dom_follow_up_settings (
  owner_id uuid primary key references public.profiles(id) on delete cascade,
  enabled boolean not null default false,
  delay_days integer not null default 3 check (delay_days between 1 and 14),
  subject text not null default 'Schön, von dir gehört zu haben' check (char_length(subject) between 1 and 120),
  body text not null default 'Hallo {name},

danke für deine Nachricht an {domina}. Hast du noch Fragen oder möchtest du einen Termin vereinbaren? Schreib mir einfach im Chat, ich freue mich, von dir zu hören.' check (char_length(body) between 1 and 2000),
  updated_at timestamptz not null default now()
);
alter table public.dom_follow_up_settings enable row level security;
drop policy if exists dom_follow_up_settings_own on public.dom_follow_up_settings;
create policy dom_follow_up_settings_own on public.dom_follow_up_settings for all to authenticated
  using (owner_id = auth.uid() and public.cashbook_is_dom())
  with check (owner_id = auth.uid() and public.cashbook_is_dom());
grant select, insert, update on public.dom_follow_up_settings to authenticated;

create table if not exists public.dom_follow_up_log (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  chat_id uuid references public.site_chats(id) on delete set null,
  to_email text not null,
  guest_name text not null default '',
  created_at timestamptz not null default now()
);
create unique index if not exists dom_follow_up_log_chat_uq on public.dom_follow_up_log(chat_id) where chat_id is not null;
create index if not exists dom_follow_up_log_owner_idx on public.dom_follow_up_log(owner_id, created_at desc);
alter table public.dom_follow_up_log enable row level security;
drop policy if exists dom_follow_up_log_own on public.dom_follow_up_log;
create policy dom_follow_up_log_own on public.dom_follow_up_log for select to authenticated using (owner_id = auth.uid());
grant select on public.dom_follow_up_log to authenticated;

create table if not exists public.follow_up_optouts (
  email text primary key,
  created_at timestamptz not null default now()
);
alter table public.follow_up_optouts enable row level security;

-- Läuft täglich (pg_cron + Cron-Route): legt fällige Nachfass-Mails in die email_outbox.
create or replace function public.run_follow_up_mails()
returns integer language plpgsql security definer set search_path=public as $$
declare r record; n integer := 0; v_body text;
begin
  for r in
    select c.id as chat_id, c.visitor_name, lower(c.visitor_email) as email, c.token, c.creator_id,
           s.slug, coalesce(nullif(s.display_name,''), 'mir') as domina, f.subject, f.body
    from public.site_chats c
    join public.dom_follow_up_settings f on f.owner_id = c.creator_id and f.enabled
    join public.domina_sites s on s.id = c.site_id and s.is_published
    where c.visitor_email is not null
      and c.created_at <= now() - make_interval(days => f.delay_days)
      and c.created_at >  now() - make_interval(days => f.delay_days + 7)
      and not exists (select 1 from public.dom_follow_up_log l where l.chat_id = c.id)
      and not exists (select 1 from public.follow_up_optouts o where o.email = lower(c.visitor_email))
      -- Wer seitdem gebucht hat, bekommt keine Nachfass-Mail
      and not exists (select 1 from public.slot_bookings b
                        join public.houses h on h.id = b.house_id and h.owner_id = c.creator_id
                        left join auth.users u on u.id = b.requester_id
                        where b.requested_at >= c.created_at - interval '1 day'
                          and lower(c.visitor_email) in (lower(coalesce(b.guest_email,'')), lower(coalesce(u.email,''))))
      -- Dieselbe Adresse höchstens einmal in 30 Tagen pro Member
      and not exists (select 1 from public.dom_follow_up_log l2 where l2.owner_id = c.creator_id and l2.to_email = lower(c.visitor_email)
                        and l2.created_at > now() - interval '30 days')
    order by c.created_at
    limit 200
  loop
    v_body := replace(replace(r.body, '{name}', r.visitor_name), '{domina}', r.domina)
      || E'\n\n' || 'Über den Link unten kommst du zurück zu meiner Seite. Dort kannst du dich auch von solchen Mails abmelden.';
    insert into public.email_outbox(to_email, subject, body_text, link)
    values (r.email, replace(replace(r.subject, '{name}', r.visitor_name), '{domina}', r.domina), v_body, '/nachfass?t=' || r.token);
    insert into public.dom_follow_up_log(owner_id, chat_id, to_email, guest_name) values (r.creator_id, r.chat_id, r.email, r.visitor_name);
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.run_follow_up_mails() from public, anon, authenticated;
do $$ begin grant execute on function public.run_follow_up_mails() to service_role; exception when undefined_object then null; end $$;

-- Landeseite aus der Mail: zurück zur Seite oder abmelden (Token = Chat-Token)
create or replace function public.follow_up_landing(p_token text)
returns table(slug text, domina text, opted_out boolean)
language plpgsql security definer set search_path=public as $$
begin
  if p_token is null or p_token !~ '^[a-f0-9]{32}$' then return; end if;
  return query select s.slug, coalesce(nullif(s.display_name,''), 'House of Doms'),
    exists(select 1 from public.follow_up_optouts o where o.email = lower(c.visitor_email))
  from public.site_chats c join public.domina_sites s on s.id = c.site_id where c.token = p_token;
end $$;
grant execute on function public.follow_up_landing(text) to anon, authenticated;

create or replace function public.follow_up_optout(p_token text)
returns boolean language plpgsql security definer set search_path=public as $$
declare v_email text;
begin
  if p_token is null or p_token !~ '^[a-f0-9]{32}$' then return false; end if;
  select lower(visitor_email) into v_email from public.site_chats where token = p_token;
  if v_email is null then perform public._rate_limit('follow-up-optout-miss', 30, 60); return false; end if;
  insert into public.follow_up_optouts(email) values (v_email) on conflict do nothing;
  return true;
end $$;
grant execute on function public.follow_up_optout(text) to anon, authenticated;

do $$ begin
  if to_regnamespace('cron') is not null then
    perform cron.unschedule(jobid) from cron.job where jobname = 'follow-up-mails';
    perform cron.schedule('follow-up-mails', '0 8 * * *', 'select public.run_follow_up_mails()');
  end if;
exception when others then raise notice 'pg_cron nicht verfügbar: %', sqlerrm;
end $$;

notify pgrst, 'reload schema';
