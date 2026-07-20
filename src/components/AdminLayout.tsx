import { useState, type ReactNode } from 'react';
import {
  ArrowLeft,
  Inbox,
  ListTree,
  MessageSquareText,
  Settings as SettingsIcon,
  Trash2,
  LogOut,
  Menu,
  X,
  LayoutDashboard,
  Users,
  Shield,
  Activity,
  Clock,
  Bell,
  ChevronDown,
} from 'lucide-react';

export type AdminSection =
  | 'applications'
  | 'builder'
  | 'messages'
  | 'trash'
  | 'settings'
  | 'panel'
  | 'members'
  | 'requests'
  | 'roles'
  | 'waves'
  | 'shifts'
  | 'member-activity'
  | 'leaderboard'
  | 'sessions'
  | 'reminders';

interface NavItem {
  key: AdminSection;
  label: string;
  icon: React.ElementType;
}

interface NavGroup {
  key: string;
  label: string;
  icon: React.ElementType;
  children: NavItem[];
}

const SYSTEM_ITEMS: NavItem[] = [
  { key: 'applications', label: 'Applications', icon: Inbox },
  { key: 'builder', label: 'Forms', icon: ListTree },
  { key: 'messages', label: 'Messages', icon: MessageSquareText },
  { key: 'trash', label: 'Trash', icon: Trash2 },
  { key: 'settings', label: 'Settings', icon: SettingsIcon },
];

const STAFF_ITEMS: (NavItem | NavGroup)[] = [
  { key: 'panel', label: 'Panel', icon: LayoutDashboard },
  {
    key: 'members-group',
    label: 'Members',
    icon: Users,
    children: [
      { key: 'members', label: 'Members', icon: Users },
      { key: 'requests', label: 'Requests', icon: Users },
    ],
  },
  { key: 'roles', label: 'Roles', icon: Shield },
  {
    key: 'activity-group',
    label: 'Activity',
    icon: Activity,
    children: [
      { key: 'waves', label: 'Waves', icon: Activity },
      { key: 'shifts', label: 'Shifts', icon: Activity },
      { key: 'member-activity', label: 'Member Activity', icon: Activity },
      { key: 'leaderboard', label: 'Leaderboard', icon: Activity },
    ],
  },
  { key: 'sessions', label: 'Sessions', icon: Clock },
  {
    key: 'reminders-group',
    label: 'Reminders & Actions',
    icon: Bell,
    children: [{ key: 'reminders', label: 'Reminders', icon: Bell }],
  },
];

function isGroup(item: NavItem | NavGroup): item is NavGroup {
  return 'children' in item;
}

const SECTION_META: Record<AdminSection, { title: string; description: string }> = {
  applications: {
    title: 'Applications',
    description: 'Review, accept, deny, and manage staff applications.',
  },
  builder: {
    title: 'Forms',
    description: 'Create and edit the questions applicants answer.',
  },
  messages: {
    title: 'Messages',
    description: 'Edit the Discord DMs sent when an application is approved or denied.',
  },
  settings: {
    title: 'Settings',
    description: 'Site-wide toggles that take effect immediately.',
  },
  trash: {
    title: 'Trash',
    description: 'Deleted applications. Restore them or remove them for good.',
  },
  panel: {
    title: 'Panel',
    description: 'Staff dashboard overview.',
  },
  members: {
    title: 'Members',
    description: 'Guild member list.',
  },
  requests: {
    title: 'Requests',
    description: 'Pending member requests.',
  },
  roles: {
    title: 'Roles',
    description: 'Staff roles and permissions.',
  },
  waves: {
    title: 'Waves',
    description: 'Activity waves.',
  },
  shifts: {
    title: 'Shifts',
    description: 'Staff shift schedule.',
  },
  'member-activity': {
    title: 'Member Activity',
    description: 'Member activity tracking.',
  },
  leaderboard: {
    title: 'Leaderboard',
    description: 'Activity leaderboard.',
  },
  sessions: {
    title: 'Sessions',
    description: 'Staff session logs.',
  },
  reminders: {
    title: 'Reminders',
    description: 'Reminders and scheduled actions.',
  },
};

