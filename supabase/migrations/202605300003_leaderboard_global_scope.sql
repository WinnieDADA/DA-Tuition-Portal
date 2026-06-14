DROP FUNCTION IF EXISTS public.get_leaderboard(text);

CREATE OR REPLACE FUNCTION public.get_leaderboard(p_scope text DEFAULT 'class')
RETURNS TABLE (codename text, mmr bigint, is_me boolean, rank_title text)
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
  WITH subtopic_stats AS (
    SELECT
      student_id,
      subtopic,
      SUM(score)::numeric AS correct,
      SUM(COALESCE(total, 1))::numeric AS total_q,
      MAX(CASE difficulty
        WHEN 'Mastered' THEN 3
        WHEN 'Consolidating' THEN 2
        WHEN 'Basic' THEN 1
        ELSE 0
      END) AS diff_rank
    FROM public.student_results
    WHERE subtopic IS NOT NULL
    GROUP BY student_id, subtopic
  ),

  base_mmr AS (
    SELECT
      student_id,
      ROUND(SUM(
        (correct / NULLIF(total_q, 0))
        * CASE diff_rank WHEN 3 THEN 500 WHEN 2 THEN 250 WHEN 1 THEN 100 ELSE 50 END
        * LEAST(1.0, total_q / 20.0)
      ))::bigint AS base_skill
    FROM subtopic_stats
    GROUP BY student_id
  ),

  qotd_bonus AS (
    SELECT
      student_id,
      SUM(COALESCE(mmr_bonus, 0))::bigint AS qotd
    FROM public.qotd_attempts
    WHERE correct = true
    GROUP BY student_id
  ),

  evidence_bonus AS (
    SELECT
      student_id,
      SUM(CASE
        WHEN CAST(percentage AS numeric) >= 100 THEN 1000
        WHEN CAST(percentage AS numeric) >= 90 THEN 500
        WHEN CAST(percentage AS numeric) >= 80 THEN 250
        WHEN CAST(percentage AS numeric) >= 70 THEN 100
        ELSE 0
      END)::bigint AS evidence
    FROM public.school_result_evidence
    WHERE status = 'approved'
    GROUP BY student_id
  ),

  leaderboard AS (
    SELECT
      p.codename,
      (
        COALESCE(b.base_skill, 0)
        + COALESCE(q.qotd, 0)
        + COALESCE(e.evidence, 0)
      )::bigint AS mmr,
      (p.auth_user_id = auth.uid()) AS is_me
    FROM public.profiles p
    LEFT JOIN base_mmr b ON b.student_id = p.student_id
    LEFT JOIN qotd_bonus q ON q.student_id = p.student_id
    LEFT JOIN evidence_bonus e ON e.student_id = p.student_id
    WHERE p.codename IS NOT NULL
      AND p.archived_at IS NULL
      AND p_scope IN ('global', 'class')
  )

  SELECT
    leaderboard.codename,
    leaderboard.mmr,
    leaderboard.is_me,
    CASE
      WHEN leaderboard.mmr >= 7000 THEN 'Grandmaster'
      WHEN leaderboard.mmr >= 3500 THEN 'Master'
      WHEN leaderboard.mmr >= 1500 THEN 'Expert'
      WHEN leaderboard.mmr >= 600 THEN 'Scholar'
      WHEN leaderboard.mmr >= 200 THEN 'Apprentice'
      ELSE 'Novice'
    END AS rank_title
  FROM leaderboard
  ORDER BY leaderboard.mmr DESC;
$$;

REVOKE ALL ON FUNCTION public.get_leaderboard(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_leaderboard(text) TO authenticated;
