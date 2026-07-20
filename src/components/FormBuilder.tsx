import { useEffect, useState } from 'react';
import {
  Plus,
  Trash2,
  Pencil,
  X,
  Loader2,
  AlertCircle,
  ChevronUp,
  ChevronDown,
  FileText,
  GripVertical,
  Type,
  AlignLeft,
  CircleDot,
  CheckSquare,
  ChevronsUpDown,
  SlidersHorizontal,
  Eye,
  EyeOff,
} from 'lucide-react';
import {
  supabase,
  type ApplicationForm,
  type ApplicationQuestion,
  type QuestionConfig,
  type QuestionType,
} from '../lib/supabase';
import DmMessageEditor from './DmMessageEditor';

const QUESTION_TYPE_LABELS: Record<QuestionType, string> = {
  short_text: 'Short Answer',
  paragraph: 'Paragraph',
  multiple_choice: 'Multiple Choice',
  checkboxes: 'Checkboxes',
  dropdown: 'Dropdown',
  scale: 'Linear Scale',
};

const QUESTION_TYPE_ICONS: Record<QuestionType, typeof Type> = {
  short_text: Type,
  paragraph: AlignLeft,
  multiple_choice: CircleDot,
  checkboxes: CheckSquare,
  dropdown: ChevronsUpDown,
  scale: SlidersHorizontal,
};

const QUESTION_TYPES: QuestionType[] = [
  'short_text',
  'paragraph',
  'multiple_choice',
  'checkboxes',
  'dropdown',
  'scale',
];

// A brand-new question of a given type starts with sane, non-empty
// defaults for whatever config that type actually uses, so it renders
// something sensible immediately instead of an empty options list.
function defaultConfigFor(type: QuestionType): QuestionConfig {
  switch (type) {
    case 'multiple_choice':
    case 'checkboxes':
    case 'dropdown':
      return { options: ['Option 1', 'Option 2'] };
    case 'scale':
      return { min: 1, max: 5 };
    default:
      return {};
  }
}

function slugify(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}

