import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Check,
  X,
  Trash2,
  RefreshCw,
  Search,
  Lock,
  AlertCircle,
  AlertTriangle,
  Loader2,
  Inbox,
  Clock,
  StickyNote,
  RotateCcw,
  Hash,
  Gamepad2,
  Globe2,
  CalendarClock,
  UserCheck,
  ArrowUpDown,
  MessageSquareText,
} from 'lucide-react';
import {
  supabase,
  supabaseUrl,
  type StaffApplication,
  type ApplicationQuestion,
  type QuestionAnswerValue,
} from '../lib/supabase';
import { STATUS_CONFIG, type ApplicationStatus } from '../lib/constants';
import LoadingScreen from './LoadingScreen';
import FormBuilder from './FormBuilder';
import MessagesPanel from './MessagesPanel';
import SettingsPanel from './SettingsPanel';
import AdminLayout, { type AdminSection } from './AdminLayout';

interface AdminPageProps {
  onBack: () => void;
  isAdmin: boolean;
}

type FilterTab = 'all' | ApplicationStatus | 'trash';
type SortOrder = 'newest' | 'oldest';
type DateRange = 'all' | '7d' | '30d' | '90d';

const DATE_RANGE_LABELS: Record<DateRange, string> = {
  all: 'All time',
  '7d': 'Last 7 days',
  '30d': 'Last 30 days',
  '90d': 'Last 90 days',
};

// ISO cutoff for a given range, or null for "all time" (no filter applied).
function dateRangeCutoff(range: DateRange): string | null {
  if (range === 'all') return null;
  const days = range === '7d' ? 7 : range === '30d' ? 30 : 90;
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - days);
  return cutoff.toISOString();
}

// How many applications to fetch per page. Keeps the dashboard fast
// regardless of how many total applications exist, instead of pulling
// every row on every load.
const PAGE_SIZE = 50;

// Staff-dashboard sections that don't have real content yet — shown as a
// simple placeholder until each page is built out.
const BLANK_SECTIONS: AdminSection[] = [
  'panel',
  'members',
  'requests',
  'roles',
  'waves',
  'shifts',
  'member-activity',
  'leaderboard',
  'sessions',
  'reminders',
];

function ComingSoonPanel() {
  return (
    <div className="flex min-h-[300px] flex-col items-center justify-center rounded-2xl border border-white/10 bg-white/5 p-10 text-center">
      <p className="text-sm font-semibold text-white">Nothing here yet</p>
      <p className="mt-1 text-sm text-slate-400">This page is coming soon.</p>
    </div>
  );
}

export default function AdminPage({ onBack, isAdmin }: AdminPageProps) {
  if (!isAdmin) {
    return <AccessDenied onBack={onBack} />;
  }

  return (
    <Dashboard
      onLogout={() => {
        supabase.auth.signOut();
        onBack();
      }}
      onBack={onBack}
    />
  );
}

function AccessDenied({ onBack }: { onBack: () => void }) {
  return (
    <div className="relative flex min-h-screen-safe items-center justify-center overflow-hidden bg-forest-900 px-5">
      <div className="absolute inset-0 bg-gradient-to-b from-forest-900 via-forest-800 to-forest-900" />
      <div className="absolute left-1/2 top-1/2 h-[400px] w-[600px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-rose-500/10 blur-[120px]" />

      <div className="relative z-10 w-full max-w-sm text-center">
        <div className="mb-6 flex flex-col items-center">
          <div className="mb-4 inline-flex rounded-2xl bg-rose-500/10 p-4 ring-1 ring-rose-500/20">
            <Lock size={28} className="text-rose-400" />
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-white">Staff Access Only</h1>
          <p className="mt-2 text-sm text-slate-400">
            The management panel is only available to members with the staff role in
            our Discord server. If you believe this is a mistake, contact a server
            admin.
          </p>
        </div>

        <button
          onClick={onBack}
          className="mx-auto mt-2 flex items-center gap-2 text-sm font-medium text-slate-400 transition-colors hover:text-white"
        >
          <ArrowLeft size={16} />
          Back to site
        </button>
      </div>
    </div>
  );
}

// Deletes are now soft: confirming "Delete" persists deleted_at to the
// database immediately (an UPDATE, not a scheduled DELETE), so closing
// the tab right after has no effect on whether it "took". This toast is
// just a convenience — a quick Undo without navigating to the Trash tab —
// not a correctness mechanism. Its timer only hides the toast; it never
// performs or finalizes a delete.
const DELETE_TOAST_MS = 6000;

interface DeleteToast {
  app: StaffApplication;
  secondsLeft: number;
  timeoutId: number;
  intervalId: number;
}

