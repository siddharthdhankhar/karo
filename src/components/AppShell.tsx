"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Archive,
  Bell,
  BriefcaseBusiness,
  CalendarDays,
  ChevronLeft,
  FileText,
  LayoutDashboard,
  LogOut,
  Menu,
  Plus,
  Search,
  Settings,
  Trash2,
  X,
} from "lucide-react";
import { Logo } from "@/components/Logo";
import { ToastProvider } from "@/components/Toast";
import { api, errorMessage } from "@/lib/client";
import { cn, initials } from "@/lib/format";
import type { NotificationItem, User } from "@/lib/types";

const UserContext = createContext<User | null>(null);

export function useUser(): User {
  const user = useContext(UserContext);
  if (!user) throw new Error("useUser must be used inside AppShell");
  return user;
}

export function notifyCountsChanged() {
  if (typeof window !== "undefined") window.dispatchEvent(new Event("karo:notifications-changed"));
}

const PRIMARY_NAV = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/applications", label: "Applications", icon: BriefcaseBusiness },
  { href: "/calendar", label: "Calendar", icon: CalendarDays },
  { href: "/notifications", label: "Notifications", icon: Bell },
] as const;

const LIBRARY_NAV = [
  { href: "/resumes", label: "Resumes", icon: FileText },
  { href: "/archive", label: "Archive", icon: Archive },
  { href: "/trash", label: "Trash", icon: Trash2 },
  { href: "/settings", label: "Settings", icon: Settings },
] as const;

