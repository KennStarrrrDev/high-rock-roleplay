import { useEffect, useState } from 'react';
import { Loader2, AlertCircle, FileText, Eye, EyeOff } from 'lucide-react';
import { supabase, type ApplicationForm } from '../lib/supabase';
import DmMessageEditor from './DmMessageEditor';

// Lets an admin pick which application form's DM templates they're
// editing, then hands off to the existing per-form DmMessageEditor.
// Forms themselves are still created/renamed/deleted from the Form
// Builder — this panel only surfaces the messaging side of each one
// in a single place instead of it being buried inside each form's
// editor.
export default function MessagesPanel() {
  const [forms, setForms] = useState<ApplicationForm[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedFormId, setSelectedFormId] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    supabase
      .from('application_forms')
      .select('*')
      .order('sort_order', { ascending: true })
      .then(({ data, error: fetchError }) => {
        if (cancelled) return;
        if (fetchError) {
          setError(fetchError.message);
        } else {
          const rows = data ?? [];
          setForms(rows);
          setSelectedFormId((cur) => cur ?? rows[0]?.id ?? null);
        }
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-white/10 bg-forest-800/40 py-20">
        <Loader2 size={28} className="animate-spin text-sky-400" />
        <p className="text-sm text-slate-400">Loading forms...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex items-start gap-3 rounded-lg border border-rose-500/30 bg-rose-500/10 p-4">
        <AlertCircle size={18} className="mt-0.5 shrink-0 text-rose-400" />
        <p className="text-sm text-rose-200">{error}</p>
      </div>
    );
  }

  if (forms.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-white/10 bg-forest-800/40 py-20 text-center">
        <FileText size={28} className="text-slate-600" />
        <p className="text-sm text-slate-400">
          No forms yet. Create one in Form Builder to set up its messages.
        </p>
      </div>
    );
  }

  const selectedForm = forms.find((f) => f.id === selectedFormId) ?? forms[0];

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[240px_1fr]">
      {/* Form picker */}
      <div className="space-y-1.5">
        {forms.map((form) => {
          const active = form.id === selectedForm.id;
          return (
            <button
              key={form.id}
              onClick={() => setSelectedFormId(form.id)}
              className={`flex w-full items-center gap-2.5 rounded-xl border px-3.5 py-3 text-left text-sm font-semibold transition-all ${
                active
                  ? 'border-sky-500/30 bg-sky-500/10 text-white'
                  : 'border-white/10 bg-forest-800/40 text-slate-300 hover:border-white/20 hover:text-white'
              }`}
            >
              {form.is_open ? (
                <Eye size={15} className="shrink-0 text-emerald-400" />
              ) : (
                <EyeOff size={15} className="shrink-0 text-slate-500" />
              )}
              <span className="min-w-0 flex-1 truncate">{form.name || 'Untitled'}</span>
            </button>
          );
        })}
      </div>

      {/* Editor */}
      <div>
        <div className="mb-4">
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Editing messages for
          </p>
          <h2 className="text-lg font-bold text-white">{selectedForm.name || 'Untitled'}</h2>
        </div>
        <DmMessageEditor key={selectedForm.id} form={selectedForm} />
      </div>
    </div>
  );
}
