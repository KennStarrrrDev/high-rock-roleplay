/*
# Dynamic application forms + questions

Problem: `staff_applications` has one hardcoded shape — a fixed set of
columns (gender, timezone, why_join, ...) matching exactly one
application, defined once in the original migration. There is no way to
have a second application type, add a question, or change a question's
type without a new migration and matching code changes every time.

This migration lays the schema for a builder-driven system instead:
admins will (in a later step) be able to create any number of
application types, each with its own freely-editable list of questions,
through the admin panel rather than through SQL.

1. New Tables

  - `application_forms` — one row per application type ("Staff
    Application", "Builder Application", etc).
    - `id` (uuid, primary key)
    - `name` (text, not null) — display name shown to applicants/admins
    - `slug` (text, unique, not null) — stable identifier for URLs/links,
      independent of `name` so renaming a form doesn't break links to it
    - `description` (text) — shown to applicants before they start
    - `is_open` (boolean, default true) — the open/closed toggle;
      applicants can only submit to a form where this is true
    - `sort_order` (integer, default 0) — controls display order when
      more than one form exists
    - `created_at` / `updated_at` (timestamptz)

  - `application_questions` — one row per question, belonging to exactly
    one form.
    - `id` (uuid, primary key)
    - `form_id` (uuid, references `application_forms`, cascade delete —
      deleting a form deletes its questions with it)
    - `type` (text, not null) — one of: `short_text`, `paragraph`,
      `multiple_choice`, `checkboxes`, `dropdown`, `scale`
    - `label` (text, not null) — the question text
    - `help_text` (text) — optional sub-text shown under the label
    - `required` (boolean, default true)
    - `sort_order` (integer, default 0) — question order within the form
    - `config` (jsonb, default `{}`) — type-specific settings in one
      flexible column rather than a growing set of nullable columns per
      type, e.g.:
        - short_text / paragraph: `{"min_length": 30, "max_length": 2000}`
        - multiple_choice / dropdown: `{"options": ["A", "B", "C"]}`
        - checkboxes: `{"options": [...], "min_select": 1, "max_select": null}`
        - scale: `{"min": 1, "max": 5, "min_label": "...", "max_label": "..."}`
    - `created_at` / `updated_at` (timestamptz)

  `staff_applications` gains two new nullable columns so existing rows
  and the current fixed-column form keep working untouched:
    - `form_id` (uuid, references `application_forms`) — which form this
      submission was made against
    - `answers` (jsonb) — for future dynamic submissions, question id ->
      answer value. The existing fixed columns (why_join, gender, etc.)
      are NOT removed or touched by this migration — the apply form,
      submit-application function, and admin review view all still read
      and write them exactly as before. Migrating those over to
      `form_id`/`answers` is a separate, later step so nothing breaks in
      between.

2. Security

  - Both new tables follow the same trusted-admin pattern already used
    for `staff_applications`: rows in `admins` are only ever written by
    the `verify-admin` Edge Function (service role key, never exposed to
    the browser) after it confirms Discord role membership server-side.
  - Only admins can INSERT/UPDATE/DELETE forms or questions.
  - Anyone (anon + authenticated) can SELECT a form/its questions ONLY
    while `is_open = true`, so the public apply flow can list and render
    open applications without exposing closed/draft ones being built.
    Admins can SELECT everything regardless of `is_open`, since the
    builder needs to see and edit draft/closed forms too.

3. Seed data

  A single `application_forms` row ("Staff Application", slug `staff`)
  plus `application_questions` rows mirroring the questions the current
  hardcoded form already asks (excluding Discord identity, which is
  pulled from the applicant's authenticated session, not asked as a
  question). This doesn't change any current behavior — nothing reads
  from these new tables yet — it just means the builder UI (when built)
  opens onto a form that already matches what's live today, instead of
  an empty slate.
*/

CREATE TABLE IF NOT EXISTS application_forms (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  slug text NOT NULL UNIQUE,
  description text,
  is_open boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT application_forms_name_not_blank CHECK (length(trim(name)) > 0),
  CONSTRAINT application_forms_slug_not_blank CHECK (length(trim(slug)) > 0)
);

CREATE TABLE IF NOT EXISTS application_questions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  form_id uuid NOT NULL REFERENCES application_forms(id) ON DELETE CASCADE,
  type text NOT NULL,
  label text NOT NULL,
  help_text text,
  required boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  config jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT application_questions_label_not_blank CHECK (length(trim(label)) > 0),
  CONSTRAINT application_questions_type_valid CHECK (
    type IN ('short_text', 'paragraph', 'multiple_choice', 'checkboxes', 'dropdown', 'scale')
  )
);

CREATE INDEX IF NOT EXISTS application_questions_form_id_sort_order_idx
  ON application_questions (form_id, sort_order);

CREATE INDEX IF NOT EXISTS application_forms_sort_order_idx
  ON application_forms (sort_order);

ALTER TABLE application_forms ENABLE ROW LEVEL SECURITY;
ALTER TABLE application_questions ENABLE ROW LEVEL SECURITY;

-- application_forms policies

DROP POLICY IF EXISTS "public_select_open_forms" ON application_forms;
CREATE POLICY "public_select_open_forms" ON application_forms FOR SELECT
  TO anon, authenticated
  USING (is_open = true);

