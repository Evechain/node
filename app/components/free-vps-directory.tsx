"use client";

import { useMemo, useState } from "react";
import { ExternalLink, Search } from "lucide-react";
import ProviderLogo from "./provider-logo";
import { FREE_COMPUTE_CATALOG } from "../../lib/free-compute-catalog.mjs";

type DirectoryFilter = "all" | "no-card" | "trial" | "managed" | "providers";
type Entry = {
  id: string;
  name: string;
  providerId: string;
  group: "no-card" | "trial" | "managed" | "providers";
  kind: string;
  tags: string[];
  summary: string;
  specs: string;
  terms: string;
  caveat?: string;
  officialUrl: string;
  termsUrl?: string;
  integrated?: boolean;
};
const catalog = FREE_COMPUTE_CATALOG as unknown as Entry[];

const sections: { id: Exclude<DirectoryFilter, "all">; title: string; description: string }[] = [
  { id: "no-card", title: "Start without a payment card", description: "Actual no-card Linux VPS offers first, followed by short-lived and managed compute. Read the limits carefully." },
  { id: "trial", title: "Free trials and cloud credits", description: "Larger cloud machines for eligible new accounts. These offers may require card verification and can expire." },
  { id: "managed", title: "Free app and development compute", description: "Useful for building, testing and small apps. These services are not general-purpose root VPS plans." },
  { id: "providers", title: "More VPS and cloud server providers", description: "A broader directory for comparing paid server providers. Unverified claims are not tagged." }
];

const tagStyle: Record<string, string> = {
  "Recommended": "bg-blue-50 text-blue-800 dark:bg-blue-950/60 dark:text-blue-200",
  "Free": "bg-emerald-50 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200",
  "No card": "bg-sky-50 text-sky-800 dark:bg-sky-950/60 dark:text-sky-200",
  "Trial": "bg-violet-50 text-violet-800 dark:bg-violet-950/60 dark:text-violet-200",
  "Usually no card": "bg-sky-50 text-sky-800 dark:bg-sky-950/60 dark:text-sky-200",
  "Payment method required": "bg-amber-50 text-amber-900 dark:bg-amber-950/50 dark:text-amber-200",
  "Payment card required": "bg-amber-50 text-amber-900 dark:bg-amber-950/50 dark:text-amber-200",
  "Card required": "bg-amber-50 text-amber-900 dark:bg-amber-950/50 dark:text-amber-200",
  "Always Free tier": "bg-emerald-50 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200",
  "Free usage allowance": "bg-emerald-50 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200",
  "Free personal allowance": "bg-emerald-50 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200"
};

function matches(item: Entry, query: string) {
  const terms = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) return true;
  const content = [item.name, item.kind, item.summary, item.specs, item.terms, item.caveat || "", ...item.tags].join(" ").toLocaleLowerCase();
  return terms.every(term => content.includes(term));
}

