import { Menu, X, LogOut } from 'lucide-react';
import { useState } from 'react';
import type { User } from '@supabase/supabase-js';

interface NavbarProps {
  onNavigate: (page: 'home' | 'apply') => void;
  currentPage: 'home' | 'apply';
  discordUser?: User;
  onSignOut?: () => void;
}

export default function Navbar({ onNavigate, currentPage, discordUser, onSignOut }: NavbarProps) {
  const [open, setOpen] = useState(false);

  const discordName =
    discordUser?.user_metadata?.full_name ||
    discordUser?.user_metadata?.name ||
    discordUser?.user_metadata?.custom_claims?.global_name ||
    'Member';
  const discordAvatar = discordUser?.user_metadata?.avatar_url as string | undefined;

  return (
    <header className="fixed top-0 left-0 right-0 z-50 border-b border-white/5 bg-forest-900/80 backdrop-blur-xl">
      <nav className="flex h-16 w-full items-center justify-between px-5 sm:px-8">
        <button
          onClick={() => onNavigate('home')}
          className="flex items-center gap-3 transition-opacity hover:opacity-90"
        >
          <img
            src="/Highrock_No_Background_OFL.png"
            alt="High Rock Roleplay"
            className="h-9 w-9 object-contain"
          />
          <div className="flex flex-col items-start leading-none">
            <span className="text-sm font-bold tracking-wide text-white">HIGH ROCK</span>
            <span className="text-[10px] font-medium uppercase tracking-[0.2em] text-sky-400/80">
              Roleplay
            </span>
          </div>
        </button>

        <div className="hidden items-center gap-1 md:flex">
          <NavLink active={currentPage === 'home'} onClick={() => onNavigate('home')}>
            Home
          </NavLink>
          <NavLink active={currentPage === 'apply'} onClick={() => onNavigate('apply')}>
            Apply
          </NavLink>
          <a
            href="https://discord.gg/a6zMzyfTT7"
            target="_blank"
            rel="noreferrer"
            className="ml-2 rounded-lg bg-sky-500 px-4 py-2 text-sm font-semibold text-white transition-all hover:bg-sky-400 hover:shadow-lg hover:shadow-sky-500/25"
          >
            Join Discord
          </a>

          {discordUser && (
            <div className="ml-2 flex items-center gap-2 rounded-lg border border-white/10 bg-white/5 py-1 pl-1.5 pr-2">
              {discordAvatar ? (
                <img src={discordAvatar} alt={discordName} className="h-6 w-6 rounded-full" />
              ) : (
                <div className="h-6 w-6 rounded-full bg-sky-500/30" />
              )}
              <span className="max-w-[100px] truncate text-xs font-medium text-slate-200">
                {discordName}
              </span>
              <button
                onClick={onSignOut}
                aria-label="Sign out"
                className="text-slate-400 transition-colors hover:text-white"
              >
                <LogOut size={14} />
              </button>
            </div>
          )}
        </div>

        <button
          onClick={() => setOpen(!open)}
          className="rounded-lg p-2 text-slate-300 transition-colors hover:bg-white/5 md:hidden"
          aria-label="Toggle menu"
        >
          {open ? <X size={22} /> : <Menu size={22} />}
        </button>
      </nav>

      {open && (
        <div className="border-t border-white/5 bg-forest-900/95 px-5 py-4 md:hidden">
          <div className="flex flex-col gap-2">
            <button
              onClick={() => {
                onNavigate('home');
                setOpen(false);
              }}
              className="rounded-lg px-4 py-2.5 text-left text-sm font-medium text-slate-300 transition-colors hover:bg-white/5"
            >
              Home
            </button>
            <button
              onClick={() => {
                onNavigate('apply');
                setOpen(false);
              }}
              className="rounded-lg px-4 py-2.5 text-left text-sm font-medium text-slate-300 transition-colors hover:bg-white/5"
            >
              Apply
            </button>
            <a
              href="https://discord.gg/a6zMzyfTT7"
              target="_blank"
              rel="noreferrer"
              className="mt-2 rounded-lg bg-sky-500 px-4 py-2.5 text-center text-sm font-semibold text-white"
            >
              Join Discord
            </a>
            {discordUser && (
              <button
                onClick={onSignOut}
                className="mt-1 flex items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-medium text-slate-300 transition-colors hover:bg-white/5"
              >
                <LogOut size={14} />
                Sign out ({discordName})
              </button>
            )}
          </div>
        </div>
      )}
    </header>
  );
}

function NavLink({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      className={`rounded-lg px-4 py-2 text-sm font-medium transition-colors ${
        active ? 'text-white' : 'text-white/70 hover:text-white'
      }`}
    >
      {children}
    </button>
  );
}
