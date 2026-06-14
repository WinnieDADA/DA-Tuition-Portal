# Build a Short-Answer Question Type for da-tuition-portal

## Project context (read this first)

This folder is a React + Vite + Supabase tuition-centre dashboard, primarily for NSW high-school mathematics (Years 7–12), branching into other subjects later. The key pieces are:

- **`src/QuestionEngine.jsx`** — the tutor/admin question authoring engine. Uses Google Gemini to generate parameterised math questions and stores them in a Supabase `questions` table. Has a built-in LaTeX-insertion toolbar (search for the `TOOLBAR` constant).
- **Student-facing quiz surfaces** that all currently render questions as **multiple-choice only** (the student picks one of four options computed from a `logic` formula = correct answer, and a `dists` array of distractor formulas):
  - `src/StudentQuiz.jsx` (timed exams)
  - `src/FreePractice.jsx`
  - `src/ReviewMode.jsx`
  - `src/FlashcardMode.jsx`
  - `src/QuestionOfTheDay.jsx`
  - `src/ExamHall.jsx`
- **Tutor/parent/admin review surfaces** that today show only aggregate metrics (no per-attempt detail):
  - `src/TutorStudentProfile.jsx`
  - `src/ParentDashboard.jsx`
  - `src/AdminAnalytics.jsx`
- KaTeX rendering everywhere via `react-katex`.
- A `q_type` column already exists on the `questions` table but is hardcoded to `"Multiple choice"` throughout.

## Your job

