-- Hybrid permission model for student roster management.
--
-- TYPE 1 — Session enrollments (walk-ins):
--   Tutors add unassigned students on the day with no friction.
--   Admin reviews the queue at end of day and bulk-approves or rejects.
--
-- TYPE 2 — Permanent transfers (admin-executed):
--   Admin atomically moves a student from one tutor to another.
--   Both tutors are notified. Old tutor loses roster access immediately.

-- ── 1. session_enrollments ─────────────────────────────────────────────────

create table if not exists public.session_enrollments (
  id           uuid primary key default gen_random_uuid(),
  tutor_id     uuid not null references auth.users(id) on delete cascade,
  student_id   text not null references public.profiles(student_id) on delete cascade,
  session_date date not null default current_date,
  status       text not null default 'active'
               check (status in ('active', 'approved', 'rejected')),
  reviewed_by  uuid references auth.users(id),
  reviewed_at  timestamptz,
  admin_note   text,
  created_at   timestamptz not null default now(),
  unique (tutor_id, student_id, session_date)
);

create index if not exists session_enrollments_date_idx
  on public.session_enrollments(session_date, status);
create index if not exists session_enrollments_tutor_idx
  on public.session_enrollments(tutor_id);

alter table public.session_enrollments enable row level security;

create policy "session_enrollments: admin all"
  on public.session_enrollments for all
  using (public.is_admin())
  with check (public.is_admin());

create policy "session_enrollments: tutor select own"
  on public.session_enrollments for select
  using (public.is_staff() and tutor_id = auth.uid());

-- ── 2. Extend enrollment_requests for permanent transfers ──────────────────

alter table public.enrollment_requests
  add column if not exists target_tutor_id uuid references auth.users(id);

alter table public.enrollment_requests
  drop constraint if exists enrollment_requests_action_check;

alter table public.enrollment_requests
  add constraint enrollment_requests_action_check
  check (action in ('remove', 'move', 'readd', 'transfer'));

-- ── 3. search_unassigned_students ─────────────────────────────────────────
-- Returns students with no active permanent enrollment and not previously
-- removed/transferred by the calling tutor.

create or replace function public.search_unassigned_students(p_query text)
returns table (
  student_id   text,
  full_name    text,
  year_group   text,
  level        text,
  school       text,
  session_time text
)
language sql
security definer
set search_path = public
as $$
  select p.student_id, p.full_name, p.year_group, p.level, p.school, p.session_time
  from public.profiles p
  where p.archived_at is null
    and not exists (
      select 1 from public.tutor_student_enrollments tse
      where tse.student_id = p.student_id
    )
    and not exists (
      select 1 from public.enrollment_requests er
      where er.tutor_id = auth.uid()
        and er.student_id = p.student_id
        and er.action in ('remove', 'transfer')
        and er.status = 'approved'
    )
    and (
      p.full_name  ilike '%' || p_query || '%'
      or p.student_id ilike '%' || p_query || '%'
    )
  order by p.full_name
  limit 20;
$$;

revoke all on function public.search_unassigned_students(text) from public;
grant execute on function public.search_unassigned_students(text) to authenticated;

-- ── 4. add_session_enrollment ─────────────────────────────────────────────
-- Tutor adds a walk-in student for today. Blocked if the student was
-- previously removed/transferred away from this tutor, or is permanently
-- enrolled with any other tutor.

create or replace function public.add_session_enrollment(p_student_id text)
returns public.session_enrollments
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tutor  uuid := auth.uid();
  v_result public.session_enrollments;
begin
  if v_tutor is null or not public.is_staff() then
    raise exception 'Only authenticated staff can add session enrollments';
  end if;

  if not public.is_admin() then
    if exists (
      select 1 from public.enrollment_requests er
      where er.tutor_id = v_tutor
        and er.student_id = p_student_id
        and er.action in ('remove', 'transfer')
        and er.status = 'approved'
    ) then
      raise exception 'Student is not available for enrollment';
    end if;

    if exists (
      select 1 from public.tutor_student_enrollments tse
      where tse.student_id = p_student_id
    ) then
      raise exception 'Student is not available for enrollment';
    end if;
  end if;

  insert into public.session_enrollments (tutor_id, student_id, session_date)
  values (v_tutor, p_student_id, current_date)
  on conflict (tutor_id, student_id, session_date) do update
    set status = 'active', admin_note = null, reviewed_by = null, reviewed_at = null
  returning * into v_result;

  return v_result;
end;
$$;

revoke all on function public.add_session_enrollment(text) from public;
grant execute on function public.add_session_enrollment(text) to authenticated;

-- ── 5. approve_session_enrollment ─────────────────────────────────────────

create or replace function public.approve_session_enrollment(p_id uuid)
returns public.session_enrollments
language plpgsql
security definer
set search_path = public
as $$
declare
  v_result public.session_enrollments;
begin
  if not public.is_admin() then
    raise exception 'Only admins can approve session enrollments';
  end if;

  update public.session_enrollments
  set status = 'approved', reviewed_by = auth.uid(), reviewed_at = now()
  where id = p_id and status = 'active'
  returning * into v_result;

  if not found then
    raise exception 'Session enrollment not found or already reviewed';
  end if;

  insert into public.staff_notifications (staff_id, type, title, message)
  values (
    v_result.tutor_id, 'success',
    'Walk-in approved',
    'Your walk-in for student ' || v_result.student_id || ' on ' ||
    to_char(v_result.session_date, 'DD Mon YYYY') || ' was approved.'
  );

  return v_result;
