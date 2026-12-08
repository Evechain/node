"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import type { LucideIcon } from "lucide-react";
import {
  Activity, ArrowUpRight, BookOpen, Boxes, CheckCircle2, Cloud, Command,
  FileText, LayoutDashboard, LockKeyhole, Network, Search, Server,
  ShieldCheck, SlidersHorizontal, Sparkles, TerminalSquare, X
} from "lucide-react";

type Category = "Workspace" | "Infrastructure" | "Operations" | "Knowledge" | "Account";
type SearchItem = {
  title: string;
  category: Category;
  description: string;
  href: string;
  keywords: string;
  icon: LucideIcon;
  priority: number;
};

const INDEX: SearchItem[] = [
  { title: "Dashboard", category: "Workspace", description: "Your Evechain workspace, service readiness and shortcuts.", href: "/dashboard", keywords: "home overview start activity metrics summary main page", icon: LayoutDashboard, priority: 100 },
  { title: "Deployments", category: "Workspace", description: "Review deployment eligibility, launch gates and the current deployment state.", href: "/deployments", keywords: "deployment history vm instance create launch provision status jobs", icon: Boxes, priority: 96 },
  { title: "Cloud providers", category: "Infrastructure", description: "Browse supported VPS providers and inspect your cloud account.", href: "/deploy", keywords: "cloud hosting infrastructure provider catalogue connect token api", icon: Cloud, priority: 94 },
  { title: "DigitalOcean", category: "Infrastructure", description: "Inspect DigitalOcean account access, regions and Droplet sizes.", href: "/deploy", keywords: "digital ocean droplet vps server api provider", icon: Cloud, priority: 88 },
  { title: "Hetzner Cloud", category: "Infrastructure", description: "Inspect Hetzner Cloud locations, server types and Ubuntu images.", href: "/deploy", keywords: "hetzner cloud servers cx cpx cax vps europe", icon: Cloud, priority: 87 },
  { title: "Vultr", category: "Infrastructure", description: "Inspect Vultr regions, Cloud Compute plans and operating systems.", href: "/deploy", keywords: "vultr high frequency vc2 cloud compute vps", icon: Cloud, priority: 86 },
  { title: "Akamai Cloud (Linode)", category: "Infrastructure", description: "Inspect Linode regions and shared or dedicated CPU instance types.", href: "/deploy", keywords: "akamai linode vps cloud compute virtual server", icon: Cloud, priority: 85 },
  { title: "UpCloud", category: "Infrastructure", description: "Inspect UpCloud public zones and available server plans.", href: "/deploy", keywords: "upcloud vps cloud server plan zone", icon: Cloud, priority: 84 },
  { title: "Scaleway", category: "Infrastructure", description: "Inspect Scaleway instance zones and machine types.", href: "/deploy", keywords: "scaleway instance server cloud france netherlands poland europe", icon: Cloud, priority: 83 },
  { title: "Provider account verification", category: "Infrastructure", description: "Use a scoped cloud API token to inspect account access and live server catalogues.", href: "/deploy", keywords: "connect verify authorize token credential secret key permissions", icon: ShieldCheck, priority: 78 },
  { title: "Network status", category: "Operations", description: "Review live database, Beta bootstrap and VM provisioning readiness.", href: "/status", keywords: "network beta health live readiness peers sync service uptime diagnostics", icon: Activity, priority: 92 },
  { title: "Operator console", category: "Operations", description: "Connect to and manage an existing Evechain Node Agent.", href: "/console", keywords: "node agent admin operations terminal logs manage host server", icon: TerminalSquare, priority: 91 },
  { title: "Node operations", category: "Operations", description: "Open the Node Agent interface for an existing host.", href: "/console", keywords: "operate node existing backend machine ssh console", icon: Server, priority: 74 },
  { title: "Deployment readiness", category: "Operations", description: "Check which parts of the deployment pipeline are ready or safely gated.", href: "/deployments", keywords: "launch gates vm provisioning beta bootstrap safe no charges", icon: CheckCircle2, priority: 80 },
  { title: "How deployment works", category: "Knowledge", description: "Understand provider access, server review, network setup and node monitoring.", href: "/guide", keywords: "guide documentation onboarding tutorial how setup start learn", icon: BookOpen, priority: 82 },
  { title: "Provider billing and ownership", category: "Knowledge", description: "Understand who owns the cloud account and where infrastructure charges are billed.", href: "/guide", keywords: "price cost pricing billing payment ownership cheap affordable budget free", icon: FileText, priority: 68 },
  { title: "Network launch requirements", category: "Knowledge", description: "Learn why shared Beta network identity and bootstrap details are checked before provisioning.", href: "/guide", keywords: "genesis commitment bootstrap beta signer launch requirement", icon: Network, priority: 65 },
  { title: "Workspace settings", category: "Account", description: "Control appearance, device theme, density, motion and account preferences.", href: "/settings", keywords: "preferences profile settings dark light system theme appearance compact density reduce motion", icon: SlidersHorizontal, priority: 76 },
  { title: "Account security", category: "Account", description: "Review your Evechain account and session safety information.", href: "/settings", keywords: "login sign in signup register password email account session security", icon: LockKeyhole, priority: 75 },
  { title: "Search shortcuts", category: "Workspace", description: "Open EVE Intelligence from anywhere with Command or Control plus K.", href: "/search", keywords: "search find discover eve intelligence intelligent search keyboard shortcut", icon: Sparkles, priority: 70 }
];

