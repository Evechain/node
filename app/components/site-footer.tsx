import Link from "next/link";

const links = [
  { href: "/dashboard", label: "Dashboard" },
  { href: "/deployments", label: "Deployments" },
  { href: "/providers", label: "Providers" },
  { href: "/guide", label: "Documentation" },
  { href: "/status", label: "Network status" },
  { href: "/console", label: "Operator console" },
  { href: "/search", label: "Ever Intelligent" },
  { href: "/settings", label: "Settings" }
];

export default function SiteFooter() {
  return <footer className="mt-14 border-t border-slate-200 bg-white">
    <div className="mx-auto max-w-[1500px] px-4 py-7 sm:px-7 lg:px-10">
      <div className="flex flex-col justify-between gap-6 sm:flex-row sm:items-center">
        <Link href="/dashboard" className="flex w-fit items-center gap-3">
          <span className="grid size-9 place-items-center rounded-lg bg-slate-950"><img src="/evechain-mark.svg" width="22" height="22" alt="" className="size-5 brightness-0 invert"/></span>
          <span className="text-xs font-extrabold tracking-[.16em] text-slate-900">EVECHAIN</span>
        </Link>
        <nav aria-label="Footer navigation" className="flex max-w-4xl flex-wrap gap-x-5 gap-y-2">
          {links.map(link => <Link key={link.href} href={link.href} className="inline-flex min-h-8 items-center text-[11px] font-medium text-slate-500 transition hover:text-slate-950">{link.label}</Link>)}
        </nav>
      </div>
      <div className="mt-6 flex flex-col justify-between gap-2 border-t border-slate-100 pt-5 text-[10px] text-slate-400 sm:flex-row"><span>Independent infrastructure. One shared network.</span><span>Evechain Beta · Node services</span></div>
    </div>
  </footer>;
}
