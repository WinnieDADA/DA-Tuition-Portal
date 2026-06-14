-- Centre-wide term dates. Admins set these once; tutors read them in class records.

create table if not exists public.centre_term_dates (
  id text primary key default 'default',
  t1 date,
  t2 date,
  t3 date,
  t4 date,
  updated_by uuid,
  updated_at timestamptz not null default now()
);

alter table public.centre_term_dates enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'centre_term_dates'
      and policyname = 'Staff can read centre term dates'
  ) then
    create policy "Staff can read centre term dates"
      on public.centre_term_dates
      for select
      using (
        exists (
          select 1
          from public.staff_roles sr
          where sr.id = auth.uid()
            and sr.role in ('admin', 'tutor')
        )
      );
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'centre_term_dates'
      and policyname = 'Admins can manage centre term dates'
  ) then
    create policy "Admins can manage centre term dates"
      on public.centre_term_dates
      for all
      using (
        exists (
          select 1
          from public.staff_roles sr
          where sr.id = auth.uid()
            and sr.role = 'admin'
        )
      )
      with check (
        exists (
          select 1
          from public.staff_roles sr
          where sr.id = auth.uid()
            and sr.role = 'admin'
        )
      );
  end if;
end $$;
