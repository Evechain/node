"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ArrowRight, LogOut, Menu, Search, Settings, X } from "lucide-react";

const links = [
  { href: "/", label: "Overview", number: "01" },
  { href: "/deploy", label: "Deploy a node", number: "02" },
  { href: "/guide", label: "How it works", number: "03" },
  { href: "/status", label: "Network status", number: "04" },
  { href: "/console", label: "Operator console", number: "05" }
];

function Brand() {
  return <span className="flex shrink-0 items-center gap-3">
    <span className="grid size-10 place-items-center rounded-xl bg-slate-950"><img src="/evechain-mark.svg" width="26" height="26" alt="" className="size-6 brightness-0 invert"/></span>
    <span className="grid leading-none"><strong className="text-[13px] font-extrabold tracking-[.17em] text-slate-950">EVECHAIN</strong><small className="mt-1.5 text-[9px] font-semibold tracking-[.19em] text-slate-500">NODE SERVICES</small></span>
  </span>;
}

export default function SiteHeader({ account }) {
  const pathname = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState("");

  useEffect(() => { setOpen(false); }, [pathname]);

  useEffect(() => {
    const onKey = event => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setOpen(false);
        router.push("/search");
      }
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [router]);

  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = previous; };
  }, [open]);

  async function signOut() {
    setSigningOut(true);
    setSignOutError("");
    try {
      const response = await fetch("/api/account/session", { method: "DELETE", cache: "no-store" });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Could not sign out.");
      setOpen(false);
      router.replace("/");
      router.refresh();
    } catch (error) {
      setSignOutError(error instanceof Error ? error.message : "Could not sign out.");
    } finally {
      setSigningOut(false);
    }
  }

  return <>
    <header className="sticky top-0 z-40 w-full border-b border-slate-200 bg-white/95 backdrop-blur-xl">
      <div className="mx-auto flex min-h-[68px] max-w-[1440px] items-center justify-between gap-3 px-4 sm:min-h-[76px] sm:px-8 xl:px-12">
        <Link href="/" aria-label="Evechain Node Services home"><Brand/></Link>

        <nav aria-label="Primary navigation" className="hidden h-full items-center gap-0.5 xl:flex">
          {links.map(item => {
            const active = pathname === item.href || (item.href !== "/" && pathname.startsWith(item.href + "/"));
            return <Link key={item.href} href={item.href} aria-current={active ? "page" : undefined}
              className={"relative inline-flex min-h-[76px] items-center px-3 text-[12px] font-semibold transition-colors " + (active ? "text-blue-700" : "text-slate-500 hover:text-slate-950")}>
              {item.label}
              {active && <span className="absolute inset-x-3 bottom-0 h-0.5 rounded-full bg-blue-700"/>}
            </Link>;
          })}
        </nav>

        <div className="flex shrink-0 items-center gap-2">
          <Link href="/search" className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-slate-200 px-3 text-xs font-semibold text-slate-600 transition hover:bg-slate-50" aria-label="Search Evechain">
            <Search size={15}/><span className="hidden sm:inline">Search</span><kbd className="hidden rounded border border-slate-200 px-1.5 py-0.5 text-[9px] text-slate-400 lg:inline">⌘ K</kbd>
          </Link>
          <Link href="/settings" className={"grid size-10 place-items-center rounded-xl border transition " + (pathname.startsWith("/settings") ? "border-blue-200 bg-blue-50 text-blue-700" : "border-slate-200 text-slate-600 hover:bg-slate-50")} aria-label="Settings" title="Settings">
            <Settings size={16}/>
          </Link>
          <div className="hidden max-w-[160px] border-l border-slate-200 pl-3 2xl:block">
            <p className="truncate text-xs font-semibold text-slate-900">{account.displayName}</p>
            <p className="truncate text-[10px] text-slate-500">{account.email || account.phoneE164 || "Evechain account"}</p>
          </div>
          <button type="button" onClick={signOut} disabled={signingOut} className="hidden min-h-10 items-center gap-2 rounded-xl border border-slate-200 px-3 text-xs font-semibold text-slate-600 transition hover:border-slate-300 hover:bg-slate-50 disabled:opacity-50 sm:inline-flex"><LogOut size={14}/><span className="hidden 2xl:inline">{signingOut ? "Signing out" : "Sign out"}</span></button>
          <button type="button" onClick={() => setOpen(true)} className="grid size-10 place-items-center rounded-xl border border-slate-200 text-slate-700 xl:hidden" aria-label="Open navigation" aria-expanded={open} aria-controls="full-screen-navigation"><Menu size={19}/></button>
        </div>
      </div>
    </header>

    {signOutError && <div className="border-b border-rose-200 bg-rose-50 px-4 py-2 text-center text-xs text-rose-800" role="alert">{signOutError}</div>}

    {open && <div id="full-screen-navigation" role="dialog" aria-modal="true" aria-label="Site navigation" className="fixed inset-0 z-[100] flex min-h-[100dvh] flex-col overflow-y-auto bg-white xl:hidden">
      <div className="flex min-h-[68px] shrink-0 items-center justify-between border-b border-slate-200 px-4 sm:px-8">
        <Link href="/" onClick={() => setOpen(false)} aria-label="Evechain home"><Brand/></Link>
        <button type="button" onClick={() => setOpen(false)} className="grid size-10 place-items-center rounded-xl border border-slate-200 text-slate-700" aria-label="Close navigation"><X size={19}/></button>
      </div>
      <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col px-5 py-7 sm:px-10">
        <p className="mb-4 text-[10px] font-bold uppercase tracking-[.18em] text-blue-700">Navigate Evechain</p>
        <nav className="divide-y divide-slate-200 border-y border-slate-200" aria-label="Mobile navigation">
          {links.map(item => {
            const active = pathname === item.href || (item.href !== "/" && pathname.startsWith(item.href + "/"));
            return <Link key={item.href} href={item.href} onClick={() => setOpen(false)} aria-current={active ? "page" : undefined} className="flex min-h-[64px] items-center gap-4 py-3">
              <span className="w-7 text-[10px] font-semibold tabular-nums text-slate-400">{item.number}</span>
              <span className={"flex-1 font-display text-xl font-semibold tracking-tight " + (active ? "text-blue-700" : "text-slate-900")}>{item.label}</span>
              <ArrowRight size={17} className={active ? "text-blue-700" : "text-slate-300"}/>
            </Link>;
          })}
        </nav>
        <div className="mt-5 grid grid-cols-2 gap-3">
          <Link href="/search" onClick={() => setOpen(false)} className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700"><Search size={15}/> Search</Link>
          <Link href="/settings" onClick={() => setOpen(false)} className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700"><Settings size={15}/> Settings</Link>
        </div>
        <div className="mt-auto border-t border-slate-200 pt-6">
          <p className="text-sm font-semibold text-slate-900">{account.displayName}</p>
          <p className="mt-1 break-all text-xs text-slate-500">{account.email || account.phoneE164 || "Evechain account"}</p>
          <button type="button" onClick={signOut} disabled={signingOut} className="mt-4 inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-slate-600"><LogOut size={16}/>{signingOut ? "Signing out…" : "Sign out"}</button>
        </div>
      </div>
    </div>}
  </>;
}
