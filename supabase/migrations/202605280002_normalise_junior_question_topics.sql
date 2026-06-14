-- Normalise Year 7-10 question topics after the K-10 Core/Path syllabus cleanup.
-- Idempotent: each statement can be re-run safely.

update public.questions
set topic = 'Number and Finance'
where year = 'Year 8'
  and topic = 'Consumer Arithmetic';

update public.questions
set topic = 'Algebra and Equations'
where year = 'Year 9'
  and topic in ('Number & Algebra');

update public.questions
set level = coalesce(nullif(level, ''), 'Path'),
    topic = 'Further Algebra and Equations'
where year = 'Year 9'
  and topic in ('Further Algebra', 'Real Numbers and Surds');

update public.questions
set topic = 'Variation and Rates of Change'
where year = 'Year 9'
  and topic = 'Variation and Rates';

update public.questions
set topic = 'Geometrical Figures and Proof'
where year = 'Year 9'
  and topic in ('Similarity and Scale', 'Geometrical Proofs');

update public.questions
set topic = 'Algebra and Equations'
where year = 'Year 10'
  and topic = 'Quadratics and Algebraic Techniques';

update public.questions
set topic = 'Linear and Non-Linear Relationships'
where year = 'Year 10'
  and topic = 'Functions and Graphs';

update public.questions
set topic = 'Pythagoras and Trigonometry'
where year = 'Year 10'
  and topic = 'Trigonometry';

update public.questions
set topic = 'Length, Area and Volume'
where year = 'Year 10'
  and topic = 'Measurement';

update public.questions
set topic = 'Further Algebra and Equations'
where year = 'Year 10'
  and topic = 'Logarithms';

update public.questions
set topic = 'Functions and Graphs'
where year = 'Year 10'
  and topic = 'Further Functions';

update public.questions
set topic = 'Geometrical Figures and Proof'
where year = 'Year 10'
  and topic = 'Circle Geometry';