export default function FormBuilder() {
  const [forms, setForms] = useState<ApplicationForm[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedFormId, setSelectedFormId] = useState<string | null>(null);
  const [creatingForm, setCreatingForm] = useState(false);
  const [confirmDeleteForm, setConfirmDeleteForm] = useState<ApplicationForm | null>(null);
  const [deletingForm, setDeletingForm] = useState(false);

  const loadForms = async () => {
    setLoading(true);
    setError(null);
    const { data, error: fetchError } = await supabase
      .from('application_forms')
      .select('*')
      .order('sort_order', { ascending: true });

    if (fetchError) {
      setError(fetchError.message);
    } else {
      const rows = data ?? [];
      setForms(rows);
      setSelectedFormId((cur) => cur ?? rows[0]?.id ?? null);
    }
    setLoading(false);
  };

  useEffect(() => {
    loadForms();
  }, []);

  const createForm = async () => {
    setCreatingForm(true);
    setError(null);

    const name = 'Untitled Application';
    const baseSlug = 'untitled-application';
    // Slugs are unique — if that base is already taken, fall back to
    // appending a short suffix rather than failing the create outright.
    const slug = forms.some((f) => f.slug === baseSlug)
      ? `${baseSlug}-${Date.now().toString(36).slice(-4)}`
      : baseSlug;
    const nextSortOrder = forms.length
      ? Math.max(...forms.map((f) => f.sort_order)) + 1
      : 0;

    const { data, error: insertError } = await supabase
      .from('application_forms')
      .insert({ name, slug, is_open: false, sort_order: nextSortOrder })
      .select()
      .single();

    if (insertError) {
      setError(insertError.message);
    } else if (data) {
      setForms((prev) => [...prev, data]);
      setSelectedFormId(data.id);
    }
    setCreatingForm(false);
  };

  const patchForm = async (id: string, patch: Partial<ApplicationForm>) => {
    const prev = forms;
    // Optimistic update — the builder should feel instant; if the save
    // fails we roll back and surface the error instead of leaving the UI
    // showing something that isn't actually saved.
    setForms((cur) => cur.map((f) => (f.id === id ? { ...f, ...patch } : f)));
    const { error: updateError } = await supabase
      .from('application_forms')
      .update(patch)
      .eq('id', id);
    if (updateError) {
      setForms(prev);
      setError(updateError.message);
    }
  };

  const moveForm = async (id: string, direction: 'up' | 'down') => {
    const sorted = [...forms].sort((a, b) => a.sort_order - b.sort_order);
    const idx = sorted.findIndex((f) => f.id === id);
    const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
    if (idx === -1 || swapIdx < 0 || swapIdx >= sorted.length) return;

    const a = sorted[idx];
    const b = sorted[swapIdx];
    setForms((cur) =>
      cur.map((f) => {
        if (f.id === a.id) return { ...f, sort_order: b.sort_order };
        if (f.id === b.id) return { ...f, sort_order: a.sort_order };
        return f;
      })
    );
    const [resA, resB] = await Promise.all([
      supabase.from('application_forms').update({ sort_order: b.sort_order }).eq('id', a.id),
      supabase.from('application_forms').update({ sort_order: a.sort_order }).eq('id', b.id),
    ]);
    if (resA.error || resB.error) {
      setError(resA.error?.message ?? resB.error?.message ?? 'Failed to reorder.');
      loadForms();
    }
  };

  const deleteForm = async (form: ApplicationForm) => {
    setDeletingForm(true);
    const { error: deleteError } = await supabase
      .from('application_forms')
      .delete()
      .eq('id', form.id);
    if (deleteError) {
      setError(deleteError.message);
    } else {
      setForms((prev) => {
        const next = prev.filter((f) => f.id !== form.id);
        setSelectedFormId((cur) => (cur === form.id ? next[0]?.id ?? null : cur));
        return next;
      });
    }
    setDeletingForm(false);
    setConfirmDeleteForm(null);
  };

  const selectedForm = forms.find((f) => f.id === selectedFormId) ?? null;
  const sortedForms = [...forms].sort((a, b) => a.sort_order - b.sort_order);

  return (
    <div>
      {error && (
        <div className="mb-6 flex items-start gap-3 rounded-lg border border-rose-500/30 bg-rose-500/10 p-4">
          <AlertCircle size={18} className="mt-0.5 shrink-0 text-rose-400" />
          <p className="text-sm text-rose-200">{error}</p>
        </div>
      )}

      {loading ? (
        <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-white/10 bg-forest-800/40 py-20">
          <Loader2 size={28} className="animate-spin text-sky-400" />
          <p className="text-sm text-slate-400">Loading application types...</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-[280px_1fr]">
          {/* Application types sidebar */}
          <div className="rounded-2xl border border-white/10 bg-forest-800/40 p-3">
            <div className="mb-2 flex items-center justify-between px-1">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Application Types
              </span>
              <button
                onClick={createForm}
                disabled={creatingForm}
                title="New application type"
                className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2 py-1 text-xs font-semibold text-white transition-all hover:bg-white/10 disabled:opacity-50"
              >
                {creatingForm ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />}
                New
              </button>
            </div>

            {sortedForms.length === 0 ? (
              <p className="px-2 py-6 text-center text-sm text-slate-500">
                No application types yet. Create one to get started.
              </p>
            ) : (
              <div className="flex flex-col gap-1">
                {sortedForms.map((form, i) => (
                  <FormListItem
                    key={form.id}
                    form={form}
                    active={form.id === selectedFormId}
                    isFirst={i === 0}
                    isLast={i === sortedForms.length - 1}
                    onSelect={() => setSelectedFormId(form.id)}
                    onMoveUp={() => moveForm(form.id, 'up')}
                    onMoveDown={() => moveForm(form.id, 'down')}
                    onDelete={() => setConfirmDeleteForm(form)}
                  />
                ))}
              </div>
            )}
          </div>

          {/* Selected form editor */}
          <div>
            {selectedForm ? (
              <FormEditor
                key={selectedForm.id}
                form={selectedForm}
                existingSlugs={forms.filter((f) => f.id !== selectedForm.id).map((f) => f.slug)}
                onPatch={(patch) => patchForm(selectedForm.id, patch)}
                onError={setError}
              />
            ) : (
              <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-white/10 bg-forest-800/40 py-20 text-center">
                <FileText size={28} className="text-slate-600" />
                <p className="text-sm text-slate-400">
                  Select an application type on the left, or create a new one.
                </p>
              </div>
            )}
          </div>
        </div>
      )}

      {confirmDeleteForm && (
        <ConfirmDialog
          title="Delete application type?"
          body={
            <>
              This permanently deletes{' '}
              <span className="font-semibold text-white">{confirmDeleteForm.name}</span> and every
              question on it. Any past submissions made against it keep their answers, but will no
              longer link to a live form. This can't be undone.
            </>
          }
          confirmLabel="Delete"
          busy={deletingForm}
          onCancel={() => setConfirmDeleteForm(null)}
          onConfirm={() => deleteForm(confirmDeleteForm)}
        />
      )}
    </div>
  );
}

