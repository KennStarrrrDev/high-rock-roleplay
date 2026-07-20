import { useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Loader2,
  AlertCircle,
  User,
  ClipboardList,
  Shield,
  CheckCircle2,
  BadgeCheck,
} from 'lucide-react';
import {
  supabase,
  supabaseUrl,
  type ApplicationForm,
  type ApplicationQuestion,
  type QuestionAnswerValue,
} from '../lib/supabase';
import TurnstileWidget from './Turnstile';

interface ApplyPageProps {
  session: Session;
  applicationsOpen?: boolean;
  // The application type being applied for, as chosen on ApplicationPicker
  // (or auto-selected by ApplyFlow when only one is open). ApplyFlow
  // always supplies a real form once one loads; `null`/`undefined` only
  // covers the brief moment before that happens (or a caller that
  // doesn't go through ApplyFlow at all), so it renders a "no form"
  // placeholder rather than guessing at a fixed shape that no longer
  // exists anywhere in this component.
  form?: ApplicationForm | null;
  onSuccess: () => void;
  onBack: () => void;
}

// Pulls the applicant's Discord identity straight off their authenticated
// Supabase session instead of trusting free-typed form fields. This is the
// same identity DiscordAuthGate already confirmed is a guild member, so an
// applicant can no longer submit someone else's username/ID (accidentally
// or otherwise) — and it stays consistent with the display-name precedence
// Navbar already uses (full_name -> name -> custom_claims.global_name).
function getVerifiedDiscordIdentity(session: Session): {
  username: string | null;
  id: string | null;
} {
  const meta = session.user.user_metadata ?? {};
  const discordIdentity = session.user.identities?.find((i) => i.provider === 'discord');
  const identityData = (discordIdentity?.identity_data ?? {}) as Record<string, any>;

  const username =
    (meta.full_name as string | undefined) ||
    (meta.name as string | undefined) ||
    (meta.custom_claims?.global_name as string | undefined) ||
    (identityData.full_name as string | undefined) ||
    (identityData.custom_claims?.global_name as string | undefined) ||
    null;

  const id =
    (meta.provider_id as string | undefined) ||
    (meta.sub as string | undefined) ||
    (identityData.provider_id as string | undefined) ||
    (identityData.id as string | undefined) ||
    null;

  return { username, id };
}

const TOTAL_STEPS = 3;
const STEP_LABELS = ['About You', 'Application', 'Submit'];
const STEP_ICONS = [User, ClipboardList, Shield];

const DRAFT_KEY_PREFIX = 'hrr-staff-application-draft';

// While an answer is being edited it's always a plain string or a list
// of strings (checkboxes) — a `scale` answer is kept as the string of
// the chosen number so a single input type covers every control, and is
// only converted to a real number right before it's sent to the server.
type LocalAnswer = string | string[];

function isAnswerBlank(value: LocalAnswer | undefined): boolean {
  if (value === undefined || value === null) return true;
  if (Array.isArray(value)) return value.length === 0;
  return value.trim().length === 0;
}

// Mirrors validate_application_answers() in the database — required
// check, then the type-specific rules from the question's config. This
// is purely a client-side head start so applicants see problems before
// submitting; the trigger is the real source of truth and re-checks
// everything server-side regardless of what this returns.
function validateQuestion(question: ApplicationQuestion, value: LocalAnswer | undefined): string | null {
  const blank = isAnswerBlank(value);
  if (question.required && blank) return `${question.label} is required.`;
  if (blank) return null;

  const config = question.config ?? {};

  switch (question.type) {
    case 'short_text':
    case 'paragraph': {
      const text = (value as string).trim();
      if (config.min_length != null && text.length < config.min_length) {
        return `${question.label} needs at least ${config.min_length} characters.`;
      }
      if (config.max_length != null && text.length > config.max_length) {
        return `${question.label} can be at most ${config.max_length} characters.`;
      }
      return null;
    }
    case 'multiple_choice':
    case 'dropdown': {
      const text = value as string;
      if (config.options && !config.options.includes(text)) {
        return `Please select a valid option for ${question.label}.`;
      }
      return null;
    }
    case 'checkboxes': {
      const arr = value as string[];
      if (config.options && arr.some((opt) => !config.options!.includes(opt))) {
        return `Please select a valid option for ${question.label}.`;
      }
      if (config.min_select != null && arr.length < config.min_select) {
        return `Please select at least ${config.min_select} option(s) for ${question.label}.`;
      }
      if (config.max_select != null && arr.length > config.max_select) {
        return `Please select at most ${config.max_select} option(s) for ${question.label}.`;
      }
      return null;
    }
    case 'scale': {
      const num = Number(value);
      const min = config.min ?? 1;
      const max = config.max ?? 5;
      if (Number.isNaN(num) || num < min || num > max) {
        return `Please select a value for ${question.label}.`;
      }
      return null;
    }
    default:
      return null;
  }
}

