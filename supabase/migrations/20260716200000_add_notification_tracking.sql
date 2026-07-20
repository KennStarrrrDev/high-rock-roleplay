/*
# Track whether an applicant was DMed their decision on Discord

Problem: applicants currently have no way to know their application was
reviewed short of an admin manually messaging them. This adds a place to
record that a decision DM was actually sent, so the admin panel can show
whether an applicant still needs a manual follow-up (e.g. their DMs were
closed and the automated notification failed).

`notified_at` is set by the new `notify-applicant` Edge Function (using
the service role key) after it successfully sends a Discord DM — never by
the client directly. It intentionally doesn't go through the existing
reviewed_by_* trigger machinery: it's not part of "who made the review
decision", it's "did the applicant find out about it".
*/

ALTER TABLE staff_applications
  ADD COLUMN IF NOT EXISTS notified_at timestamptz;
