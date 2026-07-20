/*
# Prevent staff_applications spam

Problem: `staff_applications` has an INSERT policy of
`TO anon, authenticated WITH CHECK (true)`. Because the Supabase anon key
is public (shipped in every client bundle), anyone can POST directly to
the PostgREST `/staff_applications` endpoint and insert rows — completely
bypassing the React app, the Discord OAuth gate, and any client-side
validation. There is also no limit on how many applications the same
person can have pending at once.

This migration:

1. Adds a partial unique index so a given `discord_id` can only have ONE
   application with status = 'pending' at a time. This is enforced by
   Postgres itself, so it holds even against concurrent/racing inserts —
   an app-level "check then insert" can't guarantee that, but a unique
   index can.
2. Drops the public `anon_insert_applications` policy. Submissions must
   now go through the `submit-application` Edge Function, which verifies
   a Cloudflare Turnstile token server-side before writing with the
   service role key (which bypasses RLS entirely, same trusted-server
   pattern as the existing `verify-admin` function). This closes the
   direct-REST-API bypass while still letting anyone apply through the
   real form.
*/

-- One pending application per Discord account at a time.
CREATE UNIQUE INDEX IF NOT EXISTS one_pending_application_per_discord_id
  ON staff_applications (discord_id)
  WHERE status = 'pending';

-- Remove the open insert policy — inserts now only happen via the
-- submit-application Edge Function's service role client, which is not
-- subject to RLS.
DROP POLICY IF EXISTS "anon_insert_applications" ON staff_applications;
