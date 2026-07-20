import { useEffect, useState } from 'react';
import { Loader2, AlertCircle, SlidersHorizontal, Check } from 'lucide-react';
import { supabase, type FeatureFlag } from '../lib/supabase';

export default function SettingsPanel() {
  const [flags, setFlags] = useState<FeatureFlag[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [savingKeys, setSavingKeys] = useState<Record<string, boolean>>({});

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    supabase
      .from('feature_flags')
      .select('*')
      .order('label', { ascending: true })
      .then(({ data, error: fetchError }) => {
        if (cancelled) return;
        if (fetchError) {
          setError(fetchError.message);
        } else {
          setFlags(data ?? []);
        }
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const toggle = async (flag: FeatureFlag) => {
    const nextEnabled = !flag.enabled;
    const prev = flags;
    // Optimistic — this is a site-wide switch admins expect to feel
    // instant; roll back and surface the error if the write fails.
    setFlags((cur) => cur.map((f) => (f.key === flag.key ? { ...f, enabled: nextEnabled } : f)));
    setSavingKeys((cur) => ({ ...cur, [flag.key]: true }));

    const { error: updateError } = await supabase
      .from('feature_flags')
      .update({ enabled: nextEnabled })
      .eq('key', flag.key);

    if (updateError) {
      setFlags(prev);
      setError(updateError.message);
    }
    setSavingKeys((cur) => ({ ...cur, [flag.key]: false }));
  };

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-white/10 bg-forest-800/40 py-20">
        <Loader2 size={28} className="animate-spin text-sky-400" />
        <p className="text-sm text-slate-400">Loading settings...</p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {error && (
        <div className="flex items-start gap-3 rounded-lg border border-rose-500/30 bg-rose-500/10 p-4">
          <AlertCircle size={18} className="mt-0.5 shrink-0 text-rose-400" />
          <p className="text-sm text-rose-200">{error}</p>
        </div>
      )}

      {flags.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-white/10 bg-forest-800/40 py-20 text-center">
          <SlidersHorizontal size={28} className="text-slate-600" />
          <p className="text-sm text-slate-400">No settings to show yet.</p>
        </div>
      ) : (
        <div className="space-y-3">
          {flags.map((flag) => (
            <div
              key={flag.key}
              className="flex items-start justify-between gap-4 rounded-2xl border border-white/10 bg-forest-800/40 p-5"
            >
              <div className="min-w-0">
                <p className="text-sm font-semibold text-white">{flag.label}</p>
                {flag.description && (
                  <p className="mt-1 text-xs text-slate-400">{flag.description}</p>
                )}
              </div>
              <button
                onClick={() => toggle(flag)}
                disabled={!!savingKeys[flag.key]}
                role="switch"
                aria-checked={flag.enabled}
                aria-label={flag.label}
                className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors disabled:opacity-60 ${
                  flag.enabled ? 'bg-emerald-500' : 'bg-white/10'
                }`}
              >
                <span
                  className={`inline-flex h-5 w-5 transform items-center justify-center rounded-full bg-white shadow-md transition-transform ${
                    flag.enabled ? 'translate-x-6' : 'translate-x-1'
                  }`}
                >
                  {savingKeys[flag.key] ? (
                    <Loader2 size={11} className="animate-spin text-forest-900" />
                  ) : flag.enabled ? (
                    <Check size={11} className="text-emerald-600" />
                  ) : null}
                </span>
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
