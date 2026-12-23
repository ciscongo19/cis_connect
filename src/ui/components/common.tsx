import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

export function EmptyState({ icon: Icon, title, text, action }: { icon: LucideIcon; title: string; text?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
      <span className="mb-4 inline-flex size-14 items-center justify-center rounded-2xl bg-brand-soft text-brand">
        <Icon className="size-6" />
      </span>
      <p className="font-medium">{title}</p>
      {text && <p className="mt-1 max-w-sm text-sm text-muted">{text}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function Spinner({ className = "size-5" }: { className?: string }) {
  return <span className={`${className} inline-block animate-spin rounded-full border-2 border-current border-t-transparent`} aria-label="Chargement" />;
}

export function Skeleton({ className }: { className: string }) {
  return <div className={`animate-pulse rounded-xl bg-panel ${className}`} />;
}

export function PageSkeleton() {
  return (
    <div className="space-y-4">
      <Skeleton className="h-8 w-56" />
      <Skeleton className="h-4 w-80" />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-28" />
        ))}
      </div>
      <Skeleton className="h-72" />
    </div>
  );
}

export function StatCard({ icon: Icon, label, value, hint, tone = "brand" }: { icon: LucideIcon; label: string; value: ReactNode; hint?: string; tone?: "brand" | "sky" | "amber" | "success" | "danger" | "gold" }) {
  const tones = {
    brand: "bg-brand-soft text-brand",
    sky: "bg-sky/15 text-sky",
    amber: "bg-amber/15 text-amber",
    success: "bg-success/15 text-success",
    danger: "bg-danger/15 text-danger",
    gold: "bg-gold/15 text-gold",
  };
  return (
    <div className="panel flex items-center gap-4 p-4">
      <span className={`inline-flex size-12 shrink-0 items-center justify-center rounded-2xl ${tones[tone]}`}>
        <Icon className="size-5" />
      </span>
      <div className="min-w-0">
        <p className="truncate text-xs text-muted">{label}</p>
        <p className="text-xl font-semibold">{value}</p>
        {hint && <p className="truncate text-[11px] text-faint">{hint}</p>}
      </div>
    </div>
  );
}

export function Alert({ tone = "danger", children }: { tone?: "danger" | "success" | "info"; children: ReactNode }) {
  const tones = {
    danger: "border-danger/30 bg-danger/10 text-danger",
    success: "border-success/30 bg-success/10 text-success",
    info: "border-sky/30 bg-sky/10 text-sky",
  };
  return (
    <div role={tone === "danger" ? "alert" : "status"} className={`rounded-xl border px-3.5 py-2.5 text-sm ${tones[tone]}`}>
      {children}
    </div>
  );
}

export function CountBadge({ count, tone = "brand" }: { count: number; tone?: "brand" | "sky" | "amber" }) {
  if (count <= 0) return null;
  const tones = { brand: "bg-brand", sky: "bg-sky text-canvas", amber: "bg-amber text-canvas" };
  return (
    <span className={`inline-flex h-5 min-w-5 items-center justify-center rounded-md px-1.5 text-[10px] font-semibold text-white ${tones[tone]}`}>
      {count > 99 ? "99+" : count}
    </span>
  );
}
