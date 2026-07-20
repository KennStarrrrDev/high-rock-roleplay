/*
# Add a reviewed-by / reviewed-at accountability trail

Problem: when an admin approves or denies an application, nothing records
who did it or when — just the resulting status. Now that admin identity
is tied to real, verified Discord accounts (via the `admins` table synced
by verify-admin), it's cheap to record that on every status change.

Important: this must NOT be a value the client just sends up with the
UPDATE request — an admin's browser is not a trusted source for "who
performed this review", since any authenticated admin could set that
field to someone else's name in the request body. Instead, a trigger
stamps it server-side from the authenticated session (`auth.uid()`),
which cannot be spoofed by the client, and overwrites/ignores whatever
the client attempts to send for these columns.

1. `staff_applications` gains:
   - `reviewed_by_user_id` (uuid, references auth.users) — the Supabase
     user id of whoever last changed the status.
   - `reviewed_by_discord_id` / `reviewed_by_discord_username` — denormalized
     from `admins` at the time of review, purely for display (so the
     history reads correctly even if that admin later loses the role).
   - `reviewed_at` (timestamptz) — when the status was last changed.
2. `admins` gains `discord_username`, populated by verify-admin, so we
   have a human-readable name to show instead of a raw Discord ID.
3. A BEFORE UPDATE trigger on `staff_applications` sets all four
   reviewed_* columns from `auth.uid()` + the admin's own `admins` row
   whenever `status` actually changes, and otherwise carries the existing
   values forward untouched — so a client can't forge a review record
   via an unrelated update (e.g. editing notes) either.
*/

ALTER TABLE admins ADD COLUMN IF NOT EXISTS discord_username text;

ALTER TABLE staff_applications
  ADD COLUMN IF NOT EXISTS reviewed_by_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS reviewed_by_discord_id text,
  ADD COLUMN IF NOT EXISTS reviewed_by_discord_username text,
  ADD COLUMN IF NOT EXISTS reviewed_at timestamptz;

CREATE OR REPLACE FUNCTION stamp_application_reviewer()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    NEW.reviewed_by_user_id := auth.uid();
    NEW.reviewed_at := now();
    SELECT discord_id, discord_username
      INTO NEW.reviewed_by_discord_id, NEW.reviewed_by_discord_username
      FROM admins
      WHERE user_id = auth.uid();
  ELSE
    -- Not a status change (e.g. a notes-only edit) — ignore whatever the
    -- client sent for these columns and keep the existing review record
    -- exactly as it was.
    NEW.reviewed_by_user_id := OLD.reviewed_by_user_id;
    NEW.reviewed_by_discord_id := OLD.reviewed_by_discord_id;
    NEW.reviewed_by_discord_username := OLD.reviewed_by_discord_username;
    NEW.reviewed_at := OLD.reviewed_at;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_stamp_application_reviewer ON staff_applications;
CREATE TRIGGER trg_stamp_application_reviewer
  BEFORE UPDATE ON staff_applications
  FOR EACH ROW
  EXECUTE FUNCTION stamp_application_reviewer();
