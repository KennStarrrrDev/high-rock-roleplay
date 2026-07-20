import { useEffect, useState } from 'react';
import {
  Shield,
  Users,
  Scale,
  Zap,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  CheckCircle2,
  Clock,
  MessageSquare,
  ScrollText,
} from 'lucide-react';

const HERO_IMAGES = [
  '/hero-images/1.jpg',
  '/hero-images/2.jpg',
  '/hero-images/3.jpg',
  '/hero-images/4.jpg',
  '/hero-images/5.jpg',
  '/hero-images/6.jpg',
  '/hero-images/7.jpg',
  '/hero-images/8.jpg',
];

const SLIDE_LABELS = ['Welcome', 'Roles', 'Why Join', 'How It Works', 'Get Started'];

interface HomePageProps {
  onApply: () => void;
  onAdmin?: () => void;
}

export default function HomePage({ onApply, onAdmin }: HomePageProps) {
  const [index, setIndex] = useState(0);

  const slides = [
    <HeroSlide onApply={onApply} />,
    <RolesSlide />,
    <WhyJoinSlide />,
    <ProcessSlide />,
    <CtaSlide onApply={onApply} onAdmin={onAdmin} />,
  ];
  const isFirst = index === 0;
  const isLast = index === slides.length - 1;

  const goNext = () => setIndex((i) => Math.min(i + 1, slides.length - 1));
  const goPrev = () => setIndex((i) => Math.max(i - 1, 0));

  return (
    <div className="fixed inset-x-0 top-16 bottom-0 overflow-hidden">
      {slides.map((slide, i) => (
        <div
          key={i}
          className="absolute inset-0 h-full w-full transition-transform duration-700 ease-in-out"
          style={{ transform: `translateY(${(i - index) * 100}%)` }}
        >
          {slide}
        </div>
      ))}

      {/* Slide position indicator */}
      <div
        className="absolute left-4 top-1/2 z-40 flex -translate-y-1/2 flex-col items-center gap-2.5 sm:left-8"
        role="tablist"
        aria-label="Section navigation"
      >
        {slides.map((_, i) => (
          <button
            key={i}
            onClick={() => setIndex(i)}
            role="tab"
            aria-selected={i === index}
            aria-label={`${SLIDE_LABELS[i] ?? `Section ${i + 1}`} — slide ${i + 1} of ${slides.length}`}
            className={`rounded-full transition-all duration-300 ${
              i === index
                ? 'h-6 w-2 bg-sky-400'
                : 'h-2 w-2 bg-white/25 hover:bg-white/50'
            }`}
          />
        ))}
        <span className="sr-only" aria-live="polite">
          Slide {index + 1} of {slides.length}: {SLIDE_LABELS[index] ?? ''}
        </span>
        <span className="mt-1 hidden text-[10px] font-medium tabular-nums text-white/40 sm:block">
          {index + 1} / {slides.length}
        </span>
      </div>

      <div className="absolute right-5 top-1/2 z-40 flex -translate-y-1/2 flex-col gap-3 sm:right-10">
        <button
          onClick={goPrev}
          disabled={isFirst}
          aria-label="Previous section"
          className="rounded-full border border-white/10 bg-white/5 p-3 text-white/70 backdrop-blur-md transition-all hover:bg-sky-500/20 hover:text-white disabled:pointer-events-none disabled:opacity-30"
        >
          <ChevronUp size={24} />
        </button>
        <button
          onClick={goNext}
          disabled={isLast}
          aria-label="Next section"
          className="rounded-full border border-white/10 bg-white/5 p-3 text-white/70 backdrop-blur-md transition-all hover:bg-sky-500/20 hover:text-white disabled:pointer-events-none disabled:opacity-30"
        >
          <ChevronDown size={24} />
        </button>
      </div>
    </div>
  );
}