Add a second question type — **Short answer** — to the system. **Numeric-mode only** for v1 (no symbolic / algebraic equivalence). Use **MathLive** (https://cortexjs.io/mathlive/) as the student input UI on **student-facing surfaces only**. The tutor/admin builder keeps its existing plain-textarea + toolbar — do **not** swap in MathLive there.

You also need to fix a pre-existing gap: the `student_results` table doesn't currently store *what* the student typed/selected, only whether they were right. For short answer this becomes critical, so it's part of this work.

## Spec

### 1. Data model
Write Supabase migration SQL the user can run (do not try to execute it yourself).

**`questions` table — add:**
- `answer_format` text — for v1 always `"numeric"`. Future-proofing the column.
- `tolerance` numeric — absolute tolerance for numeric comparison. Default `0.01`.
- `accepted_alternates` jsonb (string array) — optional raw-string answers that should also count as correct (e.g. `["1/2", "0.5", "\\frac{1}{2}"]`). Used as fallback when numeric parsing fails.

**`student_results` table — add:**
- `student_answer` text — for MC, the chosen option string; for short answer, the raw LaTeX the student typed. Nullable for backward compatibility with existing rows.
- `gen` jsonb — the variable values that were rolled for that attempt (e.g. `{"a": 3, "b": 5, "n": 2}`). Without this you can never reconstruct what the student actually saw. Nullable for backward compatibility.

Don't drop or modify existing columns. Existing MC questions and historical results must keep working unchanged.

### 2. Shared equivalence checker — `src/lib/checkAnswer.js` (new)
A single function the whole app routes through. Signature:
```js
checkAnswer({ studentAnswer, question, gen }) → { correct: boolean, reason: "mc" | "numeric" | "alternate" | "none" }
```

For `q_type === "Short answer"`:
1. Compute the correct answer via the existing `evalFormula(question.logic, gen)` pattern (mirror what `prepareQuestions` does in `StudentQuiz.jsx`).
2. **Normalise the student's LaTeX string before parsing:** replace U+2212 (`−`, MathLive's minus) with U+002D (`-`), `\times` and `×` with `*`, `\cdot` with `*`, `÷` with `/`, smart quotes with plain quotes, collapse whitespace.
3. Convert the normalised LaTeX to a number: handle `\frac{a}{b}`, `^`, decimals, signed numbers, `\pi`, `e`, `\sqrt{}`. Either roll a small LaTeX-to-math.js translator or use `mathlive`'s `serializeMathJsonToText` then `mathjs.evaluate`. Pick the simplest reliable option.
4. If both sides parse to numbers, return `correct: |a − b| ≤ max(tolerance, 1e-9)` (the `1e-9` floor protects against floating-point noise like `0.1 + 0.2 = 0.30000000000000004` even when the author wanted "exact"). `reason: "numeric"`.
5. If numeric parse fails on the student input, normalise (strip whitespace, collapse `\\` → `\`, lowercase, drop `\left`/`\right`) and string-compare against the correct answer and each `accepted_alternates` entry. Match → `reason: "alternate"`.
6. Otherwise `correct: false, reason: "none"`.

For `q_type === "Multiple choice"`, return the existing `String(selected) === String(question.correct)` result wrapped in the same shape (`reason: "mc"`).

**Write at least 30 unit tests** covering: integers, decimals, fractions, signed numbers (both Unicode and ASCII minus), `\frac{}{}`, scientific notation, tolerance boundary cases (just-inside vs just-outside), `0.1 + 0.2` style float noise, whitespace tolerance, `\cdot`/`\times`/`×`, `\pi` / `e` constants, `\sqrt{}`, smart-quote stripping, and a few alternate-string matches. Tests must be green before you touch any UI.

### 3. Student input component — `src/ui/MathAnswerInput.jsx` (new)
Wraps MathLive's `<math-field>` web component. Install `mathlive` via npm. Props: `value`, `onChange`, `placeholder`, `disabled`, `onSubmit` (called on Enter).

- Style to match the existing `rounded-2xl` + `border-slate-200` + `focus:ring-blue-500` vibe used elsewhere in the app.
- Enable MathLive's built-in virtual keyboard for touch devices.
- **Suppress the native mobile keyboard** so MathLive's virtual keyboard doesn't fight with iOS/Android's keyboard. Use `inputmode="none"` on the host element.
- Hide MathLive's default branding/menus.
- Render a small live KaTeX preview of the typed LaTeX below the input so students can sanity-check what they typed.
- Export the value as `latex-expanded`.

### 4. Wire short-answer into the student surfaces
For each of `StudentQuiz.jsx`, `FreePractice.jsx`, `ReviewMode.jsx`, `FlashcardMode.jsx`, `QuestionOfTheDay.jsx`, `ExamHall.jsx`:
- In the question-render code, branch on `q.q_type`:
  - `"Multiple choice"` → keep the existing options grid untouched.
  - `"Short answer"` → render `<MathAnswerInput>` + a Submit button.
- In the scoring code, replace any direct `String(selected) === String(q.correct)` with the shared `checkAnswer()`.
- In the insert into `student_results`, populate the new `student_answer` and `gen` columns (for **both** MC and short answer — fixing the existing gap is part of this work).
- In review modes (where they exist), show: the student's typed LaTeX (rendered via KaTeX), the correct answer (also via KaTeX), and which `reason` `checkAnswer` returned.
- **`FreePractice` reveal/hint flow:** if there's a "show me the answer" button, short-answer questions must render the correct answer via KaTeX (not highlight a correct option that doesn't exist).
- **Mixed-type exam papers** must work: a single paper assembled in `ExamHall` may mix MC and short-answer questions. Verify the question-dot strip, the "answered/unanswered" count, and the submit flow all handle both types.
- **Surgical edits only.** Don't restructure the visual hierarchy, header chrome, timer, or navigation. The screens should look identical for MC questions.

### 5. Tutor/admin builder — `QuestionEngine.jsx`
- The `qType` state and the `<select>` already exist. Add `"Short answer"` to the option list.
- When `qType === "Short answer"`:
  - Hide the **Distractor generation** panel on the Test tab.
  - Show a new panel with: a `tolerance` number input (default `0.01`) and an optional textarea for `accepted_alternates` (one per line, parsed to a string array on save).
- **Test & verify tab must include a live "try as a student" preview.** Currently this panel shows the correct answer + distractors after generation. For short-answer questions, add a working `<MathAnswerInput>` the tutor can type into, with the shared `checkAnswer()` running live so they can sanity-check that their tolerance and accepted-alternates actually behave correctly *before* saving. This is critical — without it, tutors are flying blind.
- **Question Bank list view:** when a tutor expands a question to peek at it, the renderer must handle short-answer questions (show the correct answer + tolerance + alternates, not a phantom distractor list).
- **Edit-after-attempts warning:** in the builder, if the question being edited has `> 0` past attempts (count from `student_results.question_id`), show a small inline notice: "This question has N past attempts. Editing tolerance or alternates won't re-grade historical results." Don't auto-regrade.
- Keep the existing template editor + toolbar exactly as is — the tutor still types raw LaTeX with the existing toolbar.
- Save the new fields (`answer_format`, `tolerance`, `accepted_alternates`) in `handleSaveToBank`, `handleBulkImport`, the CSV importer, and the AI generator's `addToQueue`.
- **CSV / JSON importer:** add optional `q_type`, `tolerance`, `accepted_alternates` columns/fields. Validate that short-answer rows don't have distractors and MC rows do — show a clear error per bad row, don't silently accept.

### 6. Tutor / parent / admin review surfaces
These currently show only aggregate metrics. With the new `student_answer` + `gen` columns they can finally show per-attempt detail — please wire this in:
- **`TutorStudentProfile.jsx`:** add a per-attempt detail view that, when a tutor clicks a result row, renders the question with that attempt's `gen`, shows what the student typed (KaTeX-rendered for short answer, the chosen option for MC), shows the correct answer side-by-side, and shows the `reason` from the original check.
- **`ParentDashboard.jsx`:** same per-attempt detail (read-only view for parents).
- **`AdminAnalytics.jsx`:** in the lowest-accuracy table, allow drilling into a question to see the *distribution of typed answers* for short-answer questions (so admins can spot when 40% of students typed `0.33` and decide to add it as an accepted alternate).

### 7. Gemini integration
- Pass `q_type` through to the `generate-questions` Supabase Edge Function in `runGenerate`. If that function isn't present in the repo, just update the client and call this out in your final summary so the user can update the function server-side.
- Update `genSystemPrompt` (the system prompt in `QuestionEngine.jsx`): when the requested type is "Short answer":
  - Gemini must NOT include `dists`.
  - MUST include `answer_format: "numeric"`.
  - MUST include a sensible `tolerance`.
  - MAY include `accepted_alternates`.
  - **MUST phrase the question so the expected answer is a unitless number.** E.g. "How many dollars does she earn?" → answer `5`, not `$5`. "What percentage is shaded?" → answer `25`, not `25%`. The question text itself names the units; the expected typed answer is the bare number. This avoids parser complexity around units/currency/% for v1.
  - Give a JSON example in the prompt in the same style as the existing one.
- Update the **Auto-Parameterizer** at the top of the builder (`handleAIGenerate`) to read the current `qType` and instruct Gemini accordingly.

## What NOT to do
- **No symbolic / algebraic equivalence.** Numeric tolerance + alternates fallback only.
- **Don't change the tutor/admin input UI.** They keep typing raw LaTeX in the existing textarea + toolbar.
- **Don't refactor existing MC code paths** beyond routing comparisons through `checkAnswer` and populating the two new `student_results` columns.
- **Don't auto-regrade historical attempts** when a tutor edits a question. Just warn.
- **Don't try to parse units, currency, or percentages in the equivalence checker.** Push that complexity into the Gemini prompt (questions must be phrased for unitless numeric answers).
- No TypeScript conversion, no ESLint config changes, no opportunistic cleanup.
- Don't touch the question bank UI, mastery, badges, or other unrelated code beyond what's listed above.
- Don't generate README/docs files unless asked.

## Before you start

Use the **AskUserQuestion** tool to confirm:
1. Default decimal tolerance (suggest `0.01`).
2. Whether students should be allowed to submit blank (counts wrong) or be blocked until they type something.
3. Whether MathLive's virtual keyboard is always-on, touch-only, or shown only on focus.

Then read these files end-to-end before writing any code (they're long — use `offset`/`limit` pagination):
- `src/QuestionEngine.jsx`
- `src/StudentQuiz.jsx`
- `src/FreePractice.jsx`
- `src/ReviewMode.jsx`
- `src/ExamHall.jsx`
- `src/TutorStudentProfile.jsx`
- `src/ParentDashboard.jsx`
- `src/AdminAnalytics.jsx`
- `src/supabaseClient.js`
- (skim) `src/FlashcardMode.jsx`, `src/QuestionOfTheDay.jsx`

Pay special attention to `evalFormula`, `normalizeFormula`, `prepareQuestions`, `TOOLBAR`, and the existing `student_results` insert in `StudentQuiz.jsx`'s `saveResults` — those are the patterns to mirror and the row shape to extend.

## Suggested implementation order
1. AskUserQuestion clarifications.
2. Read the listed files.
3. Write the migration SQL (both tables) and hand it to the user to run in Supabase.
4. Build + test `checkAnswer.js` (30+ unit tests including Unicode minus, float-noise, and unit-stripping cases). All green **before any UI work**.
5. Build `MathAnswerInput` and verify it renders + exposes LaTeX correctly + suppresses native keyboard, in a tiny standalone test page.
6. Wire into `StudentQuiz` first (simplest surface) including the new `student_answer` + `gen` columns on insert. End-to-end smoke test: create a short-answer question in the admin builder → student takes it → result records correctly with typed answer + gen captured.
7. Wire into the remaining student surfaces.
8. Update the admin builder UI: short-answer panel, live "try as student" preview on the Test tab, bank-view rendering, edit-after-attempts warning, CSV/JSON importer extensions.
9. Update the tutor/parent/admin review surfaces (`TutorStudentProfile`, `ParentDashboard`, `AdminAnalytics`) to surface the new per-attempt detail.
10. Update the Gemini system prompts (main generator + Auto-Parameterizer).
11. Final verification pass (below).

## Verification
- **Authoring:** create a short-answer question in the builder, use the live "try as student" panel to type `5`, confirm it grades correct against an expected answer of `5`. Type `5.001` with tolerance `0.01` — still correct. Type `5.02` — incorrect.
- **Float noise:** create a question whose `logic` evaluates to `0.1 + 0.2`. Student typing `0.3` must be marked correct even with tolerance `0`.
- **Alternates fallback:** create a question with answer `\frac{1}{2}`, alternates `["0.5", "1/2"]`. Student typing each is correct.
- **Unicode minus:** type a negative answer using MathLive's `-` key (which emits U+2212). Must be graded equivalent to ASCII `-` in the correct answer.
- **Tolerance `0.01`:** confirm `3.14` is accepted as $\pi$.
- **Regression:** an existing multiple-choice question still renders and scores correctly. Existing `student_results` rows still render in `TutorStudentProfile` even though they have null `student_answer` / `gen`.
- **Tutor review:** after a student attempts both MC and short-answer questions, open `TutorStudentProfile` and verify the per-attempt detail view shows the rolled `gen`, the typed/selected answer, and the correct answer for both.
- **Mixed-type paper:** assemble a paper in `ExamHall` mixing MC and short-answer questions. Take it as a student. Confirm the dot strip, "answered" count, navigation, submit, and review screen all work correctly.
- **Edit-after-attempts warning:** edit a question that has ≥1 past attempt. Confirm the warning appears. Confirm historical scores are NOT touched.
- **CSV importer:** import a CSV with a mix of MC and short-answer rows. Confirm validation rejects MC rows with no distractors and short-answer rows with distractors.
- **Build/lint:** `npm run lint` and `npm run build` both pass.
- **Gemini:** if `VITE_GEMINI_API_KEY` is set, generate one short-answer question. Confirm the response shape matches the new schema (no `dists`, has `answer_format`/`tolerance`, question phrased for unitless numeric answer).

Final summary should list: files changed, migration SQL to run, manual verification steps completed, anything that still needs server-side updates (the `generate-questions` Edge Function), and any known limitations.
