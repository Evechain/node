import Link from "next/link";
import { ArrowUpRight } from "lucide-react";

const links=[
  {href:"/deploy",label:"Deploy"},
  {href:"/guide",label:"Documentation"},
  {href:"/status",label:"Network status"},
  {href:"/console",label:"Operator console"},
  {href:"/search",label:"Search"},
  {href:"/settings",label:"Settings"}
];

export default function SiteFooter(){
  return <footer className="mt-16 border-t border-slate-200 bg-white">
    <div className="mx-auto max-w-[1440px] px-4 py-8 sm:px-8 xl:px-12">
      <div className="flex flex-col justify-between gap-7 sm:flex-row sm:items-center">
        <Link href="/" className="flex w-fit items-center gap-3">
          <span className="grid size-9 place-items-center rounded-lg bg-slate-950"><img src="/evechain-mark.svg" width="22" height="22" alt="" className="size-5 brightness-0 invert"/></span>
          <span className="text-xs font-extrabold tracking-[.16em] text-slate-900">EVECHAIN</span>
        </Link>
        <nav aria-label="Footer navigation" className="flex max-w-3xl flex-wrap gap-x-5 gap-y-3">
          {links.map(link=><Link key={link.href} href={link.href} className="inline-flex min-h-8 items-center gap-1 text-xs font-medium text-slate-500 transition hover:text-slate-950">{link.label}{link.href==="/console"?<ArrowUpRight size={12}/>:null}</Link>)}
        </nav>
      </div>
      <div className="mt-7 flex flex-col justify-between gap-2 border-t border-slate-100 pt-5 text-[11px] text-slate-400 sm:flex-row"><span>Independent infrastructure. One shared network.</span><span>Evechain Beta · Node services</span></div>
    </div>
  </footer>;
}
