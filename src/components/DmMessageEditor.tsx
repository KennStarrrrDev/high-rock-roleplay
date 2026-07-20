import { useEffect, useRef, useState } from 'react';
import { Loader2, AlertCircle, Info, CheckCircle2, RotateCcw, Variable } from 'lucide-react';
import { supabase, type ApplicationForm } from '../lib/supabase';

// Mirrors the DEFAULT values on application_dm_templates, so a form that
// doesn't have a template row yet (new forms don't get one automatically)
// starts from the same wording the database would, instead of a blank box.
const DEFAULTS = {
  accept_title: 'Application Approved',
  accept_message: 'Congratulations — your application has been approved!',
  reject_title: 'Application Update',
  reject_message: "Thanks for applying. After review, we've decided not to move forward at this time.",
};

type TemplateFields = {
  accept_title: string;
  accept_message: string;
  reject_title: string;
  reject_message: string;
};

// Only {{discord_username}} and {{form_name}} are ever substituted — kept
// in sync with the fixed set applyTemplateVars() understands in the
// notify-applicant Edge Function. Title text is sent as-is (see below),
// so variables are only offered for the message body.
const VARIABLES: { token: string; label: string }[] = [
  { token: '{{discord_username}}', label: 'Applicant name' },
  { token: '{{form_name}}', label: 'Application type' },
];

function applyPreviewVars(text: string, vars: Record<string, string>): string {
  return text.replace(/\{\{\s*(\w+)\s*\}\}/g, (_match, key: string) => vars[key] ?? '');
}