const EXPANSIONS: Record<string, string[]> = {
  vps: ["virtual", "private", "server", "instance", "compute", "hosting", "cloud"],
  server: ["vps", "virtual", "machine", "instance", "host", "compute", "node"],
  virtual: ["vps", "server", "machine", "instance"],
  machine: ["server", "vps", "vm", "instance", "compute"],
  vm: ["server", "vps", "virtual", "machine", "instance"],
  cheap: ["low", "cost", "affordable", "budget", "price"],
  free: ["no", "cost", "budget", "free", "pricing"],
  affordable: ["cheap", "budget", "price", "cost"],
  deploy: ["deployment", "provision", "create", "launch", "setup", "install"],
  deployment: ["deploy", "provision", "launch", "create", "setup"],
  create: ["deploy", "provision", "launch", "new"],
  launch: ["deploy", "create", "provision", "start"],
  connect: ["verify", "authorize", "provider", "token", "account"],
  login: ["sign", "account", "password", "email", "github", "google"],
  help: ["guide", "documentation", "tutorial", "setup"],
  guide: ["help", "documentation", "tutorial", "setup"],
  logs: ["activity", "operations", "console", "agent"],
  terminal: ["console", "operator", "agent", "logs"],
  network: ["beta", "status", "readiness", "bootstrap", "peers"],
  live: ["status", "health", "readiness", "uptime"],
  region: ["location", "zone", "europe", "availability"],
  price: ["cost", "cheap", "affordable", "budget", "billing"],
  dark: ["theme", "appearance", "night"],
  theme: ["appearance", "dark", "light", "device"]
};

const STOP_WORDS = new Set(["a", "an", "the", "for", "to", "on", "and", "or", "of", "in", "at", "with", "from", "is", "are", "i", "me", "my", "we", "our", "please", "can", "could", "would", "want", "need", "show", "find", "look", "looking", "how", "do", "does", "what", "where", "which", "about"]);

function normalize(value: string) {
  return value.toLocaleLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
}

function editDistance(left: string, right: string) {
  const row = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (let i = 1; i <= left.length; i++) {
    let diagonal = row[0];
    row[0] = i;
    for (let j = 1; j <= right.length; j++) {
      const previous = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, diagonal + (left[i - 1] === right[j - 1] ? 0 : 1));
      diagonal = previous;
    }
  }
  return row[right.length];
}

