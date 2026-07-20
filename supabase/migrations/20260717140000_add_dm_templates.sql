/*
# Per-form Discord DM templates

Problem: `notify-applicant` builds its accept/reject DM from one
hardcoded pair of message strings (`buildDecisionMessage`), baked into
the Edge Function's source. That was fine when there was only ever one
application, but once admins can create additional application types
(see application_forms), a "Builder Application" and a "Staff
Application" have no way to say anything different to their applicants —
every DM would read like a staff application decision no matter which
form it actually was.

This migration adds one row of message templates per form, editable
later from the admin panel, and rewires `notify-applicant` to read from
it instead of its hardcoded strings.

1. New Table: `application_dm_templates`
  - `id` (uuid, primary key)
  - `form_id` (uuid, references `application_forms`, UNIQUE — exactly one
    template row per form, cascade delete with the form)
  - `accept_title` / `accept_message` (text, not null) — shown when an
    application is approved
  - `reject_title` / `reject_message` (text, not null) — shown when an
    application is denied
  - `created_at` / `updated_at` (timestamptz)

  Message text supports simple `{{discord_username}}` / `{{form_name}}`
  placeholders, substituted by `notify-applicant` at send time — the
  same variable-substitution approach used by every mail-merge-style
  templating system, kept intentionally simple (plain string replace,
  no expression language) since this only ever needs to fill in a
  couple of known values.

2. Security
  Same trusted-admin pattern as `application_forms`/`application_questions`:
  only rows in `admins` (written solely by the `verify-admin` Edge
  Function with the service role key) can INSERT/UPDATE/DELETE templates.
  SELECT is admin-only too — unlike forms/questions, template wording has
  no reason to be readable by an anonymous applicant before they've even
  submitted anything, so there's no public SELECT policy here.
  `notify-applicant` itself uses the service role key and so is
  unaffected by RLS either way.

3. Seed data
  A template row for the existing 'staff' form, with `accept_message`/
  `reject_message` set to exactly the wording `notify-applicant`
  currently hardcodes (including the HRRP emoji and training-channel
  mention) — so cutting the function over to read from this table
  changes nothing about what applicants actually receive until an admin
  edits it.

4. Fallback behavior note
  Applications submitted through the current (not-yet-dynamic) apply
  form have `form_id IS NULL` — they aren't tied to a form row at all
  yet. `notify-applicant` is updated to treat those as belonging to the
  'staff' form for template-lookup purposes, so the one live application
  keeps working exactly as before. Once the apply form and
  submit-application function are migrated to always set `form_id` (a
  later step), this fallback simply stops being exercised.
*/

CREATE TABLE IF NOT EXISTS application_dm_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  form_id uuid NOT NULL UNIQUE REFERENCES application_forms(id) ON DELETE CASCADE,
  accept_title text NOT NULL DEFAULT 'Application Approved',
  accept_message text NOT NULL DEFAULT 'Congratulations — your application has been approved!',
  reject_title text NOT NULL DEFAULT 'Application Update',
  reject_message text NOT NULL DEFAULT 'Thanks for applying. After review, we''ve decided not to move forward at this time.',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT application_dm_templates_accept_message_not_blank CHECK (length(trim(accept_message)) > 0),
  CONSTRAINT application_dm_templates_reject_message_not_blank CHECK (length(trim(reject_message)) > 0)
);

ALTER TABLE application_dm_templates ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "admin_select_dm_templates" ON application_dm_templates;
CREATE POLICY "admin_select_dm_templates" ON application_dm_templates FOR SELECT
  TO authenticated
  USING (EXISTS (SELECT 1 FROM admins WHERE admins.user_id = auth.uid()));

DROP POLICY IF EXISTS "admin_insert_dm_templates" ON application_dm_templates;
CREATE POLICY "admin_insert_dm_templates" ON application_dm_templates FOR INSERT
  TO authenticated
  WITH CHECK (EXISTS (SELECT 1 FROM admins WHERE admins.user_id = auth.uid()));

DROP POLICY IF EXISTS "admin_update_dm_templates" ON application_dm_templates;
CREATE POLICY "admin_update_dm_templates" ON application_dm_templates FOR UPDATE
  TO authenticated
  USING (EXISTS (SELECT 1 FROM admins WHERE admins.user_id = auth.uid()))
  WITH CHECK (EXISTS (SELECT 1 FROM admins WHERE admins.user_id = auth.uid()));

DROP POLICY IF EXISTS "admin_delete_dm_templates" ON application_dm_templates;
CREATE POLICY "admin_delete_dm_templates" ON application_dm_templates FOR DELETE
  TO authenticated
  USING (EXISTS (SELECT 1 FROM admins WHERE admins.user_id = auth.uid()));

-- Seed: templates for the existing 'staff' form, worded identically to
-- what notify-applicant currently hardcodes, so nothing changes for
-- applicants until an admin edits these.
INSERT INTO application_dm_templates (form_id, accept_title, accept_message, reject_title, reject_message)
SELECT
  f.id,
  '<:HRRP:1525586007087386816> High Rock Staff Application',
  'Hey **{{discord_username}}** — Great news! Your **<:HRRP:1525586007087386816> High Rock Roleplay** Staff Application has been **APPROVED**. Welcome to the staff team — request a training at <#1512659645661974550>.',
  'Application Update',
  'Hey **{{discord_username}}** — Thanks for applying to the **<:HRRP:1525586007087386816> High Rock Roleplay** staff team. After review, we''ve decided not to move forward with your application at this time. You''re welcome to apply again in the future.'
FROM application_forms f
WHERE f.slug = 'staff'
ON CONFLICT (form_id) DO NOTHING;
