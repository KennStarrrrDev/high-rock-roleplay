export const DISCORD_GUILD_ID = import.meta.env.VITE_DISCORD_GUILD_ID as string;
export const TURNSTILE_SITE_KEY = import.meta.env.VITE_TURNSTILE_SITE_KEY as string;
export const DISCORD_INVITE_URL =
  (import.meta.env.VITE_DISCORD_INVITE_URL as string) || 'https://discord.gg/a6zMzyfTT7';

export type ApplicationStatus = 'pending' | 'approved' | 'denied';

export const STATUS_CONFIG: Record<ApplicationStatus, { label: string; classes: string; dot: string }> = {
  pending: {
    label: 'Pending',
    classes: 'bg-amber-500/10 text-amber-300 border-amber-500/30',
    dot: 'bg-amber-400',
  },
  approved: {
    label: 'Approved',
    classes: 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30',
    dot: 'bg-emerald-400',
  },
  denied: {
    label: 'Denied',
    classes: 'bg-rose-500/10 text-rose-300 border-rose-500/30',
    dot: 'bg-rose-400',
  },
};
