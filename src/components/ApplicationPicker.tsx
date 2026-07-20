import { ArrowLeft, ArrowRight, ClipboardList } from 'lucide-react';
import type { ApplicationForm } from '../lib/supabase';

interface ApplicationPickerProps {
  // Always 2+ — ApplyFlow only renders this when there's an actual choice
  // to make. A single open form is auto-selected and skips straight to
  // ApplyPage instead.
  forms: ApplicationForm[];
  onSelect: (form: ApplicationForm) => void;
  onBack: () => void;
}

export default function ApplicationPicker({ forms, onSelect, onBack }: ApplicationPickerProps) {
  return (
    <div className="relative min-h-screen-safe bg-forest-900 pt-16">
      {/* Background — matches ApplyPage so the transition into it feels seamless */}
      <div className="absolute inset-0 bg-gradient-to-b from-forest-900 via-forest-800 to-forest-900" />
      <div
        className="absolute inset-0 opacity-[0.03]"
        style={{
          backgroundImage:
            'linear-gradient(rgba(255,255,255,0.5) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.5) 1px, transparent 1px)',
          backgroundSize: '64px 64px',
        }}
      />
      <div className="absolute left-1/2 top-20 h-[400px] w-[600px] -translate-x-1/2 rounded-full bg-sky-500/5 blur-[120px]" />

      <div className="relative z-10 mx-auto max-w-2xl px-5 py-12 sm:px-8">
        <div className="mb-8 text-center">
          <h1 className="text-3xl font-bold tracking-tight text-white sm:text-4xl">
            Choose an Application
          </h1>
          <p className="mt-2 text-slate-400">
            We have more than one position open right now. Pick the one you'd like to apply for.
          </p>
        </div>

        <div className="space-y-4">
          {forms.map((form) => (
            <button
              key={form.id}
              type="button"
              onClick={() => onSelect(form)}
              className="group flex w-full items-center gap-4 rounded-2xl border border-white/10 bg-forest-800/60 p-5 text-left backdrop-blur-sm transition-all hover:border-sky-500/30 hover:bg-forest-800"
            >
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-sky-500/10 ring-1 ring-sky-500/20">
                <ClipboardList size={22} className="text-sky-400" />
              </div>
              <div className="min-w-0 flex-1">
                <h2 className="text-lg font-semibold text-white">{form.name}</h2>
                {form.description && (
                  <p className="mt-1 text-sm leading-relaxed text-slate-400">{form.description}</p>
                )}
              </div>
              <ArrowRight
                size={20}
                className="shrink-0 text-slate-500 transition-all group-hover:translate-x-1 group-hover:text-sky-400"
              />
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={onBack}
          className="mt-8 inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-5 py-3 text-sm font-semibold text-white transition-all hover:bg-white/10"
        >
          <ArrowLeft size={18} />
          Home
        </button>
      </div>
    </div>
  );
}