export default function FreeVpsDirectory() {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<DirectoryFilter>("all");

  const grouped = useMemo(() => sections.map(section => ({
    ...section,
    items: catalog.filter(item =>
      item.group === section.id &&
      matches(item, query) &&
      (filter === "all" || filter === section.id)
    )
  })).filter(section => section.items.length), [query, filter]);

  const count = grouped.reduce((sum, section) => sum + section.items.length, 0);

  return (
    <section className="mt-14 border-t border-slate-200 pt-9 dark:border-slate-700" aria-labelledby="free-vps-directory-title">
      <header className="mb-6 max-w-3xl">
        <p className="text-[10px] font-bold uppercase tracking-[.17em] text-blue-700 dark:text-blue-300">VPS directory</p>
        <h2 id="free-vps-directory-title" className="mt-2 font-display text-2xl font-semibold tracking-tight text-slate-950 dark:text-slate-50 sm:text-3xl">Find a server that fits your budget.</h2>
        <p className="mt-2 text-sm leading-6 text-slate-600 dark:text-slate-400">Start with no-card compute, then compare free trials and other providers. Sign-up and billing stay directly with each provider.</p>
      </header>

      <div className="mb-5 flex flex-col gap-3 sm:flex-row">
        <div className="relative min-w-0 flex-1">
          <Search size={17} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-slate-400"/>
          <label htmlFor="vps-directory-search" className="sr-only">Search VPS directory</label>
          <input id="vps-directory-search" type="search" value={query} onChange={event => setQuery(event.target.value)}
            placeholder="Search providers, free trials, RAM, locations…" autoComplete="off"
            className="min-h-12 w-full rounded-xl border border-slate-200 bg-white pl-11 pr-4 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:focus:ring-blue-950"/>
        </div>
        <label className="sr-only" htmlFor="vps-directory-filter">Filter provider categories</label>
        <select id="vps-directory-filter" value={filter} onChange={event => setFilter(event.target.value as DirectoryFilter)}
          className="min-h-12 rounded-xl border border-slate-200 bg-white px-4 text-sm text-slate-700 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:focus:ring-blue-950 sm:w-64">
          <option value="all">All listings</option>
          <option value="no-card">No-card starting points</option>
          <option value="trial">Free trials and credits</option>
          <option value="managed">App and development compute</option>
          <option value="providers">Other VPS providers</option>
        </select>
      </div>

      <p className="mb-4 text-xs text-slate-500 dark:text-slate-400" aria-live="polite">{count} matching listings</p>

      {grouped.length ? grouped.map(section => <section key={section.id} className="mt-7" aria-label={section.title}>
        <div className="mb-3 border-b border-slate-200 pb-3 dark:border-slate-700">
          <h3 className="text-base font-semibold text-slate-950 dark:text-slate-100">{section.title}</h3>
          <p className="mt-1 text-xs leading-5 text-slate-500 dark:text-slate-400">{section.description}</p>
        </div>
        <div className="divide-y divide-slate-200 dark:divide-slate-700">
          {section.items.map(item => <article key={item.id} className="flex min-w-0 flex-col gap-3 py-5 sm:flex-row sm:items-start">
            <div className="flex min-w-0 flex-1 items-start gap-3">
              <ProviderLogo id={item.providerId} name={item.name} size={25}/>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <h4 className="text-sm font-semibold text-slate-950 dark:text-slate-100">{item.name}</h4>
                  <span className="text-[10px] text-slate-400">{item.kind}</span>
                </div>
                <p className="mt-1 text-xs leading-5 text-slate-600 dark:text-slate-400">{item.summary}</p>
                <p className="mt-2 text-xs font-medium leading-5 text-slate-800 dark:text-slate-200">{item.specs}</p>
                <p className="mt-2 text-[11px] leading-5 text-slate-500 dark:text-slate-400">{item.terms}</p>
                {item.caveat ? <p className="mt-1 text-[11px] leading-5 text-amber-800 dark:text-amber-200">{item.caveat}</p> : null}
                <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs font-semibold">
                  <a href={item.officialUrl} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-8 items-center gap-1.5 text-blue-700 hover:text-blue-900 dark:text-blue-300">Official site <ExternalLink size={12}/></a>
                  {item.termsUrl ? <a href={item.termsUrl} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-8 items-center gap-1.5 text-slate-500 hover:text-slate-800 dark:text-slate-400">Offer terms <ExternalLink size={12}/></a> : null}
                  {item.integrated ? <span className="text-[10px] font-medium text-emerald-700 dark:text-emerald-300">Evechain account inspection available</span> : null}
                </div>
              </div>
            </div>
            {item.tags.length ? <div className="flex shrink-0 flex-wrap gap-1.5 sm:max-w-48 sm:justify-end">
              {item.tags.map(tag => <span key={tag} className={"inline-flex min-h-6 items-center rounded-full px-2.5 py-1 text-[9px] font-bold " + (tagStyle[tag] || "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300")}>{tag}</span>)}
            </div> : null}
          </article>)}
        </div>
      </section>) : <div className="border-y border-slate-200 py-12 text-center dark:border-slate-700">
        <Search size={21} className="mx-auto text-slate-300"/>
        <p className="mt-3 text-sm font-semibold text-slate-800 dark:text-slate-200">No providers match that search</p>
        <button type="button" onClick={() => { setQuery(""); setFilter("all"); }} className="mt-3 text-xs font-semibold text-blue-700 dark:text-blue-300">Show all listings</button>
      </div>}

      <p className="mt-7 border-t border-slate-200 pt-5 text-xs leading-6 text-slate-500 dark:border-slate-700">
        Only six providers are currently connected to Evechain account inspection: DigitalOcean, Hetzner, Vultr, Akamai Cloud (Linode), UpCloud and Scaleway. Other listings open the provider's own website. The directory does not create accounts or servers; VM provisioning in Evechain remains disabled.
      </p>
    </section>
  );
}
