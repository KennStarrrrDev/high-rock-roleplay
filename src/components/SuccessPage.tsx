import { CheckCircle2, Home, MessageSquare } from 'lucide-react';

interface SuccessPageProps {
  onHome: () => void;
}

export default function SuccessPage({ onHome }: SuccessPageProps) {
  return (
    <div className="relative flex min-h-screen-safe items-center justify-center overflow-hidden bg-forest-900 pt-16">
      <div className="absolute inset-0 bg-gradient-to-b from-forest-900 via-forest-800 to-forest-900" />
      <div className="absolute left-1/2 top-1/2 h-[400px] w-[600px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-emerald-500/10 blur-[120px]" />

      <div className="relative z-10 mx-auto max-w-lg px-5 text-center sm:px-8">
        <div className="mb-8 flex justify-center">
          <div className="relative">
            <div className="absolute inset-0 animate-ping rounded-full bg-emerald-500/20" />
            <div className="relative flex h-20 w-20 items-center justify-center rounded-full bg-emerald-500/10 ring-4 ring-emerald-500/20">
              <CheckCircle2 size={40} className="text-emerald-400" />
            </div>
          </div>
        </div>

        <h1 className="text-3xl font-bold tracking-tight text-white sm:text-4xl">
          Application Submitted!
        </h1>

        <p className="mx-auto mt-4 max-w-md text-slate-400">
          Thank you for applying to join the High Rock Roleplay staff team. Your application
          has been received and will be reviewed within 3-5 days.
        </p>

        <div className="mt-8 rounded-xl border border-white/10 bg-forest-800/50 p-5 text-left">
          <h3 className="text-sm font-semibold text-white">What happens next?</h3>
          <ul className="mt-3 space-y-2.5">
            <li className="flex items-start gap-2.5 text-sm text-slate-400">
              <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-sky-500/10 text-xs font-bold text-sky-400">
                1
              </span>
              Our team reviews your application
            </li>
            <li className="flex items-start gap-2.5 text-sm text-slate-400">
              <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-sky-500/10 text-xs font-bold text-sky-400">
                2
              </span>
              If selected, you'll be invited to a short Discord interview
            </li>
            <li className="flex items-start gap-2.5 text-sm text-slate-400">
              <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-sky-500/10 text-xs font-bold text-sky-400">
                3
              </span>
              We'll DM you here on Discord with the outcome — make sure your DMs are open
            </li>
          </ul>
        </div>

        <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
          <button
            onClick={onHome}
            className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-6 py-3 text-sm font-semibold text-white transition-all hover:bg-white/10"
          >
            <Home size={18} />
            Back to Home
          </button>
          <a
            href="https://discord.gg/a6zMzyfTT7"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-2 rounded-xl bg-sky-500 px-6 py-3 text-sm font-semibold text-white shadow-lg shadow-sky-500/25 transition-all hover:bg-sky-400"
          >
            <MessageSquare size={18} />
            Join Our Discord
          </a>
        </div>
      </div>
    </div>
  );
}
