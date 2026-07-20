/*
# Dynamic answers storage

Problem: even after the previous migration added `form_id`/`answers` to
`staff_applications`, nothing actually makes those columns usable for an
arbitrary form shape yet:
  - the fixed columns (`roblox_username`, `gender`, `why_join`, ...) are
    still `NOT NULL`, so a submission made against a *different*,
    admin-created application (which has no reason to ask about Roblox
    or gender at all) would fail to insert.
  - nothing stops `answers` from containing garbage — the wrong type for
    a question, an option that isn't one of the choices offered, a
    checkbox selection over the form's own max, or an answer key that
    doesn't correspond to any real question at all.

This migration makes `answers` a first-class, self-validating storage
mechanism, the same way the fixed columns were validated by the CHECK
constraints migration earlier — except this validation reads the
question definitions from `application_questions` at write time, so it
automatically covers ANY form shape an admin builds later, with no
future migration required per form.

1. Schema changes
  - The original fixed columns become nullable (`roblox_username`,
    `roblox_id`, `age_confirmed`, `gender`, `timezone`, `why_join`,
    `prior_experience`, `scenario_response`, `weekly_hours`). Their
    existing CHECK constraints from the earlier migration are untouched
    and still apply whenever a value IS provided (SQL's three-valued
    logic already lets CHECK constraints pass on NULL, so this is safe).
  - `dynamic_fields_paired`: `form_id` and `answers` must both be set or
    both be null — no half-written dynamic submission.
  - `answers_is_object`: when present, `answers` must be a JSON object
    (question id -> value), not an array or scalar.
  - `legacy_fields_required_without_form`: a submission that does NOT
    use a dynamic form (`form_id IS NULL`) must still populate every one
    of the original required fields — this migration only loosens the
    NOT NULL constraints enough to allow the *dynamic* path in, it does
    not weaken the guarantees the current hardcoded apply form relies on.
  - Indexes on `form_id` (foreign keys aren't auto-indexed in Postgres)
    and a GIN index on `answers` so the admin panel can filter/search
    dynamic submissions later without a full table scan.

2. Validation trigger
  `validate_application_answers()` runs BEFORE INSERT OR UPDATE. For
  rows with `form_id IS NULL` (the current hardcoded form) it does
  nothing — that path keeps using its own CHECK constraints exactly as
  before. For rows with `form_id` set, it loads that form's
  `application_questions` fresh from the database and checks `answers`
  against them:
    - every `required` question must have a non-blank answer
    - `answers` may not contain a key that isn't one of the form's
      question ids (no smuggling extra/stale data through)
    - short_text/paragraph: must be a string; respects `min_length`/
      `max_length` from the question's `config` if set
    - multiple_choice/dropdown: must be a string that is one of
      `config.options` (if options are defined)
    - checkboxes: must be an array of strings, each one of
      `config.options` (if defined), respecting `min_select`/
      `max_select`
    - scale: must be a number within `config.min`/`config.max`
      (defaulting to 1-5 if the question hasn't set a range yet)

  Like the reviewer/deleter triggers already in this project, this
  can't be bypassed by the client — it runs server-side on every
  insert/update regardless of what the request claims, and reads the
  question definitions fresh each time rather than trusting anything
  the client sent about what the "correct" shape is.
*/

-- Loosen the fixed columns so a dynamic-form submission (which has no
-- reason to fill these in) can be inserted. The CHECK constraints added
-- in 20260716140000 still apply to any value that IS present.
ALTER TABLE staff_applications
  ALTER COLUMN roblox_username DROP NOT NULL,
  ALTER COLUMN roblox_id DROP NOT NULL,
  ALTER COLUMN age_confirmed DROP NOT NULL,
  ALTER COLUMN gender DROP NOT NULL,
  ALTER COLUMN timezone DROP NOT NULL,
  ALTER COLUMN why_join DROP NOT NULL,
  ALTER COLUMN prior_experience DROP NOT NULL,
  ALTER COLUMN scenario_response DROP NOT NULL,
  ALTER COLUMN weekly_hours DROP NOT NULL;

ALTER TABLE staff_applications
  ADD CONSTRAINT dynamic_fields_paired
    CHECK ((form_id IS NULL) = (answers IS NULL)),
  ADD CONSTRAINT answers_is_object
    CHECK (answers IS NULL OR jsonb_typeof(answers) = 'object'),
  ADD CONSTRAINT legacy_fields_required_without_form
    CHECK (
      form_id IS NOT NULL OR (
        roblox_username IS NOT NULL AND
        roblox_id IS NOT NULL AND
        age_confirmed IS NOT NULL AND
        gender IS NOT NULL AND
        timezone IS NOT NULL AND
        why_join IS NOT NULL AND
        prior_experience IS NOT NULL AND
        scenario_response IS NOT NULL AND
        weekly_hours IS NOT NULL
      )
    );

CREATE INDEX IF NOT EXISTS staff_applications_form_id_idx
  ON staff_applications (form_id);

CREATE INDEX IF NOT EXISTS staff_applications_answers_gin_idx
  ON staff_applications USING gin (answers);