function HeroSlide({ onApply }: { onApply: () => void }) {
  const [imgIndex, setImgIndex] = useState(0);
  const [blackout, setBlackout] = useState(false);

  useEffect(() => {
    const DISPLAY_MS = 6500; // how long each photo shows while zooming out
    const FADE_MS = 700; // how long the black-out transition takes

    const timer = setInterval(() => {
      setBlackout(true);
      setTimeout(() => {
        setImgIndex((i) => (i + 1) % HERO_IMAGES.length);
        setBlackout(false);
      }, FADE_MS);
    }, DISPLAY_MS);

    return () => clearInterval(timer);
  }, []);

  return (
    <section className="relative flex h-full items-center justify-center overflow-hidden">
      {/* Background image slideshow (zoom out, then fade to black, then next photo) */}
      <div className="absolute inset-0 overflow-hidden bg-black">
        <img
          key={imgIndex}
          src={HERO_IMAGES[imgIndex]}
          alt=""
          className="h-full w-full origin-center object-cover blur-sm animate-kenburns"
        />
      </div>
      <div
        className="absolute inset-0 bg-black transition-opacity duration-700 ease-in-out"
        style={{ opacity: blackout ? 1 : 0 }}
      />
      {/* Dark overlay so text stays readable over the photos */}
      <div className="absolute inset-0 bg-forest-900/70" />
      <div
        className="absolute inset-0 opacity-[0.03]"
        style={{
          backgroundImage:
            'linear-gradient(rgba(255,255,255,0.5) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.5) 1px, transparent 1px)',
          backgroundSize: '64px 64px',
        }}
      />
      {/* Glow */}
      <div className="absolute left-1/2 top-1/3 h-[500px] w-[800px] -translate-x-1/2 rounded-full bg-sky-500/10 blur-[120px]" />
      <div className="absolute right-0 top-0 h-[400px] w-[400px] rounded-full bg-sky-500/5 blur-[100px]" />

      <div className="relative z-10 mx-auto max-w-4xl px-5 text-center sm:px-8">
        <div className="mb-8 flex justify-center">
          <img
            src="/Highrock_No_Background_OFL.png"
            alt="High Rock Roleplay"
            className="h-28 w-28 object-contain drop-shadow-2xl sm:h-36 sm:w-36"
          />
        </div>

        <div className="mb-6 inline-flex items-center gap-2 rounded-full border border-sky-500/20 bg-sky-500/10 px-4 py-1.5">
          <span className="relative flex h-2 w-2">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
            <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-400" />
          </span>
          <span className="text-xs font-medium uppercase tracking-wider text-sky-300">
            Now Accepting Staff Applications
          </span>
        </div>

        <h1 className="text-4xl font-extrabold leading-tight tracking-tight text-white sm:text-6xl">
          High Rock
          <span className="block text-white">
            Roleplay
          </span>
        </h1>

        <p className="mx-auto mt-6 max-w-2xl text-base leading-relaxed text-slate-400 sm:text-lg">
          Join the team behind one of the most immersive communities on ER:LC.
          We're looking for dedicated, fair, and passionate individuals to help shape
          the future of High Rock Roleplay.
        </p>

        <div className="mt-10 flex flex-col items-center justify-center gap-3 sm:flex-row">
          <button
            onClick={onApply}
            className="group inline-flex items-center gap-2 rounded-xl bg-sky-500 px-7 py-3.5 text-base font-semibold text-white shadow-lg shadow-sky-500/25 transition-all hover:bg-sky-400 hover:shadow-sky-500/40"
          >
            Apply Now
            <ArrowRight size={20} className="transition-transform group-hover:translate-x-1" />
          </button>
          <a
            href="https://discord.gg/a6zMzyfTT7"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-7 py-3.5 text-base font-semibold text-white transition-all hover:bg-white/10"
          >
            <MessageSquare size={20} />
            Join Our Discord
          </a>
        </div>

        {/* Stats */}
        <div className="mt-16 grid grid-cols-3 gap-4 sm:gap-8">
          <Stat value="100+" label="Members" />
          <Stat value="15+" label="Staff Team" />
          <Stat value="24/7" label="Active Community" />
        </div>
      </div>
    </section>
  );
}