export default function AdminLayout({
  section,
  onSectionChange,
  onBack,
  onLogout,
  pendingCount,
  trashCount,
  children,
}: {
  section: AdminSection;
  onSectionChange: (section: AdminSection) => void;
  onBack: () => void;
  onLogout: () => void;
  pendingCount?: number;
  trashCount?: number;
  children: ReactNode;
}) {
  const [mobileOpen, setMobileOpen] = useState(false);

  const badgeFor = (key: AdminSection): number | undefined => {
    if (key === 'applications') return pendingCount;
    if (key === 'trash') return trashCount;
    return undefined;
  };

  const handleSelect = (key: AdminSection) => {
    onSectionChange(key);
    setMobileOpen(false);
  };

  const meta = SECTION_META[section];

  return (
    <div className="relative min-h-screen-safe bg-forest-900">
      <div className="fixed inset-0 bg-gradient-to-b from-forest-900 via-forest-800 to-forest-900" />
      <div
        className="fixed inset-0 opacity-[0.03]"
        style={{
          backgroundImage:
            'linear-gradient(rgba(255,255,255,0.5) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.5) 1px, transparent 1px)',
          backgroundSize: '64px 64px',
        }}
      />
      <div className="fixed left-1/2 top-20 h-[400px] w-[600px] -translate-x-1/2 rounded-full bg-sky-500/5 blur-[120px]" />

      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r border-white/10 bg-forest-900/80 backdrop-blur-xl md:flex">
        <SidebarContent
          section={section}
          onSelect={handleSelect}
          onBack={onBack}
          onLogout={onLogout}
          badgeFor={badgeFor}
        />
      </aside>

      {/* Mobile top bar */}
      <div className="fixed inset-x-0 top-0 z-30 flex h-16 items-center justify-between border-b border-white/10 bg-forest-900/90 px-4 backdrop-blur-xl md:hidden">
        <button
          onClick={() => setMobileOpen(true)}
          className="rounded-lg p-2 text-slate-300 transition-colors hover:bg-white/5"
          aria-label="Open menu"
        >
          <Menu size={22} />
        </button>
        <span className="text-sm font-bold tracking-wide text-white">{meta.title}</span>
        <button
          onClick={onLogout}
          className="rounded-lg p-2 text-slate-300 transition-colors hover:bg-rose-500/10 hover:text-rose-300"
          aria-label="Lock panel"
        >
          <LogOut size={20} />
        </button>
      </div>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 md:hidden">
          <div
            className="absolute inset-0 bg-black/70 backdrop-blur-sm"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="absolute inset-y-0 left-0 flex w-72 max-w-[85vw] flex-col overflow-y-auto border-r border-white/10 bg-forest-900">
            <div className="flex items-center justify-end px-3 pt-3">
              <button
                onClick={() => setMobileOpen(false)}
                className="rounded-lg p-2 text-slate-400 transition-colors hover:bg-white/5 hover:text-white"
                aria-label="Close menu"
              >
                <X size={20} />
              </button>
            </div>
            <SidebarContent
              section={section}
              onSelect={handleSelect}
              onBack={onBack}
              onLogout={onLogout}
              badgeFor={badgeFor}
            />
          </aside>
        </div>
      )}

      {/* Main content */}
      <div className="relative z-10 pt-16 md:pl-64 md:pt-0">
        <div className="mx-auto max-w-6xl px-5 py-8 sm:px-8 sm:py-10">
          <div className="mb-8 hidden md:block">
            <h1 className="text-2xl font-bold tracking-tight text-white sm:text-3xl">
              {meta.title}
            </h1>
            <p className="mt-1 text-sm text-slate-400">{meta.description}</p>
          </div>
          {children}
        </div>
      </div>
    </div>
  );
}

