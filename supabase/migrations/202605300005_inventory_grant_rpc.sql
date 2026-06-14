-- Server-side inventory grant helper.
-- The app calculates eligibility, but the insert should happen through a
-- SECURITY DEFINER function so browser clients do not need direct insert
-- permission into student_inventory.

create or replace function public.grant_student_inventory_items(
  p_student_id text,
  p_item_ids text[]
)
returns table (item_id text)
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_student_id is null or p_item_ids is null or array_length(p_item_ids, 1) is null then
    return;
  end if;

  if not (
    public.is_admin()
    or public.is_staff()
    or exists (
      select 1
      from public.profiles p
      where p.student_id = p_student_id
        and (
          p.auth_user_id = auth.uid()
          or lower(coalesce(auth.jwt() ->> 'email', '')) = lower(p.student_id)
          or lower(coalesce(auth.jwt() ->> 'email', '')) =
            lower(p.student_id) || '@students.datuition.local'
        )
    )
  ) then
    raise exception 'Not allowed to grant inventory for this student'
      using errcode = '42501';
  end if;

  return query
    with requested as (
      select distinct unnest(p_item_ids) as id
    )
    insert into public.student_inventory (student_id, item_id, granted_by)
    select p_student_id, ci.id, 'system'
    from requested r
    join public.cosmetic_items ci on ci.id = r.id
    where ci.is_active = true
    on conflict on constraint student_inventory_pkey do nothing
    returning public.student_inventory.item_id;
end;
$$;

revoke all on function public.grant_student_inventory_items(text, text[]) from public;
grant execute on function public.grant_student_inventory_items(text, text[]) to authenticated;