DROP POLICY IF EXISTS "admin_select_all_forms" ON application_forms;
CREATE POLICY "admin_select_all_forms" ON application_forms FOR SELECT
  TO authenticated
  USING (EXISTS (SELECT 1 FROM admins WHERE admins.user_id = auth.uid()));

DROP POLICY IF EXISTS "admin_insert_forms" ON application_forms;
CREATE POLICY "admin_insert_forms" ON application_forms FOR INSERT
  TO authenticated
  WITH CHECK (EXISTS (SELECT 1 FROM admins WHERE admins.user_id = auth.uid()));

DROP POLICY IF EXISTS "admin_update_forms" ON application_forms;
CREATE POLICY "admin_update_forms" ON application_forms FOR UPDATE
  TO authenticated
  USING (EXISTS (SELECT 1 FROM admins WHERE admins.user_id = auth.uid()))
  WITH CHECK (EXISTS (SELECT 1 FROM admins WHERE admins.user_id = auth.uid()));

DROP POLICY IF EXISTS "admin_delete_forms" ON application_forms;
CREATE POLICY "admin_delete_forms" ON application_forms FOR DELETE
  TO authenticated
  USING (EXISTS (SELECT 1 FROM admins WHERE admins.user_id = auth.uid()));

-- application_questions policies (visibility follows the parent form)

DROP POLICY IF EXISTS "public_select_open_form_questions" ON application_questions;
CREATE POLICY "public_select_open_form_questions" ON application_questions FOR SELECT
  TO anon, authenticated
  USING (
    EXISTS (
      SELECT 1 FROM application_forms f
      WHERE f.id = application_questions.form_id AND f.is_open = true
    )
  );

DROP POLICY IF EXISTS "admin_select_all_questions" ON application_questions;
CREATE POLICY "admin_select_all_questions" ON application_questions FOR SELECT
  TO authenticated
  USING (EXISTS (SELECT 1 FROM admins WHERE admins.user_id = auth.uid()));

DROP POLICY IF EXISTS "admin_insert_questions" ON application_questions;
CREATE POLICY "admin_insert_questions" ON application_questions FOR INSERT
  TO authenticated
  WITH CHECK (EXISTS (SELECT 1 FROM admins WHERE admins.user_id = auth.uid()));

DROP POLICY IF EXISTS "admin_update_questions" ON application_questions;
CREATE POLICY "admin_update_questions" ON application_questions FOR UPDATE
  TO authenticated
  USING (EXISTS (SELECT 1 FROM admins WHERE admins.user_id = auth.uid()))
  WITH CHECK (EXISTS (SELECT 1 FROM admins WHERE admins.user_id = auth.uid()));

DROP POLICY IF EXISTS "admin_delete_questions" ON application_questions;
CREATE POLICY "admin_delete_questions" ON application_questions FOR DELETE
  TO authenticated
  USING (EXISTS (SELECT 1 FROM admins WHERE admins.user_id = auth.uid()));

-- Link staff_applications to the new schema without touching any
-- existing column, so nothing currently live is affected.

ALTER TABLE staff_applications
  ADD COLUMN IF NOT EXISTS form_id uuid REFERENCES application_forms(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS answers jsonb;

-- Seed: the current hardcoded form, represented in the new schema so
-- the (future) builder UI has a real starting point instead of nothing.
-- This has no effect on any running code yet.

INSERT INTO application_forms (name, slug, description, is_open, sort_order)
VALUES (
  'Staff Application',
  'staff',
  'Apply to join the High Rock Roleplay staff team.',
  true,
  0
)
ON CONFLICT (slug) DO NOTHING;

INSERT INTO application_questions (form_id, type, label, help_text, required, sort_order, config)
SELECT f.id, q.type, q.label, q.help_text, q.required, q.sort_order, q.config::jsonb
FROM application_forms f
CROSS JOIN (
  VALUES
    ('short_text', 'Roblox Username', NULL, true, 0, '{}'),
    ('short_text', 'Roblox User ID', NULL, true, 1, '{}'),
    ('multiple_choice', 'Gender', NULL, true, 2,
      '{"options": ["Male", "Female", "Prefer Not To Say"]}'),
    ('dropdown', 'Timezone', NULL, true, 3,
      '{"options": ["UTC-8 (PST)", "UTC-7 (MST)", "UTC-6 (CST)", "UTC-5 (EST)", "UTC-4 (AST)", "UTC+0 (GMT)", "UTC+1 (CET)", "UTC+2 (EET)", "UTC+3 (MSK)", "UTC+5:30 (IST)", "UTC+8 (CST China)", "UTC+9 (JST)", "UTC+10 (AEST)", "UTC+12 (NZST)", "Other"]}'),
    ('paragraph', 'Why do you want to join the staff team?', NULL, true, 4,
      '{"min_length": 30}'),
    ('paragraph', 'Do you have any prior moderation/staff experience?', NULL, true, 5,
      '{"min_length": 30}'),
    ('paragraph', 'Moderation scenario response', 'Describe how you would handle the scenario given during the application.', true, 6,
      '{"min_length": 50}'),
    ('dropdown', 'Weekly Hours', 'How many hours per week can you commit?', true, 7,
      '{"options": ["1-3 hours", "4-6 hours", "7-10 hours", "11-15 hours", "15+ hours"]}'),
    ('paragraph', 'Additional Information', NULL, false, 8, '{}')
) AS q(type, label, help_text, required, sort_order, config)
WHERE f.slug = 'staff'
ON CONFLICT DO NOTHING;
