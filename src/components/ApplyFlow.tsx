import { useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { AlertCircle, Loader2, RotateCw } from 'lucide-react';
import { supabase, type ApplicationForm } from '../lib/supabase';
import ApplyPage from './ApplyPage';
import ApplicationPicker from './ApplicationPicker';

interface ApplyFlowProps {
  session: Session;
  applicationsOpen: boolean;
  onSuccess: () => void;
  onBack: () => void;
}

// Sits in front of ApplyPage and decides what the applicant sees first:
//   - applications closed (global flag off)               -> ApplyPage's closed state
//   - flag on, but zero forms currently open               -> same closed state
//   - flag on, exactly one form open                       -> straight into ApplyPage (today's behavior)
//   - flag on, 2+ forms open                                -> ApplicationPicker, then ApplyPage
export default function ApplyFlow({ session, applicationsOpen, onSuccess, onBack }: ApplyFlowProps) {
  const [forms, setForms] = useState<ApplicationForm[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [fetchToken, setFetchToken] = useState(0);
  const [selectedForm, setSelectedForm] = useState<ApplicationForm | null>(null);

  useEffect(() => {
    if (!applicationsOpen) return;

    let cancelled = false;
    setForms(null);
    setError(null);

    supabase
      .from('application_forms')
      .select('*')
      .eq('is_open', true)
      .order('sort_order', { ascending: true })
      .then(({ data, error: fetchError }) => {
        if (cancelled) return;
        if (fetchError) {
          setError(fetchError.message);
          setForms([]);
        } else {
          setForms(data ?? []);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [applicationsOpen, fetchToken]);

  // Auto-pick the only open form once it's loaded, so a single-application
  // guild never sees a picker with one option — that behavior is preserved
  // exactly as it worked before this flow existed.
  useEffect(() => {
    if (forms && forms.length === 1 && !selectedForm) {
      setSelectedForm(forms[0]);
    }
  }, [forms, selectedForm]);

  // Applications are closed globally, or there simply aren't any open
  // forms right now — both read to the applicant as "closed".
  if (!applicationsOpen || (forms && forms.length === 0 && !error)) {
    return <ApplyPage session={session} applicationsOpen={false} onSuccess={onSuccess} onBack={onBack} />;
  }

  if (selectedForm) {
    return (
      <ApplyPage
        session={session}
        applicationsOpen
        form={selectedForm}
        onSuccess={onSuccess}
        onBack={() => {
          // Only send them back to the picker if there was ever a choice
          // to make — a single-form applicant never saw one, so "Back"
          // should behave exactly as it always has and go straight home.
          if ((forms?.length ?? 0) > 1) {
            setSelectedForm(null);
          } else {
            onBack();
          }
        }}
      />
    );
  }

  if (error) {
    return (
      <div className="relative flex min-h-screen-safe items-center justify-center bg-forest-900 px-5 pt-16">
        <div className="relative z-10 mx-auto max-w-md text-center">
          <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-full bg-rose-500/10">
            <AlertCircle className="h-7 w-7 text-rose-300" />
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-white">
            Couldn't load applications
          </h1>
          <p className="mt-2 text-slate-400">{error}</p>
          <div className="mt-8 flex items-center justify-center gap-3">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-2 rounded-lg border border-white/10 bg-white/5 px-5 py-2.5 text-sm font-semibold text-white hover:bg-white/10"
            >
              Home
            </button>
            <button
              type="button"
              onClick={() => setFetchToken((t) => t + 1)}
              className="inline-flex items-center gap-2 rounded-lg bg-sky-500 px-5 py-2.5 text-sm font-semibold text-white hover:bg-sky-400"
            >
              <RotateCw className="h-4 w-4" />
              Try again
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (forms && forms.length > 1) {
    return <ApplicationPicker forms={forms} onSelect={setSelectedForm} onBack={onBack} />;
  }

  // Still loading (or a single form that hasn't finished auto-selecting yet).
  return (
    <div className="flex min-h-screen-safe items-center justify-center bg-forest-900 pt-16">
      <div className="flex items-center gap-3">
        <Loader2 size={20} className="animate-spin text-sky-400" />
        <span className="text-lg font-medium text-slate-300">Loading applications...</span>
      </div>
    </div>
  );
}
