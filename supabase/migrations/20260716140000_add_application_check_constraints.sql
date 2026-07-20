/*
# Add CHECK constraints to staff_applications

Problem: the 30/50-character minimums and the "must be a real option, not
arbitrary text" rules for gender/timezone/weekly_hours/status only exist
in the React form and (after the previous migration) in the
submit-application Edge Function. Nothing enforces them in the database
itself. That's fine as long as the Edge Function is the only thing that
can ever write to this table and never has a bug — but a database
constraint doesn't depend on that being true forever. It holds even if:
  - the Edge Function's validation has a bug or gets refactored wrong,
  - a future admin tool or migration script inserts/updates rows directly
    with the service role key (which bypasses RLS but NOT constraints),
  - someone finds another way to reach the table.

This migration adds that backstop directly on the table. It does not
change any application behavior — every row the current form/Edge
Function can legitimately produce already satisfies these constraints.

Note: existing rows are checked against the new constraints too (Postgres
validates CHECK constraints against current data by default), so this
will fail loudly if any row already in the table violates them, rather
than silently allowing bad data going forward. That's intentional here —
alert us to review by hand.
*/

ALTER TABLE staff_applications
  ADD CONSTRAINT discord_username_not_blank CHECK (length(trim(discord_username)) > 0),
  ADD CONSTRAINT discord_id_not_blank CHECK (length(trim(discord_id)) > 0),
  ADD CONSTRAINT roblox_username_not_blank CHECK (length(trim(roblox_username)) > 0),
  ADD CONSTRAINT roblox_id_not_blank CHECK (length(trim(roblox_id)) > 0),
  ADD CONSTRAINT age_confirmed_must_be_true CHECK (age_confirmed = true),
  ADD CONSTRAINT gender_valid_option CHECK (gender IN ('Male', 'Female', 'Prefer Not To Say')),
  ADD CONSTRAINT timezone_valid_option CHECK (timezone IN (
    'UTC-8 (PST)', 'UTC-7 (MST)', 'UTC-6 (CST)', 'UTC-5 (EST)', 'UTC-4 (AST)',
    'UTC+0 (GMT)', 'UTC+1 (CET)', 'UTC+2 (EET)', 'UTC+3 (MSK)', 'UTC+5:30 (IST)',
    'UTC+8 (CST China)', 'UTC+9 (JST)', 'UTC+10 (AEST)', 'UTC+12 (NZST)', 'Other'
  )),
  ADD CONSTRAINT weekly_hours_valid_option CHECK (weekly_hours IN (
    '1-3 hours', '4-6 hours', '7-10 hours', '11-15 hours', '15+ hours'
  )),
  ADD CONSTRAINT why_join_min_length CHECK (length(trim(why_join)) >= 30),
  ADD CONSTRAINT prior_experience_min_length CHECK (length(trim(prior_experience)) >= 30),
  ADD CONSTRAINT scenario_response_min_length CHECK (length(trim(scenario_response)) >= 50),
  ADD CONSTRAINT status_valid_option CHECK (status IN ('pending', 'approved', 'denied'));