function SidebarContent({
  section,
  onSelect,
  onBack,
  onLogout,
  badgeFor,
}: {
  section: AdminSection;
  onSelect: (key: AdminSection) => void;
  onBack: () => void;
  onLogout: () => void;
  badgeFor: (key: AdminSection) => number | undefined;
}) {
  const initialOpen: Record<string, boolean> = {};
  for (const item of STAFF_ITEMS) {
    if (isGroup(item)) {
      initialOpen[item.key] = item.children.some((c) => c.key === section);
    }
  }
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>(initialOpen);

  const toggleGroup = (key: string) => {
    setOpenGroups((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const renderFlatItem = (item: NavItem) => {
    const active = section === item.key;
    const badge = badgeFor(item.key);
    return (
      <button
        key={item.key}
        onClick={() => onSelect(item.key)}
        className={`flex w-full items-center gap-3 rounded-r-lg border-l-2 py-2.5 pl-3 pr-2 text-sm font-semibold transition-colors hover:bg-white/5 ${
          active ? 'border-emerald-400 text-emerald-400' : 'border-white/10 text-slate-400'
        }`}
      >
        <item.icon size={17} className={active ? 'text-emerald-400' : ''} />
        <span className="flex-1 text-left">{item.label}</span>
        {!!badge && (
          <span
            className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
              item.key === 'trash' ? 'bg-slate-500/20 text-slate-300' : 'bg-amber-500/20 text-amber-300'
            }`}
          >
            {badge}
          </span>
        )}
      </button>
    );
  };

  const renderGroup = (group: NavGroup) => {
    const open = !!openGroups[group.key];
    const groupActive = group.children.some((c) => c.key === section);
    return (
      <div key={group.key}>
        <button
          onClick={() => toggleGroup(group.key)}
          className={`flex w-full items-center gap-2 rounded-r-lg border-l-2 py-2.5 pl-3 pr-2 text-sm font-semibold transition-colors hover:bg-white/5 ${
            groupActive ? 'border-emerald-400 text-emerald-400' : 'border-white/10 text-slate-400'
          }`}
        >
          <group.icon size={17} className={groupActive ? 'text-emerald-400' : ''} />
          <span className="flex-1 text-left">{group.label}</span>
          <ChevronDown
            size={15}
            className={`text-slate-400 transition-transform ${open ? '' : '-rotate-90'}`}
          />
        </button>
        {open && (
          <div className="ml-5 mt-1 space-y-0.5 border-l border-white/10 pl-2">
            {group.children.map((child) => {
              const active = section === child.key;
              return (
                <button
                  key={child.key}
                  onClick={() => onSelect(child.key)}
                  className={`block w-full rounded-lg px-3 py-2 text-left text-sm transition-colors ${
                    active ? 'bg-emerald-400/10 font-semibold text-emerald-400' : 'text-slate-400 hover:bg-white/5 hover:text-white'
                  }`}
                >
                  {child.label}
                </button>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="flex h-full flex-col overflow-y-auto px-3 py-5">
      <div className="mb-6 px-2">
        <button
          onClick={onBack}
          className="mb-4 inline-flex items-center gap-2 text-sm font-medium text-slate-400 transition-colors hover:text-white"
        >
          <ArrowLeft size={16} />
          Back to site
        </button>
        <h1 className="text-lg font-bold tracking-tight text-white">Management Panel</h1>
      </div>

      <nav className="flex-1">
        <div className="border-t border-white/10 pt-3">
          <p className="px-3 pb-3 text-[11px] font-bold uppercase tracking-wider text-slate-500">
            System
          </p>
          <div className="space-y-1">{SYSTEM_ITEMS.map(renderFlatItem)}</div>
        </div>

        <div className="mt-3 border-t border-white/10 pt-3">
          <p className="px-3 pb-3 text-[11px] font-bold uppercase tracking-wider text-slate-500">
            Staff Dashboard
          </p>
          <div className="space-y-1">
            {STAFF_ITEMS.map((item) => (isGroup(item) ? renderGroup(item) : renderFlatItem(item)))}
          </div>
        </div>
      </nav>

      <button
        onClick={onLogout}
        className="mt-4 inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-3 py-2.5 text-sm font-semibold text-white transition-all hover:border-rose-500/30 hover:bg-rose-500/10 hover:text-rose-300"
      >
        <LogOut size={16} />
        Lock panel
      </button>
    </div>
  );
}