function RolesSlide() {
  return (
    <section className="relative flex h-full items-center overflow-y-auto bg-forest-900 py-24">
      <div className="mx-auto max-w-7xl px-5 sm:px-8">
        <div className="mx-auto mb-16 max-w-2xl text-center">
          <span className="text-sm font-semibold uppercase tracking-wider text-sky-400">
            Open Positions
          </span>
          <h2 className="mt-3 text-3xl font-bold tracking-tight text-white sm:text-4xl">
            Roles We're Hiring For
          </h2>
          <p className="mt-4 text-slate-400">
            We have several positions available across our staff team. Find the role
            that best fits your skills and interests.
          </p>
        </div>

        <div className="grid gap-6 sm:grid-cols-2">
          <RoleCard
            icon={Shield}
            title="Moderator"
            description="Enforce server rules, handle reports, and maintain a safe and welcoming environment for all members."
            tags={['Reports', 'Rule Enforcement', 'Community Safety']}
          />
          <RoleCard
            icon={Scale}
            title="Support Staff"
            description="Help community members with questions, guide new players, and provide top-tier customer service."
            tags={['Help Desk', 'Onboarding', 'Player Support']}
          />
        </div>
      </div>
    </section>
  );
}

function WhyJoinSlide() {
  return (
    <section className="relative flex h-full items-center overflow-y-auto bg-gradient-to-b from-forest-900 to-forest-800 py-24">
      <div className="mx-auto max-w-7xl px-5 sm:px-8">
        <div className="mx-auto mb-16 max-w-2xl text-center">
          <span className="text-sm font-semibold uppercase tracking-wider text-sky-400">
            Why Join Us
          </span>
          <h2 className="mt-3 text-3xl font-bold tracking-tight text-white sm:text-4xl">
            Perks of Being on the Team
          </h2>
        </div>

        <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
          <PerkCard
            icon={Users}
            title="Growing Community"
            description="Be part of a rapidly expanding ER:LC community with passionate members."
          />
          <PerkCard
            icon={Zap}
            title="Real Impact"
            description="Shape the server's culture and directly influence the player experience."
          />
          <PerkCard
            icon={ScrollText}
            title="Skill Development"
            description="Develop leadership, moderation, and communication skills that transfer anywhere."
          />
          <PerkCard
            icon={CheckCircle2}
            title="Recognition"
            description="Earn respect and recognition as a key member of the High Rock team."
          />
        </div>
      </div>
    </section>
  );
}

function ProcessSlide() {
  return (
    <section className="relative flex h-full items-center overflow-y-auto bg-forest-800 py-24">
      <div className="mx-auto max-w-5xl px-5 sm:px-8">
        <div className="mb-16 text-center">
          <span className="text-sm font-semibold uppercase tracking-wider text-sky-400">
            The Process
          </span>
          <h2 className="mt-3 text-3xl font-bold tracking-tight text-white sm:text-4xl">
            How Applications Work
          </h2>
        </div>

        <div className="grid gap-8 md:grid-cols-4">
          <ProcessStep
            number="01"
            title="Submit"
            description="Complete the application form with your details and answers."
            icon={ScrollText}
          />
          <ProcessStep
            number="02"
            title="Review"
            description="Our team reviews your application within 3-5 days."
            icon={Clock}
          />
          <ProcessStep
            number="03"
            title="Training"
            description="Selected users are invited to a short high rock training session."
            icon={MessageSquare}
          />
          <ProcessStep
            number="04"
            title="Onboard"
            description="If accepted, you'll join the team and begin moderating."
            icon={CheckCircle2}
          />
        </div>
      </div>
    </section>
  );
}

function CtaSlide({ onApply, onAdmin }: { onApply: () => void; onAdmin?: () => void }) {
  return (
    <section className="relative flex h-full flex-col overflow-y-auto bg-forest-900">
      <div className="relative flex flex-1 items-center justify-center py-16">
        <div className="absolute left-1/2 top-1/2 h-[300px] w-[600px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-sky-500/10 blur-[100px]" />
        <div className="relative mx-auto max-w-3xl px-5 text-center sm:px-8">
          <h2 className="text-3xl font-bold tracking-tight text-white sm:text-4xl">
            Ready to Make a Difference?
          </h2>
          <p className="mx-auto mt-4 max-w-xl text-slate-400">
            Take the first step in joining the High Rock Roleplay staff team. Your
            application is just a few clicks away.
          </p>
          <button
            onClick={onApply}
            className="group mt-8 inline-flex items-center gap-2 rounded-xl bg-sky-500 px-8 py-4 text-base font-semibold text-white shadow-lg shadow-sky-500/25 transition-all hover:bg-sky-400 hover:shadow-sky-500/40"
          >
            Start Your Application
            <ArrowRight size={20} className="transition-transform group-hover:translate-x-1" />
          </button>
        </div>
      </div>

      <Footer onAdmin={onAdmin} />
    </section>
  );
}

