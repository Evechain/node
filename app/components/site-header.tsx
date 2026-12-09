"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  ArrowRight,
  BookOpen,
  Boxes,
  ChevronDown,
  Cloud,
  Command,
  LayoutDashboard,
  History,
  LogOut,
  Menu,
  Search,
  Server,
  Settings2,
  TerminalSquare,
  X
} from "lucide-react";
import OperationOverlay from "./operation-overlay";

const groups = [
  {
    label: "Workspace",
    links: [
      { href: "/dashboard", label: "Overview", icon: LayoutDashboard },
      { href: "/deploy", label: "Deploy", icon: Server, primary: true },
      { href: "/deployments", label: "Deployments", icon: Boxes },
      { href: "/providers", label: "Providers", icon: Cloud, count: true }
    ]
  },
  {
    label: "Network",
    links: [
      { href: "/status", label: "Network status", icon: Activity },
      { href: "/console", label: "Operator console", icon: TerminalSquare }
    ]
  },
  {
    label: "Resources",
    links: [
      { href: "/guide", label: "Documentation", icon: BookOpen },
      { href: "/search", label: "Search", subtitle: "EVE Intelligence", icon: Search }
    ]
  }
];

const pageNames: Record<string, string> = {
  "/dashboard": "Overview",
  "/deployments": "Deployments",
  "/deploy": "Deploy",
  "/providers": "Providers",
  "/status": "Network status",
  "/console": "Operator console",
  "/guide": "Documentation",
  "/search": "Search",
  "/settings": "Settings"
};

function isActive(pathname: string, href: string) {
  return pathname === href || (href !== "/dashboard" && pathname.startsWith(href + "/"));
}

function Brand() {
  return (
    <span className="eve-brand">
      <span className="eve-brand-mark">
        <img src="/evechain-mark.svg" width="25" height="25" alt="" className="brightness-0 invert"/>
      </span>
      <span className="eve-brand-type">
        <strong>Evechain</strong>
        <small>NODE CONSOLE</small>
      </span>
    </span>
  );
}

