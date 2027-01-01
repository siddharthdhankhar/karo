import { redirect } from "next/navigation";
import { CalendarClock, ListChecks, Sparkles } from "lucide-react";
import { Logo } from "@/components/Logo";
import { getCurrentUser } from "@/lib/session";

export default async function AuthLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  if (user) redirect(user.onboarded ? "/dashboard" : "/onboarding");

  return (
    <div className="grid min-h-dvh lg:grid-cols-[1.05fr_1fr]">
      <aside className="relative hidden overflow-hidden border-r border-line p-12 lg:flex lg:flex-col lg:justify-between">
        <div className="pointer-events-none absolute inset-0 opacity-[0.06]" aria-hidden style={{ backgroundImage: "linear-gradient(#c7e66b 1px, transparent 1px), linear-gradient(90deg, #c7e66b 1px, transparent 1px)", backgroundSize: "56px 56px" }} />
        <div className="relative">
          <Logo />
        </div>
        <div className="relative max-w-lg">
          <p className="mb-4 text-[11px] font-bold tracking-[0.22em] text-accent uppercase">Your recruitment command center</p>
          <h1 className="text-balance text-[42px] leading-[1.08] font-extrabold tracking-tight text-ink">
            Know what&apos;s happening. Know what to do next.
          </h1>
          <p className="mt-5 text-[15px] leading-relaxed text-muted">
            KARO keeps every application, round, deadline and offer in one calm workspace — so nothing slips while you focus on the next interview.
          </p>
          <div className="mt-10 space-y-5">
            {[
              { icon: CalendarClock, title: "A living timeline", text: "Interviews, OAs, assignments and deadlines in one calendar, in your timezone." },
              { icon: ListChecks, title: "A next step for everything", text: "Dashboard attention items tell you what needs action today — not just what exists." },
              { icon: Sparkles, title: "JD details, extracted", text: "Turn a job description into skills, rounds and logistics. Review before saving — originals are never overwritten." },
            ].map((item) => (
              <div key={item.title} className="flex gap-4">
                <div className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-accent/20 bg-accent/8 text-accent">
                  <item.icon className="size-[18px]" aria-hidden />
                </div>
                <div>
                  <p className="text-sm font-bold text-ink">{item.title}</p>
                  <p className="mt-0.5 text-sm leading-relaxed text-muted">{item.text}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
        <p className="relative text-xs text-faint">Private by design. Your applications are only visible to you.</p>
      </aside>

      <main className="flex min-h-dvh flex-col">
        <div className="flex items-center justify-between p-5 lg:hidden">
          <Logo />
          <span className="chip border border-line bg-panel text-muted">Recruitment OS</span>
        </div>
        <div className="flex flex-1 items-center justify-center px-5 py-8 sm:px-8">
          <div className="w-full max-w-[420px]">{children}</div>
        </div>
        <footer className="px-5 pb-6 text-center text-xs text-faint lg:text-right lg:pr-10">
          KARO never contacts recruiters on your behalf. You stay in control.
        </footer>
      </main>
    </div>
  );
}