function Dashboard({ onLogout, onBack }: { onLogout: () => void; onBack: () => void }) {
  const [applications, setApplications] = useState<StaffApplication[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [counts, setCounts] = useState({ all: 0, pending: 0, approved: 0, denied: 0, trash: 0 });
  const [error, setError] = useState<string | null>(null);
  const [noticeState, setNoticeState] = useState<string | null>(null);
  // Auto-dismisses after a few seconds — this is feedback about a
  // best-effort side effect (the DM), not something that needs to stick
  // around like a real error.
  const setNotice = (msg: string) => {
    setNoticeState(msg);
    window.setTimeout(() => setNoticeState((cur) => (cur === msg ? null : cur)), 6000);
  };
  // Top-level section of the panel, driven by the sidebar. Kept as
  // simple client-side state (not a URL param) since this is an
  // internal admin tool and doesn't need to be deep-linkable or
  // survive a refresh.
  const [section, setSection] = useState<AdminSection>('applications');
  // Status filter within the Applications section only — Trash is now
  // its own sidebar item rather than a value this can take.
  const [filter, setFilter] = useState<Exclude<FilterTab, 'trash'>>('all');
  // What the applications list is actually scoped to: the status filter
  // while in Applications, or unconditionally trashed rows while in
  // the Trash section.
  const activeFilter: FilterTab = section === 'trash' ? 'trash' : filter;
  const [sortOrder, setSortOrder] = useState<SortOrder>('newest');
  const [dateRange, setDateRange] = useState<DateRange>('all');
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [selected, setSelected] = useState<StaffApplication | null>(null);
  const [opening, setOpening] = useState(false);

  const viewApplication = (app: StaffApplication) => {
    setOpening(true);
    setTimeout(() => {
      setOpening(false);
      setSelected(app);
    }, 1500);
  };
  const [confirmDelete, setConfirmDelete] = useState<StaffApplication | null>(null);
  const [confirmPermanentDelete, setConfirmPermanentDelete] = useState<StaffApplication | null>(null);
  const [busyIds, setBusyIds] = useState<Record<string, boolean>>({});
  const [deleteToasts, setDeleteToasts] = useState<Record<string, DeleteToast>>({});

  useEffect(() => {
    const handle = window.setTimeout(() => setDebouncedQuery(query.trim()), 350);
    return () => window.clearTimeout(handle);
  }, [query]);

  // Loads one page of applications for the current status filter. Pass
  // `append: true` to fetch the next page onto the end of the existing
  // list (used by "Load more") rather than replacing it (used on first
  // load, filter change, and refresh).
  //
  // Note: this uses offset-based paging (`.range()`), so if a new
  // application comes in while an admin is mid-way through paging, the
  // offsets can drift by one page — clicking Refresh resets from the
  // top and clears that up. Fine for an admin dashboard; not something
  // to rely on for exactly-once guarantees.
  const load = async (opts?: { append?: boolean }) => {
    const append = opts?.append ?? false;
    if (append) setLoadingMore(true);
    else setLoading(true);
    setError(null);

    const from = append ? applications.length : 0;
    const to = from + PAGE_SIZE - 1;

    let queryBuilder = supabase
      .from('staff_applications')
      .select('*', { count: 'exact' })
      .order('created_at', { ascending: sortOrder === 'oldest' })
      .range(from, to);

    if (activeFilter === 'trash') {
      queryBuilder = queryBuilder.not('deleted_at', 'is', null);
    } else {
      // Every non-trash view excludes soft-deleted rows.
      queryBuilder = queryBuilder.is('deleted_at', null);
      if (activeFilter !== 'all') {
        queryBuilder = queryBuilder.eq('status', activeFilter);
      }
    }

    const cutoff = dateRangeCutoff(dateRange);
    if (cutoff) {
      queryBuilder = queryBuilder.gte('created_at', cutoff);
    }

    if (debouncedQuery) {
      // Strip characters that have special meaning in PostgREST's filter
      // syntax (comma separates OR conditions, parens group them) so a
      // search term can't accidentally break the query.
      const term = debouncedQuery.replace(/[,()]/g, '');
      if (term) {
        const escaped = `%${term}%`;
        queryBuilder = queryBuilder.or(
          `discord_username.ilike.${escaped},roblox_username.ilike.${escaped},discord_id.ilike.${escaped},roblox_id.ilike.${escaped}`
        );
      }
    }

    const { data, error: fetchError, count } = await queryBuilder;

    if (fetchError) {
      setError(fetchError.message);
    } else {
      const rows = data ?? [];
      setApplications((prev) => (append ? [...prev, ...rows] : rows));
      setHasMore(count != null ? from + rows.length < count : rows.length === PAGE_SIZE);
    }

    if (append) setLoadingMore(false);
    else setLoading(false);
  };

  // Separate, cheap `head: true` count queries per status — these don't
  // transfer any rows, just totals, so they stay fast no matter how many
  // applications exist. This is what drives the stat cards, since
  // `applications` itself is now only ever a page at a time.
  const loadCounts = async () => {
    const cutoff = dateRangeCutoff(dateRange);

    let allQ = supabase
      .from('staff_applications')
      .select('id', { count: 'exact', head: true })
      .is('deleted_at', null);
    let pendingQ = supabase
      .from('staff_applications')
      .select('id', { count: 'exact', head: true })
      .is('deleted_at', null)
      .eq('status', 'pending');
    let approvedQ = supabase
      .from('staff_applications')
      .select('id', { count: 'exact', head: true })
      .is('deleted_at', null)
      .eq('status', 'approved');
    let deniedQ = supabase
      .from('staff_applications')
      .select('id', { count: 'exact', head: true })
      .is('deleted_at', null)
      .eq('status', 'denied');
    let trashQ = supabase
      .from('staff_applications')
      .select('id', { count: 'exact', head: true })
      .not('deleted_at', 'is', null);

    if (cutoff) {
      allQ = allQ.gte('created_at', cutoff);
      pendingQ = pendingQ.gte('created_at', cutoff);
      approvedQ = approvedQ.gte('created_at', cutoff);
      deniedQ = deniedQ.gte('created_at', cutoff);
      trashQ = trashQ.gte('created_at', cutoff);
    }

    const [allRes, pendingRes, approvedRes, deniedRes, trashRes] = await Promise.all([
      allQ,
      pendingQ,
      approvedQ,
      deniedQ,
      trashQ,
    ]);

    setCounts({
      all: allRes.count ?? 0,
      pending: pendingRes.count ?? 0,
      approved: approvedRes.count ?? 0,
      denied: deniedRes.count ?? 0,
      trash: trashRes.count ?? 0,
    });
  };

  const refresh = () => {
    load();
    loadCounts();
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [section, filter, sortOrder, dateRange, debouncedQuery]);

  useEffect(() => {
    loadCounts();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dateRange]);

  const setBusy = (id: string, val: boolean) =>
    setBusyIds((prev) => ({ ...prev, [id]: val }));

  // DMs the applicant their decision via the notify-applicant Edge
  // Function. This is a best-effort side effect of updateStatus — a DM
  // failure (closed DMs, etc.) never rolls back or blocks the status
  // change that already succeeded.
  const notifyApplicant = async (id: string) => {
    const { data: sessionData } = await supabase.auth.getSession();
    const accessToken = sessionData.session?.access_token;
    if (!accessToken) return;

    try {
      const res = await fetch(`${supabaseUrl}/functions/v1/notify-applicant`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
        body: JSON.stringify({ applicationId: id }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        sent?: boolean;
        notifiedAt?: string;
        error?: string;
      };

      if (!res.ok) {
        setNotice(`Status updated, but couldn't notify the applicant (${data.error ?? 'unknown error'}).`);
        return;
      }
      if (data.sent && data.notifiedAt) {
        const notifiedAt = data.notifiedAt;
        setApplications((prev) => prev.map((a) => (a.id === id ? { ...a, notified_at: notifiedAt } : a)));
        setSelected((prev) => (prev && prev.id === id ? { ...prev, notified_at: notifiedAt } : prev));
        setNotice('Applicant notified on Discord.');
      } else {
        setNotice("Status updated, but the applicant's DMs are closed — you may want to reach out manually.");
      }
    } catch {
      setNotice("Status updated, but couldn't reach the notification service.");
    }
  };

  const updateStatus = async (app: StaffApplication, status: ApplicationStatus) => {
    if (!app.id) return;
    setBusy(app.id, true);
    const { error: updateError } = await supabase
      .from('staff_applications')
      .update({ status })
      .eq('id', app.id);

    if (!updateError) {
      const prevStatus = (app.status as ApplicationStatus) ?? 'pending';

      setApplications((prev) => {
        const updated = prev.map((a) => (a.id === app.id ? { ...a, status } : a));
        // The status tabs are now server-filtered — if this application
        // no longer matches the active tab, drop it from view instead of
        // leaving a stale row with the wrong status showing.
        if (activeFilter !== 'all' && activeFilter !== 'trash' && status !== activeFilter) {
          return updated.filter((a) => a.id !== app.id);
        }
        return updated;
      });
      setSelected((prev) => (prev && prev.id === app.id ? { ...prev, status } : prev));

      if (prevStatus !== status) {
        setCounts((prev) => ({
          ...prev,
          [prevStatus]: Math.max(0, prev[prevStatus] - 1),
          [status]: prev[status] + 1,
        }));
      }

      // Only approve/deny are real decisions worth DMing about — resetting
      // to pending isn't an outcome the applicant needs to hear about.
      if ((status === 'approved' || status === 'denied') && prevStatus !== status) {
        void notifyApplicant(app.id);
      }
    } else {
      setError(updateError.message);
    }
    setBusy(app.id, false);
  };

  const saveNotes = async (app: StaffApplication, notes: string) => {
    if (!app.id) return;
    setBusy(app.id, true);
    const { error: updateError } = await supabase
      .from('staff_applications')
      .update({ notes })
      .eq('id', app.id);

    if (!updateError) {
      setApplications((prev) =>
        prev.map((a) => (a.id === app.id ? { ...a, notes } : a))
      );
      setSelected((prev) => (prev && prev.id === app.id ? { ...prev, notes } : prev));
    } else {
      setError(updateError.message);
    }
    setBusy(app.id, false);
  };

  // Soft-deletes the row: sets deleted_at server-side right away (an
  // UPDATE the admin already has rights to). This is a real, persisted
  // write, not a scheduled one — if the tab closes a moment later, the
  // application is still in the trash, not stuck half-deleted. The list
  // is optimistically updated to match.
  const softDelete = async (app: StaffApplication) => {
    if (!app.id) return;
    const id = app.id;
    setBusy(id, true);

    const { error: updateError } = await supabase
      .from('staff_applications')
      .update({ deleted_at: new Date().toISOString() })
      .eq('id', id);

    setBusy(id, false);

    if (updateError) {
      setError(updateError.message);
      return;
    }

    const deletedStatus = (app.status as ApplicationStatus) ?? 'pending';
    setApplications((prev) => prev.filter((a) => a.id !== id));
    setSelected((prev) => (prev && prev.id === id ? null : prev));
    setConfirmDelete(null);
    setCounts((prev) => ({
      ...prev,
      all: Math.max(0, prev.all - 1),
      [deletedStatus]: Math.max(0, prev[deletedStatus] - 1),
      trash: prev.trash + 1,
    }));

    // Purely cosmetic undo toast — see DELETE_TOAST_MS comment above.
    const intervalId = window.setInterval(() => {
      setDeleteToasts((prev) => {
        const entry = prev[id];
        if (!entry) return prev;
        return { ...prev, [id]: { ...entry, secondsLeft: Math.max(0, entry.secondsLeft - 1) } };
      });
    }, 1000);
    const timeoutId = window.setTimeout(() => {
      window.clearInterval(intervalId);
      setDeleteToasts((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
    }, DELETE_TOAST_MS);
    setDeleteToasts((prev) => ({
      ...prev,
      [id]: { app, secondsLeft: Math.round(DELETE_TOAST_MS / 1000), timeoutId, intervalId },
    }));
  };

  // Restores a soft-deleted row (clears deleted_at). Used both by the
  // undo toast and by the "Restore" button in the trash view.
  const restoreApplication = async (app: StaffApplication) => {
    if (!app.id) return;
    const id = app.id;
    setBusy(id, true);

    const { error: updateError } = await supabase
      .from('staff_applications')
      .update({ deleted_at: null })
      .eq('id', id);

    setBusy(id, false);

    if (updateError) {
      setError(updateError.message);
      return;
    }

    setDeleteToasts((prev) => {
      const entry = prev[id];
      if (entry) {
        window.clearTimeout(entry.timeoutId);
        window.clearInterval(entry.intervalId);
      }
      const next = { ...prev };
      delete next[id];
      return next;
    });
    setSelected((prev) => (prev && prev.id === id ? null : prev));
    // Restored row may or may not belong in the currently active tab
    // (status filter, date range, trash) — simplest to just re-sync.
    refresh();
  };

  // Permanently removes a soft-deleted row from the database. This is
  // the only remaining hard DELETE in the app, and it's only reachable
  // from the trash view behind its own explicit confirmation.
  const permanentlyDelete = async (app: StaffApplication) => {
    if (!app.id) return;
    const id = app.id;
    setBusy(id, true);

    const { data, error: deleteError } = await supabase
      .from('staff_applications')
      .delete()
      .eq('id', id)
      .select();

    setBusy(id, false);
    setConfirmPermanentDelete(null);

    if (deleteError) {
      setError(deleteError.message);
      return;
    }
    if (!data || data.length === 0) {
      // RLS silently matches 0 rows instead of erroring when there's no
      // DELETE policy for this table yet.
      setError(
        'Delete did not go through — your Supabase project is missing the DELETE policy. Run the "add_notes_and_delete_policy" migration, then try again.'
      );
      return;
    }

    setApplications((prev) => prev.filter((a) => a.id !== id));
    setSelected((prev) => (prev && prev.id === id ? null : prev));
    setCounts((prev) => ({ ...prev, trash: Math.max(0, prev.trash - 1) }));
  };

  if (opening) {
    return <LoadingScreen message="Opening application..." />;
  }

  const showApplicationsList = section === 'applications' || section === 'trash';

  return (
    <>
      <AdminLayout
        section={section}
        onSectionChange={setSection}
        onBack={onBack}
        onLogout={onLogout}
        pendingCount={counts.pending}
        trashCount={counts.trash}
      >
        {section === 'builder' && <FormBuilder />}
        {section === 'messages' && <MessagesPanel />}
        {section === 'settings' && <SettingsPanel />}
        {BLANK_SECTIONS.includes(section) && <ComingSoonPanel />}

        {showApplicationsList && (
        <>
        <div className="mb-6 flex justify-end">
          <button
            onClick={refresh}
            disabled={loading}
            className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-4 py-2.5 text-sm font-semibold text-white transition-all hover:bg-white/10 disabled:opacity-50"
          >
            <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
            Refresh
          </button>
        </div>

        {/* Stats */}
        {section === 'applications' && (
        <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <StatCard label="Total" value={counts.all} active={filter === 'all'} onClick={() => setFilter('all')} />
          <StatCard
            label="Pending"
            value={counts.pending}
            active={filter === 'pending'}
            onClick={() => setFilter('pending')}
            dot="bg-amber-400"
          />
          <StatCard
            label="Approved"
            value={counts.approved}
            active={filter === 'approved'}
            onClick={() => setFilter('approved')}
            dot="bg-emerald-400"
          />
          <StatCard
            label="Denied"
            value={counts.denied}
            active={filter === 'denied'}
            onClick={() => setFilter('denied')}
            dot="bg-rose-400"
          />
        </div>
        )}
        {section === 'trash' && (
          <p className="mb-6 text-xs text-slate-500">
            Deleted applications land here and stay until restored or permanently deleted —
            closing this tab doesn't finish or undo a delete either way, since it's already
            saved.
          </p>
        )}

        {/* Search + sort + date range */}
        <div className="mb-2 flex flex-col gap-2 sm:flex-row">
          <div className="flex flex-1 items-center gap-2 rounded-xl border border-white/10 bg-forest-800/60 px-4 py-3">
            <Search size={18} className="text-slate-500" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search by Discord or Roblox username/ID..."
              className="w-full bg-transparent text-sm text-white placeholder-slate-500 focus:outline-none"
            />
            {query !== debouncedQuery && (
              <Loader2 size={14} className="shrink-0 animate-spin text-slate-500" />
            )}
          </div>

          <div className="flex gap-2">
            <button
              onClick={() => setSortOrder((s) => (s === 'newest' ? 'oldest' : 'newest'))}
              title="Toggle sort order"
              className="inline-flex items-center gap-2 whitespace-nowrap rounded-xl border border-white/10 bg-forest-800/60 px-4 py-3 text-sm font-medium text-slate-300 transition-all hover:border-white/20 hover:text-white"
            >
              <ArrowUpDown size={16} className="text-slate-500" />
              {sortOrder === 'newest' ? 'Newest first' : 'Oldest first'}
            </button>

            <div className="relative">
              <select
                value={dateRange}
                onChange={(e) => setDateRange(e.target.value as DateRange)}
                className="h-full appearance-none rounded-xl border border-white/10 bg-forest-800/60 py-3 pl-10 pr-9 text-sm font-medium text-slate-300 transition-all hover:border-white/20 hover:text-white focus:outline-none"
              >
                {(Object.keys(DATE_RANGE_LABELS) as DateRange[]).map((r) => (
                  <option key={r} value={r} className="bg-forest-800 text-white">
                    {DATE_RANGE_LABELS[r]}
                  </option>
                ))}
              </select>
              <CalendarClock
                size={16}
                className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-500"
              />
            </div>
          </div>
        </div>
        {(debouncedQuery || dateRange !== 'all') && (
          <p className="mb-6 text-xs text-slate-500">
            {debouncedQuery && 'Searching all applications, not just the current page.'}
            {debouncedQuery && dateRange !== 'all' && ' '}
            {dateRange !== 'all' &&
              'Stats and results below are scoped to ' + DATE_RANGE_LABELS[dateRange].toLowerCase() + '.'}
          </p>
        )}

        {/* Error */}
        {error && (
          <div className="mb-6 flex items-start gap-3 rounded-lg border border-rose-500/30 bg-rose-500/10 p-4">
            <AlertCircle size={18} className="mt-0.5 shrink-0 text-rose-400" />
            <p className="text-sm text-rose-200">{error}</p>
          </div>
        )}

        {/* Notice (DM notification feedback — not an error) */}
        {noticeState && (
          <div className="mb-6 flex items-start gap-3 rounded-lg border border-sky-500/30 bg-sky-500/10 p-4">
            <MessageSquareText size={18} className="mt-0.5 shrink-0 text-sky-400" />
            <p className="text-sm text-sky-200">{noticeState}</p>
          </div>
        )}

        {/* List */}
        {loading ? (
          <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-white/10 bg-forest-800/40 py-20">
            <Loader2 size={28} className="animate-spin text-sky-400" />
            <p className="text-sm text-slate-400">Loading applications...</p>
          </div>
        ) : applications.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-white/10 bg-forest-800/40 py-20 text-center">
            <Inbox size={28} className="text-slate-600" />
            <p className="text-sm text-slate-400">
              {section === 'trash'
                ? 'Trash is empty.'
                : counts.all === 0
                  ? 'No applications have been submitted yet.'
                  : debouncedQuery
                    ? `No applications match "${debouncedQuery}".`
                    : 'No applications match your filter.'}
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {applications.map((app) => (
              <ApplicationRow
                key={app.id}
                app={app}
                busy={!!(app.id && busyIds[app.id])}
                trashed={section === 'trash'}
                onView={() => viewApplication(app)}
                onApprove={() => updateStatus(app, 'approved')}
                onDeny={() => updateStatus(app, 'denied')}
                onReset={() => updateStatus(app, 'pending')}
                onDelete={() => setConfirmDelete(app)}
                onRestore={() => restoreApplication(app)}
                onPermanentDelete={() => setConfirmPermanentDelete(app)}
              />
            ))}

            {hasMore && (
              <div className="flex justify-center pt-2">
                <button
                  onClick={() => load({ append: true })}
                  disabled={loadingMore}
                  className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-5 py-2.5 text-sm font-semibold text-white transition-all hover:bg-white/10 disabled:opacity-50"
                >
                  {loadingMore ? (
                    <Loader2 size={16} className="animate-spin" />
                  ) : (
                    <RefreshCw size={16} />
                  )}
                  Load more
                </button>
              </div>
            )}
          </div>
        )}
        </>
        )}
      </AdminLayout>

      {showApplicationsList && selected && (
        <DetailModal
          app={selected}
          busy={!!(selected.id && busyIds[selected.id])}
          trashed={!!selected.deleted_at}
          onClose={() => setSelected(null)}
          onApprove={() => updateStatus(selected, 'approved')}
          onDeny={() => updateStatus(selected, 'denied')}
          onReset={() => updateStatus(selected, 'pending')}
          onDelete={() => setConfirmDelete(selected)}
          onRestore={() => restoreApplication(selected)}
          onPermanentDelete={() => setConfirmPermanentDelete(selected)}
          onSaveNotes={(notes) => saveNotes(selected, notes)}
        />
      )}

      {confirmDelete && (
        <ConfirmDeleteDialog
          app={confirmDelete}
          busy={!!(confirmDelete.id && busyIds[confirmDelete.id])}
          onCancel={() => setConfirmDelete(null)}
          onConfirm={() => softDelete(confirmDelete)}
        />
      )}

      {confirmPermanentDelete && (
        <PermanentDeleteDialog
          app={confirmPermanentDelete}
          busy={!!(confirmPermanentDelete.id && busyIds[confirmPermanentDelete.id])}
          onCancel={() => setConfirmPermanentDelete(null)}
          onConfirm={() => permanentlyDelete(confirmPermanentDelete)}
        />
      )}

      {Object.keys(deleteToasts).length > 0 && (
        <div className="fixed bottom-4 left-1/2 z-[110] flex w-full max-w-sm -translate-x-1/2 flex-col gap-2 px-4 sm:left-auto sm:right-4 sm:translate-x-0">
          {Object.entries(deleteToasts).map(([id, entry]) => (
            <div
              key={id}
              className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-forest-900 px-4 py-3 shadow-2xl"
            >
              <p className="text-sm text-slate-200">
                Moved <span className="font-semibold text-white">{entry.app.discord_username}</span> to
                Trash
                <span className="text-slate-500"> · {entry.secondsLeft}s</span>
              </p>
              <button
                onClick={() => restoreApplication(entry.app)}
                className="shrink-0 rounded-lg bg-white/10 px-3 py-1.5 text-xs font-semibold text-sky-300 transition-all hover:bg-white/20"
              >
                Undo
              </button>
            </div>
          ))}
        </div>
      )}
    </>
  );
}

function StatCard({
  label,
  value,
  active,
  onClick,
  dot,
}: {
  label: string;
  value: number;
  active: boolean;
  onClick: () => void;
  dot?: string;
}) {
  return (
    <button
      onClick={onClick}
      className={`rounded-2xl border p-4 text-left transition-all ${
        active
          ? 'border-sky-500/40 bg-sky-500/10'
          : 'border-white/10 bg-forest-800/50 hover:border-white/20'
      }`}
    >
      <div className="flex items-center gap-2">
        {dot && <span className={`h-2 w-2 rounded-full ${dot}`} />}
        <span className="text-xs font-medium uppercase tracking-wider text-slate-400">
          {label}
        </span>
      </div>
      <div className="mt-2 text-2xl font-bold text-white">{value}</div>
    </button>
  );
}

function StatusBadge({ status }: { status: string }) {
  const config = STATUS_CONFIG[(status as ApplicationStatus) ?? 'pending'] ?? STATUS_CONFIG.pending;
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold ${config.classes}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${config.dot}`} />
      {config.label}
    </span>
  );
}

function formatDate(iso?: string) {
  if (!iso) return 'Unknown date';
  const d = new Date(iso);
  return d.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function ApplicationRow({
  app,
  busy,
  trashed,
  onView,
  onApprove,
  onDeny,
  onReset,
  onDelete,
  onRestore,
  onPermanentDelete,
}: {
  app: StaffApplication;
  busy: boolean;
  trashed: boolean;
  onView: () => void;
  onApprove: () => void;
  onDeny: () => void;
  onReset: () => void;
  onDelete: () => void;
  onRestore: () => void;
  onPermanentDelete: () => void;
}) {
  const status = (app.status as ApplicationStatus) ?? 'pending';

  return (
    <div className="group relative overflow-hidden rounded-2xl border border-white/10 bg-forest-800/50 p-5 transition-all hover:border-white/20">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <button onClick={onView} className="flex-1 text-left">
          <div className="flex flex-wrap items-center gap-2.5">
            <h3 className="text-base font-semibold text-white">
              {app.discord_username}
            </h3>
            <StatusBadge status={status} />
          </div>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <Gamepad2 size={13} />
              {app.roblox_username}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Globe2 size={13} />
              {app.timezone}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <CalendarClock size={13} />
              {formatDate(app.created_at)}
            </span>
            {!trashed && app.reviewed_at && (
              <span className="inline-flex items-center gap-1.5">
                <UserCheck size={13} />
                Reviewed by {app.reviewed_by_discord_username ?? 'a staff member'} ·{' '}
                {formatDate(app.reviewed_at)}
              </span>
            )}
            {!trashed && (status === 'approved' || status === 'denied') && (
              <span
                className={`inline-flex items-center gap-1.5 ${
                  app.notified_at ? 'text-sky-300/80' : 'text-slate-500'
                }`}
              >
                <MessageSquareText size={13} />
                {app.notified_at ? `Notified · ${formatDate(app.notified_at)}` : 'Not yet notified'}
              </span>
            )}
            {trashed && app.deleted_at && (
              <span className="inline-flex items-center gap-1.5 text-rose-300/80">
                <Trash2 size={13} />
                Deleted by {app.deleted_by_discord_username ?? 'a staff member'} ·{' '}
                {formatDate(app.deleted_at)}
              </span>
            )}
          </div>
        </button>

        <div className="flex items-center gap-2">
          {busy ? (
            <Loader2 size={18} className="animate-spin text-sky-400" />
          ) : trashed ? (
            <>
              <ActionIconButton
                label="Restore"
                onClick={onRestore}
                className="hover:border-sky-500/40 hover:bg-sky-500/10 hover:text-sky-300"
              >
                <RotateCcw size={16} />
              </ActionIconButton>
              <ActionIconButton
                label="Delete forever"
                onClick={onPermanentDelete}
                className="hover:border-rose-500/40 hover:bg-rose-500/10 hover:text-rose-300"
              >
                <Trash2 size={16} />
              </ActionIconButton>
            </>
          ) : (
            <>
              {status !== 'approved' && (
                <ActionIconButton
                  label="Approve"
                  onClick={onApprove}
                  className="hover:border-emerald-500/40 hover:bg-emerald-500/10 hover:text-emerald-300"
                >
                  <Check size={16} />
                </ActionIconButton>
              )}
              {status !== 'denied' && (
                <ActionIconButton
                  label="Deny"
                  onClick={onDeny}
                  className="hover:border-rose-500/40 hover:bg-rose-500/10 hover:text-rose-300"
                >
                  <X size={16} />
                </ActionIconButton>
              )}
              {status !== 'pending' && (
                <ActionIconButton label="Reset to pending" onClick={onReset}>
                  <RotateCcw size={16} />
                </ActionIconButton>
              )}
              <ActionIconButton
                label="Delete"
                onClick={onDelete}
                className="hover:border-rose-500/40 hover:bg-rose-500/10 hover:text-rose-300"
              >
                <Trash2 size={16} />
              </ActionIconButton>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function ActionIconButton({
  children,
  label,
  onClick,
  className = '',
}: {
  children: React.ReactNode;
  label: string;
  onClick: () => void;
  className?: string;
}) {
  return (
    <button
      onClick={onClick}
      title={label}
      aria-label={label}
      className={`inline-flex h-9 w-9 items-center justify-center rounded-lg border border-white/10 bg-white/5 text-slate-300 transition-all hover:text-white ${className}`}
    >
      {children}
    </button>
  );
}

function DetailModal({
  app,
  busy,
  trashed,
  onClose,
  onApprove,
  onDeny,
  onReset,
  onDelete,
  onRestore,
  onPermanentDelete,
  onSaveNotes,
}: {
  app: StaffApplication;
  busy: boolean;
  trashed: boolean;
  onClose: () => void;
  onApprove: () => void;
  onDeny: () => void;
  onReset: () => void;
  onDelete: () => void;
  onRestore: () => void;
  onPermanentDelete: () => void;
  onSaveNotes: (notes: string) => void | Promise<void>;
}) {
  const [notes, setNotes] = useState(app.notes ?? '');
  const [lastSaved, setLastSaved] = useState(app.notes ?? '');
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved'>('idle');
  const status = (app.status as ApplicationStatus) ?? 'pending';
  const dirty = notes !== lastSaved;

  // Reset editing state only when switching to a different application —
  // once we're editing notes for this app, we're the source of truth for
  // `notes` until it's saved, so we don't want an unrelated re-render
  // (e.g. approving/denying) to clobber what's being typed.
  useEffect(() => {
    setNotes(app.notes ?? '');
    setLastSaved(app.notes ?? '');
    setSaveState('idle');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [app.id]);

  const doSave = async (value: string) => {
    setSaveState('saving');
    await onSaveNotes(value);
    setLastSaved(value);
    setSaveState('saved');
  };

  // Auto-save 1.2s after the reviewer stops typing, so a note isn't lost
  // just because they navigated away without clicking "Save Notes".
  useEffect(() => {
    if (notes === lastSaved) return;
    const handle = window.setTimeout(() => {
      void doSave(notes);
    }, 1200);
    return () => window.clearTimeout(handle);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [notes]);

  const handleSaveNotes = () => {
    void doSave(notes);
  };

  const handleClose = () => {
    // Flush any unsaved edit immediately instead of waiting on the debounce
    // — otherwise closing right after typing could still lose the note.
    if (dirty) void onSaveNotes(notes);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
      <div className="max-h-modal-safe w-full max-w-2xl overflow-y-auto rounded-2xl border border-white/10 bg-forest-900 shadow-2xl">
        {/* Header */}
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-white/10 bg-forest-900/95 px-6 py-4 backdrop-blur-sm">
          <div>
            <div className="flex items-center gap-2.5">
              <h2 className="text-lg font-bold text-white">{app.discord_username}</h2>
              <StatusBadge status={status} />
            </div>
            <p className="mt-0.5 text-xs text-slate-500">
              Submitted {formatDate(app.created_at)}
              {!trashed && app.reviewed_at && (
                <>
                  {' '}
                  · Reviewed by{' '}
                  <span className="text-slate-400">
                    {app.reviewed_by_discord_username ?? 'a staff member'}
                  </span>{' '}
                  on {formatDate(app.reviewed_at)}
                </>
              )}
              {trashed && app.deleted_at && (
                <>
                  {' '}
                  ·{' '}
                  <span className="text-rose-300/80">
                    Deleted by {app.deleted_by_discord_username ?? 'a staff member'} on{' '}
                    {formatDate(app.deleted_at)}
                  </span>
                </>
              )}
            </p>
            {!trashed && (status === 'approved' || status === 'denied') && (
              <p
                className={`mt-1 flex items-center gap-1.5 text-xs ${
                  app.notified_at ? 'text-sky-300/80' : 'text-slate-500'
                }`}
              >
                <MessageSquareText size={12} />
                {app.notified_at
                  ? `Notified applicant on Discord · ${formatDate(app.notified_at)}`
                  : "Not yet notified — applicant's DMs may be closed"}
              </p>
            )}
          </div>
          <button
            onClick={handleClose}
            className="rounded-lg p-2 text-slate-400 transition-colors hover:bg-white/5 hover:text-white"
            aria-label="Close"
          >
            <X size={20} />
          </button>
        </div>

        <div className="space-y-6 px-6 py-6">
          {/* Identity — always fixed, regardless of form: these come from
              the applicant's Discord session / the consent checkbox, not
              from any answerable question. */}
          <Section title="Applicant Details">
            <div className="grid gap-4 sm:grid-cols-2">
              <DetailField icon={Hash} label="Discord Username" value={app.discord_username} />
              <DetailField icon={Hash} label="Discord ID" value={app.discord_id} />
              {!app.form_id && (
                <>
                  <DetailField icon={Gamepad2} label="Roblox Username" value={app.roblox_username} />
                  <DetailField icon={Gamepad2} label="Roblox ID" value={app.roblox_id} />
                  <DetailField icon={Globe2} label="Gender" value={app.gender} />
                  <DetailField icon={Globe2} label="Timezone" value={app.timezone} />
                  <DetailField icon={Clock} label="Weekly Availability" value={app.weekly_hours} />
                </>
              )}
              <DetailField
                icon={Check}
                label="Age Confirmed (13+)"
                value={app.age_confirmed ? 'Yes' : 'No'}
              />
            </div>
          </Section>

          {/* Everything else the applicant answered. If this application
              was submitted against a form (the normal case), render
              whatever questions that form actually has, in order — a
              form's questions can change over time, so this is fetched
              live rather than assumed to match any fixed shape. Older
              rows with no form_id fall back to the original fixed
              fields so nothing already submitted goes blank. */}
          {app.form_id ? (
            <DynamicAnswers formId={app.form_id} answers={app.answers} />
          ) : (
            <>
              <Section title="Why they want to join">
                <p className="whitespace-pre-wrap rounded-lg border border-white/10 bg-forest-800/50 p-4 text-sm leading-relaxed text-slate-300">
                  {app.why_join}
                </p>
              </Section>

              <Section title="Prior experience">
                <p className="whitespace-pre-wrap rounded-lg border border-white/10 bg-forest-800/50 p-4 text-sm leading-relaxed text-slate-300">
                  {app.prior_experience}
                </p>
              </Section>

              <Section title="Scenario response">
                <p className="whitespace-pre-wrap rounded-lg border border-white/10 bg-forest-800/50 p-4 text-sm leading-relaxed text-slate-300">
                  {app.scenario_response}
                </p>
              </Section>

              {app.additional_info && (
                <Section title="Additional info">
                  <p className="whitespace-pre-wrap rounded-lg border border-white/10 bg-forest-800/50 p-4 text-sm leading-relaxed text-slate-300">
                    {app.additional_info}
                  </p>
                </Section>
              )}
            </>
          )}

          {/* Staff notes */}
          <Section title="Staff Notes" icon={StickyNote}>
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={4}
              placeholder="Add internal notes about this applicant (not visible to them)..."
              className="w-full rounded-lg border border-white/10 bg-forest-800/80 px-4 py-3 text-sm text-white placeholder-slate-500 transition-colors focus:border-sky-500/50 focus:outline-none focus:ring-2 focus:ring-sky-500/20"
            />
            <div className="mt-2 flex items-center gap-3">
              <button
                onClick={handleSaveNotes}
                disabled={busy || !dirty}
                className="inline-flex items-center gap-2 rounded-lg bg-white/10 px-4 py-2 text-xs font-semibold text-white transition-all hover:bg-white/20 disabled:opacity-50"
              >
                {saveState === 'saving' ? (
                  <Loader2 size={14} className="animate-spin" />
                ) : (
                  <StickyNote size={14} />
                )}
                Save Notes
              </button>
              <span
                className={`text-xs ${
                  saveState === 'saved' && !dirty ? 'text-emerald-400' : 'text-slate-500'
                }`}
              >
                {saveState === 'saving'
                  ? 'Saving…'
                  : dirty
                    ? 'Unsaved changes — autosaves shortly'
                    : saveState === 'saved'
                      ? 'All changes saved'
                      : ''}
              </span>
            </div>
          </Section>
        </div>

        {/* Footer actions */}
        <div className="sticky bottom-0 flex flex-wrap items-center justify-between gap-3 border-t border-white/10 bg-forest-900/95 px-6 py-4 backdrop-blur-sm">
          {trashed ? (
            <button
              onClick={onPermanentDelete}
              disabled={busy}
              className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-4 py-2.5 text-sm font-semibold text-rose-300 transition-all hover:border-rose-500/40 hover:bg-rose-500/10 disabled:opacity-50"
            >
              <Trash2 size={16} />
              Delete forever
            </button>
          ) : (
            <button
              onClick={onDelete}
              className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-4 py-2.5 text-sm font-semibold text-rose-300 transition-all hover:border-rose-500/40 hover:bg-rose-500/10"
            >
              <Trash2 size={16} />
              Delete
            </button>
          )}

          <div className="flex items-center gap-2">
            {trashed ? (
              <button
                onClick={onRestore}
                disabled={busy}
                className="inline-flex items-center gap-2 rounded-xl bg-sky-500 px-5 py-2.5 text-sm font-semibold text-white shadow-lg shadow-sky-500/25 transition-all hover:bg-sky-400 disabled:opacity-50"
              >
                <RotateCcw size={16} />
                Restore
              </button>
            ) : (
              <>
                {status !== 'pending' && (
                  <button
                    onClick={onReset}
                    disabled={busy}
                    className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-4 py-2.5 text-sm font-semibold text-white transition-all hover:bg-white/10 disabled:opacity-50"
                  >
                    <RotateCcw size={16} />
                    Reset
                  </button>
                )}
                {status !== 'denied' && (
                  <button
                    onClick={onDeny}
                    disabled={busy}
                    className="inline-flex items-center gap-2 rounded-xl bg-rose-500 px-5 py-2.5 text-sm font-semibold text-white shadow-lg shadow-rose-500/25 transition-all hover:bg-rose-400 disabled:opacity-50"
                  >
                    <X size={16} />
                    Deny
                  </button>
                )}
                {status !== 'approved' && (
                  <button
                    onClick={onApprove}
                    disabled={busy}
                    className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-5 py-2.5 text-sm font-semibold text-white shadow-lg shadow-emerald-500/25 transition-all hover:bg-emerald-400 disabled:opacity-50"
                  >
                    <Check size={16} />
                    Approve
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

// Icons for the compact answer grid, keyed by question type. Deliberately
// reuses icons already imported for other parts of the panel rather than
// pulling in a whole second icon set just for this.
const QUESTION_TYPE_ICON: Record<ApplicationQuestion['type'], React.ElementType> = {
  short_text: Hash,
  paragraph: StickyNote,
  multiple_choice: Check,
  checkboxes: Check,
  dropdown: Globe2,
  scale: ArrowUpDown,
};

// Renders a question's stored answer as display text. Unanswered
// (undefined/null/empty) comes back as '' so callers can swap in their
// own "not answered" copy instead of showing a blank box.
function formatAnswer(question: ApplicationQuestion, value: QuestionAnswerValue | undefined): string {
  if (value === undefined || value === null || value === '') return '';

  if (question.type === 'checkboxes') {
    return Array.isArray(value) ? value.join(', ') : String(value);
  }

  if (question.type === 'scale') {
    const num = typeof value === 'number' ? value : Number(value);
    if (Number.isNaN(num)) return String(value);
    const { max, min_label, max_label } = question.config;
    const range = max != null ? ` / ${max}` : '';
    const labels =
      min_label || max_label ? ` (${[min_label, max_label].filter(Boolean).join(' – ')})` : '';
    return `${num}${range}${labels}`;
  }

  return String(value);
}

// Fetches the live question list for the form this application was
// submitted against, then renders each one with its stored answer.
// Fetched live (not assumed from the answers object alone) because a
// form's questions — their labels, order, even whether they still
// exist — can change after an application was submitted; this always
// reflects the form as it stands today.
function DynamicAnswers({
  formId,
  answers,
}: {
  formId: string;
  answers: Record<string, QuestionAnswerValue> | null | undefined;
}) {
  const [questions, setQuestions] = useState<ApplicationQuestion[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    supabase
      .from('application_questions')
      .select('*')
      .eq('form_id', formId)
      .order('sort_order', { ascending: true })
      .then(({ data, error: fetchError }) => {
        if (cancelled) return;
        if (fetchError) {
          setError(fetchError.message);
        } else {
          setQuestions(data ?? []);
        }
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [formId]);

  if (loading) {
    return (
      <div className="flex justify-center py-8">
        <Loader2 size={20} className="animate-spin text-sky-400" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex items-start gap-3 rounded-lg border border-rose-500/30 bg-rose-500/10 p-4">
        <AlertCircle size={18} className="mt-0.5 shrink-0 text-rose-400" />
        <p className="text-sm text-rose-200">Couldn't load this form's questions: {error}</p>
      </div>
    );
  }

  if (questions.length === 0) {
    return (
      <p className="text-sm text-slate-500">
        This application's form no longer has any questions.
      </p>
    );
  }

  // Short answers (single line, a choice, a rating) read better grouped
  // in a compact grid; long free-text answers get their own full-width
  // block, same as the fixed layout did for why_join/prior_experience/etc.
  const compact = questions.filter((q) => q.type !== 'paragraph');
  const long = questions.filter((q) => q.type === 'paragraph');

  return (
    <>
      {compact.length > 0 && (
        <Section title="Answers">
          <div className="grid gap-4 sm:grid-cols-2">
            {compact.map((q) => (
              <DetailField
                key={q.id}
                icon={QUESTION_TYPE_ICON[q.type]}
                label={q.label}
                value={formatAnswer(q, answers?.[q.id]) || 'Not answered'}
              />
            ))}
          </div>
        </Section>
      )}
      {long.map((q) => (
        <Section key={q.id} title={q.label}>
          <p className="whitespace-pre-wrap rounded-lg border border-white/10 bg-forest-800/50 p-4 text-sm leading-relaxed text-slate-300">
            {formatAnswer(q, answers?.[q.id]) || 'No response provided.'}
          </p>
        </Section>
      ))}
    </>
  );
}

function Section({
  title,
  icon: Icon,
  children,
}: {
  title: string;
  icon?: React.ElementType;
  children: React.ReactNode;
}) {
  return (
    <div>
      <div className="mb-2.5 flex items-center gap-2">
        {Icon && <Icon size={14} className="text-sky-400" />}
        <h3 className="text-xs font-semibold uppercase tracking-wider text-sky-400">
          {title}
        </h3>
      </div>
      {children}
    </div>
  );
}

function DetailField({
  icon: Icon,
  label,
  value,
}: {
  icon: React.ElementType;
  label: string;
  value: string;
}) {
  return (
    <div className="rounded-lg border border-white/10 bg-forest-800/50 p-3">
      <div className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-slate-500">
        <Icon size={12} />
        {label}
      </div>
      <div className="mt-1 truncate text-sm font-medium text-white" title={value}>
        {value}
      </div>
    </div>
  );
}

function ConfirmDeleteDialog({
  app,
  busy,
  onCancel,
  onConfirm,
}: {
  app: StaffApplication;
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
      <div className="w-full max-w-sm rounded-2xl border border-white/10 bg-forest-900 p-6 shadow-2xl">
        <div className="mb-4 inline-flex rounded-xl bg-rose-500/10 p-3 ring-1 ring-rose-500/20">
          <AlertTriangle size={22} className="text-rose-400" />
        </div>
        <h3 className="text-lg font-semibold text-white">Delete application?</h3>
        <p className="mt-2 text-sm text-slate-400">
          This will move the application from{' '}
          <span className="font-medium text-slate-300">{app.discord_username}</span> to Trash.
          You can restore it anytime from there, or delete it forever when you're sure.
        </p>
        <div className="mt-6 flex items-center justify-end gap-3">
          <button
            onClick={onCancel}
            disabled={busy}
            className="rounded-xl border border-white/10 bg-white/5 px-4 py-2.5 text-sm font-semibold text-white transition-all hover:bg-white/10 disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            onClick={onConfirm}
            disabled={busy}
            className="inline-flex items-center gap-2 rounded-xl bg-rose-500 px-5 py-2.5 text-sm font-semibold text-white shadow-lg shadow-rose-500/25 transition-all hover:bg-rose-400 disabled:opacity-50"
          >
            {busy ? <Loader2 size={16} className="animate-spin" /> : <Trash2 size={16} />}
            Delete
          </button>
        </div>
      </div>
    </div>
  );
}

function PermanentDeleteDialog({
  app,
  busy,
  onCancel,
  onConfirm,
}: {
  app: StaffApplication;
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
      <div className="w-full max-w-sm rounded-2xl border border-white/10 bg-forest-900 p-6 shadow-2xl">
        <div className="mb-4 inline-flex rounded-xl bg-rose-500/10 p-3 ring-1 ring-rose-500/20">
          <AlertTriangle size={22} className="text-rose-400" />
        </div>
        <h3 className="text-lg font-semibold text-white">Delete forever?</h3>
        <p className="mt-2 text-sm text-slate-400">
          This permanently deletes the application from{' '}
          <span className="font-medium text-slate-300">{app.discord_username}</span>. There's no
          Trash for this one — it can't be undone.
        </p>
        <div className="mt-6 flex items-center justify-end gap-3">
          <button
            onClick={onCancel}
            disabled={busy}
            className="rounded-xl border border-white/10 bg-white/5 px-4 py-2.5 text-sm font-semibold text-white transition-all hover:bg-white/10 disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            onClick={onConfirm}
            disabled={busy}
            className="inline-flex items-center gap-2 rounded-xl bg-rose-500 px-5 py-2.5 text-sm font-semibold text-white shadow-lg shadow-rose-500/25 transition-all hover:bg-rose-400 disabled:opacity-50"
          >
            {busy ? <Loader2 size={16} className="animate-spin" /> : <Trash2 size={16} />}
            Delete forever
          </button>
        </div>
      </div>
    </div>
  );
}
