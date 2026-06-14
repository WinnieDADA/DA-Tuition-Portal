-- Repair MMR-derived unlocks and keep the leaderboard aligned with the
-- client-side MMR calculation in src/lib/mmr.js.

create or replace function public.calculate_student_mmr_totals()
returns table (
  student_id text,
  total_mmr bigint,
  overall_pct numeric,
  strong_weeks bigint
)
language sql
security definer
stable
set search_path = public
as $$
  with subtopic_stats as (
    select
      sr.student_id,
      sr.subtopic,
      sum(coalesce(sr.score, 0))::numeric as correct,
      sum(coalesce(sr.total, 1))::numeric as total_q,
      max(case sr.difficulty
        when 'Mastered' then 3
        when 'Consolidating' then 2
        when 'Basic' then 1
        else 0
      end) as diff_rank
    from public.student_results sr
    where sr.subtopic is not null
    group by sr.student_id, sr.subtopic
  ),
  base_mmr as (
    select
      student_id,
      round(sum(
        (correct / nullif(total_q, 0))
        * case diff_rank when 3 then 500 when 2 then 250 when 1 then 100 else 50 end
        * least(1.0, total_q / 20.0)
      ))::bigint as base_skill
    from subtopic_stats
    group by student_id
  ),
  result_totals as (
    select
      student_id,
      sum(coalesce(score, 0))::numeric as correct,
      sum(coalesce(total, 1))::numeric as total_q
    from public.student_results
    group by student_id
  ),
  first_result as (
    select student_id, min(created_at) as first_at
    from public.student_results
    group by student_id
  ),
  week_buckets as (
    select
      sr.student_id,
      floor(extract(epoch from (sr.created_at - fr.first_at)) / (7 * 86400))::integer + 1 as week_no,
      sum(coalesce(sr.score, 0))::numeric as correct,
      sum(coalesce(sr.total, 1))::numeric as total_q
    from public.student_results sr
    join first_result fr on fr.student_id = sr.student_id
    group by sr.student_id, week_no
  ),
  strong_week_counts as (
    select
      student_id,
      count(*)::bigint as strong_weeks
    from week_buckets
    where total_q >= 10
      and (correct / nullif(total_q, 0)) >= 0.7
    group by student_id
  ),
  consistency_bonus as (
    select
      student_id,
      least(600, strong_weeks * 50)::bigint as consistency
    from strong_week_counts
  ),
  no_hint_bonus as (
    select
      student_id,
      least(300, count(*) * 2)::bigint as no_hint
    from public.student_results
    where source = 'free_practice'
      and coalesce(score, 0) = 1
    group by student_id
  ),
  ordered_subtopic_results as (
    select
      sr.*,
      count(*) over (partition by sr.student_id, sr.subtopic) as result_count,
      row_number() over (partition by sr.student_id, sr.subtopic order by sr.created_at asc) as rn_asc,
      row_number() over (partition by sr.student_id, sr.subtopic order by sr.created_at desc) as rn_desc
    from public.student_results sr
    where sr.subtopic is not null
  ),
  subtopic_improvement as (
    select
      student_id,
      subtopic,
      max(result_count) as result_count,
      sum(coalesce(score, 0)) filter (where rn_asc <= 10)::numeric as first_correct,
      sum(coalesce(total, 1)) filter (where rn_asc <= 10)::numeric as first_total,
      sum(coalesce(score, 0)) filter (where rn_desc <= 10)::numeric as latest_correct,
      sum(coalesce(total, 1)) filter (where rn_desc <= 10)::numeric as latest_total
    from ordered_subtopic_results
    group by student_id, subtopic
  ),
  improvement_bonus as (
    select
      student_id,
      least(600, count(*) * 75)::bigint as improvement
    from subtopic_improvement
    where result_count >= 20
      and (first_correct / nullif(first_total, 0)) < 0.6
      and (latest_correct / nullif(latest_total, 0)) >= 0.75
    group by student_id
  ),
  qotd_bonus as (
    select
      student_id,
      sum(coalesce(mmr_bonus, 0))::bigint as qotd
    from public.qotd_attempts
    where correct is not false
    group by student_id
  ),
  evidence_bonus as (
    select
      student_id,
      sum(case
        when percentage::text !~ '^[0-9]+(\.[0-9]+)?$' then 0
        when cast(percentage as numeric) >= 100 then 1000
        when cast(percentage as numeric) >= 90 then 500
        when cast(percentage as numeric) >= 80 then 250
        when cast(percentage as numeric) >= 70 then 100
        else 0
      end)::bigint as evidence
    from public.school_result_evidence
    where status = 'approved'
      and percentage is not null
    group by student_id
  )
  select
    p.student_id,
    (
      coalesce(b.base_skill, 0)
      + coalesce(q.qotd, 0)
      + coalesce(nh.no_hint, 0)
      + coalesce(cb.consistency, 0)
      + coalesce(ib.improvement, 0)
      + coalesce(ev.evidence, 0)
    )::bigint as total_mmr,
    case
      when coalesce(rt.total_q, 0) > 0 then round((rt.correct / rt.total_q) * 100)
      else null
    end as overall_pct,
    coalesce(sw.strong_weeks, 0)::bigint as strong_weeks
  from public.profiles p
  left join base_mmr b on b.student_id = p.student_id
  left join qotd_bonus q on q.student_id = p.student_id
  left join no_hint_bonus nh on nh.student_id = p.student_id
  left join consistency_bonus cb on cb.student_id = p.student_id
  left join improvement_bonus ib on ib.student_id = p.student_id
  left join evidence_bonus ev on ev.student_id = p.student_id
  left join result_totals rt on rt.student_id = p.student_id
  left join strong_week_counts sw on sw.student_id = p.student_id;
