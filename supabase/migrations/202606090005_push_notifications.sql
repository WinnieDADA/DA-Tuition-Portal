-- ── Push Notification Infrastructure ─────────────────────────────────────────
--
-- REQUIRED ONE-TIME SETUP (run in Supabase SQL editor after deploying):
--
--   alter database postgres set "app.supabase_url" = 'https://zgdzuaxbmxmeiujrrfve.supabase.co';
--   alter database postgres set "app.service_role_key" = '<your-service-role-key>';
--
-- The service role key is in Supabase Dashboard → Settings → API → service_role.
-- This lets the trigger call the send-push Edge Function without hardcoding secrets.
-- ─────────────────────────────────────────────────────────────────────────────

-- ── 1. push_subscriptions table ──────────────────────────────────────────────

create table if not exists public.push_subscriptions (
  id            uuid        primary key default gen_random_uuid(),
  auth_user_id  uuid        not null references auth.users on delete cascade,
  role          text        not null check (role in ('student', 'teacher', 'admin')),
  endpoint      text        not null,
  p256dh        text        not null,
  auth_key      text        not null,
  created_at    timestamptz not null default now(),
  unique (auth_user_id, endpoint)
);

alter table public.push_subscriptions enable row level security;

-- Users manage only their own subscriptions
create policy "push_subscriptions: own all"
  on public.push_subscriptions
  for all
  using  (auth.uid() = auth_user_id)
  with check (auth.uid() = auth_user_id);

-- ── 2. dispatch_push helper ───────────────────────────────────────────────────
-- Called from triggers to enqueue an HTTP push to the send-push Edge Function.
-- Uses pg_net (built into Supabase). Silently skips if settings not yet configured.

create or replace function public.dispatch_push(
  p_auth_user_id  uuid,
  p_title         text,
  p_body          text,
  p_url           text default '/'
) returns void
language plpgsql
security definer
as $$
declare
  v_url  text := current_setting('app.supabase_url',      true);
  v_key  text := current_setting('app.service_role_key',  true);
begin
  if v_url is null or v_key is null or v_url = '' or v_key = '' then
    return;
  end if;

  perform net.http_post(
    url     := v_url || '/functions/v1/send-push',
    headers := jsonb_build_object(
                 'Content-Type',  'application/json',
                 'Authorization', 'Bearer ' || v_key
               ),
    body    := jsonb_build_object(
                 'auth_user_id', p_auth_user_id,
                 'title',        p_title,
                 'body',         p_body,
                 'url',          p_url
               )::text
  );
exception
  when others then null;  -- never let push errors block the main transaction
end;
$$;

-- ── 3. Trigger: notifications INSERT → push to student ────────────────────────

create or replace function public.on_notification_insert()
returns trigger
language plpgsql
security definer
as $$
declare
  v_auth_user_id uuid;
begin
  -- Broadcast notifications (student_id is null) don't map to a single device
  if NEW.student_id is null then
    return NEW;
  end if;

  -- Resolve profiles.student_id (text) → profiles.auth_user_id (uuid)
  select auth_user_id
  into   v_auth_user_id
  from   public.profiles
  where  student_id = NEW.student_id
  limit  1;

  if v_auth_user_id is not null then
    perform public.dispatch_push(
      v_auth_user_id,
      NEW.title,
      coalesce(NEW.message, ''),
      '/'
    );
  end if;

  return NEW;
end;
$$;

drop trigger if exists on_notification_insert on public.notifications;
create trigger on_notification_insert
  after insert on public.notifications
  for each row execute function public.on_notification_insert();

-- ── 4. Trigger: staff_notifications INSERT → push to staff ───────────────────

create or replace function public.on_staff_notification_insert()
returns trigger
language plpgsql
security definer
as $$
begin
  -- staff_notifications.staff_id is already the auth UUID
  perform public.dispatch_push(
    NEW.staff_id,
    NEW.title,
    coalesce(NEW.message, ''),
    '/'
  );
  return NEW;
end;
$$;

drop trigger if exists on_staff_notification_insert on public.staff_notifications;
create trigger on_staff_notification_insert
  after insert on public.staff_notifications
  for each row execute function public.on_staff_notification_insert();

-- ── 5. Trigger: homework_assignments INSERT → create notification rows ────────
-- Creating notification rows here triggers the push via the trigger above,
-- so all existing notification types also automatically get push.

create or replace function public.on_homework_assigned()
returns trigger
language plpgsql
security definer
as $$
declare
  v_student record;
  v_title   text := 'New Homework: ' || NEW.title;
  v_body    text := coalesce(NEW.notes, 'A new assignment has been set for you. Check the portal for details.');
begin
  if NEW.scope = 'individual' and NEW.student_id is not null then
    insert into public.notifications (student_id, title, message, type, sender_name)
    values (NEW.student_id, v_title, v_body, 'homework', 'DA Tuition')
    on conflict do nothing;

  elsif NEW.scope = 'class' then
    for v_student in
      select distinct tse.student_id
      from   public.tutor_student_enrollments tse
      where  tse.tutor_id     = NEW.tutor_id
        and  tse.session_time = NEW.session_time
    loop
      insert into public.notifications (student_id, title, message, type, sender_name)
      values (
        v_student.student_id,
        v_title,
        coalesce(NEW.notes, 'A new assignment has been set for your class.'),
        'homework',
        'DA Tuition'
      )
      on conflict do nothing;
    end loop;
  end if;

  return NEW;
end;
$$;

drop trigger if exists on_homework_assigned on public.homework_assignments;
create trigger on_homework_assigned
  after insert on public.homework_assignments
  for each row execute function public.on_homework_assigned();
