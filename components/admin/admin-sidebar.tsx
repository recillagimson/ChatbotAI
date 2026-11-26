"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Users,
  GitPullRequestArrow,
  MessageSquare,
  ClipboardList,
  CalendarClock,
  ArrowLeft,
  LogOut,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { HighThriveLockup } from "@/components/brand/highthrive-mark";

/** Live counts for the rail badges (pending change requests, new feedback). */
export interface AdminNavCounts {
  requests?: number;
  feedback?: number;
  /** Promised follow-up dates due today or overdue, across every client. */
  followups?: number;
}

interface AdminNavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  /** Which count (if any) hangs off this item. */
  badge?: keyof AdminNavCounts;
  /** True when the current path belongs to this destination. */
  isActive: (pathname: string) => boolean;
}

// The admin destinations. Clients also owns the per-client detail route, so
// its matcher covers /admin/clients/* as well as the /admin root.
const ADMIN_ITEMS: AdminNavItem[] = [
  {
    href: "/admin",
    label: "Clients",
    icon: Users,
    isActive: (p) => p === "/admin" || p.startsWith("/admin/clients"),
  },
  {
    href: "/admin/follow-ups",
    label: "Follow-ups",
    icon: CalendarClock,
    badge: "followups",
    isActive: (p) => p.startsWith("/admin/follow-ups"),
  },
  {
    href: "/admin/requests",
    label: "Change Requests",
    icon: GitPullRequestArrow,
    badge: "requests",
    isActive: (p) => p.startsWith("/admin/requests"),
  },
  {
    href: "/admin/feedback",
    label: "Feedback",
    icon: MessageSquare,
    badge: "feedback",
    isActive: (p) => p.startsWith("/admin/feedback"),
  },
  {
    href: "/admin/intakes",
    label: "Intakes",
    icon: ClipboardList,
    isActive: (p) => p.startsWith("/admin/intakes"),
  },
];

function useSignOut() {
  const router = useRouter();
  return async () => {
    // Deferred like the client-side shell: AdminSidebar is reached from
    // app/(admin)/layout.tsx, so a static import put the Supabase browser SDK
    // into the first load of every admin route to serve one sign-out click.
    const { createClient } = await import("@/lib/supabase/client");
    const supabase = createClient();
    await supabase.auth.signOut();
    router.push("/login");
    router.refresh();
  };
}

/** The HighThrive.ai lockup with an "Admin console" tag, matching the client rail. */
function AdminBrand({ onNavigate }: { onNavigate?: () => void }) {
  return (
    <Link
      href="/admin"
      aria-label="HighThrive.ai Admin"
      onClick={onNavigate}
      className="rounded-ctl-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40"
    >
      <HighThriveLockup tagline="Admin console" />
    </Link>
  );
}

function RailBadge({
  count,
  active,
}: {
  count: number | undefined;
  active: boolean;
}) {
  if (!count) return null;
  return (
    <span
      className={cn(
        "ml-auto shrink-0 rounded-full px-[7px] py-[3px] font-display text-[10px] font-bold leading-none",
        // On the gold active row the pip goes dark-on-gold; white on gold fails.
        active ? "bg-ss-on-accent/15 text-ss-on-accent" : "bg-ss-rose text-white"
      )}
    >
      {count > 99 ? "99+" : count}
    </span>
  );
}

/**
 * Desktop admin rail - the 252px navy column matching the client dashboard's
 * Sidebar, but scoped to the admin destinations plus a way back to the app.
 * Hidden below `lg`, where AdminMobileHeader takes over.
 */
export function AdminSidebar({ counts }: { counts?: AdminNavCounts }) {
  const pathname = usePathname();
  const signOut = useSignOut();

  return (
    <aside className="hidden h-full w-[252px] shrink-0 flex-col border-r border-ss-line bg-ss-rail text-white lg:flex">
      <div className="flex shrink-0 items-center gap-2.5 px-5 pb-[22px] pt-[22px]">
        <AdminBrand />
      </div>

      <nav className="ss-scroll flex-1 overflow-y-auto px-4 pb-2">
        <div className="px-3 pb-2.5 text-[9.5px] font-semibold uppercase leading-none tracking-[0.16em] text-ss-nav-label">
          Admin
        </div>
        <div className="flex flex-col gap-[3px]">
          {ADMIN_ITEMS.map((item) => {
            const active = item.isActive(pathname);
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex items-center gap-3 rounded-ctl-lg px-3 py-2.5 text-sm leading-none transition-colors",
                  active
                    ? "bg-ss-indigo font-semibold text-ss-on-accent shadow-ss-nav"
                    : "font-medium text-ss-nav-text hover:bg-white/10 hover:text-white"
                )}
              >
                <Icon className="h-[19px] w-[19px] shrink-0" aria-hidden="true" />
                <span className="truncate">{item.label}</span>
                <RailBadge count={item.badge ? counts?.[item.badge] : undefined} active={active} />
              </Link>
            );
          })}
        </div>
      </nav>

      <div className="shrink-0 px-4 pb-[18px]">
        <Link
          href="/dashboard"
          className="flex w-full items-center gap-3 rounded-ctl-lg px-3 py-2.5 text-[13.5px] font-medium leading-none text-ss-nav-text transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40"
        >
          <ArrowLeft className="h-[18px] w-[18px]" aria-hidden="true" />
          Back to app
        </Link>
        <button
          type="button"
          onClick={signOut}
          className="mt-0.5 flex w-full items-center gap-3 rounded-ctl-lg px-3 py-2.5 text-[13.5px] font-medium leading-none text-ss-nav-dim transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40"
        >
          <LogOut className="h-[18px] w-[18px]" aria-hidden="true" />
          Sign out
        </button>
      </div>
    </aside>
  );
}

/**
 * Mobile admin header - a compact navy bar shown below `lg`, with the brand, a
 * horizontally scrollable row of the three destinations, and a back-to-app link.
 */
export function AdminMobileHeader({ counts }: { counts?: AdminNavCounts }) {
  const pathname = usePathname();

  return (
    <header className="shrink-0 border-b border-ss-line bg-ss-rail text-white lg:hidden">
      <div className="flex h-14 items-center gap-3 px-4">
        <AdminBrand />
        <Link
          href="/dashboard"
          className="ml-auto flex items-center gap-1.5 rounded-ctl px-2.5 py-2 text-[12.5px] font-medium leading-none text-ss-nav-text transition-colors hover:bg-white/10 hover:text-white"
        >
          <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="hidden sm:inline">Back to app</span>
        </Link>
      </div>
      <nav className="ss-rail flex items-center gap-1 overflow-x-auto px-3 pb-2.5">
        {ADMIN_ITEMS.map((item) => {
          const active = item.isActive(pathname);
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex items-center gap-2 whitespace-nowrap rounded-ctl px-3 py-2 text-[13px] leading-none transition-colors",
                active
                  ? "bg-ss-indigo font-semibold text-ss-on-accent"
                  : "font-medium text-ss-nav-text hover:bg-white/10 hover:text-white"
              )}
            >
              <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
              {item.label}
              {item.badge && counts?.[item.badge] ? (
                <span className="rounded-full bg-ss-rose px-[6px] py-[2px] font-display text-[9.5px] font-bold leading-none text-white">
                  {counts[item.badge]! > 99 ? "99+" : counts[item.badge]}
                </span>
              ) : null}
            </Link>
          );
        })}
      </nav>
    </header>
  );
}
