import { useEffect, useState } from 'react';
import { supabase } from './supabase';
import type { FeatureFlag } from './supabase';

// Reads every feature_flags row into a simple key -> enabled map. The
// table's SELECT policy is public (anon + authenticated), so this can
// run before the user has done anything else — there's no reason to
// gate "is applying even open right now" behind a signed-in session.
//
// Returns `loading: true` until the first fetch resolves. Callers
// should treat a flag as "on" while loading (and if the row is simply
// missing) so a slow network or a not-yet-seeded flag never quietly
// hides a feature that's supposed to default to visible — see
// isFeatureEnabled below.
export function useFeatureFlags() {
  const [flags, setFlags] = useState<Record<string, boolean>>({});
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;

    supabase
      .from('feature_flags')
      .select('key, enabled')
      .then(({ data, error }) => {
        if (cancelled) return;
        if (!error && data) {
          const map: Record<string, boolean> = {};
          for (const row of data as Pick<FeatureFlag, 'key' | 'enabled'>[]) {
            map[row.key] = row.enabled;
          }
          setFlags(map);
        }
        setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  return { flags, loading };
}

// A flag that hasn't loaded yet or doesn't exist in the table defaults
// to enabled — a missing/slow row should never silently disable a
// feature that's meant to be on by default.
export function isFeatureEnabled(
  flags: Record<string, boolean>,
  key: string,
  loading: boolean
): boolean {
  if (loading) return true;
  return flags[key] ?? true;
}
