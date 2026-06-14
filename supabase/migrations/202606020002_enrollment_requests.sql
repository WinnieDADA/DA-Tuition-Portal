-- Enrollment request queue for tutor roster changes.
-- Ordinary additions remain immediate. Removals require admin approval.
-- Re-adding a student after an approved removal also requires approval.

create table if not exists public.enrollment_requests (
  id uuid primary key default gen_random_uuid(),
  tutor_id uuid not null references auth.users(id) on delete cascade,
  student_id text not null references public.profiles(student_id) on delete cascade,
  action text not null check (action in ('remove', 'move', 'readd')),
  source_session text,
  target_session text,
  reason text,
  is_readd boolean not null default false,
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'rejected', 'auto_approved')),
  reviewed_by uuid references auth.users(id),
  reviewed_at timestamptz,
  admin_note text,
  created_at timestamptz not null default now()
);

create index if not exists enrollment_requests_status_idx
  on public.enrollment_requests(status);
create index if not exists enrollment_requests_tutor_idx
  on public.enrollment_requests(tutor_id);
create index if not exists enrollment_requests_student_idx
  on public.enrollment_requests(student_id);

alter table public.enrollment_requests enable row level security;

drop policy if exists "enrollment_requests: admin all" on public.enrollment_requests;
drop policy if exists "enrollment_requests: tutor insert own" on public.enrollment_requests;
drop policy if exists "enrollment_requests: tutor select own" on public.enrollment_requests;

create policy "enrollment_requests: admin all"
  on public.enrollment_requests for all
  using (public.is_admin())
  with check (public.is_admin());

create policy "enrollment_requests: tutor insert own"
  on public.enrollment_requests for insert
  with check (public.is_staff() and tutor_id = auth.uid());

create policy "enrollment_requests: tutor select own"
  on public.enrollment_requests for select
  using (public.is_staff() and tutor_id = auth.uid());