-- Treats a missing key, JSON null, empty string, and empty array all as
-- "not answered" — a single definition shared by the required-field
-- check and the optional-field skip below, so they can't drift apart.
CREATE OR REPLACE FUNCTION application_answer_is_blank(v jsonb)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT v IS NULL
    OR jsonb_typeof(v) = 'null'
    OR (jsonb_typeof(v) = 'string' AND length(trim(v #>> '{}')) = 0)
    OR (jsonb_typeof(v) = 'array' AND jsonb_array_length(v) = 0);
$$;

CREATE OR REPLACE FUNCTION validate_application_answers()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  q RECORD;
  v jsonb;
  key text;
  known_ids uuid[];
  opt text;
  arr_len int;
  num numeric;
  txt text;
BEGIN
  -- Submissions against the original hardcoded form don't use answers
  -- at all — leave them entirely to the existing CHECK constraints.
  IF NEW.form_id IS NULL THEN
    RETURN NEW;
  END IF;

  known_ids := ARRAY(SELECT id FROM application_questions WHERE form_id = NEW.form_id);

  FOR key IN SELECT jsonb_object_keys(COALESCE(NEW.answers, '{}'::jsonb)) LOOP
    IF NOT (key::uuid = ANY(known_ids)) THEN
      RAISE EXCEPTION 'answers contains a question id that does not belong to this form: %', key;
    END IF;
  END LOOP;

  FOR q IN SELECT * FROM application_questions WHERE form_id = NEW.form_id LOOP
    v := NEW.answers -> q.id::text;

    IF q.required AND application_answer_is_blank(v) THEN
      RAISE EXCEPTION 'missing required answer for question % (%)', q.id, q.label;
    END IF;

    -- An unanswered optional question has nothing further to validate.
    IF application_answer_is_blank(v) THEN
      CONTINUE;
    END IF;

    CASE q.type
      WHEN 'short_text', 'paragraph' THEN
        IF jsonb_typeof(v) <> 'string' THEN
          RAISE EXCEPTION 'answer for question % (%) must be text', q.id, q.label;
        END IF;
        txt := v #>> '{}';
        IF q.config ? 'min_length' AND length(trim(txt)) < (q.config->>'min_length')::int THEN
          RAISE EXCEPTION 'answer for question % (%) is shorter than the required % characters',
            q.id, q.label, q.config->>'min_length';
        END IF;
        IF q.config ? 'max_length' AND length(trim(txt)) > (q.config->>'max_length')::int THEN
          RAISE EXCEPTION 'answer for question % (%) is longer than the allowed % characters',
            q.id, q.label, q.config->>'max_length';
        END IF;

      WHEN 'multiple_choice', 'dropdown' THEN
        IF jsonb_typeof(v) <> 'string' THEN
          RAISE EXCEPTION 'answer for question % (%) must be a single selected option', q.id, q.label;
        END IF;
        txt := v #>> '{}';
        IF q.config ? 'options' AND NOT (q.config->'options' ? txt) THEN
          RAISE EXCEPTION 'answer for question % (%) is not one of the allowed options', q.id, q.label;
        END IF;

      WHEN 'checkboxes' THEN
        IF jsonb_typeof(v) <> 'array' THEN
          RAISE EXCEPTION 'answer for question % (%) must be a list of selected options', q.id, q.label;
        END IF;
        arr_len := jsonb_array_length(v);
        IF q.config ? 'options' THEN
          FOR opt IN SELECT jsonb_array_elements_text(v) LOOP
            IF NOT (q.config->'options' ? opt) THEN
              RAISE EXCEPTION 'answer for question % (%) contains an option that is not allowed', q.id, q.label;
            END IF;
          END LOOP;
        END IF;
        IF q.config ? 'min_select' AND arr_len < (q.config->>'min_select')::int THEN
          RAISE EXCEPTION 'answer for question % (%) needs at least % selected',
            q.id, q.label, q.config->>'min_select';
        END IF;
        IF q.config ? 'max_select' AND arr_len > (q.config->>'max_select')::int THEN
          RAISE EXCEPTION 'answer for question % (%) allows at most % selected',
            q.id, q.label, q.config->>'max_select';
        END IF;

      WHEN 'scale' THEN
        IF jsonb_typeof(v) <> 'number' THEN
          RAISE EXCEPTION 'answer for question % (%) must be a number', q.id, q.label;
        END IF;
        num := (v #>> '{}')::numeric;
        IF num < COALESCE((q.config->>'min')::numeric, 1)
           OR num > COALESCE((q.config->>'max')::numeric, 5) THEN
          RAISE EXCEPTION 'answer for question % (%) is outside the allowed range', q.id, q.label;
        END IF;

      ELSE
        RAISE EXCEPTION 'question % (%) has an unrecognized type %', q.id, q.label, q.type;
    END CASE;
  END LOOP;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_validate_application_answers ON staff_applications;
CREATE TRIGGER trg_validate_application_answers
  BEFORE INSERT OR UPDATE ON staff_applications
  FOR EACH ROW
  EXECUTE FUNCTION validate_application_answers();
