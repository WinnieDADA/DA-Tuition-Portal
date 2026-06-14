# DA Tuition Portal — Claude Context

Read this file at the start of every session before touching any code.

---

## Project Overview

Internal staff/student/parent portal for DA Tuition, a tutoring centre with 1500+ students and 50+ tutors across Maths, English, and Science (Years 7–12, NSW curriculum).

- **Repo:** `C:\Projects\web\da-tuition-portal`
- **Stack:** Vite + React + Tailwind CSS (npm — not CDN)
- **Auth:** Supabase (decided and implemented — do not re-raise this as a question)
- **Colour scheme:** Pastel — intentional, do not change any colour values

---

## Roles

| Role | Access |
|------|--------|
| `admin` | Full access — all tutors, all students, pay records, analytics, settings |
| `teacher` | Own students and sessions only; can request cover |
| `student` | Own dashboard — practice, progress, achievements |
| `parent` | Read-only view of their child's progress |

Admin can impersonate tutors and students for support purposes.

---

## Key Rules

- **Do not change colour values.** Pastel scheme is a design decision.
- **Do not re-suggest Supabase vs Firebase.** Supabase is implemented.
- **Do not change tutor/student role separation logic** without explicit instruction.
- **Pastel themes are per-user and stored in Supabase** — don't touch `ThemeContext` or `pastelTheme.js` without being asked.
- Skills installed at `C:\Projects\.claude\skills` — check there before building custom utilities.

---

## Architecture Decisions

- Single Vite + React SPA — roles are resolved at runtime, not separate apps
- `App.jsx` handles all role routing — student, parent, teacher, admin each render different root components
- Session timeout is 10 hours via `sessionStorage` (intentional — closing tab forces re-login)
- `pay_status` is currently stored per `class_records` row but treated as session-level — known architectural mismatch, do not normalise without explicit instruction

---

## Centre Context

- 1500+ students, 50+ tutors
- Subjects: Maths, English, Science (some tutors teach multiple subjects)
- Sessions are 2-hour blocks
- Pay period is fortnightly
- Tutors are casual workers

---

## Pay Records — Business Logic

This is the most complex part of the admin dashboard. Read carefully before touching `PayRecordsView.jsx`.

### How pay is calculated

Pay is based on **attending students only** — absent students are not paid for. Pay scales in **brackets** (not linearly):

- e.g. 2–3 students = $X/hr, 4–5 students = $Y/hr (exact values are admin-configurable)
- Sessions are 2 hours, so multiply the hourly bracket rate by 2
- Bracket rates are stored in `tuition_rates` and must be configurable from the admin Pay tab

### Payslip simplification

For payslip output, back-calculate to a **flat $40/hr equivalent**:
1. Calculate true total from brackets
2. Divide by $40 to get "adjusted hours"
3. Export as: `[adjusted hours] hours @ $40/hr = $[total]`

This is for payslip readability only — internal calculations still use brackets.

### Cover sessions

When a tutor does cover: **cover tutor gets paid, absent tutor gets $0**. The cover session must be linked to the cover tutor's pay, not the original tutor's.

### Rate configuration

- Rates currently stored in `tuition_rates` by `year_group` only
- Subject-specific rates are a future requirement — design with this in mind
- Admin must be able to edit brackets from within the Pay tab UI (not hardcoded, not via DB editor)

### Migration / existing data

- System may have pre-existing records calculated under the old linear model
- Approved/paid records must **never be retroactively recalculated** when the rate model changes
- Pay runs must be lockable after payment to prevent alteration

---

## Known Issues (Pay Records) — Priority Order

1. No per-tutor pay summary — admin can't process fortnightly payroll without one
2. Silent $0 for students with missing `year_group` — no warning, just wrong numbers
3. No bulk approve/mark-paid — admin clicks every session individually
4. `pay_status` stored per student row but used as session-level concept — architectural mismatch
5. CSV exports stale columns: `Hours` and `Band Rate ($/hr)` no longer match the UI
6. No pagination — loads all records on every render, will degrade at 1500+ students
7. No audit trail — no record of who approved/paid or when
8. Bracket pay model not yet implemented — currently uses linear `hours × rate`
9. No rate configuration UI — brackets are not editable by admin
10. Cover sessions not factored into pay calculations

---

## Open Questions

- [ ] Should rates vary by subject as well as year group?
- [ ] Should tutor and student views be separate routes or stay as runtime role-switching?
- [ ] Mobile responsive priority level?
- [ ] Parent dashboard: multi-child support needed (current schema is 1 parent → 1 student)

---

## Obsidian Vault

Second brain at `C:\Users\phill\Documents\Obsidian Vault`

Key notes:
- `INDEX.md` — master entry point
- `Projects/DA Dashboard/DA Dashboard.md` — dashboard status and components
- `Projects/DA Dashboard/Pay Records.md` — pay system detail
- `Resources/Prompts.md` — reusable Claude Code prompts
- `Architecture/Tech Stack.md` — tools and frameworks
