-- Normalise senior question metadata after the 2026 Stage 6 syllabus cleanup.
-- Idempotent: each statement can be re-run safely.
-- Review before running if you have intentionally custom topic names.

-- Invalid level imported from an old/pathway label.
update public.questions
set level = 'Advanced'
where year = 'Year 12'
  and level = '5.1'
  and topic = 'Sequences and Series';

-- Year 11 Extension 1 topics that were previously stored without a level.
update public.questions
set level = 'Extension 1'
where year = 'Year 11'
  and coalesce(level, '') = ''
  and topic in (
    'Combinatorics: Binomial Theorem',
    'Combinatorics: Permutations and Combinations',
    'Functions: Polynomials Extension',
    'Functions: Polynomials',
    'Functions: Inverse Functions',
    'Functions: Parametric Definitions'
  );

-- Year 11 Advanced topics that were previously stored without a level.
update public.questions
set level = 'Advanced'
where year = 'Year 11'
  and coalesce(level, '') = ''
  and topic in (
    'Functions',
    'Functions: Working with Functions',
    'Trigonometry',
    'Trigonometric Functions',
    'Trigonometric Functions: Trigonometry and Angle Measurement',
    'Calculus',
    'Calculus: Introduction to Differentiation',
    'Exponential and Logarithmic Functions',
    'Statistical Analysis: Probability',
    'Statistical Analysis: Probability and Data'
  );

-- Rename old Year 11 Advanced topic headings to the cleaned central syllabus names.
update public.questions
set topic = 'Functions: Working with Functions'
where year = 'Year 11'
  and level = 'Advanced'
  and topic in ('Functions: Quadratic Functions');

update public.questions
set topic = 'Calculus: Early Derivative Skills'
where year = 'Year 11'
  and level = 'Advanced'
  and topic = 'Calculus: Calculating with Derivatives';

update public.questions
set topic = 'Statistical Analysis: Probability and Data'
where year = 'Year 11'
  and level = 'Advanced'
  and topic = 'Statistical Analysis: Probability';

-- Move topics that were too high for Year 11 Advanced into their Year 12/Extension homes.
update public.questions
set year = 'Year 12',
    level = 'Advanced',
    topic = 'Calculus: Applications of Calculus'
where year = 'Year 11'
  and level = 'Advanced'
  and topic = 'Calculus: Applications of Differentiation';

update public.questions
set level = 'Extension 1',
    topic = 'Functions: Polynomials'
where year = 'Year 11'
  and level = 'Advanced'
  and topic = 'Functions: Polynomials';

update public.questions
set year = 'Year 12',
    level = 'Extension 1',
    topic = 'Statistical Analysis: Binomial Distribution'
where year = 'Year 11'
  and level = 'Advanced'
  and topic = 'Statistical Analysis: Discrete Probability Distributions';

-- Year 12 Advanced topics that were previously stored without a level.
update public.questions
set level = 'Advanced'
where year = 'Year 12'
  and coalesce(level, '') = ''
  and topic in (
    'Calculus',
    'Calculus: Applications of Calculus',
    'Functions: Graphing Techniques',
    'Sequences and Series'
  );

-- Year 12 Extension 1 topics that were previously stored without a level or old name.
update public.questions
set level = 'Extension 1',
    topic = 'Calculus: Further Applications of Calculus'
where year = 'Year 12'
  and coalesce(level, '') = ''
  and topic = 'Calculus: Differential Equations';

update public.questions
set topic = 'Calculus: Integration Techniques'
where year = 'Year 12'
  and level = 'Extension 1'
  and topic = 'Calculus: Further Integration';

-- Normal distribution belongs under Year 12 Standard 2 in the cleaned map.
update public.questions
set level = 'Standard 2'
where year = 'Year 12'
  and topic = 'Statistics: The Normal Distribution'
  and (level is null or level in ('', 'Advanced', 'Standard'));
