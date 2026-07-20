/*
# Server-backed soft delete for staff_applications

Problem: the management panel's "Delete" previously worked by scheduling a
real DELETE with a client-side setTimeout, giving the admin a few seconds
to click Undo before it fired. That grace period only exists in the
admin's browser — if the tab is closed or the connection drops within
that window, the scheduled delete never runs and nothing happens (safe,
but inconsistent: sometimes "Delete" doesn't actually delete until tried
again). There was also no way to recover an application once the timer
did fire.

This migration replaces that with a real soft-delete:

1. `staff_applications` gains `deleted_at` (nullable timestamptz). Setting
   it is a normal UPDATE — admins already have UPDATE rights via the
   existing `admin_update_applications` policy, so no new RLS policy is
   needed to soft-delete or restore a row. The row is persisted as
   deleted the instant the admin confirms, not after a timer — closing
   the tab immediately after has no effect on whether the delete "took".
2. `staff_applications` gains a `deleted_by_*` trail (`deleted_by_user_id`,
   `deleted_by_discord_id`, `deleted_by_discord_username`), stamped
   server-side by trigger — mirroring the existing `reviewed_by_*` trail
   from the previous migration, and for the same reason: the client can't
   be trusted to say who performed the action.
3. The existing hard-DELETE policy (`admin_delete_applications`) is left
   in place. It's now used for the explicit "Delete forever" action in
   the trash view, rather than for every delete.
4. IMPORTANT: the partial unique index that limits an applicant to one
   pending application at a time was written before soft-delete existed,
   so it did not account for `deleted_at`. Left as-is, soft-deleting a
   pending application would permanently block that Discord account from
   ever re-applying, since a soft-deleted row still counts as "pending"
   for the index's purposes. This migration replaces that index with one
   scoped to `deleted_at IS NULL`.
*/

ALTER TABLE staff_applications
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz,
  ADD COLUMN IF NOT EXISTS deleted_by_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS deleted_by_discord_id text,
  ADD COLUMN IF NOT EXISTS deleted_by_discord_username text;

-- Fix the pending-application-uniqueness index to ignore soft-deleted rows.
DROP INDEX IF EXISTS one_pending_application_per_discord_id;
CREATE UNIQUE INDEX IF NOT EXISTS one_pending_application_per_discord_id
  ON staff_applications (discord_id)
  WHERE status = 'pending' AND deleted_at IS NULL;

-- Supports both "main view" queries (deleted_at IS NULL, ordered by
-- created_at) and the trash view (deleted_at IS NOT NULL, ordered by
-- deleted_at) without a full table scan.
CREATE INDEX IF NOT EXISTS staff_applications_deleted_at_created_at_idx
  ON staff_applications (deleted_at, created_at DESC);

-- Stamps deleted_by_* when deleted_at goes from NULL -> a value (soft
-- delete), and clears it when deleted_at goes from a value -> NULL
-- (restore). Leaves deleted_by_* untouched on any other update (status
-- change, notes edit) so it can't be forged via an unrelated request.
CREATE OR REPLACE FUNCTION stamp_application_deleter()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.deleted_at IS NOT NULL AND OLD.deleted_at IS NULL THEN
    NEW.deleted_by_user_id := auth.uid();
    SELECT discord_id, discord_username
      INTO NEW.deleted_by_discord_id, NEW.deleted_by_discord_username
      FROM admins
      WHERE user_id = auth.uid();
  ELSIF NEW.deleted_at IS NULL AND OLD.deleted_at IS NOT NULL THEN
    NEW.deleted_by_user_id := NULL;
    NEW.deleted_by_discord_id := NULL;
    NEW.deleted_by_discord_username := NULL;
  ELSE
    NEW.deleted_by_user_id := OLD.deleted_by_user_id;
    NEW.deleted_by_discord_id := OLD.deleted_by_discord_id;
    NEW.deleted_by_discord_username := OLD.deleted_by_discord_username;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_stamp_application_deleter ON staff_applications;
CREATE TRIGGER trg_stamp_application_deleter
  BEFORE UPDATE ON staff_applications
  FOR EACH ROW
  EXECUTE FUNCTION stamp_application_deleter();

-- No RLS changes: admin_select/admin_update already cover deleted rows
-- (the trash view needs to see and restore them), and
-- admin_delete_applications already covers the "delete forever" hard
-- delete. Only the application code needs to start filtering
-- deleted_at IS NULL for the main views.
