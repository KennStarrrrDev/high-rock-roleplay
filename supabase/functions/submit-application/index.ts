// Supabase Edge Function: submit-application
//
// This is now the ONLY way a staff_applications row gets created. The
// direct PostgREST insert path is closed (see migration
// 20260716120000_prevent_application_spam.sql) because the anon key is
// public and can't be trusted to gate writes on its own.
//
// Flow:
//   1. Client submits the Discord identity, age confirmation, form_id,
//      and an `answers` object (question id -> value) + a Cloudflare
//      Turnstile token. ApplyPage always submits this shape now that it
//      renders whatever questions the chosen form defines, rather than a
//      fixed set of fields.
//   2. This function verifies the token server-side against Cloudflare's
//      siteverify API — the secret key never reaches the browser, so it
//      can't be read out of the client bundle and replayed.
//   3. It checks the `applications_open` feature flag and (if a form_id
//      was given) that form's own `is_open` column, both read fresh from
//      the database rather than trusted from the request. The frontend
//      already hides closed forms and shows the "closed" screen when the
//      site-wide flag is off, but that's just UI — nothing stopped a
//      direct POST here with an old/closed form_id, or with the flag
//      off, before this. Both gates fail closed: a closed form or a
//      flipped-off site-wide switch rejects the submission outright.
//   4. For a dynamic (form_id) submission, it loads that form's
//      questions fresh from application_questions and validates `answers`
//      against them here — required fields, unknown-question-id
//      smuggling, text length, allowed options, checkbox select limits,
//      and scale range — the same rules the client's own pre-submit
//      check and the validate_application_answers() DB trigger apply.
//      This function always reads the live question rows rather than
//      trusting anything about "shape" from the request, so it can't
//      drift out of sync with whatever an admin currently has
//      FormBuilder set to. Doing this here (not just in the trigger)
//      means a bad submission gets one clear, specific error message
//      instead of a generic "submission failed" once the trigger aborts
//      the insert.
//   5. It inserts the row using the service role key, which bypasses RLS.
//      A partial unique index (one pending application per discord_id)
//      still enforces the "no duplicate pending applications" rule
//      atomically at the database level, so this also covers races from
//      double-clicks or multiple tabs. The validate_application_answers()
//      trigger still runs on every insert/update as a second, DB-level
//      backstop — it can't be bypassed by calling this function with a
//      crafted payload, and it also protects any future direct-DB path
//      (e.g. an admin edit) that doesn't go through this function at all.
//
// A legacy payload shape (no form_id/answers, just the original fixed
// fields) is still accepted for backward compatibility with any client
// still sending it — no current client does, since ApplyPage always
// submits against a form now.
//
// Required secret (set with `supabase secrets set NAME=value`):
//   TURNSTILE_SECRET_KEY   - the secret key for your Turnstile widget
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided automatically by
// the Supabase platform to every Edge Function.

import { createClient } from 'npm:@supabase/supabase-js@2';

const TURNSTILE_SECRET_KEY = Deno.env.get('TURNSTILE_SECRET_KEY')!;
const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

// Required string fields for the *legacy* fixed-column shape (form_id
// absent). Kept only for backward compatibility — see header comment.
const LEGACY_REQUIRED_STRING_FIELDS = [
  'roblox_username',
  'roblox_id',
  'gender',
  'timezone',
  'why_join',
  'prior_experience',
  'scenario_response',
  'weekly_hours',
] as const;

// Mirrors application_questions.type's CHECK constraint.
type QuestionType = 'short_text' | 'paragraph' | 'multiple_choice' | 'checkboxes' | 'dropdown' | 'scale';

interface ApplicationQuestionRow {
  id: string;
  type: QuestionType;
  label: string;
  required: boolean;
  config: Record<string, unknown> | null;
}

// Treats a missing key, null, empty string, and empty array all as "not
// answered" — matches application_answer_is_blank() in the DB so the two
// layers never disagree about what counts as a blank answer.
function isAnswerBlank(value: unknown): boolean {
  if (value === undefined || value === null) return true;
  if (Array.isArray(value)) return value.length === 0;
  if (typeof value === 'string') return value.trim().length === 0;
  return false;
}

