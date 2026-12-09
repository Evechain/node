"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import {
  Activity, ArrowUpRight, BookOpen, Boxes, Cloud, LayoutDashboard,
  LogOut, Menu, Network, Search, Server, Sparkles, TerminalSquare, X
} from "lucide-react";
import EvechainLoader from "./evechain-loader";

const groups = [
  {
    label: "Workspace",
    links: [
      { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
      { href: "/deploy", label: "Deploy", icon: Server },
      { href: "/deployments", label: "Deployments", icon: Boxes },
      { href: "/providers", label: "Cloud providers", icon: Cloud }
    ]
  },
  {
    label: "Operations",
    links: [
      { href: "/status", label: "Network status", icon: Activity },
      { href: "/console", label: "Operator console", icon: TerminalSquare }
    ]
  },
  {
    label: "Resources",
    links: [
      { href: "/guide", label: "Guides & documentation", icon: BookOpen },
      { href: "/search", label: "EVE Intelligence", icon: Sparkles }
    ]
  }
];

const pageNames = {
  "/dashboard": "Dashboard",
  "/deployments": "Deployments",
  "/deploy": "Deploy",
  "/providers": "Cloud providers",
  "/status": "Network status",
  "/console": "Operator console",
  "/guide": "Guides & documentation",
  "/search": "EVE Intelligence",
  "/settings": "Workspace settings"
};

function isActive(pathname, href) {
  return pathname === href || (href !== "/dashboard" && pathname.startsWith(href + "/"));
}

function Brand() {
  return <span className="flex min-w-0 items-center gap-3">
    <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-slate-950">
      <img src="/evechain-mark.svg" width="26" height="26" alt="" className="size-6 brightness-0 invert" />
    </span>
    <span className="grid min-w-0 leading-none">
      <strong className="text-[13px] font-extrabold tracking-[.17em] text-slate-950">EVECHAIN</strong>
      <small className="mt-1.5 text-[9px] font-semibold tracking-[.19em] text-slate-500">NODE SERVICES</small>
    </span>
  </span>;
}

export default function SiteHeader({ account }) {
  const pathname = usePathname();
  const router = useRouter();
  const [menuOpen, setMenuOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState("");
  const [connectedProviders, setConnectedProviders] = useState<{id:string;name:string}[]>([]);
  const pageTitle = useMemo(() => {
    const match = Object.entries(pageNames).find(([href]) => isActive(pathname, href));
    return match?.[1] || "Evechain workspace";
  }, [pathname]);

  useEffect(() => { setMenuOpen(false); }, [pathname]);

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
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = previous; };
  }, [menuOpen]);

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

  return <>
    {signingOut ? <EvechainLoader fullScreen label="Signing you out…"/> : null}
    <button
      type="button"
      aria-label="Close navigation"
      tabIndex={menuOpen ? 0 : -1}
      className={"app-sidebar-backdrop " + (menuOpen ? "is-open" : "")}
      onClick={() => setMenuOpen(false)}
    />
    <aside id="workspace-sidebar" className={"app-sidebar " + (menuOpen ? "is-open" : "")} aria-label="Evechain workspace sidebar">
      <div className="app-sidebar-brand">
        <Link href="/dashboard" aria-label="Evechain dashboard" onClick={() => setMenuOpen(false)}><Brand /></Link>
        <button type="button" onClick={() => setMenuOpen(false)} className="app-mobile-close" aria-label="Close navigation"><X size={18}/></button>
      </div>

      <div className="app-sidebar-scroll">
        {groups.map(group => <section key={group.label} className="app-nav-group" aria-label={group.label}>
          <p className="app-nav-label">{group.label}</p>
          <nav className="app-nav-list">
            {group.links.map(item => {
              const Icon = item.icon;
              const active = isActive(pathname, item.href);
              return <Link
                key={item.href}
                href={item.href}
                onClick={() => setMenuOpen(false)}
                aria-current={active ? "page" : undefined}
                className={"app-nav-link " + (active ? "is-active" : "")}
              >
                <Icon size={17} strokeWidth={1.9} />
                <span>{item.label}</span>
              </Link>;
            })}
          </nav>
        </section>)}
      </div>

      <div className="app-sidebar-bottom">
        <Link href="/providers" onClick={() => setMenuOpen(false)} className="mb-3 block rounded-xl border border-slate-200 bg-slate-50 px-3 py-3 transition hover:border-slate-300">
          <span className="flex items-center justify-between gap-2">
            <span className="flex min-w-0 items-center gap-2 text-xs font-semibold text-slate-800"><Cloud size={15} className="shrink-0 text-slate-500"/> Provider connections</span>
            <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-bold tabular-nums text-slate-600">{connectedProviders.length}</span>
          </span>
          <span className="mt-1 block truncate text-[10px] text-slate-500">
            {connectedProviders.length ? connectedProviders.map(provider => provider.name).join(" · ") : "Connect a cloud account"}
          </span>
        </Link>
        <Link href="/settings" onClick={() => setMenuOpen(false)} className="app-settings-link">Workspace settings</Link>
        <div className="app-account-row">
          <span className="app-account-avatar" aria-hidden="true">{(account?.displayName || "E").trim().charAt(0).toUpperCase()}</span>
          <span className="app-account-copy">
            <strong>{account?.displayName || "Evechain member"}</strong>
            <small>{account?.email || account?.phoneE164 || "Signed-in account"}</small>
          </span>
          <button type="button" onClick={signOut} disabled={signingOut} aria-label="Sign out" title={signingOut ? "Signing out" : "Sign out"} className="app-signout">
            <LogOut size={15}/>
          </button>
        </div>
      </div>
    </aside>

    <header className="app-topbar">
      <div className="app-topbar-left">
        <button type="button" onClick={() => setMenuOpen(true)} className="app-mobile-menu" aria-label="Open navigation" aria-expanded={menuOpen} aria-controls="workspace-sidebar">
          <Menu size={19}/>
        </button>
        <div className="app-topbar-title">
          <span>WORKSPACE</span>
          <strong>{pageTitle}</strong>
        </div>
      </div>
      <Link href="/search" className="app-global-search" aria-label="Open EVE Intelligence search">
        <Search size={16}/>
        <span>Search anything in Evechain…</span>
        <kbd>⌘ K</kbd>
      </Link>
      <div className="app-topbar-account">
        <span className="app-account-avatar">{(account?.displayName || "E").trim().charAt(0).toUpperCase()}</span>
        <span className="hidden min-w-0 sm:grid">
          <strong>{account?.displayName || "Evechain member"}</strong>
          <small>Account</small>
        </span>
        <ArrowUpRight size={14} className="text-slate-400"/>
      </div>
    </header>
    {signOutError ? <div className="app-shell-error" role="alert">{signOutError}</div> : null}
  </>;
}
