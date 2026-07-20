import { useCallback, useEffect, useRef, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { Loader2, Shield, ShieldAlert } from 'lucide-react';
import { supabase, supabaseUrl } from '../lib/supabase';
import { DISCORD_GUILD_ID, DISCORD_INVITE_URL } from '../lib/constants';

interface DiscordAuthGateProps {
  children: (session: Session, isAdmin: boolean) => React.ReactNode;
}

type GateStatus = 'checking' | 'verifying' | 'member' | 'not-member' | 'error' | 'signed-out';

// Membership/role checks are cached for a short window per user so a
// burst of page loads (or a single user reloading repeatedly) doesn't
// turn into a Discord API call every time. This still catches a kicked
// or de-roled member within ~60s — nowhere near "live" enough to matter
// for security, but resilient against traffic spikes hammering Discord's
// rate limits and locking everyone out at once.
const CACHE_TTL_MS = 60_000;

function readCache<T>(key: string): T | null {
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return null;
    const { value, timestamp } = JSON.parse(raw) as { value: T; timestamp: number };
    if (Date.now() - timestamp > CACHE_TTL_MS) return null;
    return value;
  } catch {
    return null;
  }
}

function writeCache<T>(key: string, value: T) {
  try {
    sessionStorage.setItem(key, JSON.stringify({ value, timestamp: Date.now() }));
  } catch {
    // sessionStorage unavailable (private browsing, quota, etc.) — fall
    // back to hitting the API every time; safe, just not cached.
  }
}

async function isInGuild(userId: string, providerToken: string): Promise<boolean> {
  const cacheKey = `discord_membership:${userId}`;
  const cached = readCache<boolean>(cacheKey);
  if (cached !== null) return cached;

  const res = await fetch('https://discord.com/api/users/@me/guilds', {
    headers: { Authorization: `Bearer ${providerToken}` },
  });

  if (!res.ok) {
    throw new Error(`Discord guild lookup failed (${res.status})`);
  }

  const guilds = (await res.json()) as Array<{ id: string }>;
  const member = guilds.some((g) => g.id === DISCORD_GUILD_ID);
  writeCache(cacheKey, member);
  return member;
}

// Asks our verify-admin Edge Function whether this user currently holds the
// admin role in our Discord server. The role check itself happens
// server-side (the function calls Discord with the user's token and
// consults a secret role ID we never ship to the client), so this can't be
// spoofed by editing client code. The function also syncs Supabase's
// `admins` table, which is what actually gates the staff_applications data
// via Row Level Security — this client-side result only controls whether we
// show the admin UI at all.
async function checkIsAdmin(userId: string, accessToken: string, discordToken: string): Promise<boolean> {
  const cacheKey = `discord_admin:${userId}`;
  const cached = readCache<boolean>(cacheKey);
  if (cached !== null) return cached;

  try {
    const res = await fetch(`${supabaseUrl}/functions/v1/verify-admin`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({ discordToken }),
    });

    if (!res.ok) return false;
    const data = (await res.json()) as { isAdmin?: boolean };
    const isAdmin = Boolean(data.isAdmin);
    writeCache(cacheKey, isAdmin);
    return isAdmin;
  } catch {
    return false;
  }
}