$$;

revoke all on function public.calculate_student_mmr_totals() from public;
grant execute on function public.calculate_student_mmr_totals() to authenticated;

create or replace function public.get_leaderboard(p_scope text default 'class')
returns table (codename text, mmr bigint, is_me boolean)
language sql
security definer
stable
set search_path = public
as $$
  select
    p.codename,
    coalesce(m.total_mmr, 0)::bigint as mmr,
    (p.auth_user_id = auth.uid()) as is_me
  from public.profiles p
  left join public.calculate_student_mmr_totals() m on m.student_id = p.student_id
  where p.codename is not null
    and p.archived_at is null
  order by mmr desc;
$$;

revoke all on function public.get_leaderboard(text) from public;
grant execute on function public.get_leaderboard(text) to authenticated;

insert into public.student_inventory (student_id, item_id, granted_by)
select
  p.student_id,
  ci.id,
  'system'
from public.profiles p
cross join public.cosmetic_items ci
left join public.calculate_student_mmr_totals() m on m.student_id = p.student_id
where ci.is_active = true
  and (
    ci.unlock_type = 'default'
    or (
      ci.unlock_type = 'mmr'
      and ci.unlock_value ~ '^[0-9]+$'
      and coalesce(m.total_mmr, 0) >= ci.unlock_value::integer
    )
    or (
      ci.unlock_type = 'rank'
      and (
        (ci.unlock_value = 'Apprentice' and coalesce(m.total_mmr, 0) >= 200)
        or (ci.unlock_value = 'Scholar' and coalesce(m.total_mmr, 0) >= 600)
        or (
          ci.unlock_value = 'Expert'
          and coalesce(m.total_mmr, 0) >= 1500
          and coalesce(m.overall_pct, 0) >= 65
        )
        or (
          ci.unlock_value = 'Master'
          and coalesce(m.total_mmr, 0) >= 3500
          and coalesce(m.overall_pct, 0) >= 70
          and coalesce(m.strong_weeks, 0) >= 3
        )
        or (
          ci.unlock_value = 'Grandmaster'
          and coalesce(m.total_mmr, 0) >= 7000
          and coalesce(m.overall_pct, 0) >= 80
          and coalesce(m.strong_weeks, 0) >= 4
        )
      )
    )
    or (
      ci.unlock_type = 'achievement'
      and exists (
        select 1
        from public.student_achievements sa
        where sa.student_id = p.student_id
          and sa.achievement_id = ci.unlock_value
      )
    )
  )
on conflict (student_id, item_id) do nothing;
