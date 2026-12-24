import type { HTMLAttributes } from "react";
import { cn } from "@/shared/utils";

export function Card({ className, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("surface rounded-[22px] p-5", className)} {...rest} />;
}

export function SectionTitle({ title, hint, action }: { title: string; hint?: string; action?: React.ReactNode }) {
  return (
    <div className="mb-3.5 flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <h2 className="text-[17px] font-semibold tracking-tight">{title}</h2>
        {hint ? <p className="mt-0.5 text-[13px] leading-snug text-white/50">{hint}</p> : null}
      </div>
      {action}
    </div>
  );
}

export function Stat({ label, value, sub, icon, className }: { label: string; value: React.ReactNode; sub?: React.ReactNode; icon?: React.ReactNode; className?: string }) {
  return (
    <Card className={cn("flex flex-col p-4 md:p-5", className)}>
      <div className="flex items-center justify-between gap-2">
        <p className="text-[13px] font-medium text-white/55">{label}</p>
        {icon ? <span className="text-white/35">{icon}</span> : null}
      </div>
      <div className="mt-3 text-[26px] font-semibold leading-none tracking-tight tabular-nums md:text-[30px]">{value}</div>
      {sub ? <p className="mt-2 text-xs leading-snug text-white/45">{sub}</p> : null}
    </Card>
  );
}

export function EmptyState({ icon, title, text, action }: { icon: React.ReactNode; title: string; text: string; action?: React.ReactNode }) {
  return (
    <Card className="flex flex-col items-center gap-3 px-6 py-14 text-center">
      <div className="grid h-14 w-14 place-items-center rounded-2xl bg-white/[0.05] text-white/75 ring-1 ring-inset ring-white/10">{icon}</div>
      <h3 className="font-display text-2xl">{title}</h3>
      <p className="max-w-sm text-sm text-white/55">{text}</p>
      {action}
    </Card>
  );
}