-- Staff notifications are separate from student notifications: the existing
-- notifications table is student-scoped and should not leak admin activity.
create table if not exists public.staff_notifications (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references auth.users(id) on delete cascade,
  type text not null default 'info',
  title text not null,
  message text,
  read boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists staff_notifications_staff_idx
  on public.staff_notifications(staff_id, created_at desc);

alter table public.staff_notifications enable row level security;

drop policy if exists "staff_notifications: own select" on public.staff_notifications;
drop policy if exists "staff_notifications: own update" on public.staff_notifications;
drop policy if exists "staff_notifications: own delete" on public.staff_notifications;

create policy "staff_notifications: own select"
  on public.staff_notifications for select
  using (staff_id = auth.uid());

create policy "staff_notifications: own update"
  on public.staff_notifications for update
  using (staff_id = auth.uid())
  with check (staff_id = auth.uid());

create policy "staff_notifications: own delete"
  on public.staff_notifications for delete
  using (staff_id = auth.uid());

-- Replace any permissive enrollment policies with a read-only tutor policy.
-- All teacher writes now pass through the audited SECURITY DEFINER RPCs below.
do $$
declare
  policy_row record;
begin
  for policy_row in
    select policyname
    from pg_policies
    where schemaname = 'public'
      and tablename = 'tutor_student_enrollments'
  loop
    execute format(
      'drop policy if exists %I on public.tutor_student_enrollments',
      policy_row.policyname
    );
  end loop;
end;
$$;

alter table public.tutor_student_enrollments enable row level security;

create policy "tse: admin all"
  on public.tutor_student_enrollments for all
  using (public.is_admin())
  with check (public.is_admin());

create policy "tse: staff select own"
  on public.tutor_student_enrollments for select
  using (public.is_staff() and tutor_id = auth.uid()::text);

create or replace function public.notify_enrollment_admins(
  p_title text,
  p_message text
)
returns void
language sql
security definer
set search_path = public
as $$
  insert into public.staff_notifications (staff_id, type, title, message)
  select sr.id, 'info', p_title, p_message
  from public.staff_roles sr
  where sr.role = 'admin'
    and coalesce(sr.status, 'approved') = 'approved';
$$;

revoke all on function public.notify_enrollment_admins(text, text) from public;

create or replace function public.submit_enrollment_request(
  p_student_id text,
  p_action text,
  p_target_session text default null,
  p_reason text default '',
  p_source_session text default null
)
returns public.enrollment_requests
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tutor uuid := auth.uid();
  v_request public.enrollment_requests;
  v_is_readd boolean := false;
  v_student_name text;
begin
  if v_tutor is null or not public.is_staff() then
    raise exception 'Only authenticated staff can submit enrollment changes';
  end if;

  if p_action not in ('remove', 'move', 'readd') then
    raise exception 'Unsupported enrollment action: %', p_action;
  end if;

  select full_name into v_student_name
  from public.profiles
  where student_id = p_student_id;

  if not found then
    raise exception 'Student profile not found';
  end if;

  select exists (
    select 1
    from public.enrollment_requests er
    where er.tutor_id = v_tutor
      and er.student_id = p_student_id
      and er.action = 'remove'
      and er.status = 'approved'
  ) into v_is_readd;

  if p_action in ('remove', 'move') and not exists (
    select 1
    from public.tutor_student_enrollments tse
    where tse.tutor_id = v_tutor::text
      and tse.student_id = p_student_id
      and (p_source_session is null or tse.session_time is not distinct from p_source_session)
  ) then
    raise exception 'Student is not enrolled in the selected session';
  end if;

  if p_action = 'remove' then
    select * into v_request
    from public.enrollment_requests er
    where er.tutor_id = v_tutor
      and er.student_id = p_student_id
      and er.action = 'remove'
      and er.status = 'pending'
      and er.source_session is not distinct from p_source_session
    limit 1;

    if found then
      return v_request;
    end if;

    insert into public.enrollment_requests (
      tutor_id, student_id, action, source_session, reason, is_readd
    ) values (
      v_tutor, p_student_id, 'remove', p_source_session, nullif(p_reason, ''), false
    )
    returning * into v_request;

    perform public.notify_enrollment_admins(
      'Enrollment removal requested',
      coalesce(v_student_name, p_student_id) || ' is waiting for removal approval.'
    );

    return v_request;
  end if;

  if p_action = 'move' then
    if p_target_session is null or btrim(p_target_session) = '' then
      raise exception 'A target session is required for a move';
    end if;

    insert into public.enrollment_requests (
      tutor_id, student_id, action, source_session, target_session,
      reason, is_readd, status, reviewed_by, reviewed_at
    ) values (
      v_tutor, p_student_id, 'move', p_source_session, p_target_session,
      nullif(p_reason, ''), false, 'auto_approved', v_tutor, now()
    )
    returning * into v_request;

    update public.tutor_student_enrollments
    set session_time = p_target_session
    where tutor_id = v_tutor
      and student_id = p_student_id
      and (p_source_session is null or session_time is not distinct from p_source_session);

    return v_request;
  end if;

  -- Re-add: first-time additions are immediate. Only students previously
  -- removed from this tutor's roster need admin approval.
  if exists (
    select 1
    from public.tutor_student_enrollments tse
    where tse.tutor_id = v_tutor::text
      and tse.student_id = p_student_id
      and tse.session_time is not distinct from p_target_session
  ) then
    raise exception 'Student is already enrolled in this session';
  end if;

  if v_is_readd then
    select * into v_request
    from public.enrollment_requests er
    where er.tutor_id = v_tutor
      and er.student_id = p_student_id
      and er.action = 'readd'
      and er.status = 'pending'
      and er.target_session is not distinct from p_target_session
    limit 1;

    if found then
      return v_request;
    end if;

    insert into public.enrollment_requests (
      tutor_id, student_id, action, target_session, reason, is_readd
    ) values (
      v_tutor, p_student_id, 'readd', p_target_session, nullif(p_reason, ''), true
    )
    returning * into v_request;

    perform public.notify_enrollment_admins(
      'Enrollment re-add requested',
      coalesce(v_student_name, p_student_id) || ' was previously removed and is waiting for re-enrollment approval.'
    );
  else
    insert into public.tutor_student_enrollments (tutor_id, student_id, session_time)
    values (v_tutor, p_student_id, p_target_session)
    on conflict do nothing;

    insert into public.enrollment_requests (
      tutor_id, student_id, action, target_session, reason,
      is_readd, status, reviewed_by, reviewed_at
    ) values (
      v_tutor, p_student_id, 'readd', p_target_session, nullif(p_reason, ''),
      false, 'auto_approved', v_tutor, now()
    )
    returning * into v_request;
  end if;

  return v_request;
end;
$$;

create or replace function public.apply_enrollment_request(request_id uuid)
returns public.enrollment_requests
language plpgsql
security definer
set search_path = public
as $$
declare
  v_request public.enrollment_requests;
begin
  if not public.is_admin() then
    raise exception 'Only admins can approve enrollment requests';
  end if;

  select * into v_request
  from public.enrollment_requests
  where id = request_id
  for update;

  if not found then
    raise exception 'Enrollment request not found';
  end if;

  if v_request.status <> 'pending' then
    raise exception 'Enrollment request has already been decided';
  end if;

  if v_request.action = 'remove' then
    delete from public.tutor_student_enrollments
    where tutor_id = v_request.tutor_id::text
      and student_id = v_request.student_id
      and (v_request.source_session is null or session_time is not distinct from v_request.source_session);
  elsif v_request.action = 'move' then
    update public.tutor_student_enrollments
    set session_time = v_request.target_session
    where tutor_id = v_request.tutor_id::text
      and student_id = v_request.student_id
      and (v_request.source_session is null or session_time is not distinct from v_request.source_session);
  elsif v_request.action = 'readd' then
    insert into public.tutor_student_enrollments (tutor_id, student_id, session_time)
    values (v_request.tutor_id::text, v_request.student_id, v_request.target_session)
    on conflict do nothing;
  end if;

  update public.enrollment_requests
  set status = 'approved', reviewed_by = auth.uid(), reviewed_at = now()
  where id = request_id
  returning * into v_request;

  insert into public.staff_notifications (staff_id, type, title, message)
  values (
    v_request.tutor_id,
    'success',
    'Enrollment request approved',
    'Your ' || v_request.action || ' request for ' || v_request.student_id || ' was approved.'
  );

  return v_request;
end;
$$;

create or replace function public.reject_enrollment_request(
  request_id uuid,
  note text default ''
)
returns public.enrollment_requests
language plpgsql
security definer
set search_path = public
as $$
declare
  v_request public.enrollment_requests;
begin
  if not public.is_admin() then
    raise exception 'Only admins can reject enrollment requests';
  end if;

  update public.enrollment_requests
  set status = 'rejected',
      admin_note = nullif(note, ''),
      reviewed_by = auth.uid(),
      reviewed_at = now()
  where id = request_id
    and status = 'pending'
  returning * into v_request;

  if not found then
    raise exception 'Pending enrollment request not found';
  end if;

  insert into public.staff_notifications (staff_id, type, title, message)
  values (
    v_request.tutor_id,
    'warning',
    'Enrollment request rejected',
    'Your ' || v_request.action || ' request for ' || v_request.student_id ||
      ' was rejected.' || case when note is null or note = '' then '' else ' ' || note end
  );

  return v_request;
end;
$$;

revoke all on function public.submit_enrollment_request(text, text, text, text, text) from public;
revoke all on function public.apply_enrollment_request(uuid) from public;
revoke all on function public.reject_enrollment_request(uuid, text) from public;
grant execute on function public.submit_enrollment_request(text, text, text, text, text) to authenticated;
grant execute on function public.apply_enrollment_request(uuid) to authenticated;
grant execute on function public.reject_enrollment_request(uuid, text) to authenticated;

-- Harden roster sync. Teachers can sync only into their own roster. Existing
-- shared profiles keep their original ownership metadata while gaining the
-- additional junction-table enrollment. Re-adds after approved removal queue.
drop function if exists public.bulk_import_students(jsonb);

create or replace function public.bulk_import_students(p_students jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  s jsonb;
  v_id text;
  v_pwd text;
  v_tutor uuid;
  v_sess text;
  v_is_admin boolean := public.is_admin();
  v_enrolled integer := 0;
  v_pending integer := 0;
begin
  if auth.uid() is null or not public.is_staff() then
    raise exception 'Only authenticated staff can sync student rosters';
  end if;

  for s in select * from jsonb_array_elements(p_students)
  loop
    v_id := s->>'student_id';
    v_pwd := s->>'password';
    v_tutor := case
      when v_is_admin then nullif(s->>'tutor_id', '')::uuid
      else auth.uid()
    end;
    v_sess := nullif(s->>'session_time', '');

    insert into public.profiles (
      student_id, full_name, year_group, level, school, session_time, tutor_id
    ) values (
      v_id,
      s->>'full_name',
      nullif(s->>'year_group', ''),
      nullif(s->>'level', ''),
      nullif(s->>'school', ''),
      v_sess,
      v_tutor
    )
    on conflict (student_id) do update set
      full_name = excluded.full_name,
      year_group = excluded.year_group,
      level = excluded.level,
      school = excluded.school,
      session_time = case when v_is_admin then excluded.session_time else public.profiles.session_time end,
      tutor_id = case when v_is_admin then excluded.tutor_id else public.profiles.tutor_id end;

    if v_pwd is not null then
      update public.profiles
      set password_hash = extensions.crypt(v_pwd, extensions.gen_salt('bf'))
      where student_id = v_id;
    end if;

    if v_tutor is not null and not exists (
      select 1
      from public.tutor_student_enrollments tse
      where tse.tutor_id = v_tutor::text
        and tse.student_id = v_id
        and tse.session_time is not distinct from v_sess
    ) then
      if not v_is_admin and exists (
        select 1
        from public.enrollment_requests er
        where er.tutor_id = v_tutor
          and er.student_id = v_id
          and er.action = 'remove'
          and er.status = 'approved'
      ) then
        insert into public.enrollment_requests (
          tutor_id, student_id, action, target_session, is_readd
        )
        select v_tutor, v_id, 'readd', v_sess, true
        where not exists (
          select 1
          from public.enrollment_requests er
          where er.tutor_id = v_tutor
            and er.student_id = v_id
            and er.action = 'readd'
            and er.status = 'pending'
            and er.target_session is not distinct from v_sess
        );
        v_pending := v_pending + 1;
      else
        insert into public.tutor_student_enrollments (tutor_id, student_id, session_time)
        values (v_tutor::text, v_id, v_sess)
        on conflict do nothing;
        v_enrolled := v_enrolled + 1;
      end if;
    end if;
  end loop;

  if v_pending > 0 then
    perform public.notify_enrollment_admins(
      'Roster sync needs approval',
      v_pending || ' previously removed enrollment(s) are waiting for re-add approval.'
    );
  end if;

  return jsonb_build_object('enrolled', v_enrolled, 'pending_readds', v_pending);
end;
$$;

revoke all on function public.bulk_import_students(jsonb) from public;
grant execute on function public.bulk_import_students(jsonb) to authenticated;
