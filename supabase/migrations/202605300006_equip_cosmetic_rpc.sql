-- Server-side cosmetic equip helper.
-- This avoids direct browser writes to student_equipped, which can fail under
-- RLS for older student auth shapes.

create or replace function public.set_student_equipped_item(
  p_student_id text,
  p_category text,
  p_item_id text
)
returns public.student_equipped
language plpgsql
security definer
set search_path = public
as $$
declare
  next_row public.student_equipped;
begin
  if p_student_id is null or p_category is null then
    raise exception 'student_id and category are required'
      using errcode = '22023';
  end if;

  if p_category not in ('palette', 'avatar_frame', 'title', 'icon') then
    raise exception 'Cannot equip category %', p_category
      using errcode = '22023';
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
    raise exception 'Not allowed to equip cosmetics for this student'
      using errcode = '42501';
  end if;

  if p_item_id is not null then
    if not exists (
      select 1
      from public.cosmetic_items ci
      where ci.id = p_item_id
        and ci.category = p_category
        and ci.is_active = true
    ) then
      raise exception 'Invalid cosmetic item % for category %', p_item_id, p_category
        using errcode = '22023';
    end if;

    if not exists (
      select 1
      from public.student_inventory si
      where si.student_id = p_student_id
        and si.item_id = p_item_id
    ) then
      raise exception 'Student does not own cosmetic item %', p_item_id
        using errcode = '42501';
    end if;
  end if;

  insert into public.student_equipped (
    student_id,
    palette_id,
    avatar_frame_id,
    title_id,
    icon_id,
    updated_at
  )
  values (
    p_student_id,
    case when p_category = 'palette' then p_item_id else null end,
    case when p_category = 'avatar_frame' then p_item_id else null end,
    case when p_category = 'title' then p_item_id else null end,
    case when p_category = 'icon' then p_item_id else null end,
    now()
  )
  on conflict on constraint student_equipped_pkey do update set
    palette_id = case
      when p_category = 'palette' then p_item_id
      else public.student_equipped.palette_id
    end,
    avatar_frame_id = case
      when p_category = 'avatar_frame' then p_item_id
      else public.student_equipped.avatar_frame_id
    end,
    title_id = case
      when p_category = 'title' then p_item_id
      else public.student_equipped.title_id
    end,
    icon_id = case
      when p_category = 'icon' then p_item_id
      else public.student_equipped.icon_id
    end,
    updated_at = now()
  returning * into next_row;

  return next_row;
end;
$$;

revoke all on function public.set_student_equipped_item(text, text, text) from public;
grant execute on function public.set_student_equipped_item(text, text, text) to authenticated;