function tokenMatch(term: string, token: string) {
  if (token === term) return 12;
  if (term.length === 1) return token.startsWith(term) ? 2 : 0;
  if (token.startsWith(term) || term.startsWith(token)) return 8;
  if (term.length >= 5 && token.length >= 5 && editDistance(term, token) <= (term.length >= 8 ? 2 : 1)) return 4;
  return 0;
}

function scoreItem(item: SearchItem, query: string) {
  const normalizedQuery = normalize(query);
  const allTerms = normalizedQuery.split(" ").filter(Boolean);
  const meaningfulTerms = allTerms.filter(term => !STOP_WORDS.has(term));
  const queryTerms = meaningfulTerms.length ? meaningfulTerms : allTerms;
  if (!queryTerms.length) return 0;

  const title = normalize(item.title);
  const description = normalize(item.description);
  const keywords = normalize(item.keywords);
  const titleTokens = title.split(" ");
  const descriptionTokens = description.split(" ");
  const keywordTokens = keywords.split(" ");
  let score = title === normalizedQuery ? 80 : title.includes(normalizedQuery) ? 42 : 0;

  for (const term of queryTerms) {
    const variants = [term, ...(EXPANSIONS[term] || [])];
    let best = 0;
    for (const variant of variants) {
      for (const token of titleTokens) best = Math.max(best, tokenMatch(variant, token) * (variant === term ? 1 : 0.62));
      for (const token of keywordTokens) best = Math.max(best, tokenMatch(variant, token) * (variant === term ? 0.52 : 0.34));
      for (const token of descriptionTokens) best = Math.max(best, tokenMatch(variant, token) * (variant === term ? 0.3 : 0.2));
    }
    score += best;
  }

  if (queryTerms.length > 1 && queryTerms.every(term => {
    const variants = [term, ...(EXPANSIONS[term] || [])];
    return variants.some(variant => (title + " " + keywords + " " + description).includes(variant));
  })) score += 9;
  return score > 0 ? score + item.priority / 1000 : 0;
}