export default function DmMessageEditor({ form }: { form: ApplicationForm }) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [justSaved, setJustSaved] = useState(false);

  const [fields, setFields] = useState<TemplateFields>(DEFAULTS);
  // The last-saved (or last-loaded) values — compared against `fields` to
  // know whether there's anything to save, and to power "Discard changes".
  const [savedFields, setSavedFields] = useState<TemplateFields>(DEFAULTS);

  const acceptMessageRef = useRef<HTMLTextAreaElement>(null);
  const rejectMessageRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    supabase
      .from('application_dm_templates')
      .select('accept_title, accept_message, reject_title, reject_message')
      .eq('form_id', form.id)
      .maybeSingle()
      .then(({ data, error: fetchError }) => {
        if (cancelled) return;
        if (fetchError) {
          setError(fetchError.message);
        } else {
          const next = data ?? DEFAULTS;
          setFields(next);
          setSavedFields(next);
        }
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [form.id]);

  const dirty = JSON.stringify(fields) !== JSON.stringify(savedFields);

  const save = async () => {
    setSaving(true);
    setError(null);
    const { error: saveError } = await supabase
      .from('application_dm_templates')
      .upsert({ form_id: form.id, ...fields }, { onConflict: 'form_id' });

    if (saveError) {
      setError(saveError.message);
    } else {
      setSavedFields(fields);
      setJustSaved(true);
      window.setTimeout(() => setJustSaved(false), 3000);
    }
    setSaving(false);
  };

  const discard = () => setFields(savedFields);

  // Inserts a {{variable}} token at the current cursor position of a given
  // textarea (rather than always appending to the end), so an admin can
  // drop it wherever they're currently typing.
  const insertToken = (
    ref: React.RefObject<HTMLTextAreaElement>,
    field: 'accept_message' | 'reject_message',
    token: string
  ) => {
    const el = ref.current;
    const current = fields[field];
    if (!el) {
      setFields((f) => ({ ...f, [field]: current + token }));
      return;
    }
    const start = el.selectionStart ?? current.length;
    const end = el.selectionEnd ?? current.length;
    const next = current.slice(0, start) + token + current.slice(end);
    setFields((f) => ({ ...f, [field]: next }));
    // Restore focus and put the cursor right after the inserted token.
    requestAnimationFrame(() => {
      el.focus();
      const pos = start + token.length;
      el.setSelectionRange(pos, pos);
    });
  };

  if (loading) {
    return (
      <div className="flex justify-center py-10">
        <Loader2 size={22} className="animate-spin text-sky-400" />
      </div>
    );
  }

  const previewVars = { discord_username: 'ExamplePlayer', form_name: form.name || 'Untitled' };

  return (
    <div className="space-y-5">
      {error && (
        <div className="flex items-start gap-3 rounded-lg border border-rose-500/30 bg-rose-500/10 p-4">
          <AlertCircle size={18} className="mt-0.5 shrink-0 text-rose-400" />
          <p className="text-sm text-rose-200">{error}</p>
        </div>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <DmTemplateCard
          accent="emerald"
          heading="Accept Message"
          subheading="Sent when an application is approved"
          title={fields.accept_title}
          message={fields.accept_message}
          onTitleChange={(v) => setFields((f) => ({ ...f, accept_title: v }))}
          onMessageChange={(v) => setFields((f) => ({ ...f, accept_message: v }))}
          messageRef={acceptMessageRef}
          onInsertVariable={(token) => insertToken(acceptMessageRef, 'accept_message', token)}
          previewVars={previewVars}
        />
        <DmTemplateCard
          accent="rose"
          heading="Reject Message"
          subheading="Sent when an application is denied"
          title={fields.reject_title}
          message={fields.reject_message}
          onTitleChange={(v) => setFields((f) => ({ ...f, reject_title: v }))}
          onMessageChange={(v) => setFields((f) => ({ ...f, reject_message: v }))}
          messageRef={rejectMessageRef}
          onInsertVariable={(token) => insertToken(rejectMessageRef, 'reject_message', token)}
          previewVars={previewVars}
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-forest-800/40 p-4">
        <div className="flex items-center gap-2 text-xs text-slate-500">
          <Info size={14} className="shrink-0" />
          Applicants are DMed on Discord using whatever is saved here — the preview updates as you
          type, but nothing sends until an application is approved or denied.
        </div>
        <div className="flex items-center gap-2">
          {justSaved && !dirty && (
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-400">
              <CheckCircle2 size={14} />
              Saved
            </span>
          )}
          {dirty && (
            <button
              onClick={discard}
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm font-medium text-slate-300 transition-all hover:bg-white/10 disabled:opacity-50"
            >
              <RotateCcw size={14} />
              Discard
            </button>
          )}
          <button
            onClick={save}
            disabled={!dirty || saving}
            className="inline-flex items-center gap-2 rounded-xl bg-sky-500 px-4 py-2 text-sm font-semibold text-white transition-all hover:bg-sky-400 disabled:opacity-40"
          >
            {saving && <Loader2 size={14} className="animate-spin" />}
            Save changes
          </button>
        </div>
      </div>
    </div>
  );
}

const ACCENT_STYLES = {
  emerald: {
    ring: 'border-emerald-500/20',
    bar: 'bg-emerald-400',
    text: 'text-emerald-300',
  },
  rose: {
    ring: 'border-rose-500/20',
    bar: 'bg-rose-400',
    text: 'text-rose-300',
  },
} as const;

function DmTemplateCard({
  accent,
  heading,
  subheading,
  title,
  message,
  onTitleChange,
  onMessageChange,
  messageRef,
  onInsertVariable,
  previewVars,
}: {
  accent: 'emerald' | 'rose';
  heading: string;
  subheading: string;
  title: string;
  message: string;
  onTitleChange: (v: string) => void;
  onMessageChange: (v: string) => void;
  messageRef: React.RefObject<HTMLTextAreaElement>;
  onInsertVariable: (token: string) => void;
  previewVars: Record<string, string>;
}) {
  const styles = ACCENT_STYLES[accent];

  return (
    <div className={`rounded-2xl border bg-forest-800/40 p-5 ${styles.ring}`}>
      <p className={`text-sm font-bold ${styles.text}`}>{heading}</p>
      <p className="mb-4 text-xs text-slate-500">{subheading}</p>

      <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-slate-400">
        Title <span className="normal-case text-slate-600">(static — no variables)</span>
      </label>
      <input
        value={title}
        onChange={(e) => onTitleChange(e.target.value)}
        className="mb-4 w-full rounded-lg border border-white/10 bg-forest-900/60 px-3 py-2 text-sm text-white focus:border-sky-500/50 focus:outline-none"
      />

      <div className="mb-1 flex items-center justify-between">
        <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400">
          Message
        </label>
        <div className="flex gap-1.5">
          {VARIABLES.map((v) => (
            <button
              key={v.token}
              type="button"
              title={`Insert ${v.token}`}
              onClick={() => onInsertVariable(v.token)}
              className="inline-flex items-center gap-1 rounded-md border border-white/10 bg-white/5 px-2 py-1 text-[11px] font-medium text-slate-400 transition-all hover:border-sky-500/30 hover:text-sky-300"
            >
              <Variable size={11} />
              {v.label}
            </button>
          ))}
        </div>
      </div>
      <textarea
        ref={messageRef}
        value={message}
        onChange={(e) => onMessageChange(e.target.value)}
        rows={5}
        className="w-full resize-none rounded-lg border border-white/10 bg-forest-900/60 px-3 py-2 text-sm text-white focus:border-sky-500/50 focus:outline-none"
      />

      <p className="mb-2 mt-4 text-xs font-semibold uppercase tracking-wider text-slate-400">
        Preview
      </p>
      <div className={`flex gap-3 rounded-xl border border-white/5 bg-forest-900/60 p-4`}>
        <div className={`w-1 shrink-0 rounded-full ${styles.bar}`} />
        <div className="min-w-0">
          <p className="font-bold text-white">{title || <span className="text-slate-600">Untitled</span>}</p>
          <p className="mt-1 whitespace-pre-wrap break-words text-sm text-slate-300">
            {applyPreviewVars(message, previewVars) || (
              <span className="text-slate-600">Nothing to preview yet.</span>
            )}
          </p>
        </div>
      </div>
    </div>
  );
}
