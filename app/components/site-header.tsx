"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ArrowRight, LogOut, Menu, X } from "lucide-react";

const links = [
  { href: "/", label: "Overview", number: "01" },
  { href: "/deploy", label: "Deploy a node", number: "02" },
  { href: "/guide", label: "How it works", number: "03" },
  { href: "/status", label: "Network status", number: "04" },
  { href: "/console", label: "Operator console", number: "05" }
];

export default function SiteHeader({ account }) {
  const pathname = usePathname();
  const router = useRouter();
  const [open,setOpen]=useState(false);
  const [signingOut,setSigningOut]=useState(false);

  useEffect(()=>{setOpen(false);},[pathname]);
  useEffect(()=>{
    if(!open) return;
    const onKey=(event)=>{if(event.key==="Escape")setOpen(false);};
    window.addEventListener("keydown",onKey);
    document.body.style.overflow="hidden";
    return ()=>{window.removeEventListener("keydown",onKey);document.body.style.overflow="";};
  },[open]);

  async function signOut(){
    setSigningOut(true);
    try { await fetch("/api/account/session",{method:"DELETE",cache:"no-store"}); }
    finally { router.refresh(); setSigningOut(false); }
  }

  return <>
    <header className="sticky top-0 z-40 w-full border-b border-slate-200 bg-white/95 backdrop-blur">
      <div className="mx-auto flex h-[82px] max-w-[1440px] items-center justify-between gap-6 px-5 sm:px-8 xl:px-12">
        <Link href="/" className="flex shrink-0 items-center gap-3" aria-label="Evechain Node Services home">
          <span className="grid size-11 place-items-center rounded-xl bg-slate-950"><img src="/evechain-mark.svg" width="27" height="27" alt="" className="size-7 brightness-0 invert"/></span>
          <span className="grid leading-none"><strong className="text-[13px] font-extrabold tracking-[.17em] text-slate-950">EVECHAIN</strong><small className="mt-1.5 text-[9px] font-semibold tracking-[.19em] text-slate-500">NODE SERVICES</small></span>
        </Link>

        <nav aria-label="Primary navigation" className="hidden h-full items-center gap-1 lg:flex">
          {links.map(item=>{
            const active=pathname===item.href || (item.href!=="/" && pathname.startsWith(item.href+"/"));
            return <Link key={item.href} href={item.href} aria-current={active?"page":undefined} className={"relative inline-flex h-full items-center px-4 text-[13px] font-semibold transition-colors "+(active?"text-blue-700":"text-slate-500 hover:text-slate-950")}>
              {item.label}
              {active&&<span className="absolute inset-x-4 bottom-0 h-0.5 rounded-full bg-blue-700"/>}
            </Link>;
          })}
        </nav>

        <div className="hidden shrink-0 items-center gap-4 lg:flex">
          <div className="max-w-[180px] border-l border-slate-200 pl-4">
            <p className="truncate text-xs font-semibold text-slate-900">{account.displayName}</p>
            <p className="truncate text-[10px] text-slate-500">{account.email||account.phoneE164||"Verified account"}</p>
          </div>
          <button type="button" onClick={signOut} disabled={signingOut} className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-slate-200 px-3.5 text-xs font-semibold text-slate-600 transition hover:border-slate-300 hover:bg-slate-50 disabled:opacity-50"><LogOut size={14}/>{signingOut?"Signing out":"Sign out"}</button>
        </div>

        <button type="button" onClick={()=>setOpen(true)} className="grid size-11 place-items-center rounded-lg border border-slate-200 text-slate-700 lg:hidden" aria-label="Open full-screen navigation" aria-expanded={open} aria-controls="full-screen-navigation"><Menu size={20}/></button>
      </div>
    </header>

    {open&&<div id="full-screen-navigation" role="dialog" aria-modal="true" aria-label="Site navigation" className="fixed inset-0 z-[100] flex min-h-screen flex-col overflow-y-auto bg-white lg:hidden">
      <div className="flex h-[82px] shrink-0 items-center justify-between border-b border-slate-200 px-5 sm:px-8">
        <Link href="/" onClick={()=>setOpen(false)} className="flex items-center gap-3">
          <span className="grid size-11 place-items-center rounded-xl bg-slate-950"><img src="/evechain-mark.svg" alt="" className="size-7 brightness-0 invert"/></span>
          <span className="grid leading-none"><strong className="text-[13px] font-extrabold tracking-[.17em]">EVECHAIN</strong><small className="mt-1.5 text-[9px] font-semibold tracking-[.19em] text-slate-500">NODE SERVICES</small></span>
        </Link>
        <button type="button" onClick={()=>setOpen(false)} className="grid size-11 place-items-center rounded-lg border border-slate-200 text-slate-700" aria-label="Close navigation"><X size={20}/></button>
      </div>
      <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col px-6 py-10 sm:px-10">
        <p className="mb-5 text-[10px] font-bold uppercase tracking-[.18em] text-blue-700">Navigate Evechain</p>
        <nav className="divide-y divide-slate-200 border-y border-slate-200" aria-label="Full-screen navigation">
          {links.map(item=>{
            const active=pathname===item.href;
            return <Link key={item.href} href={item.href} onClick={()=>setOpen(false)} aria-current={active?"page":undefined} className="flex min-h-[76px] items-center gap-5 py-4">
              <span className="w-7 text-[11px] font-semibold tabular-nums text-slate-400">{item.number}</span>
              <span className={"flex-1 font-display text-2xl font-semibold tracking-tight "+(active?"text-blue-700":"text-slate-900")}>{item.label}</span>
              <ArrowRight size={18} className={active?"text-blue-700":"text-slate-300"}/>
            </Link>;
          })}
        </nav>
        <div className="mt-auto border-t border-slate-200 pt-7">
          <p className="text-sm font-semibold text-slate-900">{account.displayName}</p>
          <p className="mt-1 text-xs text-slate-500">{account.email}</p>
          <button type="button" onClick={signOut} disabled={signingOut} className="mt-5 inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-slate-600"><LogOut size={16}/>{signingOut?"Signing out":"Sign out"}</button>
        </div>
      </div>
    </div>}
  </>;
}