function FormListItem({
  form,
  active,
  isFirst,
  isLast,
  onSelect,
  onMoveUp,
  onMoveDown,
  onDelete,
}: {
  form: ApplicationForm;
  active: boolean;
  isFirst: boolean;
  isLast: boolean;
  onSelect: () => void;
  onMoveUp: () => void;
  onMoveDown: () => void;
  onDelete: () => void;
}) {
  return (
    <div
      className={`group flex items-center gap-1 rounded-xl px-2 py-2 transition-all ${
        active ? 'bg-sky-500/10 ring-1 ring-sky-500/30' : 'hover:bg-white/5'
      }`}
    >
      <div className="flex shrink-0 flex-col">
        <button
          onClick={onMoveUp}
          disabled={isFirst}
          className="text-slate-600 hover:text-white disabled:opacity-20"
        >
          <ChevronUp size={12} />
        </button>
        <button
          onClick={onMoveDown}
          disabled={isLast}
          className="text-slate-600 hover:text-white disabled:opacity-20"
        >
          <ChevronDown size={12} />
        </button>
      </div>
      <button onClick={onSelect} className="min-w-0 flex-1 text-left">
        <p className={`truncate text-sm font-medium ${active ? 'text-white' : 'text-slate-300'}`}>
          {form.name || 'Untitled'}
        </p>
        <p className="flex items-center gap-1 text-xs text-slate-500">
          {form.is_open ? (
            <>
              <Eye size={11} className="text-emerald-400" /> Open
            </>
          ) : (
            <>
              <EyeOff size={11} /> Draft
            </>
          )}
        </p>
      </button>
      <button
        onClick={onDelete}
        title="Delete application type"
        className="shrink-0 rounded-lg p-1.5 text-slate-600 opacity-0 transition-all hover:bg-rose-500/10 hover:text-rose-400 group-hover:opacity-100"
      >
        <Trash2 size={14} />
      </button>
    </div>
  );
}

