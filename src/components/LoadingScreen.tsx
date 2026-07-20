import { Loader2, Shield } from 'lucide-react';

interface LoadingScreenProps {
  message?: string;
}

export default function LoadingScreen({ message = 'Preparing your application...' }: LoadingScreenProps) {
  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-forest-900">
      <div className="flex flex-col items-center gap-6">
        <div className="relative">
          <div className="absolute inset-0 animate-ping rounded-full bg-sky-500/20" />
          <div className="relative flex h-20 w-20 items-center justify-center rounded-2xl bg-sky-500/10 ring-1 ring-sky-500/30">
            <Shield size={36} className="text-sky-400" />
          </div>
        </div>

        <div className="flex items-center gap-3">
          <Loader2 size={20} className="animate-spin text-sky-400" />
          <span className="text-lg font-medium text-slate-300">{message}</span>
        </div>

        <div className="h-1 w-48 overflow-hidden rounded-full bg-white/10">
          <div className="h-full w-1/3 animate-[loading_1.2s_ease-in-out_infinite] rounded-full bg-sky-500" />
        </div>
      </div>

      <style>{`
        @keyframes loading {
          0% { transform: translateX(-100%); }
          100% { transform: translateX(300%); }
        }
      `}</style>
    </div>
  );
}
