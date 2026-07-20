/*
# Create staff_applications table for High Rock Border Roleplay

1. New Tables
  - `staff_applications`
    - `id` (uuid, primary key)
    - `discord_username` (text, not null) - applicant's Discord username
    - `discord_id` (text, not null) - applicant's Discord user ID
    - `roblox_username` (text, not null) - applicant's Roblox username
    - `roblox_id` (text, not null) - applicant's Roblox user ID
    - `age_confirmed` (boolean, not null) - confirms applicant is 13+
    - `gender` (text, not null) - Male, Female, or Prefer Not To Say
    - `timezone` (text, not null) - applicant's timezone
    - `why_join` (text, not null) - why they want to join the staff team
    - `prior_experience` (text, not null) - prior moderation/staff experience
    - `scenario_response` (text, not null) - response to a moderation scenario
    - `weekly_hours` (text, not null) - hours per week they can commit
    - `additional_info` (text) - any additional information
    - `status` (text, default 'pending') - application status: pending, approved, denied
    - `created_at` (timestamptz, default now())

2. Security
  - Enable RLS on `staff_applications`
  - Allow anon + authenticated to INSERT (submit application)
  - Allow anon + authenticated to SELECT their own (not needed, no auth)
  - Public read for admin panel (using anon key, no auth system)
*/

CREATE TABLE IF NOT EXISTS staff_applications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  discord_username text NOT NULL,
  discord_id text NOT NULL,
  roblox_username text NOT NULL,
  roblox_id text NOT NULL,
  age_confirmed boolean NOT NULL,
  gender text NOT NULL,
  timezone text NOT NULL,
  why_join text NOT NULL,
  prior_experience text NOT NULL,
  scenario_response text NOT NULL,
  weekly_hours text NOT NULL,
  additional_info text,
  status text NOT NULL DEFAULT 'pending',
  created_at timestamptz DEFAULT now()
);

ALTER TABLE staff_applications ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "anon_insert_applications" ON staff_applications;
CREATE POLICY "anon_insert_applications" ON staff_applications FOR INSERT
  TO anon, authenticated WITH CHECK (true);

DROP POLICY IF EXISTS "anon_select_applications" ON staff_applications;
CREATE POLICY "anon_select_applications" ON staff_applications FOR SELECT
  TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "anon_update_applications" ON staff_applications;
CREATE POLICY "anon_update_applications" ON staff_applications FOR UPDATE
  TO anon, authenticated USING (true) WITH CHECK (true);