function FormEditor({
  form,
  existingSlugs,
  onPatch,
  onError,
}: {
  form: ApplicationForm;
  existingSlugs: string[];
  onPatch: (patch: Partial<ApplicationForm>) => void;
  onError: (msg: string) => void;
}) {
  const [name, setName] = useState(form.name);
  const [slug, setSlug] = useState(form.slug);
  const [editingSlug, setEditingSlug] = useState(false);
  const [description, setDescription] = useState(form.description ?? '');
  const [questions, setQuestions] = useState<ApplicationQuestion[]>([]);
  const [loadingQuestions, setLoadingQuestions] = useState(true);
  const [confirmDeleteQuestion, setConfirmDeleteQuestion] = useState<ApplicationQuestion | null>(
    null
  );

  useEffect(() => {
    setName(form.name);
    setSlug(form.slug);
    setDescription(form.description ?? '');
  }, [form.id, form.name, form.slug, form.description]);

  useEffect(() => {
    let cancelled = false;
    setLoadingQuestions(true);
    supabase
      .from('application_questions')
      .select('*')
      .eq('form_id', form.id)
      .order('sort_order', { ascending: true })
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error) onError(error.message);
        else setQuestions(data ?? []);
        setLoadingQuestions(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form.id]);

  const saveName = () => {
    const trimmed = name.trim();
    if (!trimmed) {
      setName(form.name);
      return;
    }
    if (trimmed !== form.name) onPatch({ name: trimmed });
  };

  const saveSlug = () => {
    const trimmed = slugify(slug);
    if (!trimmed) {
      setSlug(form.slug);
      setEditingSlug(false);
      return;
    }
    if (existingSlugs.includes(trimmed)) {
      onError(`The slug "${trimmed}" is already used by another application type.`);
      setSlug(form.slug);
      setEditingSlug(false);
      return;
    }
    setSlug(trimmed);
    setEditingSlug(false);
    if (trimmed !== form.slug) onPatch({ slug: trimmed });
  };

  const saveDescription = () => {
    if (description !== (form.description ?? '')) onPatch({ description: description || null });
  };

  const addQuestion = async () => {
    const nextSortOrder = questions.length
      ? Math.max(...questions.map((q) => q.sort_order)) + 1
      : 0;
    const { data, error } = await supabase
      .from('application_questions')
      .insert({
        form_id: form.id,
        type: 'short_text',
        label: 'New question',
        required: true,
        sort_order: nextSortOrder,
        config: {},
      })
      .select()
      .single();
    if (error) onError(error.message);
    else if (data) setQuestions((prev) => [...prev, data]);
  };

  const patchQuestion = async (id: string, patch: Partial<ApplicationQuestion>) => {
    const prev = questions;
    setQuestions((cur) => cur.map((q) => (q.id === id ? { ...q, ...patch } : q)));
    const { error } = await supabase.from('application_questions').update(patch).eq('id', id);
    if (error) {
      setQuestions(prev);
      onError(error.message);
    }
  };

  const moveQuestion = async (id: string, direction: 'up' | 'down') => {
    const sorted = [...questions].sort((a, b) => a.sort_order - b.sort_order);
    const idx = sorted.findIndex((q) => q.id === id);
    const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
    if (idx === -1 || swapIdx < 0 || swapIdx >= sorted.length) return;

    const a = sorted[idx];
    const b = sorted[swapIdx];
    setQuestions((cur) =>
      cur.map((q) => {
        if (q.id === a.id) return { ...q, sort_order: b.sort_order };
        if (q.id === b.id) return { ...q, sort_order: a.sort_order };
        return q;
      })
    );
    const [resA, resB] = await Promise.all([
      supabase.from('application_questions').update({ sort_order: b.sort_order }).eq('id', a.id),
      supabase.from('application_questions').update({ sort_order: a.sort_order }).eq('id', b.id),
    ]);
    if (resA.error || resB.error) {
      onError(resA.error?.message ?? resB.error?.message ?? 'Failed to reorder.');
    }
  };

  const deleteQuestion = async (question: ApplicationQuestion) => {
    const { error } = await supabase.from('application_questions').delete().eq('id', question.id);
    if (error) onError(error.message);
    else setQuestions((prev) => prev.filter((q) => q.id !== question.id));
    setConfirmDeleteQuestion(null);
  };

  const sortedQuestions = [...questions].sort((a, b) => a.sort_order - b.sort_order);

  return (
    <div className="space-y-5">
      {/* Form settings */}
      <div className="rounded-2xl border border-white/10 bg-forest-800/40 p-5">
        <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-slate-400">
          Name
        </label>
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          onBlur={saveName}
          className="mb-4 w-full rounded-xl border border-white/10 bg-forest-900/60 px-4 py-2.5 text-lg font-semibold text-white focus:border-sky-500/50 focus:outline-none"
        />

        <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-slate-400">
          Description <span className="normal-case text-slate-500">(shown to applicants)</span>
        </label>
        <textarea
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          onBlur={saveDescription}
          rows={2}
          className="mb-4 w-full resize-none rounded-xl border border-white/10 bg-forest-900/60 px-4 py-2.5 text-sm text-white focus:border-sky-500/50 focus:outline-none"
        />

        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <span className="font-semibold uppercase tracking-wider">Slug</span>
            {editingSlug ? (
              <input
                autoFocus
                value={slug}
                onChange={(e) => setSlug(e.target.value)}
                onBlur={saveSlug}
                onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
                className="rounded-lg border border-white/10 bg-forest-900/60 px-2 py-1 font-mono text-xs text-white focus:border-sky-500/50 focus:outline-none"
              />
            ) : (
              <button
                onClick={() => setEditingSlug(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-2 py-1 font-mono text-xs text-slate-300 hover:text-white"
              >
                {slug}
                <Pencil size={11} />
              </button>
            )}
          </div>

          <button
            onClick={() => onPatch({ is_open: !form.is_open })}
            className={`inline-flex items-center gap-2 self-start rounded-xl border px-4 py-2 text-sm font-semibold transition-all ${
              form.is_open
                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20'
                : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
            }`}
          >
            {form.is_open ? <Eye size={16} /> : <EyeOff size={16} />}
            {form.is_open ? 'Open to applicants' : 'Draft (hidden)'}
          </button>
        </div>
      </div>

      {/* Questions */}
      <div className="rounded-2xl border border-white/10 bg-forest-800/40 p-5">
        <div className="mb-4 flex items-center justify-between">
          <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Questions
          </span>
          <button
            onClick={addQuestion}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-semibold text-white transition-all hover:bg-white/10"
          >
            <Plus size={14} />
            Add question
          </button>
        </div>

        {loadingQuestions ? (
          <div className="flex justify-center py-10">
            <Loader2 size={22} className="animate-spin text-sky-400" />
          </div>
        ) : sortedQuestions.length === 0 ? (
          <p className="py-8 text-center text-sm text-slate-500">
            No questions yet. Add one to start building this form.
          </p>
        ) : (
          <div className="space-y-3">
            {sortedQuestions.map((q, i) => (
              <QuestionCard
                key={q.id}
                question={q}
                isFirst={i === 0}
                isLast={i === sortedQuestions.length - 1}
                onPatch={(patch) => patchQuestion(q.id, patch)}
                onMoveUp={() => moveQuestion(q.id, 'up')}
                onMoveDown={() => moveQuestion(q.id, 'down')}
                onDelete={() => setConfirmDeleteQuestion(q)}
              />
            ))}
          </div>
        )}
      </div>

      {/* DM Messages */}
      <div className="rounded-2xl border border-white/10 bg-forest-800/40 p-5">
        <span className="mb-4 block text-xs font-semibold uppercase tracking-wider text-slate-400">
          DM Messages
        </span>
        <DmMessageEditor form={form} />
      </div>

      {confirmDeleteQuestion && (
        <ConfirmDialog
          title="Delete question?"
          body={
            <>
              This permanently deletes{' '}
              <span className="font-semibold text-white">{confirmDeleteQuestion.label}</span>.
              This can't be undone.
            </>
          }
          confirmLabel="Delete"
          busy={false}
          onCancel={() => setConfirmDeleteQuestion(null)}
          onConfirm={() => deleteQuestion(confirmDeleteQuestion)}
        />
      )}
    </div>
  );
}

function QuestionCard({
  question,
  isFirst,
  isLast,
  onPatch,
  onMoveUp,
  onMoveDown,
  onDelete,
}: {
  question: ApplicationQuestion;
  isFirst: boolean;
  isLast: boolean;
  onPatch: (patch: Partial<ApplicationQuestion>) => void;
  onMoveUp: () => void;
  onMoveDown: () => void;
  onDelete: () => void;
}) {
  const [label, setLabel] = useState(question.label);
  const [helpText, setHelpText] = useState(question.help_text ?? '');
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    setLabel(question.label);
    setHelpText(question.help_text ?? '');
  }, [question.id, question.label, question.help_text]);

  const Icon = QUESTION_TYPE_ICONS[question.type];

  const saveLabel = () => {
    const trimmed = label.trim();
    if (!trimmed) {
      setLabel(question.label);
      return;
    }
    if (trimmed !== question.label) onPatch({ label: trimmed });
  };

  const saveHelpText = () => {
    if (helpText !== (question.help_text ?? '')) onPatch({ help_text: helpText || null });
  };

  const changeType = (type: QuestionType) => {
    if (type === question.type) return;
    onPatch({ type, config: defaultConfigFor(type) });
  };

  return (
    <div className="rounded-xl border border-white/10 bg-forest-900/40">
      <div className="flex items-center gap-2 p-3">
        <div className="flex shrink-0 flex-col text-slate-600">
          <button onClick={onMoveUp} disabled={isFirst} className="hover:text-white disabled:opacity-20">
            <ChevronUp size={14} />
          </button>
          <button onClick={onMoveDown} disabled={isLast} className="hover:text-white disabled:opacity-20">
            <ChevronDown size={14} />
          </button>
        </div>

        <GripVertical size={14} className="shrink-0 text-slate-700" />

        <button
          onClick={() => setExpanded((v) => !v)}
          className="flex min-w-0 flex-1 items-center gap-2 text-left"
        >
          <Icon size={15} className="shrink-0 text-sky-400" />
          <span className="min-w-0 flex-1 truncate text-sm font-medium text-white">
            {question.label}
          </span>
        </button>

        <span
          className={`shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
            question.required
              ? 'border-amber-500/30 bg-amber-500/10 text-amber-300'
              : 'border-white/10 bg-white/5 text-slate-400'
          }`}
        >
          {question.required ? 'Required' : 'Optional'}
        </span>

        <button
          onClick={() => setExpanded((v) => !v)}
          className="shrink-0 rounded-lg p-1.5 text-slate-500 hover:bg-white/5 hover:text-white"
          title="Edit question"
        >
          <Pencil size={14} />
        </button>
        <button
          onClick={onDelete}
          className="shrink-0 rounded-lg p-1.5 text-slate-500 hover:bg-rose-500/10 hover:text-rose-400"
          title="Delete question"
        >
          <Trash2 size={14} />
        </button>
      </div>

      {expanded && (
        <div className="space-y-4 border-t border-white/10 p-4">
          <div>
            <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-slate-400">
              Question
            </label>
            <input
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              onBlur={saveLabel}
              className="w-full rounded-lg border border-white/10 bg-forest-900/60 px-3 py-2 text-sm text-white focus:border-sky-500/50 focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-slate-400">
              Help text <span className="normal-case text-slate-500">(optional)</span>
            </label>
            <input
              value={helpText}
              onChange={(e) => setHelpText(e.target.value)}
              onBlur={saveHelpText}
              placeholder="Extra guidance shown under the question"
              className="w-full rounded-lg border border-white/10 bg-forest-900/60 px-3 py-2 text-sm text-white placeholder-slate-600 focus:border-sky-500/50 focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-2 block text-xs font-semibold uppercase tracking-wider text-slate-400">
              Type
            </label>
            <div className="flex flex-wrap gap-2">
              {QUESTION_TYPES.map((t) => {
                const TypeIcon = QUESTION_TYPE_ICONS[t];
                const active = question.type === t;
                return (
                  <button
                    key={t}
                    onClick={() => changeType(t)}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition-all ${
                      active
                        ? 'border-sky-500/40 bg-sky-500/10 text-sky-300'
                        : 'border-white/10 bg-forest-900/60 text-slate-400 hover:border-white/20 hover:text-white'
                    }`}
                  >
                    <TypeIcon size={14} />
                    {QUESTION_TYPE_LABELS[t]}
                  </button>
                );
              })}
            </div>
          </div>

          <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-slate-300">
            <input
              type="checkbox"
              checked={question.required}
              onChange={(e) => onPatch({ required: e.target.checked })}
              className="h-4 w-4 rounded border-white/20 bg-forest-900 accent-sky-500"
            />
            Required
          </label>

          <QuestionConfigEditor question={question} onPatch={onPatch} />

          <div>
            <label className="mb-2 block text-xs font-semibold uppercase tracking-wider text-slate-400">
              Applicant preview
            </label>
            <div className="rounded-xl border border-dashed border-white/10 bg-forest-900/30 p-4">
              <QuestionPreview question={question} />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function QuestionConfigEditor({
  question,
  onPatch,
}: {
  question: ApplicationQuestion;
  onPatch: (patch: Partial<ApplicationQuestion>) => void;
}) {
  const config = question.config ?? {};

  if (question.type === 'multiple_choice' || question.type === 'checkboxes' || question.type === 'dropdown') {
    const options = config.options ?? [];

    const updateOptions = (next: string[]) => {
      onPatch({ config: { ...config, options: next } });
    };

    return (
      <div className="space-y-4">
        <div>
          <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-slate-400">
            Options
          </label>
          <div className="space-y-2">
            {options.map((opt, i) => (
              <div key={i} className="flex items-center gap-2">
                <input
                  value={opt}
                  onChange={(e) => {
                    const next = [...options];
                    next[i] = e.target.value;
                    updateOptions(next);
                  }}
                  className="flex-1 rounded-lg border border-white/10 bg-forest-900/60 px-3 py-1.5 text-sm text-white focus:border-sky-500/50 focus:outline-none"
                />
                <button
                  onClick={() => updateOptions(options.filter((_, idx) => idx !== i))}
                  disabled={options.length <= 1}
                  className="rounded-lg p-1.5 text-slate-500 hover:bg-rose-500/10 hover:text-rose-400 disabled:opacity-20"
                >
                  <X size={14} />
                </button>
              </div>
            ))}
            <button
              onClick={() => updateOptions([...options, `Option ${options.length + 1}`])}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-400 hover:text-sky-300"
            >
              <Plus size={13} />
              Add option
            </button>
          </div>
        </div>

        {question.type === 'checkboxes' && (
          <div className="flex flex-wrap gap-4">
            <div>
              <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-slate-400">
                Min selections
              </label>
              <input
                type="number"
                min={0}
                value={config.min_select ?? ''}
                onChange={(e) =>
                  onPatch({
                    config: {
                      ...config,
                      min_select: e.target.value === '' ? undefined : Number(e.target.value),
                    },
                  })
                }
                placeholder="No minimum"
                className="w-32 rounded-lg border border-white/10 bg-forest-900/60 px-3 py-1.5 text-sm text-white placeholder-slate-600 focus:border-sky-500/50 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-slate-400">
                Max selections
              </label>
              <input
                type="number"
                min={0}
                value={config.max_select ?? ''}
                onChange={(e) =>
                  onPatch({
                    config: {
                      ...config,
                      max_select: e.target.value === '' ? undefined : Number(e.target.value),
                    },
                  })
                }
                placeholder="No maximum"
                className="w-32 rounded-lg border border-white/10 bg-forest-900/60 px-3 py-1.5 text-sm text-white placeholder-slate-600 focus:border-sky-500/50 focus:outline-none"
              />
            </div>
          </div>
        )}
      </div>
    );
  }

  if (question.type === 'short_text' || question.type === 'paragraph') {
    return (
      <div className="flex gap-4">
        <div>
          <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-slate-400">
            Min length
          </label>
          <input
            type="number"
            min={0}
            value={config.min_length ?? ''}
            onChange={(e) =>
              onPatch({
                config: {
                  ...config,
                  min_length: e.target.value === '' ? undefined : Number(e.target.value),
                },
              })
            }
            className="w-28 rounded-lg border border-white/10 bg-forest-900/60 px-3 py-1.5 text-sm text-white focus:border-sky-500/50 focus:outline-none"
          />
        </div>
        <div>
          <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-slate-400">
            Max length
          </label>
          <input
            type="number"
            min={0}
            value={config.max_length ?? ''}
            onChange={(e) =>
              onPatch({
                config: {
                  ...config,
                  max_length: e.target.value === '' ? undefined : Number(e.target.value),
                },
              })
            }
            className="w-28 rounded-lg border border-white/10 bg-forest-900/60 px-3 py-1.5 text-sm text-white focus:border-sky-500/50 focus:outline-none"
          />
        </div>
      </div>
    );
  }

  if (question.type === 'scale') {
    return (
      <div className="flex flex-wrap gap-4">
        <div>
          <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-slate-400">
            Min
          </label>
          <input
            type="number"
            value={config.min ?? 1}
            onChange={(e) => onPatch({ config: { ...config, min: Number(e.target.value) } })}
            className="w-20 rounded-lg border border-white/10 bg-forest-900/60 px-3 py-1.5 text-sm text-white focus:border-sky-500/50 focus:outline-none"
          />
        </div>
        <div>
          <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-slate-400">
            Max
          </label>
          <input
            type="number"
            value={config.max ?? 5}
            onChange={(e) => onPatch({ config: { ...config, max: Number(e.target.value) } })}
            className="w-20 rounded-lg border border-white/10 bg-forest-900/60 px-3 py-1.5 text-sm text-white focus:border-sky-500/50 focus:outline-none"
          />
        </div>
        <div>
          <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-slate-400">
            Min label
          </label>
          <input
            value={config.min_label ?? ''}
            onChange={(e) => onPatch({ config: { ...config, min_label: e.target.value } })}
            placeholder="e.g. Strongly disagree"
            className="w-40 rounded-lg border border-white/10 bg-forest-900/60 px-3 py-1.5 text-sm text-white placeholder-slate-600 focus:border-sky-500/50 focus:outline-none"
          />
        </div>
        <div>
          <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-slate-400">
            Max label
          </label>
          <input
            value={config.max_label ?? ''}
            onChange={(e) => onPatch({ config: { ...config, max_label: e.target.value } })}
            placeholder="e.g. Strongly agree"
            className="w-40 rounded-lg border border-white/10 bg-forest-900/60 px-3 py-1.5 text-sm text-white placeholder-slate-600 focus:border-sky-500/50 focus:outline-none"
          />
        </div>
      </div>
    );
  }

  return null;
}

// Read-only preview of how a question actually renders to an applicant,
// so an admin editing config (options, min/max, etc.) can see the result
// without leaving the builder or submitting a test application.
function QuestionPreview({ question }: { question: ApplicationQuestion }) {
  const config = question.config ?? {};

  return (
    <div>
      <p className="mb-2 text-sm font-medium text-slate-200">
        {question.label || 'Untitled question'}
        {question.required && <span className="ml-1 text-amber-400">*</span>}
      </p>
      {question.help_text && <p className="mb-2 text-xs text-slate-500">{question.help_text}</p>}

      {question.type === 'short_text' && (
        <input
          disabled
          placeholder="Short answer text"
          className="w-full max-w-sm rounded-lg border border-white/10 bg-forest-900/60 px-3 py-2 text-sm text-slate-500"
        />
      )}

      {question.type === 'paragraph' && (
        <textarea
          disabled
          rows={3}
          placeholder="Long answer text"
          className="w-full max-w-md resize-none rounded-lg border border-white/10 bg-forest-900/60 px-3 py-2 text-sm text-slate-500"
        />
      )}

      {question.type === 'multiple_choice' && (
        <div className="space-y-1.5">
          {(config.options ?? []).map((opt, i) => (
            <label key={i} className="flex items-center gap-2 text-sm text-slate-400">
              <input type="radio" disabled className="accent-sky-500" />
              {opt}
            </label>
          ))}
        </div>
      )}

      {question.type === 'checkboxes' && (
        <div className="space-y-1.5">
          {(config.options ?? []).map((opt, i) => (
            <label key={i} className="flex items-center gap-2 text-sm text-slate-400">
              <input type="checkbox" disabled className="accent-sky-500" />
              {opt}
            </label>
          ))}
          {(config.min_select != null || config.max_select != null) && (
            <p className="pt-1 text-xs text-slate-600">
              {config.min_select != null && `Select at least ${config.min_select}`}
              {config.min_select != null && config.max_select != null && ' · '}
              {config.max_select != null && `Select at most ${config.max_select}`}
            </p>
          )}
        </div>
      )}

      {question.type === 'dropdown' && (
        <select disabled className="w-full max-w-sm rounded-lg border border-white/10 bg-forest-900/60 px-3 py-2 text-sm text-slate-500">
          <option>Select an option...</option>
          {(config.options ?? []).map((opt, i) => (
            <option key={i}>{opt}</option>
          ))}
        </select>
      )}

      {question.type === 'scale' && (
        <div>
          <div className="flex items-center gap-2">
            {Array.from(
              { length: Math.max(0, (config.max ?? 5) - (config.min ?? 1) + 1) },
              (_, i) => (config.min ?? 1) + i
            ).map((n) => (
              <div
                key={n}
                className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/10 bg-forest-900/60 text-sm text-slate-500"
              >
                {n}
              </div>
            ))}
          </div>
          {(config.min_label || config.max_label) && (
            <div className="mt-1.5 flex justify-between text-xs text-slate-600">
              <span>{config.min_label}</span>
              <span>{config.max_label}</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function ConfirmDialog({
  title,
  body,
  confirmLabel,
  busy,
  onCancel,
  onConfirm,
}: {
  title: string;
  body: React.ReactNode;
  confirmLabel: string;
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-center bg-black/60 p-4">
      <div className="w-full max-w-sm rounded-2xl border border-white/10 bg-forest-800 p-6 shadow-2xl">
        <h3 className="text-lg font-bold text-white">{title}</h3>
        <p className="mt-2 text-sm text-slate-400">{body}</p>
        <div className="mt-6 flex justify-end gap-2">
          <button
            onClick={onCancel}
            disabled={busy}
            className="rounded-xl border border-white/10 bg-white/5 px-4 py-2 text-sm font-semibold text-white transition-all hover:bg-white/10 disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            onClick={onConfirm}
            disabled={busy}
            className="inline-flex items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2 text-sm font-semibold text-rose-300 transition-all hover:bg-rose-500/20 disabled:opacity-50"
          >
            {busy && <Loader2 size={14} className="animate-spin" />}
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
