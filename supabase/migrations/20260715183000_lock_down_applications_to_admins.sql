/*
# Lock down staff_applications to real admins

Previously, staff_applications had SELECT/UPDATE/DELETE policies open to
`anon, authenticated` with `USING (true)` — meaning anyone with the
project's public anon key (which is necessarily shipped in every client
bundle) could read every applicant's personal info, change any
application's status, or delete applications outright. The admin
"passcode" screen was a client-side-only check and did nothing to stop
this at the database level.

This migration:
1. Adds an `admins` table. Rows are written ONLY by the `verify-admin`
   Edge Function using the service role key (never exposed to the
   browser), after that function confirms — server-side, by calling
   Discord's API directly — that the user currently holds the admin role
   in our Discord server.
2. Replaces the public SELECT/UPDATE/DELETE policies on
   staff_applications with policies that require a matching row in
   `admins`.
3. Leaves the public INSERT policy untouched, since the application form
   is meant to be submittable by anyone.
*/

CREATE TABLE IF NOT EXISTS admins (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  discord_id text,
  granted_at timestamptz DEFAULT now()
);

ALTER TABLE admins ENABLE ROW LEVEL SECURITY;

-- Authenticated users may check their own admin status; nothing else is
-- exposed. Only the service role (used by the Edge Function) can write.
DROP POLICY IF EXISTS "self_select_admin_row" ON admins;
CREATE POLICY "self_select_admin_row" ON admins FOR SELECT
  TO authenticated USING (auth.uid() = user_id);

-- Replace the open SELECT policy with an admins-only one.
DROP POLICY IF EXISTS "anon_select_applications" ON staff_applications;
DROP POLICY IF EXISTS "admin_select_applications" ON staff_applications;
CREATE POLICY "admin_select_applications" ON staff_applications FOR SELECT
  TO authenticated
  USING (EXISTS (SELECT 1 FROM admins WHERE admins.user_id = auth.uid()));

-- Replace the open UPDATE policy with an admins-only one.
DROP POLICY IF EXISTS "anon_update_applications" ON staff_applications;
DROP POLICY IF EXISTS "admin_update_applications" ON staff_applications;
CREATE POLICY "admin_update_applications" ON staff_applications FOR UPDATE
  TO authenticated
  USING (EXISTS (SELECT 1 FROM admins WHERE admins.user_id = auth.uid()))
  WITH CHECK (EXISTS (SELECT 1 FROM admins WHERE admins.user_id = auth.uid()));

-- Replace the open DELETE policy with an admins-only one.
DROP POLICY IF EXISTS "anon_delete_applications" ON staff_applications;
DROP POLICY IF EXISTS "admin_delete_applications" ON staff_applications;
CREATE POLICY "admin_delete_applications" ON staff_applications FOR DELETE
  TO authenticated
  USING (EXISTS (SELECT 1 FROM admins WHERE admins.user_id = auth.uid()));

-- anon_insert_applications (public application submissions) is left as-is
-- from the original migration.
