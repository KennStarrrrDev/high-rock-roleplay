/*
# Feature flags

Problem: there's currently no way to flip a feature on/off for the site
without a code change and redeploy — e.g. temporarily closing
applications site-wide during a break, or hiding the admin-login link on
the homepage footer while staff onboarding is being redone. Every such
toggle up to now has been a hardcoded `true`/`false` (or just always-on)
in the component itself.

This adds one small, generic table rather than a bespoke settings column
per feature, so a new toggle never needs its own migration — just a new
row.

1. New Table: `feature_flags`
  - `key` (text, primary key) — a stable slug like `applications_open` or
    `show_admin_link_on_homepage`. This IS the identifier; there's no
    separate uuid, since flags are looked up by name, never by relation.
  - `enabled` (boolean, not null, default true)
  - `label` (text, not null) — short human-readable name for the admin
    panel (e.g. "Applications Open")
  - `description` (text) — optional longer explanation of what the flag
    does, shown in the admin panel
  - `created_at` / `updated_at` (timestamptz)

2. Security
  - SELECT is public (anon + authenticated) — the frontend needs to read
    flags (e.g. "are applications open") before an applicant has signed
    in or been confirmed as anything, so this can't be admin-gated the
    way forms/questions/templates are.
  - INSERT/UPDATE/DELETE remain admin-only, same trusted-admin pattern
    used everywhere else in this project (checked against the `admins`
    table, which only `verify-admin` can write).

3. Seed data
  Two flags matching real, existing toggle points in the current app,
  so this ships already wired up instead of sitting unused:
  - `applications_open` (default true) — a site-wide master switch,
    separate from any individual form's own `is_open` column. A form
    can be open while this is off (e.g. announced maintenance) without
    having to flip every form back on afterward.
  - `show_admin_link_on_homepage` (default true) — controls the small
    "Staff Login" link in the homepage footer, on top of (not instead
    of) the existing admin-role check — turning this off hides the
    entry point from the page without changing who's actually allowed
    to use it.
*/

CREATE TABLE IF NOT EXISTS feature_flags (
  key text PRIMARY KEY,
  enabled boolean NOT NULL DEFAULT true,
  label text NOT NULL,
  description text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT feature_flags_key_not_blank CHECK (length(trim(key)) > 0),
  CONSTRAINT feature_flags_label_not_blank CHECK (length(trim(label)) > 0)
);

ALTER TABLE feature_flags ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "public_select_feature_flags" ON feature_flags;
CREATE POLICY "public_select_feature_flags" ON feature_flags FOR SELECT
  TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS "admin_insert_feature_flags" ON feature_flags;
CREATE POLICY "admin_insert_feature_flags" ON feature_flags FOR INSERT
  TO authenticated
  WITH CHECK (EXISTS (SELECT 1 FROM admins WHERE admins.user_id = auth.uid()));

DROP POLICY IF EXISTS "admin_update_feature_flags" ON feature_flags;
CREATE POLICY "admin_update_feature_flags" ON feature_flags FOR UPDATE
  TO authenticated
  USING (EXISTS (SELECT 1 FROM admins WHERE admins.user_id = auth.uid()))
  WITH CHECK (EXISTS (SELECT 1 FROM admins WHERE admins.user_id = auth.uid()));

DROP POLICY IF EXISTS "admin_delete_feature_flags" ON feature_flags;
CREATE POLICY "admin_delete_feature_flags" ON feature_flags FOR DELETE
  TO authenticated
  USING (EXISTS (SELECT 1 FROM admins WHERE admins.user_id = auth.uid()));

INSERT INTO feature_flags (key, enabled, label, description) VALUES
  ('applications_open', true, 'Applications Open',
    'Site-wide switch for accepting new applications. Turning this off closes applying entirely, regardless of any individual form''s own open/closed setting.'),
  ('show_admin_link_on_homepage', true, 'Show Staff Login Link',
    'Shows the "Staff Login" link in the homepage footer. Turning this off just hides the entry point — it does not change who is allowed to use it.')
ON CONFLICT (key) DO NOTHING;