interface DraftShape {
  answers: Record<string, LocalAnswer>;
  ageConfirmed: boolean;
  step: number;
}

function loadDraft(draftKey: string): DraftShape | null {
  try {
    const raw = localStorage.getItem(draftKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    return {
      answers:
        parsed.answers && typeof parsed.answers === 'object' && !Array.isArray(parsed.answers)
          ? parsed.answers
          : {},
      ageConfirmed: parsed.ageConfirmed === true,
      step: typeof parsed.step === 'number' ? Math.min(Math.max(parsed.step, 0), TOTAL_STEPS - 1) : 0,
    };
  } catch {
    return null;
  }
}

export default function ApplyPage({ session, applicationsOpen = true, form: applicationForm, onSuccess, onBack }: ApplyPageProps) {
  const draftKey = `${DRAFT_KEY_PREFIX}:${applicationForm?.id ?? 'default'}`;
  const draft = loadDraft(draftKey);

  const [step, setStep] = useState(draft?.step ?? 0);
  const [answers, setAnswers] = useState<Record<string, LocalAnswer>>(draft?.answers ?? {});
  const [ageConfirmed, setAgeConfirmed] = useState(draft?.ageConfirmed ?? false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [draftRestored] = useState(() => !!draft);

  const [questions, setQuestions] = useState<ApplicationQuestion[]>([]);
  const [questionsLoading, setQuestionsLoading] = useState(true);
  const [questionsError, setQuestionsError] = useState<string | null>(null);

  const verifiedIdentity = getVerifiedDiscordIdentity(session);

  // Every question a form defines is fetched fresh here, in order, so
  // the applicant always answers whatever the admin panel's FormBuilder
  // currently says this form asks — not a shape baked into this
  // component. Re-runs if the applicant somehow lands on a different
  // form mid-session (e.g. ApplyFlow's picker).
  useEffect(() => {
    if (!applicationForm?.id) {
      setQuestions([]);
      setQuestionsLoading(false);
      return;
    }

    let cancelled = false;
    setQuestionsLoading(true);
    setQuestionsError(null);

    supabase
      .from('application_questions')
      .select('*')
      .eq('form_id', applicationForm.id)
      .order('sort_order', { ascending: true })
      .then(({ data, error: fetchError }) => {
        if (cancelled) return;
        if (fetchError) {
          setQuestionsError(fetchError.message);
        } else {
          setQuestions(data ?? []);
        }
        setQuestionsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [applicationForm?.id]);

  const updateAnswer = (questionId: string, value: LocalAnswer) => {
    setAnswers((prev) => ({ ...prev, [questionId]: value }));
    setError(null);
  };

  // Auto-save the draft (debounced) so progress survives an accidental
  // tab close, refresh, or back navigation. The Turnstile token is
  // intentionally excluded since it's short-lived and tied to the session.
  useEffect(() => {
    const handle = window.setTimeout(() => {
      try {
        localStorage.setItem(draftKey, JSON.stringify({ answers, ageConfirmed, step }));
      } catch {
        // Storage full or unavailable (e.g. private browsing) — fail silently,
        // the form still works without draft persistence.
      }
    }, 400);
    return () => window.clearTimeout(handle);
  }, [answers, ageConfirmed, step, draftKey]);

  const clearDraft = () => {
    try {
      localStorage.removeItem(draftKey);
    } catch {
      // ignore
    }
  };

  const validateStep = (): string | null => {
    if (step === 0) {
      if (!verifiedIdentity.username || !verifiedIdentity.id) {
        return "We couldn't confirm your Discord identity. Please sign out and back in, then try again.";
      }
      if (!ageConfirmed) return 'You must confirm you are 13 or older.';
    }
    if (step === 1) {
      if (questionsLoading) return 'Please wait for the application questions to finish loading.';
      if (questionsError) return "This form's questions couldn't be loaded. Please try again.";
      for (const q of questions) {
        const err = validateQuestion(q, answers[q.id]);
        if (err) return err;
      }
    }
    if (step === 2) {
      if (!turnstileToken) return 'Please complete the verification challenge below.';
    }
    return null;
  };

  const next = () => {
    const err = validateStep();
    if (err) {
      setError(err);
      return;
    }
    setStep((s) => Math.min(s + 1, TOTAL_STEPS - 1));
  };

  const prev = () => {
    setError(null);
    setStep((s) => Math.max(s - 1, 0));
  };

  const submit = async () => {
    const err = validateStep();
    if (err) {
      setError(err);
      return;
    }
    if (!turnstileToken) {
      setError('Please complete the verification challenge below.');
      return;
    }

    setSubmitting(true);
    setError(null);

    // Unanswered optional questions are omitted entirely rather than sent
    // as empty strings/arrays — matches how application_answer_is_blank()
    // treats "not answered" server-side, and keeps `answers` clean.
    const finalAnswers: Record<string, QuestionAnswerValue> = {};
    for (const q of questions) {
      const raw = answers[q.id];
      if (isAnswerBlank(raw)) continue;
      if (q.type === 'checkboxes') {
        finalAnswers[q.id] = raw as string[];
      } else if (q.type === 'scale') {
        finalAnswers[q.id] = Number(raw);
      } else {
        finalAnswers[q.id] = (raw as string).trim();
      }
    }

    try {
      const res = await fetch(`${supabaseUrl}/functions/v1/submit-application`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          turnstileToken,
          application: {
            form_id: applicationForm?.id ?? null,
            discord_username: (verifiedIdentity.username ?? '').trim(),
            discord_id: (verifiedIdentity.id ?? '').trim(),
            age_confirmed: ageConfirmed,
            answers: finalAnswers,
          },
        }),
      });

      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'Submission failed. Please try again.');
      }

      clearDraft();
      onSuccess();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Submission failed. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  if (!applicationsOpen) {
    return (
      <div className="relative flex min-h-screen-safe items-center justify-center bg-forest-900 px-5 pt-16">
        <div className="relative z-10 mx-auto max-w-md text-center">
          <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-full bg-amber-500/10">
            <Shield className="h-7 w-7 text-amber-300" />
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-white">
            Applications are closed
          </h1>
          <p className="mt-2 text-slate-400">
            We're not accepting new staff applications right now. Check back later.
          </p>
          <button
            type="button"
            onClick={onBack}
            className="mt-8 inline-flex items-center gap-2 rounded-lg border border-white/10 bg-white/5 px-5 py-2.5 text-sm font-semibold text-white hover:bg-white/10"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to home
          </button>
        </div>
      </div>
    );
  }

  if (!applicationForm) {
    return (
      <div className="relative flex min-h-screen-safe items-center justify-center bg-forest-900 px-5 pt-16">
        <div className="relative z-10 mx-auto max-w-md text-center">
          <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-full bg-amber-500/10">
            <AlertCircle className="h-7 w-7 text-amber-300" />
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-white">No application selected</h1>
          <p className="mt-2 text-slate-400">
            We couldn't tell which application you meant to fill out. Please go back and pick one.
          </p>
          <button
            type="button"
            onClick={onBack}
            className="mt-8 inline-flex items-center gap-2 rounded-lg border border-white/10 bg-white/5 px-5 py-2.5 text-sm font-semibold text-white hover:bg-white/10"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to home
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="relative min-h-screen-safe bg-forest-900 pt-16">
      {/* Background */}
      <div className="absolute inset-0 bg-gradient-to-b from-forest-900 via-forest-800 to-forest-900" />
      <div
        className="absolute inset-0 opacity-[0.03]"
        style={{
          backgroundImage:
            'linear-gradient(rgba(255,255,255,0.5) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.5) 1px, transparent 1px)',
          backgroundSize: '64px 64px',
        }}
      />
      <div className="absolute left-1/2 top-20 h-[400px] w-[600px] -translate-x-1/2 rounded-full bg-sky-500/5 blur-[120px]" />

      <div className="relative z-10 mx-auto max-w-2xl px-5 py-12 sm:px-8">
        {/* Header */}
        <div className="mb-8 text-center">
          <h1 className="text-3xl font-bold tracking-tight text-white sm:text-4xl">
            {applicationForm.name}
          </h1>
          <p className="mt-2 text-slate-400">
            {applicationForm.description || 'Join the High Rock Roleplay staff team'}
          </p>
        </div>

        {draftRestored && (
          <div className="mb-6 flex items-center justify-between gap-3 rounded-lg border border-sky-500/20 bg-sky-500/5 px-4 py-3 text-sm text-sky-200">
            <span>We restored your in-progress application from your last visit.</span>
            <button
              type="button"
              onClick={() => {
                clearDraft();
                setAnswers({});
                setAgeConfirmed(false);
                setStep(0);
                setError(null);
              }}
              className="shrink-0 font-semibold text-sky-300 underline decoration-sky-300/40 underline-offset-2 hover:text-sky-200"
            >
              Start over
            </button>
          </div>
        )}

        {/* Progress */}
        <div className="mb-10">
          <div className="flex items-center justify-between">
            {STEP_ICONS.map((Icon, i) => (
              <div key={i} className="flex flex-1 items-center last:flex-none">
                <div className="flex flex-col items-center">
                  <div
                    className={`flex h-11 w-11 items-center justify-center rounded-full border-2 transition-all ${
                      i < step
                        ? 'border-sky-500 bg-sky-500 text-white'
                        : i === step
                          ? 'border-sky-500 bg-sky-500/10 text-sky-400'
                          : 'border-white/10 bg-forest-800 text-slate-600'
                    }`}
                  >
                    {i < step ? <Check size={20} /> : <Icon size={20} />}
                  </div>
                  <span
                    className={`mt-2 hidden text-xs font-medium sm:block ${
                      i <= step ? 'text-slate-300' : 'text-slate-600'
                    }`}
                  >
                    {STEP_LABELS[i]}
                  </span>
                </div>
                {i < STEP_ICONS.length - 1 && (
                  <div
                    className={`mx-2 h-0.5 flex-1 rounded-full transition-all ${
                      i < step ? 'bg-sky-500' : 'bg-white/10'
                    }`}
                  />
                )}
              </div>
            ))}
          </div>
        </div>

        {/* Form Card */}
        <div className="rounded-2xl border border-white/10 bg-forest-800/60 p-6 backdrop-blur-sm sm:p-8">
          {/* Step 0: About You */}
          {step === 0 && (
            <div className="space-y-5">
              <SectionTitle
                title="Tell us about yourself"
                subtitle="We confirm your Discord identity automatically, so we just need one more thing."
              />

              <div className="grid gap-5 sm:grid-cols-2">
                <Field label="Discord Username" required>
                  <div
                    className={`${inputClass} flex items-center justify-between gap-2 border-white/5 bg-forest-800/40 text-slate-300`}
                  >
                    <span className="truncate">{verifiedIdentity.username || 'Unavailable'}</span>
                    <BadgeCheck size={16} className="shrink-0 text-emerald-400" />
                  </div>
                </Field>
                <Field label="Discord ID" required>
                  <div
                    className={`${inputClass} flex items-center justify-between gap-2 border-white/5 bg-forest-800/40 text-slate-300`}
                  >
                    <span className="truncate">{verifiedIdentity.id || 'Unavailable'}</span>
                    <BadgeCheck size={16} className="shrink-0 text-emerald-400" />
                  </div>
                </Field>
              </div>
              <p className="-mt-2 text-xs text-slate-500">
                Pulled from the Discord account you signed in with — this can't be edited.
              </p>

              <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-white/10 bg-forest-800/50 p-4 transition-colors hover:border-white/20">
                <input
                  type="checkbox"
                  checked={ageConfirmed}
                  onChange={(e) => {
                    setAgeConfirmed(e.target.checked);
                    setError(null);
                  }}
                  className="mt-0.5 h-5 w-5 rounded border-white/20 bg-forest-700 text-sky-500 focus:ring-sky-500/40"
                />
                <span className="text-sm text-slate-300">
                  I confirm that I am <strong className="text-white">13 years or older</strong> and
                  understand that providing false information will result in immediate rejection.
                </span>
              </label>
            </div>
          )}

          {/* Step 1: whatever questions this form defines */}
          {step === 1 && (
            <div className="space-y-5">
              <SectionTitle
                title={`${applicationForm.name} questions`}
                subtitle="Answer each question below — required ones are marked with an asterisk."
              />

              {questionsLoading && (
                <div className="flex justify-center py-8">
                  <Loader2 size={20} className="animate-spin text-sky-400" />
                </div>
              )}

              {questionsError && (
                <div className="flex items-start gap-3 rounded-lg border border-rose-500/30 bg-rose-500/10 p-4">
                  <AlertCircle size={18} className="mt-0.5 shrink-0 text-rose-400" />
                  <p className="text-sm text-rose-200">
                    Couldn't load this form's questions: {questionsError}
                  </p>
                </div>
              )}

              {!questionsLoading && !questionsError && questions.length === 0 && (
                <p className="text-sm text-slate-500">
                  This application doesn't have any questions yet.
                </p>
              )}

              {!questionsLoading &&
                !questionsError &&
                questions.map((q) => (
                  <Field
                    key={q.id}
                    label={q.label}
                    required={q.required}
                    description={q.help_text ?? undefined}
                    hint={
                      q.type === 'short_text' || q.type === 'paragraph'
                        ? `${((answers[q.id] as string) ?? '').length} characters`
                        : undefined
                    }
                  >
                    <QuestionField
                      question={q}
                      value={answers[q.id]}
                      onChange={(value) => updateAnswer(q.id, value)}
                    />
                  </Field>
                ))}
            </div>
          )}

          {/* Step 2: Verify + submit */}
          {step === 2 && (
            <div className="space-y-5">
              <SectionTitle
                title="Verify & submit"
                subtitle="Complete the check below, then submit your application."
              />

              <div>
                <TurnstileWidget
                  onVerify={(token) => {
                    setTurnstileToken(token);
                    setError(null);
                  }}
                  onExpire={() => setTurnstileToken(null)}
                />
              </div>
            </div>
          )}

          {/* Error */}
          {error && (
            <div className="mt-5 flex items-start gap-3 rounded-lg border border-rose-500/30 bg-rose-500/10 p-4">
              <AlertCircle size={18} className="mt-0.5 shrink-0 text-rose-400" />
              <p className="text-sm text-rose-200">{error}</p>
            </div>
          )}

          {/* Navigation */}
          <div className="mt-8 flex items-center justify-between gap-3">
            {step > 0 ? (
              <button
                onClick={prev}
                disabled={submitting}
                className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-5 py-3 text-sm font-semibold text-white transition-all hover:bg-white/10 disabled:opacity-50"
              >
                <ArrowLeft size={18} />
                Back
              </button>
            ) : (
              <button
                onClick={onBack}
                className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-5 py-3 text-sm font-semibold text-white transition-all hover:bg-white/10"
              >
                <ArrowLeft size={18} />
                Home
              </button>
            )}

            {step < TOTAL_STEPS - 1 ? (
              <button
                onClick={next}
                disabled={step === 1 && questionsLoading}
                className="inline-flex items-center gap-2 rounded-xl bg-sky-500 px-6 py-3 text-sm font-semibold text-white shadow-lg shadow-sky-500/25 transition-all hover:bg-sky-400 disabled:opacity-50"
              >
                Continue
                <ArrowRight size={18} />
              </button>
            ) : (
              <button
                onClick={submit}
                disabled={submitting || !turnstileToken}
                className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-6 py-3 text-sm font-semibold text-white shadow-lg shadow-emerald-500/25 transition-all hover:bg-emerald-400 disabled:opacity-70"
              >
                {submitting ? (
                  <>
                    <Loader2 size={18} className="animate-spin" />
                    Submitting...
                  </>
                ) : (
                  <>
                    <CheckCircle2 size={18} />
                    Submit Application
                  </>
                )}
              </button>
            )}
          </div>
        </div>

        <p className="mt-6 text-center text-xs text-slate-500">
          Your application will be reviewed within 3-5 days. Please ensure all information is
          accurate.
        </p>
      </div>
    </div>
  );
}

const inputClass =
  'w-full rounded-lg border border-white/10 bg-forest-800/80 px-4 py-3 text-sm text-white placeholder-slate-500 transition-colors focus:border-sky-500/50 focus:outline-none focus:ring-2 focus:ring-sky-500/20';

function SectionTitle({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <div>
      <h2 className="text-lg font-semibold text-white">{title}</h2>
      <p className="mt-1 text-sm text-slate-400">{subtitle}</p>
    </div>
  );
}

function Field({
  label,
  required,
  hint,
  description,
  children,
}: {
  label: string;
  required?: boolean;
  hint?: string;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between">
        <label className="text-sm font-medium text-slate-300">
          {label}
          {required && <span className="ml-1 text-sky-400">*</span>}
        </label>
        {hint && <span className="text-xs text-slate-500">{hint}</span>}
      </div>
      {description && <p className="mb-2 text-xs text-slate-500">{description}</p>}
      {children}
    </div>
  );
}

// Renders the right input control for a question's type, mirroring the
// same visual language FormBuilder's read-only preview uses so a
// question looks the same to an admin editing it as it does to an
// applicant answering it.
function QuestionField({
  question,
  value,
  onChange,
}: {
  question: ApplicationQuestion;
  value: LocalAnswer | undefined;
  onChange: (value: LocalAnswer) => void;
}) {
  const config = question.config ?? {};

  switch (question.type) {
    case 'short_text':
      return (
        <input
          type="text"
          value={(value as string) ?? ''}
          onChange={(e) => onChange(e.target.value)}
          placeholder={config.placeholder}
          className={inputClass}
        />
      );

    case 'paragraph':
      return (
        <textarea
          value={(value as string) ?? ''}
          onChange={(e) => onChange(e.target.value)}
          rows={4}
          placeholder={config.placeholder}
          className={inputClass}
        />
      );

    case 'multiple_choice': {
      const selected = (value as string) ?? '';
      const options = config.options ?? [];
      return (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {options.map((opt) => (
            <button
              key={opt}
              type="button"
              onClick={() => onChange(opt)}
              className={`rounded-lg border px-3 py-2.5 text-sm font-medium transition-all ${
                selected === opt
                  ? 'border-sky-500 bg-sky-500/10 text-sky-300'
                  : 'border-white/10 bg-forest-800 text-slate-400 hover:border-white/20'
              }`}
            >
              {opt}
            </button>
          ))}
        </div>
      );
    }

    case 'dropdown': {
      const selected = (value as string) ?? '';
      const options = config.options ?? [];
      return (
        <select value={selected} onChange={(e) => onChange(e.target.value)} className={inputClass}>
          <option value="">Select an option...</option>
          {options.map((opt) => (
            <option key={opt} value={opt}>
              {opt}
            </option>
          ))}
        </select>
      );
    }

    case 'checkboxes': {
      const selected = (value as string[]) ?? [];
      const options = config.options ?? [];
      return (
        <div className="space-y-2">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {options.map((opt) => {
              const checked = selected.includes(opt);
              return (
                <button
                  key={opt}
                  type="button"
                  onClick={() =>
                    onChange(checked ? selected.filter((o) => o !== opt) : [...selected, opt])
                  }
                  className={`rounded-lg border px-3 py-2.5 text-sm font-medium transition-all ${
                    checked
                      ? 'border-sky-500 bg-sky-500/10 text-sky-300'
                      : 'border-white/10 bg-forest-800 text-slate-400 hover:border-white/20'
                  }`}
                >
                  {opt}
                </button>
              );
            })}
          </div>
          {(config.min_select != null || config.max_select != null) && (
            <p className="text-xs text-slate-500">
              {config.min_select != null && `Select at least ${config.min_select}`}
              {config.min_select != null && config.max_select != null && ' · '}
              {config.max_select != null && `Select at most ${config.max_select}`}
            </p>
          )}
        </div>
      );
    }

    case 'scale': {
      const min = config.min ?? 1;
      const max = config.max ?? 5;
      const selected = value !== undefined && value !== '' ? Number(value) : null;
      const values = Array.from({ length: Math.max(0, max - min + 1) }, (_, i) => min + i);
      return (
        <div>
          <div className="flex flex-wrap items-center gap-2">
            {values.map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => onChange(String(n))}
                className={`flex h-10 w-10 items-center justify-center rounded-lg border text-sm font-semibold transition-all ${
                  selected === n
                    ? 'border-sky-500 bg-sky-500/10 text-sky-300'
                    : 'border-white/10 bg-forest-800 text-slate-400 hover:border-white/20'
                }`}
              >
                {n}
              </button>
            ))}
          </div>
          {(config.min_label || config.max_label) && (
            <div className="mt-1.5 flex justify-between text-xs text-slate-500">
              <span>{config.min_label}</span>
              <span>{config.max_label}</span>
            </div>
          )}
        </div>
      );
    }

    default:
      return null;
  }
}
