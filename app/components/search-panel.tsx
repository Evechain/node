"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { ArrowRight, BookOpen, Cloud, Command, FileText, Search, ShieldCheck, SlidersHorizontal, X } from "lucide-react";

type SearchItem = {
  title: string;
  category: "Workspace" | "Infrastructure" | "Guides" | "Security";
  description: string;
  href: string;
  keywords: string;
  external?: boolean;
};

const INDEX: SearchItem[] = [
  { title: "Overview", category: "Workspace", description: "Evechain Node Services home and deployment overview.", href: "/", keywords: "home dashboard workspace start" },
  { title: "Deploy a node", category: "Infrastructure", description: "Connect a cloud provider, inspect live regions and server plans.", href: "/deploy", keywords: "deploy provisioning cloud VPS virtual private server compute server machine hosting" },
  { title: "DigitalOcean", category: "Infrastructure", description: "Inspect DigitalOcean account access, regions and Droplet sizes.", href: "/deploy", keywords: "digital ocean droplet api provider" },
  { title: "Hetzner Cloud", category: "Infrastructure", description: "Inspect Hetzner Cloud locations, server types and Ubuntu images.", href: "/deploy", keywords: "hetzner cloud servers cx cpx cax" },
  { title: "Vultr", category: "Infrastructure", description: "Inspect Vultr regions, Cloud Compute plans and operating systems.", href: "/deploy", keywords: "vultr high frequency vc2 cloud compute" },
  { title: "Akamai Cloud (Linode)", category: "Infrastructure", description: "Inspect Linode regions and shared or dedicated CPU instance types.", href: "/deploy", keywords: "akamai linode vps cloud compute" },
  { title: "UpCloud", category: "Infrastructure", description: "Inspect UpCloud public zones and available server plans.", href: "/deploy", keywords: "upcloud vps cloud server plan zone" },
  { title: "Scaleway", category: "Infrastructure", description: "Inspect Scaleway instance zones and machine types.", href: "/deploy", keywords: "scaleway instance server cloud france netherlands poland" },
  { title: "How deployment works", category: "Guides", description: "Understand provider account checks, server review and node readiness.", href: "/guide", keywords: "guide onboarding how to setup deployment process" },
  { title: "Network status", category: "Workspace", description: "Review deployment service and Beta network readiness signals.", href: "/status", keywords: "status live health readiness network beta service" },
  { title: "Operator console", category: "Workspace", description: "Open the Evechain Node Agent operations console.", href: "/console", keywords: "operator node agent logs manage operations" },
  { title: "Settings", category: "Security", description: "Change appearance, device theme, layout density and account options.", href: "/settings", keywords: "preferences theme dark light system appearance account security profile export" },
  { title: "Sign in and account security", category: "Security", description: "Use email and password or connected identity providers to access your account.", href: "/", keywords: "login sign in sign up google github email password session security" },
  { title: "Provider credentials", category: "Security", description: "Learn how scoped cloud API tokens are used for account inspection.", href: "/deploy", keywords: "api token key secret permissions cloud access security privacy" },
  { title: "Search Evechain", category: "Workspace", description: "Search pages, infrastructure providers, deployment information and account settings.", href: "/search", keywords: "search find lookup explore" }
];

const categories = ["All", "Workspace", "Infrastructure", "Guides", "Security"] as const;

