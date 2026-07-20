/*
# Add staff notes column + delete policy for management panel

1. Changes
  - `staff_applications`
    - Add `notes` (text, nullable) - internal staff notes on an applicant,
      not visible to the applicant, editable from the management panel

2. Security
  - Add DELETE policy so the management panel can remove applications
    (mirrors the existing anon/authenticated access model used by this
    project, which has no separate auth system)
*/

ALTER TABLE staff_applications ADD COLUMN IF NOT EXISTS notes text;

DROP POLICY IF EXISTS "anon_delete_applications" ON staff_applications;
CREATE POLICY "anon_delete_applications" ON staff_applications FOR DELETE
  TO anon, authenticated USING (true);