export default function SiteHeader({ account }) {
  const pathname = usePathname();
  const router = useRouter();
  const [menuOpen, setMenuOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState("");
  const [connectedProviders, setConnectedProviders] = useState<{id:string;name:string}[]>([]);
  const [recentSessions, setRecentSessions] = useState<{id:string;title:string;updatedAt:number}[]>([]);
  const sidebarRef = useRef<HTMLElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const menuButtonRef = useRef<HTMLButtonElement | null>(null);
  const pageTitle = useMemo(() => {
    const match = Object.entries(pageNames).find(([href]) => isActive(pathname, href));
    return match?.[1] || "Workspace";
  }, [pathname]);

  useEffect(() => {
    setMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (pathname !== "/search") {
      setRecentSessions([]);
      return;
    }
    let active = true;
    const refreshHistory = async () => {
      try {
        const response = await fetch("/api/intelligence/chat", { cache: "no-store" });
        const payload = await response.json();
        if (!response.ok || !active) return;
        setRecentSessions((Array.isArray(payload.conversations) ? payload.conversations : [])
          .map(item => ({
            id: String(item.id || ""),
            title: String(item.title || "Untitled session"),
            updatedAt: Number(item.updatedAt || 0)
          }))
          .filter(item => item.id)
          .slice(0, 10));
      } catch {
        // History is optional; the search workspace remains usable if it is unavailable.
      }
    };
    const onHistoryChanged = () => void refreshHistory();
    void refreshHistory();
    window.addEventListener("eve-intelligence-history-updated", onHistoryChanged);
    return () => {
      active = false;
      window.removeEventListener("eve-intelligence-history-updated", onHistoryChanged);
    };
  }, [pathname]);

  useEffect(() => {
    let active = true;
    let providerRequestRunning = false;
    let sessionRequestRunning = false;

    async function refreshProviders() {
      if (providerRequestRunning) return;
      providerRequestRunning = true;
      try {
        const response = await fetch("/api/providers", { cache: "no-store" });
        if (!response.ok) return;
        const data = await response.json();
        if (!active) return;
        const connected = (Array.isArray(data.providers) ? data.providers : [])
          .filter(provider => provider && provider.connected === true)
          .map(provider => ({ id: String(provider.id), name: String(provider.name) }));
        setConnectedProviders(connected);
      } catch {
        // A temporary provider-directory failure must not sign the account out.
      } finally {
        providerRequestRunning = false;
      }
    }

    async function refreshAccountSession() {
      if (sessionRequestRunning) return;
      sessionRequestRunning = true;
      try {
        // The server renews the HttpOnly cookie while the account remains active.
        // 503/network failures are deliberately not treated as a logout.
        await fetch("/api/account/session", { cache: "no-store" });
      } catch {
        // Preserve the existing session cookie and retry on the next activity.
      } finally {
        sessionRequestRunning = false;
      }
    }

    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        refreshProviders();
        refreshAccountSession();
      }
    };
    const onConnectionsChanged = () => refreshProviders();

    refreshProviders();
    refreshAccountSession();
    const providerTimer = window.setInterval(refreshProviders, 10 * 60 * 1000);
    const sessionTimer = window.setInterval(refreshAccountSession, 10 * 60 * 1000);
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("evechain-provider-connections-changed", onConnectionsChanged);
    return () => {
      active = false;
      window.clearInterval(providerTimer);
      window.clearInterval(sessionTimer);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("evechain-provider-connections-changed", onConnectionsChanged);
    };
  }, []);

  useEffect(() => {
    const onKey = event => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setMenuOpen(false);
        router.push("/search");
      }
      if (event.key === "Escape") setMenuOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [router]);

  useEffect(() => {
    if (!menuOpen) return;
    const previousOverflow = document.body.style.overflow;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    document.body.style.overflow = "hidden";
    closeButtonRef.current?.focus();

    function keepFocusInside(event: KeyboardEvent) {
      if (event.key !== "Tab") return;
      const focusable = Array.from(
        sidebarRef.current?.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])') || []
      ).filter(element => element.getClientRects().length > 0);
      if (!focusable.length) {
        event.preventDefault();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const focusIsOutside = !sidebarRef.current?.contains(document.activeElement);
      if (event.shiftKey && (document.activeElement === first || focusIsOutside)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || focusIsOutside)) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener("keydown", keepFocusInside);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", keepFocusInside);
      if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true });
      else menuButtonRef.current?.focus({ preventScroll: true });
    };
  }, [menuOpen]);

  function openRecentSession(id: string) {
    setMenuOpen(false);
    window.dispatchEvent(new CustomEvent("eve-intelligence-open-session", { detail: { id } }));
  }

  async function signOut() {
    setSigningOut(true);
    setSignOutError("");
    try {
      const response = await fetch("/api/account/session", { method: "DELETE", cache: "no-store" });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Could not sign out.");
      setMenuOpen(false);
      router.replace("/");
      router.refresh();
    } catch (error) {
      setSignOutError(error instanceof Error ? error.message : "Could not sign out.");
    } finally {
      setSigningOut(false);
    }
  }

  const initials = (account?.displayName || "E").trim().charAt(0).toUpperCase();
  const accountLabel = account?.displayName || "Evechain member";
  const accountDetail = account?.email || account?.phoneE164 || "Signed-in account";

  return (
    <>
      <OperationOverlay
        status={signingOut ? "running" : signOutError ? "error" : null}
        title={signingOut ? "Signing out" : "Could not sign out"}
        message={signingOut ? "Evechain is securely ending this browser session." : signOutError}
        onDismiss={() => setSignOutError("")}
      />
      <button
        type="button"
        aria-label="Close navigation"
        tabIndex={menuOpen ? 0 : -1}
        className={"app-sidebar-backdrop eve-sidebar-backdrop " + (menuOpen ? "is-open" : "")}
        onClick={() => setMenuOpen(false)}
      />

      <aside
        id="workspace-sidebar"
        ref={sidebarRef}
        className={"app-sidebar eve-sidebar " + (menuOpen ? "is-open" : "")}
        role={menuOpen ? "dialog" : undefined}
        aria-label="Evechain workspace sidebar"
        aria-modal={menuOpen ? true : undefined}
      >
        <div className="app-sidebar-brand eve-sidebar-brand">
          <Link href="/dashboard" aria-label="Evechain overview" onClick={() => setMenuOpen(false)}>
            <Brand/>
          </Link>
          <button type="button" onClick={() => setMenuOpen(false)} className="app-mobile-close eve-mobile-close" aria-label="Close navigation" ref={closeButtonRef}><X size={18}/></button>
        </div>

        <div className="eve-sidebar-scroll">
          <Link href="/deploy" onClick={() => setMenuOpen(false)} className="eve-create-link">
            <span className="eve-create-icon"><Server size={16}/></span>
            <span><strong>New deployment</strong><small>Launch an Evechain node</small></span>
            <ArrowRight size={15} className="eve-create-arrow"/>
          </Link>

          {groups.map(group => (
            <section key={group.label} className="app-nav-group eve-nav-group" aria-label={group.label}>
              <h2 className="app-nav-label eve-nav-label">{group.label}</h2>
              <nav className="app-nav-list eve-nav-list" aria-label={group.label}>
                {group.links.map(item => {
                  const Icon = item.icon;
                  const active = isActive(pathname, item.href);
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      onClick={() => setMenuOpen(false)}
                      aria-current={active ? "page" : undefined}
                      aria-label={item.href === "/search" ? "Search with EVE Intelligence" : item.href === "/providers" ? "Provider connections" : item.label}
                      className={"app-nav-link eve-nav-link " + (active ? "is-active" : "") + ("subtitle" in item && item.subtitle ? " has-subtitle" : "")}
                    >
                      <span className="eve-nav-icon"><Icon size={17} strokeWidth={1.8}/></span>
                      <span className="eve-nav-text">
                        <span>{item.label}</span>
                        {"subtitle" in item && item.subtitle ? <small className="eve-nav-subtext">{item.subtitle}</small> : null}
                      </span>
                      {item.count ? <span className="eve-nav-count" aria-label={connectedProviders.length + " connected providers"}>{connectedProviders.length}</span> : null}
                    </Link>
                  );
                })}
              </nav>
            </section>
          ))}
          {pathname === "/search" && recentSessions.length > 0 ? (
            <section className="app-nav-group eve-nav-group" aria-label="Session history">
              <h2 className="app-nav-label eve-nav-label">History</h2>
              <nav className="app-nav-list eve-nav-list" aria-label="Recent chats and searches">
                {recentSessions.map(session => (
                  <button
                    key={session.id}
                    type="button"
                    onClick={() => openRecentSession(session.id)}
                    aria-current="false"
                    className="app-nav-link eve-nav-link w-full text-left"
                    title={session.title}
                  >
                    <span className="eve-nav-icon"><History size={17} strokeWidth={1.8}/></span>
                    <span className="eve-nav-text min-w-0">
                      <span className="block truncate">{session.title}</span>
                    </span>
                  </button>
                ))}
              </nav>
            </section>
          ) : null}
        </div>

        <div className="app-sidebar-bottom eve-sidebar-bottom">
          <Link href="/settings" onClick={() => setMenuOpen(false)} className={"eve-utility-link " + (isActive(pathname, "/settings") ? "is-active" : "")} aria-current={isActive(pathname, "/settings") ? "page" : undefined}>
            <Settings2 size={16}/>
            <span>Workspace settings</span>
          </Link>
          <div className="eve-account-row">
            <span className="app-account-avatar eve-account-avatar" aria-hidden="true">{initials}</span>
            <span className="app-account-copy eve-account-copy">
              <strong>{accountLabel}</strong>
              <small>{accountDetail}</small>
            </span>
            <button type="button" onClick={signOut} disabled={signingOut} aria-label="Sign out" title={signingOut ? "Signing out" : "Sign out"} className="app-signout eve-signout">
              <LogOut size={15}/>
            </button>
          </div>
        </div>
      </aside>

      <header className="app-topbar eve-topbar">
        <div className="eve-topbar-context">
          <button type="button" onClick={() => setMenuOpen(true)} className="app-mobile-menu eve-mobile-menu" aria-label="Open navigation" ref={menuButtonRef} aria-expanded={menuOpen} aria-controls="workspace-sidebar">
            <Menu size={19}/>
          </button>
          <Link href="/dashboard" className="eve-mobile-brand" aria-label="Evechain overview"><Brand/></Link>
          <nav className="eve-breadcrumb" aria-label="Breadcrumb">
            <span>Workspace</span>
            <span className="eve-breadcrumb-divider">/</span>
            <strong>{pageTitle}</strong>
          </nav>
        </div>

        <Link href="/search" className="app-global-search eve-global-search" aria-label="Search with EVE Intelligence (Command or Control K)">
          <Search size={16}/>
          <span>EVE Intelligence · Search</span>
          <kbd><Command size={10}/> K</kbd>
        </Link>

        <Link href="/settings" className="eve-topbar-account" aria-label={"Account settings for " + accountLabel}>
          <span className="app-account-avatar eve-account-avatar">{initials}</span>
          <span className="eve-topbar-account-copy">
            <strong>{accountLabel}</strong>
            <small>Account settings</small>
          </span>
          <ChevronDown size={14}/>
        </Link>
      </header>

    </>
  );
}
