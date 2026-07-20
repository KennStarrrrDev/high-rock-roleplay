/*
# Backfill existing staff_applications into the dynamic schema

Problem: every earlier migration in this series added the new
form_id/answers columns and the validation that goes with them, but
never touched a single existing row — `staff_applications` created
before today all still have `form_id IS NULL` and rely purely on the
original fixed columns. That's fine as long as nothing ever reads
`answers`, but it means today's real, currently-pending/reviewed
applications aren't actually represented in the new schema at all.

This migration copies each existing row's fixed-column values into
`answers`, keyed by the matching `application_questions.id` for the
seeded 'staff' form, and sets `form_id` to that form. It does NOT touch
or clear the original fixed columns (`roblox_username`, `gender`,
`why_join`, ...) — this is an additive backfill, not a cutover. Nothing
that reads those columns today (the admin review view, notify-applicant's
fallback path, etc.) is affected; this just makes the same data ALSO
available under the new shape, so a future step that renders/queries
applications generically via `answers` doesn't have a gap where today's
real submissions are concerned.

Because the `validate_application_answers` trigger (added earlier) fires
on every UPDATE once `form_id` is set, this backfill only proceeds if
every question it expects to find (by label, matching the seed
migration exactly) actually exists for the 'staff' form — if the schema
has drifted from what this migration assumes (e.g. someone already
renamed/deleted a seeded question by hand), it logs a notice and skips
the backfill entirely rather than writing partial or invalid data.
`age_confirmed` and the Discord identity fields have no dynamic-question
equivalent (same as the seed migration's own note) and are intentionally
left out of `answers` — they stay exactly where they already are.

This is safe to run more than once: it only touches rows where
`form_id IS NULL`, so already-backfilled rows are left alone.
*/

DO $$
DECLARE
  v_form_id uuid;
  q_roblox_username uuid;
  q_roblox_id uuid;
  q_gender uuid;
  q_timezone uuid;
  q_why_join uuid;
  q_prior_experience uuid;
  q_scenario_response uuid;
  q_weekly_hours uuid;
  q_additional_info uuid;
  v_updated integer;
BEGIN
  SELECT id INTO v_form_id FROM application_forms WHERE slug = 'staff';
  IF v_form_id IS NULL THEN
    RAISE NOTICE 'Skipping staff_applications backfill: no form with slug ''staff'' found';
    RETURN;
  END IF;

  SELECT id INTO q_roblox_username FROM application_questions WHERE form_id = v_form_id AND label = 'Roblox Username';
  SELECT id INTO q_roblox_id FROM application_questions WHERE form_id = v_form_id AND label = 'Roblox User ID';
  SELECT id INTO q_gender FROM application_questions WHERE form_id = v_form_id AND label = 'Gender';
  SELECT id INTO q_timezone FROM application_questions WHERE form_id = v_form_id AND label = 'Timezone';
  SELECT id INTO q_why_join FROM application_questions WHERE form_id = v_form_id AND label = 'Why do you want to join the staff team?';
  SELECT id INTO q_prior_experience FROM application_questions WHERE form_id = v_form_id AND label = 'Do you have any prior moderation/staff experience?';
  SELECT id INTO q_scenario_response FROM application_questions WHERE form_id = v_form_id AND label = 'Moderation scenario response';
  SELECT id INTO q_weekly_hours FROM application_questions WHERE form_id = v_form_id AND label = 'Weekly Hours';
  SELECT id INTO q_additional_info FROM application_questions WHERE form_id = v_form_id AND label = 'Additional Information';

  IF q_roblox_username IS NULL OR q_roblox_id IS NULL OR q_gender IS NULL OR q_timezone IS NULL
     OR q_why_join IS NULL OR q_prior_experience IS NULL OR q_scenario_response IS NULL
     OR q_weekly_hours IS NULL OR q_additional_info IS NULL THEN
    RAISE NOTICE 'Skipping staff_applications backfill: one or more expected seeded questions on the ''staff'' form were not found';
    RETURN;
  END IF;

  UPDATE staff_applications
  SET
    form_id = v_form_id,
    answers = jsonb_strip_nulls(jsonb_build_object(
      q_roblox_username::text, roblox_username,
      q_roblox_id::text, roblox_id,
      q_gender::text, gender,
      q_timezone::text, timezone,
      q_why_join::text, why_join,
      q_prior_experience::text, prior_experience,
      q_scenario_response::text, scenario_response,
      q_weekly_hours::text, weekly_hours,
      q_additional_info::text, additional_info
    ))
  WHERE form_id IS NULL;

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RAISE NOTICE 'Backfilled % staff_applications row(s) into the dynamic schema', v_updated;
END $$;