export default function SearchPanel() {
  const [query, setQuery] = useState("");

  useEffect(() => {
    const initial = new URLSearchParams(window.location.search).get("q") || "";
    setQuery(initial);
  }, []);

  const matchingResults = useMemo(() => {
    if (!query.trim()) return [];
    return INDEX
      .map(item => ({ item, score: scoreItem(item, query) }))
      .filter(result => result.score > 0)
      .sort((left, right) => right.score - left.score || right.item.priority - left.item.priority);
  }, [query]);

  const progressiveLimit = query.trim().length < 2 ? 2 : query.trim().length < 4 ? 4 : query.trim().length < 7 ? 6 : 9;
  const results = matchingResults.slice(0, progressiveLimit);
  const summary = useMemo(() => {
    const counts = new Map<Category, number>();
    for (const result of results) counts.set(result.item.category, (counts.get(result.item.category) || 0) + 1);
    return Array.from(counts.entries()).map(([name, count]) => ({ name, count }));
  }, [results]);

  const hasQuery = query.trim().length > 0;

  return (
    <main id="main-content" className="mx-auto w-full max-w-[1440px] px-4 pb-16 pt-8 sm:px-7 lg:px-10 lg:pt-12">
      <header className="mb-8 max-w-4xl">
        <div className="flex items-center gap-4">
          <div className="flex shrink-0 items-center gap-2" aria-label="Evechain Intelligence logo">
            <span className="grid size-12 place-items-center rounded-2xl bg-slate-950 shadow-sm">
              <img src="/evechain-mark.svg" width="27" height="27" alt="Evechain" className="size-7 brightness-0 invert" />
            </span>
            <span className="grid size-12 place-items-center rounded-2xl bg-blue-600 shadow-sm">
              <img src="/eve-intelligence-ai.svg" width="28" height="28" alt="AI" className="size-7" />
            </span>
          </div>
          <h1 className="font-display text-3xl font-semibold tracking-[-.045em] text-slate-950 dark:text-slate-50 sm:text-5xl">EVE Intelligence</h1>
        </div>
      </header>

      <section className="max-w-5xl" aria-label="EVE Intelligence search">
        <div className="eve-intelligence-search flex min-h-[76px] items-center gap-3 px-3 py-2.5 sm:gap-4 sm:px-5">
          <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-blue-600/10 text-blue-600 dark:bg-blue-400/10 dark:text-blue-300">
            <Search size={22} strokeWidth={2} />
          </span>
          <label htmlFor="eve-intelligence-search" className="sr-only">Search EVE Intelligence</label>
          <input
            id="eve-intelligence-search"
            type="search"
            value={query}
            onChange={event => setQuery(event.target.value)}
            placeholder="Search Evechain…"
            autoComplete="off"
            spellCheck={false}
            className="eve-intelligence-input min-h-[54px] w-full min-w-0 flex-1 border-0 bg-transparent text-base font-medium text-slate-950 outline-none ring-0 placeholder:font-normal placeholder:text-slate-400 focus:border-0 focus:outline-none focus:ring-0 sm:text-lg dark:text-slate-50"
          />
          {query ? <button type="button" onClick={() => setQuery("")} className="grid size-10 shrink-0 place-items-center rounded-xl text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200" aria-label="Clear search"><X size={18}/></button> : null}
          <span className="hidden shrink-0 items-center gap-1 rounded-lg border border-slate-200/80 px-2.5 py-2 text-[10px] text-slate-400 dark:border-slate-700 sm:inline-flex"><Command size={12}/> K</span>
        </div>

        {hasQuery ? <>
          <section className="mt-5 border-b border-slate-200 pb-4 dark:border-slate-700" aria-label="Search summary">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <p className="text-[10px] font-bold uppercase tracking-[.16em] text-slate-500">Quick summary</p>
                <p className="mt-1 break-words text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {matchingResults.length ? (matchingResults.length + " matching results for “" + query.trim() + "”") : ("No matches yet for “" + query.trim() + "”")}
                  {matchingResults.length > results.length ? " · showing top " + results.length : ""}
                </p>
              </div>
              {summary.length ? <div className="flex flex-wrap gap-3" aria-label="Result summary by area">
                {summary.map(entry => <span key={entry.name} className="inline-flex items-center gap-1.5 text-[10px] font-medium text-slate-500">
                  <span>{entry.name}</span><strong className="tabular-nums text-slate-900 dark:text-slate-100">{entry.count}</strong>
                </span>)}
              </div> : null}
            </div>
          </section>

          <div className="mt-1" aria-live="polite">
            {results.length ? <div className="divide-y divide-slate-200 dark:divide-slate-700">
              {results.map(({ item }) => {
                const Icon = item.icon;
                return <Link key={item.title} href={item.href} className="group flex min-h-[78px] min-w-0 items-center gap-4 py-4 transition hover:bg-slate-50/60 dark:hover:bg-slate-900/50">
                  <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-slate-100 text-slate-600 transition group-hover:bg-blue-50 group-hover:text-blue-700 dark:bg-slate-800 dark:text-slate-300 dark:group-hover:bg-blue-950 dark:group-hover:text-blue-300"><Icon size={18}/></span>
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-2"><strong className="text-sm font-semibold text-slate-900 dark:text-slate-100">{item.title}</strong><span className="text-[10px] text-slate-400">{item.category}</span></span>
                    <span className="mt-1 block text-xs leading-5 text-slate-500 dark:text-slate-400">{item.description}</span>
                  </span>
                  <ArrowUpRight size={16} className="shrink-0 text-slate-300 transition group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-blue-700 dark:text-slate-600 dark:group-hover:text-blue-300"/>
                </Link>;
              })}
            </div> : <div className="py-10 text-center">
              <Search size={23} className="mx-auto text-slate-300 dark:text-slate-600"/>
              <p className="mt-3 text-sm font-semibold text-slate-800 dark:text-slate-200">Keep typing to refine your search</p>
              <p className="mt-1 text-xs leading-6 text-slate-500">Try a provider name, “low-cost VPS”, “network status” or “node console”.</p>
            </div>}
          </div>
        </> : null}
      </section>
    </main>
  );
}