// Validates `answers` (question id -> value) against the form's live
// question definitions. Mirrors validate_application_answers() in
// 20260717130000_add_dynamic_answers_storage.sql rule-for-rule: required
// fields, unknown-id smuggling, text length, allowed options, checkbox
// select limits, and scale range. Returns the first problem found as a
// user-facing message, or null if `answers` is entirely valid.
function validateAnswersAgainstQuestions(
  questions: ApplicationQuestionRow[],
  answers: Record<string, unknown>
): string | null {
  const knownIds = new Set(questions.map((q) => q.id));

  for (const key of Object.keys(answers)) {
    if (!knownIds.has(key)) {
      return "Your answers don't match this form's current questions. Please refresh the page and try again.";
    }
  }

  for (const q of questions) {
    const value = answers[q.id];
    const blank = isAnswerBlank(value);

    if (q.required && blank) {
      return `${q.label} is required.`;
    }
    if (blank) continue;

    const config = q.config ?? {};

    switch (q.type) {
      case 'short_text':
      case 'paragraph': {
        if (typeof value !== 'string') {
          return `${q.label} must be text.`;
        }
        const text = value.trim();
        const minLength = config.min_length;
        const maxLength = config.max_length;
        if (typeof minLength === 'number' && text.length < minLength) {
          return `${q.label} needs at least ${minLength} characters.`;
        }
        if (typeof maxLength === 'number' && text.length > maxLength) {
          return `${q.label} can be at most ${maxLength} characters.`;
        }
        break;
      }

      case 'multiple_choice':
      case 'dropdown': {
        if (typeof value !== 'string') {
          return `${q.label} must be a single selected option.`;
        }
        const options = config.options;
        if (Array.isArray(options) && !options.includes(value)) {
          return `${q.label} was answered with an option that isn't allowed.`;
        }
        break;
      }

      case 'checkboxes': {
        if (!Array.isArray(value) || !value.every((v) => typeof v === 'string')) {
          return `${q.label} must be a list of selected options.`;
        }
        const options = config.options;
        if (Array.isArray(options) && value.some((v) => !options.includes(v))) {
          return `${q.label} was answered with an option that isn't allowed.`;
        }
        const minSelect = config.min_select;
        const maxSelect = config.max_select;
        if (typeof minSelect === 'number' && value.length < minSelect) {
          return `${q.label} needs at least ${minSelect} option(s) selected.`;
        }
        if (typeof maxSelect === 'number' && value.length > maxSelect) {
          return `${q.label} allows at most ${maxSelect} option(s) selected.`;
        }
        break;
      }

      case 'scale': {
        if (typeof value !== 'number' || Number.isNaN(value)) {
          return `${q.label} must be a number.`;
        }
        const min = typeof config.min === 'number' ? config.min : 1;
        const max = typeof config.max === 'number' ? config.max : 5;
        if (value < min || value > max) {
          return `${q.label} must be between ${min} and ${max}.`;
        }
        break;
      }

      default:
        return `${q.label} has an unrecognized question type and can't be validated.`;
    }
  }

  return null;
}

