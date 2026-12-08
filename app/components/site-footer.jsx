import Link from "next/link";
import { ArrowUpRight } from "lucide-react";

const links = [
  { href: "/deploy", label: "Deploy" },
  { href: "/guide", label: "Documentation" },
  { href: "/status", label: "Network status" },
  { href: "/console.html", label: "Operator console" }
];

export default function SiteFooter() {
  return (
    <footer className="mt-20 border-t border-slate-200 bg-white">
      <div className="mx-auto max-w-7xl px-4 py-9 sm:px-6 lg:px-8">
        <div className="flex flex-col justify-between gap-8 sm:flex-row sm:items-center">
          <Link href="/" className="flex w-fit items-center gap-3">
            <span className="grid size-9 place-items-center rounded-xl bg-slate-950"><img src="/evechain-mark.svg" width="22" height="22" alt="" className="size-5 object-contain brightness-0 invert" /></span>
            <span className="text-xs font-extrabold tracking-[0.16em] text-slate-900">EVECHAIN</span>
          </Link>
          <nav aria-label="Footer navigation" className="flex flex-wrap gap-x-6 gap-y-3">
            {links.map(link => <Link key={link.href} href={link.href} className="inline-flex items-center gap-1 text-sm font-medium text-slate-500 transition hover:text-slate-950">{link.label}{link.href === "/console.html" ? <ArrowUpRight size={12} /> : null}</Link>)}
          </nav>
        </div>
        <div className="mt-8 flex flex-col justify-between gap-2 border-t border-slate-100 pt-5 text-[11px] text-slate-400 sm:flex-row"><span>Independent infrastructure. One shared network.</span><span>Evechain Beta · Node services</span></div>
      </div>
    </footer>
  );
}
