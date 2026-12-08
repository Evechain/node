"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { ArrowRight, ExternalLink, Search } from "lucide-react";
import ProviderLogo from "./provider-logo";
import { FREE_COMPUTE_CATALOG } from "../../lib/free-compute-catalog.mjs";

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

const CONNECTABLE_PROVIDER_IDS = new Set([
  "digitalocean",
  "hetzner",
  "vultr",
  "linode",
  "upcloud",
  "scaleway"
]);

// A catalogue entry is shown only when the provider has an implemented
// Evechain account-validation and live-catalogue adapter.
const catalog = (FREE_COMPUTE_CATALOG as unknown as Entry[]).filter(item =>
  item.group === "providers" &&
  item.integrated === true &&
  CONNECTABLE_PROVIDER_IDS.has(item.providerId)
);

const tagStyle: Record<string, string> = {
  "Recommended": "bg-blue-50 text-blue-800 dark:bg-blue-950/60 dark:text-blue-200",
  "Free": "bg-emerald-50 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200",
  "No card": "bg-sky-50 text-sky-800 dark:bg-sky-950/60 dark:text-sky-200",
  "Trial": "bg-violet-50 text-violet-800 dark:bg-violet-950/60 dark:text-violet-200"
};

function matches(item: Entry, query: string) {
  const terms = query.trim().toLocaleLowerCase().split(/\\s+/).filter(Boolean);
  if (!terms.length) return true;
  const content = [
    item.name, item.providerId, item.kind, item.summary, item.specs,
    item.terms, item.caveat || "", ...item.tags
  ].join(" ").toLocaleLowerCase();
  return terms.every(term => content.includes(term));
}

export default function FreeVpsDirectory() {
  const [query, setQuery] = useState("");

  const items = useMemo(
    () => catalog.filter(item => matches(item, query)),
    [query]
  );

  return (
    <section className="mt-14 border-t border-slate-200 pt-9 dark:border-slate-700" aria-labelledby="connectable-vps-title">
      <header className="mb-6 max-w-3xl">
        <p className="text-[10px] font-bold uppercase tracking-[.17em] text-blue-700 dark:text-blue-300">Evechain connections</p>
        <h2 id="connectable-vps-title" className="mt-2 font-display text-2xl font-semibold tracking-tight text-slate-950 dark:text-slate-50 sm:text-3xl">Connect a supported VPS provider.</h2>
        <p className="mt-2 text-sm leading-6 text-slate-600 dark:text-slate-400">Only cloud providers with working Evechain account-connection adapters appear here. Connect your own account to inspect its live regions and server plans.</p>
      </header>

      <div className="relative mb-5 max-w-2xl">
        <Search size={17} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-slate-400"/>
        <label htmlFor="vps-directory-search" className="sr-only">Search supported VPS providers</label>
        <input id="vps-directory-search" type="search" value={query} onChange={event => setQuery(event.target.value)}
          placeholder="Search connected providers…" autoComplete="off"
          className="min-h-12 w-full rounded-xl border border-slate-200 bg-white pl-11 pr-4 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:focus:ring-blue-950"/>
      </div>

      {items.length ? <div className="divide-y divide-slate-200 border-y border-slate-200 dark:divide-slate-700 dark:border-slate-700">
        {items.map(item => <article key={item.id} className="flex min-w-0 flex-col gap-4 py-5 sm:flex-row sm:items-start">
          <div className="flex min-w-0 flex-1 items-start gap-3">
            <ProviderLogo id={item.providerId} name={item.name} size={25}/>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <h3 className="text-sm font-semibold text-slate-950 dark:text-slate-100">{item.name}</h3>
                <span className="text-[10px] text-emerald-700 dark:text-emerald-300">Evechain connection supported</span>
              </div>
              <p className="mt-1 text-xs leading-5 text-slate-600 dark:text-slate-400">{item.summary}</p>
              <p className="mt-2 text-xs font-medium leading-5 text-slate-800 dark:text-slate-200">{item.specs}</p>
              <p className="mt-2 text-[11px] leading-5 text-slate-500 dark:text-slate-400">{item.terms}</p>
              {item.caveat ? <p className="mt-1 text-[11px] leading-5 text-amber-800 dark:text-amber-200">{item.caveat}</p> : null}
              <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs font-semibold">
                <a href={item.officialUrl} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-8 items-center gap-1.5 text-blue-700 hover:text-blue-900 dark:text-blue-300">Official site <ExternalLink size={12}/></a>
                {item.termsUrl ? <a href={item.termsUrl} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-8 items-center gap-1.5 text-slate-500 hover:text-slate-800 dark:text-slate-400">Offer terms <ExternalLink size={12}/></a> : null}
              </div>
            </div>
          </div>
          <div className="flex shrink-0 items-center sm:pt-2">
            <Link href={"/deploy?provider=" + encodeURIComponent(item.providerId) + "#provider-connection"}
              className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl bg-slate-950 px-4 py-2 text-xs font-semibold text-white transition hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 dark:bg-white dark:text-slate-950 dark:hover:bg-slate-200">
              Connect to Evechain <ArrowRight size={14}/>
            </Link>
          </div>
          {item.tags.length ? <div className="flex shrink-0 flex-wrap gap-1.5 sm:max-w-48 sm:justify-end">
            {item.tags.map(tag => <span key={tag} className={"inline-flex min-h-6 items-center rounded-full px-2.5 py-1 text-[9px] font-bold " + (tagStyle[tag] || "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300")}>{tag}</span>)}
          </div> : null}
        </article>)}
      </div> : <div className="border-y border-slate-200 py-12 text-center dark:border-slate-700">
        <Search size={21} className="mx-auto text-slate-300"/>
        <p className="mt-3 text-sm font-semibold text-slate-800 dark:text-slate-200">No supported providers match that search</p>
        <button type="button" onClick={() => setQuery("")} className="mt-3 text-xs font-semibold text-blue-700 dark:text-blue-300">Show supported providers</button>
      </div>}

      <p className="mt-7 border-t border-slate-200 pt-5 text-xs leading-6 text-slate-500 dark:border-slate-700">
        Connecting verifies your provider API token and reads your account's available regions and server plans. Tokens are used for the verification request and are not saved. Creating or bootstrapping a VPS from Evechain is not enabled yet; no server or charge is created by connecting.
      </p>
    </section>
  );
}
