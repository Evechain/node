"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { ArrowUpRight, Menu, X } from "lucide-react";
import { Button } from "./ui/button";

const links = [
  { href: "/", label: "Overview" },
  { href: "/deploy", label: "Deploy a node" },
  { href: "/guide", label: "How it works" },
  { href: "/status", label: "Network status" }
];

export default function SiteHeader() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [pathname]);

  return (
    <header className="sticky top-0 z-40 border-b border-slate-200/90 bg-white/95 backdrop-blur">
      <div className="mx-auto flex h-[72px] max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
        <Link className="flex items-center gap-3" href="/" aria-label="Evechain Node home">
          <span className="grid size-10 place-items-center rounded-xl bg-slate-950">
            <img src="/evechain-mark.svg" width="25" height="25" alt="" className="size-6 object-contain brightness-0 invert" />
          </span>
          <span className="grid leading-none">
            <strong className="text-[13px] font-extrabold tracking-[0.16em] text-slate-950">EVECHAIN</strong>
            <small className="mt-1.5 text-[9px] font-semibold tracking-[0.19em] text-slate-500">NODE SERVICES</small>
          </span>
        </Link>

        <div className="hidden items-center gap-1 md:flex">
          <nav aria-label="Primary navigation" className="flex items-center gap-1">
            {links.map(item => {
              const active = pathname === item.href;
              return <Link key={item.href} href={item.href} aria-current={active ? "page" : undefined} className={"rounded-lg px-4 py-2.5 text-[13px] font-semibold transition " + (active ? "bg-slate-100 text-slate-950" : "text-slate-600 hover:bg-slate-50 hover:text-slate-950")}>{item.label}</Link>;
            })}
          </nav>
          <span className="mx-2 h-6 w-px bg-slate-200" />
          <Button asChild size="sm" className="rounded-lg">
            <Link href="/console.html">Operator console <ArrowUpRight size={14} /></Link>
          </Button>
        </div>

        <Button variant="outline" size="icon" className="md:hidden" type="button" aria-label={open ? "Close navigation" : "Open navigation"} aria-expanded={open} aria-controls="mobile-navigation" onClick={() => setOpen(value => !value)}>
          {open ? <X size={19} /> : <Menu size={19} />}
        </Button>
      </div>

      {open && <nav id="mobile-navigation" aria-label="Mobile navigation" className="border-t border-slate-200 bg-white p-3 shadow-lg md:hidden">
        <div className="mx-auto grid max-w-7xl gap-1 px-1">
          {links.map(item => <Link key={item.href} href={item.href} aria-current={pathname === item.href ? "page" : undefined} className="rounded-lg px-3 py-3 text-sm font-semibold text-slate-700 hover:bg-slate-50">{item.label}</Link>)}
          <Link href="/console.html" className="flex items-center justify-between rounded-lg bg-slate-950 px-3 py-3 text-sm font-semibold text-white">Operator console <ArrowUpRight size={15} /></Link>
        </div>
      </nav>}
    </header>
  );
}