async function verifyTurnstile(token: string, remoteIp: string | null): Promise<boolean> {
  const form = new FormData();
  form.append('secret', TURNSTILE_SECRET_KEY);
  form.append('response', token);
  if (remoteIp) form.append('remoteip', remoteIp);

  const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
    method: 'POST',
    body: form,
  });

  if (!res.ok) return false;
  const data = (await res.json()) as { success?: boolean };
  return Boolean(data.success);
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }
  if (req.method !== 'POST') {
    return json({ error: 'Method not allowed' }, 405);
  }

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json({ error: 'Invalid JSON body' }, 400);
  }

  const turnstileToken = body?.turnstileToken;
  if (!turnstileToken || typeof turnstileToken !== 'string') {
    return json({ error: 'Missing verification token. Please complete the challenge and try again.' }, 400);
  }

  const remoteIp =
    req.headers.get('cf-connecting-ip') ?? req.headers.get('x-forwarded-for') ?? null;

  const humanVerified = await verifyTurnstile(turnstileToken, remoteIp);
  if (!humanVerified) {
    return json({ error: 'Verification failed. Please try the challenge again.' }, 400);
  }

  const application = body?.application as Record<string, unknown> | undefined;
  if (!application || typeof application !== 'object') {
    return json({ error: 'Missing application data.' }, 400);
  }

  // Discord identity + age confirmation are required no matter which
  // form (if any) this submission is for — they never come from
  // application_questions, they come straight off the applicant's
  // verified session on the client.
  if (typeof application.discord_username !== 'string' || !application.discord_username.trim()) {
    return json({ error: 'Missing or invalid field: discord_username' }, 400);
  }
  if (typeof application.discord_id !== 'string' || !application.discord_id.trim()) {
    return json({ error: 'Missing or invalid field: discord_id' }, 400);
  }
  if (application.age_confirmed !== true) {
    return json({ error: 'Age confirmation is required.' }, 400);
  }

  const hasFormId = typeof application.form_id === 'string' && application.form_id.length > 0;

  const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);

  // Site-wide switch: gates every submission, dynamic or legacy, before
  // anything else is checked. Mirrors isFeatureEnabled() on the
  // frontend — a missing row or a lookup error both fail OPEN here,
  // same as the client does, so a not-yet-seeded flag or a transient
  // fetch error can never silently block every applicant. An admin who
  // actually flips the switch off gets a real, present `enabled: false`
  // row, which is what actually closes things.
  const { data: siteFlag, error: siteFlagError } = await admin
    .from('feature_flags')
    .select('enabled')
    .eq('key', 'applications_open')
    .maybeSingle();

  const applicationsOpenSiteWide = siteFlagError || !siteFlag ? true : siteFlag.enabled;
  if (!applicationsOpenSiteWide) {
    return json({ error: 'Applications are closed right now. Please check back later.' }, 403);
  }

  // Per-form switch. Unlike the site-wide flag, a missing/unreadable
  // form fails CLOSED — there's no "form" to have opened, so there's
  // nothing legitimate to accept a submission against.
  if (hasFormId) {
    const { data: formRow, error: formLookupError } = await admin
      .from('application_forms')
      .select('is_open')
      .eq('id', application.form_id)
      .maybeSingle();

    if (formLookupError || !formRow) {
      return json({ error: 'This application no longer exists.' }, 404);
    }
    if (!formRow.is_open) {
      return json({ error: 'This application is currently closed.' }, 403);
    }
  }

  let insertPayload: Record<string, unknown>;

  if (hasFormId) {
    const answers = application.answers;
    if (!answers || typeof answers !== 'object' || Array.isArray(answers)) {
      return json({ error: 'Missing or invalid field: answers' }, 400);
    }

    // Load this form's questions fresh (never trust a shape the client
    // claims) and validate `answers` against them before attempting the
    // insert — required fields, unknown question ids, text length,
    // allowed options, checkbox select limits, and scale range.
    const { data: questionRows, error: questionsLookupError } = await admin
      .from('application_questions')
      .select('id, type, label, required, config')
      .eq('form_id', application.form_id);

    if (questionsLookupError) {
      return json({ error: "Couldn't load this form's questions. Please try again." }, 500);
    }

    const validationError = validateAnswersAgainstQuestions(
      (questionRows ?? []) as ApplicationQuestionRow[],
      answers as Record<string, unknown>
    );
    if (validationError) {
      return json({ error: validationError }, 400);
    }

    insertPayload = {
      discord_username: (application.discord_username as string).trim(),
      discord_id: (application.discord_id as string).trim(),
      age_confirmed: true,
      form_id: application.form_id,
      answers,
      status: 'pending',
    };
  } else {
    // Legacy path — see header comment.
    for (const field of LEGACY_REQUIRED_STRING_FIELDS) {
      const value = application[field];
      if (typeof value !== 'string' || !value.trim()) {
        return json({ error: `Missing or invalid field: ${field}` }, 400);
      }
    }
    const whyJoin = application.why_join as string;
    const priorExperience = application.prior_experience as string;
    const scenarioResponse = application.scenario_response as string;
    if (whyJoin.trim().length < 30 || priorExperience.trim().length < 30) {
      return json({ error: 'Please write at least 30 characters for why_join and prior_experience.' }, 400);
    }
    if (scenarioResponse.trim().length < 50) {
      return json({ error: 'Scenario response must be at least 50 characters.' }, 400);
    }

    insertPayload = {
      discord_username: (application.discord_username as string).trim(),
      discord_id: (application.discord_id as string).trim(),
      roblox_username: (application.roblox_username as string).trim(),
      roblox_id: (application.roblox_id as string).trim(),
      age_confirmed: true,
      gender: (application.gender as string).trim(),
      timezone: (application.timezone as string).trim(),
      why_join: whyJoin.trim(),
      prior_experience: priorExperience.trim(),
      scenario_response: scenarioResponse.trim(),
      weekly_hours: (application.weekly_hours as string).trim(),
      additional_info:
        typeof application.additional_info === 'string' ? application.additional_info.trim() || null : null,
      form_id: null,
      status: 'pending',
    };
  }

  const { error: insertError } = await admin.from('staff_applications').insert(insertPayload);

  if (insertError) {
    // Unique violation on our partial index = they already have a
    // pending application for this discord_id.
    if (insertError.code === '23505') {
      return json(
        { error: 'You already have a pending application. Please wait for it to be reviewed before applying again.' },
        409
      );
    }
    // Raised by validate_application_answers() — e.g. a missing
    // required answer, an option that isn't one of the form's choices,
    // or a value outside a scale's range. The message is safe to show
    // as-is; it never includes anything the client didn't itself send.
    if (insertError.code === 'P0001') {
      return json({ error: insertError.message }, 400);
    }
    return json({ error: 'Submission failed. Please try again.' }, 500);
  }

  return json({ success: true });
});