end;
$$;

-- ── 6. bulk_approve_session_enrollments ───────────────────────────────────

create or replace function public.bulk_approve_session_enrollments(
  p_date date default current_date
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer;
begin
  if not public.is_admin() then
    raise exception 'Only admins can bulk-approve session enrollments';
  end if;

  with updated as (
    update public.session_enrollments
    set status = 'approved', reviewed_by = auth.uid(), reviewed_at = now()
    where session_date = p_date and status = 'active'
    returning id
  )
  select count(*) into v_count from updated;

  return v_count;
end;
$$;

-- ── 7. reject_session_enrollment ──────────────────────────────────────────

create or replace function public.reject_session_enrollment(
  p_id   uuid,
  p_note text default ''
)
returns public.session_enrollments
language plpgsql
security definer
set search_path = public
as $$
declare
  v_result public.session_enrollments;
begin
  if not public.is_admin() then
    raise exception 'Only admins can reject session enrollments';
  end if;

  update public.session_enrollments
  set status      = 'rejected',
      admin_note  = nullif(p_note, ''),
      reviewed_by = auth.uid(),
      reviewed_at = now()
  where id = p_id and status = 'active'
  returning * into v_result;

  if not found then
    raise exception 'Session enrollment not found or already reviewed';
  end if;

  insert into public.staff_notifications (staff_id, type, title, message)
  values (
    v_result.tutor_id, 'warning',
    'Walk-in rejected',
    'Your walk-in for student ' || v_result.student_id || ' on ' ||
    to_char(v_result.session_date, 'DD Mon YYYY') || ' was rejected.' ||
    case when p_note <> '' then ' ' || p_note else '' end
  );

  return v_result;
end;
$$;

revoke all on function public.approve_session_enrollment(uuid) from public;
revoke all on function public.bulk_approve_session_enrollments(date) from public;
revoke all on function public.reject_session_enrollment(uuid, text) from public;
grant execute on function public.approve_session_enrollment(uuid) to authenticated;
grant execute on function public.bulk_approve_session_enrollments(date) to authenticated;
grant execute on function public.reject_session_enrollment(uuid, text) to authenticated;

-- ── 8. execute_transfer ───────────────────────────────────────────────────
-- Admin-initiated permanent transfer. Immediately applied — no pending state
-- since admin is both initiator and authority. Notifies both tutors.

create or replace function public.execute_transfer(
  p_student_id  text,
  p_to_tutor_id uuid,
  p_reason      text default ''
)
returns public.enrollment_requests
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin        uuid := auth.uid();
  v_from_tutor   uuid;
  v_student_name text;
  v_result       public.enrollment_requests;
begin
  if not public.is_admin() then
    raise exception 'Only admins can execute permanent transfers';
  end if;

  select full_name into v_student_name
  from public.profiles
  where student_id = p_student_id;

  if not found then
    raise exception 'Student not found';
  end if;

  select tutor_id into v_from_tutor
  from public.tutor_student_enrollments
  where student_id = p_student_id
  limit 1;

  if v_from_tutor = p_to_tutor_id then
    raise exception 'Student is already enrolled with this tutor';
  end if;

  delete from public.tutor_student_enrollments
  where student_id = p_student_id;

  if v_from_tutor is not null then
    update public.session_enrollments
    set status      = 'rejected',
        admin_note  = 'Student transferred',
        reviewed_by = v_admin,
        reviewed_at = now()
    where student_id = p_student_id
      and tutor_id   = v_from_tutor
      and session_date >= current_date
      and status = 'active';
  end if;

  insert into public.tutor_student_enrollments (tutor_id, student_id)
  values (p_to_tutor_id::text, p_student_id)
  on conflict do nothing;

  update public.profiles
  set tutor_id = p_to_tutor_id
  where student_id = p_student_id;

  insert into public.enrollment_requests (
    tutor_id, student_id, action, target_tutor_id, reason,
    status, reviewed_by, reviewed_at
  ) values (
    coalesce(v_from_tutor, v_admin),
    p_student_id, 'transfer',
    p_to_tutor_id,
    nullif(p_reason, ''),
    'approved', v_admin, now()
  )
  returning * into v_result;

  if v_from_tutor is not null then
    insert into public.staff_notifications (staff_id, type, title, message)
    values (
      v_from_tutor, 'info',
      'Student transferred',
      coalesce(v_student_name, p_student_id) ||
      ' has been permanently transferred to another tutor. Their data is no longer accessible.'
    );
  end if;

  insert into public.staff_notifications (staff_id, type, title, message)
  values (
    p_to_tutor_id, 'success',
    'New student transferred to you',
    coalesce(v_student_name, p_student_id) ||
    ' has been transferred to your roster with all their progress history.'
  );

  return v_result;
end;
$$;

revoke all on function public.execute_transfer(text, uuid, text) from public;
grant execute on function public.execute_transfer(text, uuid, text) to authenticated;