function isActive(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function AppShell({ user, children }: { user: User; children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [unread, setUnread] = useState(0);
  const [query, setQuery] = useState("");
  const [signingOut, setSigningOut] = useState(false);
  const [browserNotifyReady, setBrowserNotifyReady] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);

  // Browser notifications: only while a tab is open and only if the user allowed them.
  useEffect(() => {
    const sync = () => {
      try {
        setBrowserNotifyReady(typeof Notification !== "undefined" && Notification.permission === "granted");
      } catch {
        setBrowserNotifyReady(false);
      }
    };
    sync();
    window.addEventListener("karo:browser-notifications-changed", sync);
    return () => window.removeEventListener("karo:browser-notifications-changed", sync);
  }, []);

  useEffect(() => {
    if (!browserNotifyReady) return;
    let since = new Date().toISOString();
    let stopped = false;
    let timer = 0;
    const poll = async () => {
      try {
        const data = await api<{ notifications: NotificationItem[] }>(`/api/notifications?browser=1&since=${encodeURIComponent(since)}`);
        if (stopped) return;
        const items = data.notifications ?? [];
        if (items.length) {
          since = items[items.length - 1]!.createdAt;
          for (const item of items) {
            try {
              const shown = new Notification(item.title, { body: item.body, tag: item.id });
              shown.onclick = () => {
                window.focus();
                if (item.actionUrl) router.push(item.actionUrl);
                shown.close();
              };
            } catch {
              // Some browsers only allow notifications from a service worker; the in-app feed still has it.
            }
          }
        }
      } catch {
        // Ignore transient polling failures; the next tick retries.
      }
    };
    poll();
    timer = window.setInterval(poll, 60_000);
    return () => {
      stopped = true;
      window.clearInterval(timer);
    };
  }, [browserNotifyReady, router]);

  useEffect(() => {
    try {
      setCollapsed(window.localStorage.getItem("karo:sidebar-collapsed") === "1");
    } catch {
      // ignore storage restrictions
    }
  }, []);

  const toggleCollapsed = useCallback(() => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem("karo:sidebar-collapsed", next ? "1" : "0");
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const refreshUnread = useCallback(async () => {
    try {
      const data = await api<{ unreadCount: number }>("/api/notifications?unread=1&limit=1");
      setUnread(data.unreadCount ?? 0);
    } catch {
      // Session may have expired; don't spam the user from the shell.
    }
  }, []);

  useEffect(() => {
    refreshUnread();
  }, [pathname, refreshUnread]);

  useEffect(() => {
    const onChange = () => refreshUnread();
    window.addEventListener("karo:notifications-changed", onChange);
    const timer = window.setInterval(onChange, 60_000);
    return () => {
      window.removeEventListener("karo:notifications-changed", onChange);
      window.clearInterval(timer);
    };
  }, [refreshUnread]);

  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!mobileOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMobileOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [mobileOpen]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing = target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable);
      if (event.key === "/" && !typing) {
        event.preventDefault();
        searchRef.current?.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  function onSearch(event: FormEvent) {
    event.preventDefault();
    const trimmed = query.trim();
    router.push(trimmed ? `/applications?q=${encodeURIComponent(trimmed)}` : "/applications");
  }

  async function signOut() {
    setSigningOut(true);
    try {
      await api("/api/auth/logout", { method: "POST" });
      router.replace("/login");
      router.refresh();
    } catch (error) {
      alert(errorMessage(error));
      setSigningOut(false);
    }
  }

  const contextValue = useMemo(() => user, [user]);

  const navLink = (item: (typeof PRIMARY_NAV)[number] | (typeof LIBRARY_NAV)[number], mobile = false) => {
    const active = isActive(pathname, item.href);
    const Icon = item.icon;
    const showBadge = item.href === "/notifications" && unread > 0;
    return (
      <Link
        key={item.href}
        href={item.href}
        onClick={() => mobile && setMobileOpen(false)}
        aria-current={active ? "page" : undefined}
        title={!mobile && collapsed ? item.label : undefined}
        className={cn("nav-item relative", active && "nav-item-active", !mobile && collapsed && "justify-center px-0")}
      >
        <span className="relative">
          <Icon className="size-[18px] shrink-0" aria-hidden />
          {showBadge && (!mobile && collapsed) ? <span className="absolute -top-1 -right-1 size-2 rounded-full bg-accent" aria-hidden /> : null}
        </span>
        {mobile || !collapsed ? (
          <>
            <span className="flex-1">{item.label}</span>
            {showBadge ? (
              <span className="rounded-full bg-accent px-1.5 py-0.5 font-mono text-[10px] font-bold text-accent-ink">{unread > 99 ? "99+" : unread}</span>
            ) : null}
          </>
        ) : null}
      </Link>
    );
  };

  return (
    <UserContext.Provider value={contextValue}>
      <ToastProvider>
        <a href="#main-content" className="sr-only z-[100] rounded-lg bg-accent px-4 py-2 font-semibold text-accent-ink focus:not-sr-only focus:fixed focus:top-3 focus:left-3">
          Skip to content
        </a>

        {/* Desktop sidebar */}
        <aside
          className={cn(
            "fixed inset-y-0 left-0 z-40 hidden flex-col border-r border-line bg-bg-soft/95 backdrop-blur transition-[width] duration-200 lg:flex",
            collapsed ? "w-[80px]" : "w-[264px]",
          )}
          aria-label="Main navigation"
        >
          <div className={cn("flex h-16 items-center border-b border-line px-5", collapsed && "justify-center px-0")}>
            <Logo href="/dashboard" compact={collapsed} />
          </div>

          <button
            type="button"
            onClick={toggleCollapsed}
            className="absolute top-[19px] -right-3 hidden size-6 items-center justify-center rounded-full border border-line-strong bg-panel-2 text-muted transition-colors hover:text-ink lg:flex"
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            <ChevronLeft className={cn("size-3.5 transition-transform", collapsed && "rotate-180")} aria-hidden />
          </button>

          <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
            {!collapsed ? <p className="px-3 pb-1.5 text-[10.5px] font-bold tracking-[0.16em] text-faint uppercase">Workspace</p> : null}
            {PRIMARY_NAV.map((item) => navLink(item))}
            <div className="my-4 h-px bg-line" />
            {!collapsed ? <p className="px-3 pb-1.5 text-[10.5px] font-bold tracking-[0.16em] text-faint uppercase">Library</p> : null}
            {LIBRARY_NAV.map((item) => navLink(item))}
          </nav>

          <div className="border-t border-line p-3">
            <div className={cn("flex items-center gap-3 rounded-xl px-2 py-2", collapsed && "flex-col gap-2 px-0")}>
              <div className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-accent/25 bg-accent/10 text-[13px] font-bold text-accent" aria-hidden>
                {initials(user.name)}
              </div>
              {!collapsed ? (
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-ink">{user.name}</p>
                  <p className="truncate text-xs text-faint">{user.email}</p>
                </div>
              ) : null}
              <button type="button" onClick={signOut} disabled={signingOut} className="btn-icon size-8 shrink-0" aria-label="Sign out" title="Sign out">
                <LogOut className="size-4" aria-hidden />
              </button>
            </div>
          </div>
        </aside>

        {/* Mobile drawer */}
        {mobileOpen ? (
          <div className="fixed inset-0 z-[60] lg:hidden" role="dialog" aria-modal="true" aria-label="Navigation menu">
            <div className="animate-fade absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={() => setMobileOpen(false)} aria-hidden />
            <div className="animate-rise absolute inset-y-0 left-0 flex w-[290px] max-w-[86vw] flex-col border-r border-line-strong bg-bg-soft shadow-2xl">
              <div className="flex h-16 items-center justify-between border-b border-line px-5">
                <Logo href="/dashboard" />
                <button type="button" onClick={() => setMobileOpen(false)} className="btn-icon" aria-label="Close menu">
                  <X className="size-4" />
                </button>
              </div>
              <div className="border-b border-line px-4 py-3">
                <div className="flex items-center gap-3">
                  <div className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-accent/25 bg-accent/10 text-[13px] font-bold text-accent" aria-hidden>
                    {initials(user.name)}
                  </div>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-ink">{user.name}</p>
                    <p className="truncate text-xs text-faint">{user.email}</p>
                  </div>
                </div>
              </div>
              <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
                {[...PRIMARY_NAV, ...LIBRARY_NAV].map((item) => navLink(item, true))}
              </nav>
              <div className="border-t border-line p-4">
                <button type="button" onClick={signOut} disabled={signingOut} className="btn-secondary w-full">
                  <LogOut className="size-4" aria-hidden /> Sign out
                </button>
              </div>
            </div>
          </div>
        ) : null}

        {/* Main column */}
        <div className={cn("flex min-h-dvh flex-col transition-[padding] duration-200", collapsed ? "lg:pl-[80px]" : "lg:pl-[264px]")}>
          <header className="sticky top-0 z-30 border-b border-line bg-bg/80 backdrop-blur-xl">
            <div className="flex h-16 items-center gap-3 px-4 sm:px-6 lg:px-8">
              <button type="button" onClick={() => setMobileOpen(true)} className="btn-icon lg:hidden" aria-label="Open navigation menu">
                <Menu className="size-[18px]" />
              </button>
              <div className="lg:hidden">
                <Logo href="/dashboard" compact />
              </div>

              <form onSubmit={onSearch} className="relative hidden min-w-0 flex-1 md:block md:max-w-md" role="search">
                <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-faint" aria-hidden />
                <input
                  ref={searchRef}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  className="input h-10 py-2 pr-10 pl-10"
                  placeholder="Search company, role, skills, notes…"
                  aria-label="Search applications"
                  maxLength={120}
                />
                <span className="kbd pointer-events-none absolute top-1/2 right-3 hidden -translate-y-1/2 md:inline">/</span>
              </form>

              <div className="ml-auto flex items-center gap-2">
                <Link href="/applications?new=1" className="btn-primary btn-sm hidden h-10 px-3.5 sm:inline-flex">
                  <Plus className="size-4" aria-hidden /> Quick add
                </Link>
                <Link href="/notifications" className="btn-icon relative" aria-label={unread > 0 ? `Notifications, ${unread} unread` : "Notifications"}>
                  <Bell className="size-[18px]" aria-hidden />
                  {unread > 0 ? (
                    <span className="absolute -top-1.5 -right-1.5 flex h-5 min-w-5 items-center justify-center rounded-full border-2 border-bg bg-accent px-1 font-mono text-[10px] font-bold text-accent-ink">
                      {unread > 99 ? "99+" : unread}
                    </span>
                  ) : null}
                </Link>
              </div>
            </div>
          </header>

          <main id="main-content" className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-6 pb-28 sm:px-6 lg:px-8 lg:py-8 lg:pb-12">
            {children}
          </main>
        </div>

        {/* Mobile bottom navigation */}
        <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-bg-soft/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl lg:hidden" aria-label="Primary navigation">
          <div className="grid grid-cols-5">
            {[
              { href: "/dashboard", label: "Home", icon: LayoutDashboard },
              { href: "/applications", label: "Apps", icon: BriefcaseBusiness },
              { href: "/calendar", label: "Calendar", icon: CalendarDays },
              { href: "/notifications", label: "Alerts", icon: Bell },
            ].map((item) => {
              const active = isActive(pathname, item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={cn("relative flex flex-col items-center gap-1 py-2.5 text-[10.5px] font-semibold transition-colors", active ? "text-accent" : "text-faint hover:text-ink")}
                >
                  <span className="relative">
                    <item.icon className="size-[19px]" aria-hidden />
                    {item.href === "/notifications" && unread > 0 ? <span className="absolute -top-0.5 -right-1 size-2 rounded-full bg-accent ring-2 ring-bg-soft" aria-hidden /> : null}
                  </span>
                  {item.label}
                  {active ? <span className="absolute top-0 h-0.5 w-8 rounded-full bg-accent" aria-hidden /> : null}
                </Link>
              );
            })}
            <button type="button" onClick={() => setMobileOpen(true)} className="flex flex-col items-center gap-1 py-2.5 text-[10.5px] font-semibold text-faint transition-colors hover:text-ink">
              <Menu className="size-[19px]" aria-hidden />
              More
            </button>
          </div>
        </nav>
      </ToastProvider>
    </UserContext.Provider>
  );
}