function Stat({ value, label }: { value: string; label: string }) {
  return (
    <div className="text-center">
      <div className="text-2xl font-bold text-white sm:text-3xl">{value}</div>
      <div className="mt-1 text-xs uppercase tracking-wider text-slate-500 sm:text-sm">
        {label}
      </div>
    </div>
  );
}

function RoleCard({
  icon: Icon,
  title,
  description,
  tags,
}: {
  icon: React.ElementType;
  title: string;
  description: string;
  tags: string[];
}) {
  return (
    <div className="group relative overflow-hidden rounded-2xl border border-white/10 bg-forest-800/50 p-6 transition-all hover:border-sky-500/30 hover:bg-forest-800">
      <div className="absolute right-0 top-0 h-32 w-32 translate-y-[-50%] translate-x-[30%] rounded-full bg-sky-500/5 blur-2xl transition-all group-hover:bg-sky-500/10" />
      <div className="relative">
        <div className="mb-4 inline-flex rounded-xl bg-sky-500/10 p-3 ring-1 ring-sky-500/20">
          <Icon size={24} className="text-sky-400" />
        </div>
        <h3 className="text-lg font-semibold text-white">{title}</h3>
        <p className="mt-2 text-sm leading-relaxed text-slate-400">{description}</p>
        <div className="mt-4 flex flex-wrap gap-2">
          {tags.map((tag) => (
            <span
              key={tag}
              className="rounded-md bg-white/5 px-2.5 py-1 text-xs font-medium text-slate-300"
            >
              {tag}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

function PerkCard({
  icon: Icon,
  title,
  description,
}: {
  icon: React.ElementType;
  title: string;
  description: string;
}) {
  return (
    <div className="rounded-2xl border border-white/10 bg-forest-800/50 p-6 transition-all hover:border-white/20">
      <div className="mb-4 inline-flex rounded-xl bg-sky-500/10 p-3 ring-1 ring-sky-500/20">
        <Icon size={22} className="text-sky-400" />
      </div>
      <h3 className="text-base font-semibold text-white">{title}</h3>
      <p className="mt-2 text-sm leading-relaxed text-slate-400">{description}</p>
    </div>
  );
}

function ProcessStep({
  number,
  title,
  description,
  icon: Icon,
}: {
  number: string;
  title: string;
  description: string;
  icon: React.ElementType;
}) {
  return (
    <div className="relative">
      <div className="mb-4 flex items-center gap-3">
        <div className="inline-flex rounded-xl bg-sky-500/10 p-2.5 ring-1 ring-sky-500/20">
          <Icon size={20} className="text-sky-400" />
        </div>
        <span className="text-sm font-bold text-slate-600">{number}</span>
      </div>
      <h3 className="text-base font-semibold text-white">{title}</h3>
      <p className="mt-2 text-sm leading-relaxed text-slate-400">{description}</p>
    </div>
  );
}

function Footer({ onAdmin }: { onAdmin?: () => void }) {
  return (
    <footer className="w-full border-t border-white/5 bg-forest-900 py-12">
      <div className="mx-auto max-w-7xl px-5 sm:px-8">
        <div className="flex flex-col items-center justify-between gap-6 sm:flex-row">
          <div className="flex items-center gap-3">
            <img
              src="/Highrock_No_Background_OFL.png"
              alt="High Rock Roleplay"
              className="h-8 w-8 object-contain"
            />
            <div className="flex flex-col leading-none">
              <span className="text-sm font-bold text-white">High Rock Roleplay</span>
              <span className="text-xs text-slate-500">ER:LC Community</span>
            </div>
          </div>
          <div className="flex items-center gap-4">
            <p className="text-center text-xs text-slate-500 sm:text-right">
              &copy; {new Date().getFullYear()} High Rock Roleplay. All rights reserved.
            </p>
            {onAdmin && (
              <button
                onClick={onAdmin}
                className="text-xs font-medium text-slate-600 transition-colors hover:text-slate-400"
              >
                Staff Login
              </button>
            )}
          </div>
        </div>
      </div>
    </footer>
  );
}