export default function DiscordAuthGate({ children }: DiscordAuthGateProps) {
  const [session, setSession] = useState<Session | null>(null);
  const [status, setStatus] = useState<GateStatus>('checking');
  const [isAdmin, setIsAdmin] = useState(false);
  const verifyingRef = useRef(false);
  // Set right before we sign out someone who isn't in the guild, so the
  // ensuing onAuthStateChange(null) doesn't clobber the 'not-member'
  // status with a generic 'signed-out' one.
  const blockedSignOutRef = useRef(false);

  const signInWithDiscord = useCallback(async () => {
    await supabase.auth.signInWithOAuth({
      provider: 'discord',
      options: {
        redirectTo: window.location.origin,
        scopes: 'identify guilds guilds.members.read',
      },
    });
  }, []);

  const runVerification = useCallback(
    async (current: Session) => {
      if (verifyingRef.current) return;
      verifyingRef.current = true;

      try {
        if (current.provider_token) {
          const member = await isInGuild(current.user.id, current.provider_token);
          if (member) {
            setStatus('member');
            // Check admin role live, in the background — don't block
            // showing the site on this.
            checkIsAdmin(current.user.id, current.access_token, current.provider_token).then(setIsAdmin);
          } else {
            setStatus('not-member');
            setIsAdmin(false);
            blockedSignOutRef.current = true;
            await supabase.auth.signOut();
          }
          return;
        }

        // No fresh Discord token on hand (e.g. session restored from a
        // previous visit) — silently re-run the Discord OAuth step to get
        // one, so we can check guild membership live rather than trusting
        // a stale result. Since the user already approved the app, Discord
        // redirects straight back without asking them anything.
        setStatus('verifying');
        await signInWithDiscord();
      } catch {
        setStatus('error');
      } finally {
        verifyingRef.current = false;
      }
    },
    [signInWithDiscord]
  );

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      if (data.session) {
        runVerification(data.session);
      } else {
        setStatus('signed-out');
      }
    });

    const { data: listener } = supabase.auth.onAuthStateChange((_event, newSession) => {
      setSession(newSession);
      if (newSession) {
        runVerification(newSession);
      } else if (blockedSignOutRef.current) {
        // This sign-out was us kicking out a non-member; keep the
        // 'not-member' status (with its Join Discord messaging) instead
        // of falling back to the generic sign-in screen.
        blockedSignOutRef.current = false;
      } else {
        setStatus('signed-out');
        setIsAdmin(false);
      }
    });

    return () => listener.subscription.unsubscribe();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (status === 'checking' || status === 'verifying') {
    return (
      <div className="fixed inset-0 z-[100] flex flex-col items-center justify-center gap-3 bg-forest-900">
        <Loader2 size={28} className="animate-spin text-sky-400" />
        {status === 'verifying' && (
          <p className="text-sm text-slate-400">Confirming your Discord membership...</p>
        )}
      </div>
    );
  }

  if (!session || status === 'not-member' || status === 'error') {
    const blocked = status === 'not-member';
    const failed = status === 'error';

    return (
      <div className="relative flex min-h-screen-safe items-center justify-center overflow-hidden bg-forest-900 px-5">
        <div className="absolute inset-0 bg-gradient-to-b from-forest-900 via-forest-800 to-forest-900" />
        <div className="absolute left-1/2 top-1/2 h-[400px] w-[600px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-sky-500/10 blur-[120px]" />

        <div className="relative z-10 w-full max-w-sm text-center">
          <div className="mb-6 flex flex-col items-center">
            <div
              className={`mb-4 inline-flex rounded-2xl p-4 ring-1 ${
                blocked
                  ? 'bg-rose-500/10 ring-rose-500/20'
                  : 'bg-sky-500/10 ring-sky-500/20'
              }`}
            >
              {blocked ? (
                <ShieldAlert size={36} className="text-rose-400" />
              ) : (
                <Shield size={36} className="text-sky-400" />
              )}
            </div>
            <h1 className="text-2xl font-bold text-white">High Rock Roleplay</h1>
            <p className="mt-2 text-sm text-slate-400">
              {blocked
                ? "You'll need to be a member of our Discord server to access the site."
                : failed
                ? "Couldn't confirm your Discord membership. Please try again."
                : 'Sign in with Discord to continue to the site.'}
            </p>
          </div>

          {blocked && (
            <a
              href={DISCORD_INVITE_URL}
              target="_blank"
              rel="noreferrer"
              className="mb-3 flex w-full items-center justify-center gap-3 rounded-lg bg-sky-500 px-5 py-3 text-sm font-semibold text-white transition-all hover:bg-sky-400 hover:shadow-lg hover:shadow-sky-500/25"
            >
              Join the Discord server
            </a>
          )}

          <button
            onClick={signInWithDiscord}
            className="flex w-full items-center justify-center gap-3 rounded-lg bg-[#5865F2] px-5 py-3 text-sm font-semibold text-white transition-all hover:bg-[#4752C4] hover:shadow-lg hover:shadow-[#5865F2]/25"
          >
            <DiscordIcon />
            {blocked ? "I've joined — try again" : 'Continue with Discord'}
          </button>
        </div>
      </div>
    );
  }

  if (status !== 'member') {
    return null;
  }

  return <>{children(session, isAdmin)}</>;
}

function DiscordIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M20.317 4.492c-1.53-.69-3.17-1.2-4.885-1.49a.075.075 0 0 0-.079.036c-.21.369-.444.85-.608 1.23a18.566 18.566 0 0 0-5.487 0 12.36 12.36 0 0 0-.617-1.23A.077.077 0 0 0 8.562 3c-1.714.29-3.354.8-4.885 1.491a.07.07 0 0 0-.032.027C.533 9.09-.32 13.555.099 17.961a.08.08 0 0 0 .031.055 20.03 20.03 0 0 0 5.993 2.98.078.078 0 0 0 .084-.026 13.83 13.83 0 0 0 1.226-1.963.074.074 0 0 0-.041-.104 13.201 13.201 0 0 1-1.872-.878.075.075 0 0 1-.008-.125c.126-.093.252-.19.372-.287a.075.075 0 0 1 .078-.01c3.927 1.764 8.18 1.764 12.061 0a.075.075 0 0 1 .079.009c.12.098.245.195.372.288a.075.075 0 0 1-.006.125c-.598.344-1.22.635-1.873.877a.075.075 0 0 0-.041.105c.36.687.772 1.341 1.225 1.962a.077.077 0 0 0 .084.028 19.963 19.963 0 0 0 6.002-2.981.076.076 0 0 0 .032-.054c.5-5.094-.838-9.52-3.549-13.442a.06.06 0 0 0-.031-.028Zm-12.6 10.79c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.418 2.157-2.418 1.21 0 2.176 1.094 2.157 2.418 0 1.334-.955 2.42-2.157 2.42Zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.418 2.157-2.418 1.21 0 2.176 1.094 2.157 2.418 0 1.334-.946 2.42-2.157 2.42Z" />
    </svg>
  );
}