export default function SearchPanel() {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<(typeof categories)[number]>("All");

  useEffect(() => {
    const initial = new URLSearchParams(window.location.search).get("q") || "";
    setQuery(initial);
  }, []);

  const results = useMemo(() => {
    const normalized = query.trim().toLocaleLowerCase();
    return INDEX.filter(item => {
      const categoryMatch = category === "All" || item.category === category;
      const text = (item.title + " " + item.description + " " + item.keywords).toLocaleLowerCase();
      const terms = normalized.split(/\\s+/).filter(Boolean);
      const queryMatch = !terms.length || terms.every(term => text.includes(term));
      return categoryMatch && queryMatch;
    }).slice(0, 30);
  }, [query, category]);

  return (
    <main id="main-content" className="mx-auto w-full max-w-[1100px] px-4 pb-16 pt-8 sm:px-8 lg:pt-14">
      <div className="mb-8">
        <p className="text-[10px] font-bold uppercase tracking-[.18em] text-blue-700">Evechain discovery</p>
        <h1 className="mt-2 font-display text-3xl font-semibold tracking-tight text-slate-950 sm:text-4xl">Search the workspace.</h1>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600">Find infrastructure providers, deployment information, operator tools, network status and settings.</p>
      </div>

      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm" aria-label="Search workspace">
        <label htmlFor="workspace-search" className="sr-only">Search Evechain Node Services</label>
        <div className="flex items-center gap-3 px-4 sm:px-5">
          <Search size={20} className="shrink-0 text-slate-400"/>
          <input id="workspace-search" autoFocus type="search" value={query} onChange={event => setQuery(event.target.value)}
            placeholder="Search providers, VPS plans, guides, settings…" className="min-h-[62px] w-full min-w-0 bg-transparent text-base text-slate-950 outline-none placeholder:text-slate-400 sm:text-lg"/>
          {query && <button type="button" onClick={() => setQuery("")} className="grid size-9 shrink-0 place-items-center rounded-lg text-slate-400 hover:bg-slate-100" aria-label="Clear search"><X size={17}/></button>}
          <span className="hidden shrink-0 items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-[10px] text-slate-400 sm:inline-flex"><Command size={11}/> K</span>
        </div>
        <div className="flex gap-2 overflow-x-auto border-t border-slate-100 px-4 py-3 sm:px-5">
          {categories.map(value => <button key={value} type="button" aria-pressed={category === value} onClick={() => setCategory(value)}
            className={"min-h-8 shrink-0 rounded-full px-3 text-[11px] font-semibold transition " + (category === value ? "bg-slate-950 text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200")}>{value}</button>)}
        </div>
        <div className="border-t border-slate-100">
          <div className="flex items-center justify-between gap-3 px-4 py-3 sm:px-5"><p className="text-[10px] font-bold uppercase tracking-[.14em] text-slate-400">{query.trim() ? "Search results" : "Explore Evechain"}</p><p className="text-[10px] tabular-nums text-slate-400">{results.length} {results.length === 1 ? "result" : "results"}</p></div>
          {results.length ? <div className="divide-y divide-slate-100">
            {results.map(item => <Link key={item.title} href={item.href} className="group flex min-h-[76px] items-center gap-4 px-4 py-4 transition hover:bg-slate-50 sm:px-5">
              <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-slate-100 text-slate-600">
                {item.category === "Infrastructure" ? <Cloud size={18}/> : item.category === "Guides" ? <BookOpen size={18}/> : item.category === "Security" ? <ShieldCheck size={18}/> : <FileText size={18}/>}
              </span>
              <span className="min-w-0 flex-1"><span className="flex flex-wrap items-center gap-2"><strong className="text-sm font-semibold text-slate-900">{item.title}</strong><span className="rounded-full bg-slate-100 px-2 py-0.5 text-[9px] font-semibold text-slate-500">{item.category}</span></span><span className="mt-1 block text-xs leading-5 text-slate-500">{item.description}</span></span>
              <ArrowRight size={16} className="shrink-0 text-slate-300 transition group-hover:translate-x-1 group-hover:text-blue-700"/>
            </Link>)}
          </div> : <div className="px-5 py-12 text-center"><SlidersHorizontal size={22} className="mx-auto text-slate-300"/><p className="mt-3 text-sm font-semibold text-slate-800">No matching results</p><p className="mt-1 text-xs text-slate-500">Try a provider name, “VPS”, “status”, “guide” or “settings”.</p></div>}
        </div>
      </section>
      <p className="mt-4 text-[11px] leading-5 text-slate-500">This search currently covers Evechain Node Services pages and its built-in provider directory. It is not a general public-web search engine.</p>
    </main>
  );
}
