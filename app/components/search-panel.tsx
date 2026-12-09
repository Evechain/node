"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import type { LucideIcon } from "lucide-react";
import {
  Activity, ArrowUpRight, BookOpen, Bot, Boxes, CheckCircle2, Cloud,
  ExternalLink, FileText, LayoutDashboard, LoaderCircle, LockKeyhole, Network, Plus, Search,
  Server, ShieldCheck, SlidersHorizontal, TerminalSquare, X
} from "lucide-react";
import OperationOverlay from "./operation-overlay";
import { FREE_COMPUTE_CATALOG } from "../../lib/free-compute-catalog.mjs";
import { buildIntelligenceSummary } from "../../lib/eve-intelligence-summary.mjs";
import { shouldAskEve, shouldResearchPublicWeb } from "../../lib/intelligence-routing.mjs";
import { getKnowledgeAnswer, isDefinitionQuestion } from "../../lib/eve-knowledge.mjs";

type Category = "Workspace" | "Infrastructure" | "Operations" | "Knowledge" | "Account";
type ResearchResult = {
  answer: string;
  keyPoints: Array<{ text: string; sourceIds: string[] }>;
  relationship: { level: "direct" | "indirect" | "unrelated" | "unknown"; label: string; explanation: string; components: string[] };
  sources: Array<{ id: string; title: string; publisher: string; domain: string; url: string; publishedAt: string | null; excerpt: string }>;
  coverage: { sourceCount: number; feedsChecked: number; sitemapsChecked: number; pagesRead: number; fetchedAt: string; scope: string };
};
type EveConversation = { id: string; title: string; createdAt: number; updatedAt: number };
type EveChatMessage = { id: string; role: "user" | "assistant"; content: string; provider?: string | null; model?: string | null };
type EveProviderStatus = { id: string; label: string; model: string; configured: boolean; available: boolean; cooldownUntil: number | null };
type SearchItem = {
  title: string;
  category: Category;
  description: string;
  href: string;
  keywords: string;
  icon: LucideIcon;
  priority: number;
  badges?: string[];
  catalogEntry?: DirectoryEntry;
};

type DirectoryEntry = {
  id: string;
  name: string;
  providerId: string;
  group: string;
  kind: string;
  tags: string[];
  summary: string;
  specs: string;
  terms: string;
  caveat?: string;
  officialUrl: string;
  integrated?: boolean;
};

const PAGE_INDEX: SearchItem[] = [
  { title: "Dashboard", category: "Workspace", description: "Your Evechain workspace, service readiness and shortcuts.", href: "/dashboard", keywords: "home overview start activity metrics summary main page", icon: LayoutDashboard, priority: 100 },
  { title: "Deployments", category: "Workspace", description: "Review deployment eligibility, launch gates and the current deployment state.", href: "/deployments", keywords: "deployment history vm instance create launch provision status jobs", icon: Boxes, priority: 96 },
  { title: "Cloud providers", category: "Infrastructure", description: "Browse providers Evechain can connect to and inspect their live account regions and server plans.", href: "/providers", keywords: "cloud hosting infrastructure supported provider catalogue connect token api server vps account inspection", icon: Cloud, priority: 97 },
  { title: "Provider account verification", category: "Infrastructure", description: "Use a scoped cloud API token to inspect account access, regions and live server catalogues.", href: "/providers", keywords: "connect verify authorize token credential secret key permissions access api", icon: ShieldCheck, priority: 78 },
  { title: "Network status", category: "Operations", description: "Review live database, Beta bootstrap and VM provisioning readiness.", href: "/status", keywords: "network beta health live readiness peers sync service uptime diagnostics", icon: Activity, priority: 95 },
  { title: "Operator console", category: "Operations", description: "Connect to and manage an existing Evechain Node Agent.", href: "/console", keywords: "node agent admin operations terminal logs manage host server", icon: TerminalSquare, priority: 94 },
  { title: "Node operations", category: "Operations", description: "Open the Node Agent interface for an existing host.", href: "/console", keywords: "operate node existing backend machine ssh console remote host", icon: Server, priority: 79 },
  { title: "Deployment readiness", category: "Operations", description: "Check which parts of the deployment pipeline are ready or safely gated.", href: "/deployments", keywords: "launch gates vm provisioning beta bootstrap safe no charges eligibility", icon: CheckCircle2, priority: 84 },
  { title: "How deployment works", category: "Knowledge", description: "Understand provider access, server review, network setup and node monitoring.", href: "/guide", keywords: "guide documentation onboarding tutorial how setup start learn", icon: BookOpen, priority: 84 },
  { title: "Provider billing and ownership", category: "Knowledge", description: "Understand who owns the cloud account and where infrastructure charges are billed.", href: "/guide", keywords: "price cost pricing billing payment ownership cheap affordable budget free charges", icon: FileText, priority: 76 },
  { title: "Network launch requirements", category: "Knowledge", description: "Learn why shared Beta network identity and bootstrap details are checked before provisioning.", href: "/guide", keywords: "genesis commitment bootstrap beta signer launch requirement network id", icon: Network, priority: 73 },
  { title: "Workspace settings", category: "Account", description: "Control appearance, device theme, density, motion and account preferences.", href: "/settings", keywords: "preferences profile settings dark light system theme appearance compact density reduce motion", icon: SlidersHorizontal, priority: 80 },
  { title: "Account security", category: "Account", description: "Review your Evechain account, sign-in options and session safety information.", href: "/settings", keywords: "login sign in signup register password email account session security github google oauth verification", icon: LockKeyhole, priority: 80 },
  { title: "Search shortcuts", category: "Workspace", description: "Open EVE Intelligence from anywhere with Command or Control plus K.", href: "/search", keywords: "search find discover eve intelligence intelligent search keyboard shortcut", icon: Search, priority: 70 }
];

// Search only catalogue providers that have a corresponding Evechain adapter.
const DIRECTORY = (FREE_COMPUTE_CATALOG as unknown as DirectoryEntry[]).filter(entry =>
  entry.group === "providers" && entry.integrated === true
);
const DIRECTORY_INDEX: SearchItem[] = DIRECTORY.map(entry => ({
  title: entry.name,
  category: "Infrastructure",
  description: entry.summary + " " + entry.specs,
  href: "/deploy?provider=" + encodeURIComponent(entry.providerId) + "#provider-connection",
  keywords: [
    entry.providerId, entry.group, entry.kind, entry.tags.join(" "), entry.specs,
    entry.terms, entry.caveat || "", entry.id, "provider cloud compute hosting"
  ].join(" "),
  icon: Cloud,
  priority: entry.group === "no-card" ? 99 : entry.group === "trial" ? 91 : entry.integrated ? 88 : 75,
  badges: [...entry.tags, ...(entry.integrated ? ["Account inspection"] : [])].slice(0, 3),
  catalogEntry: entry
}));

const INDEX: SearchItem[] = [...PAGE_INDEX, ...DIRECTORY_INDEX];

const EXPANSIONS: Record<string, string[]> = {
  vps: ["virtual", "private", "server", "instance", "compute", "hosting", "cloud"],
  server: ["vps", "virtual", "machine", "instance", "host", "compute", "node"],
  virtual: ["vps", "server", "machine", "instance"],
  machine: ["server", "vps", "vm", "instance", "compute"],
  vm: ["server", "vps", "virtual", "machine", "instance"],
  cheap: ["low", "cost", "affordable", "budget", "price", "free"],
  free: ["no", "cost", "budget", "complimentary", "allowance", "zero", "trial"],
  nocard: ["no", "card", "without", "payment", "free"],
  card: ["payment", "billing", "verification", "signup"],
  payment: ["card", "billing", "verification", "cost"],
  affordable: ["cheap", "budget", "price", "cost"],
  deploy: ["deployment", "provision", "create", "launch", "setup", "install"],
  deployment: ["deploy", "provision", "launch", "create", "setup"],
  create: ["deploy", "provision", "launch", "new", "start"],
  launch: ["deploy", "create", "provision", "start"],
  connect: ["verify", "authorize", "provider", "token", "account"],
  login: ["sign", "account", "password", "email", "github", "google", "oauth"],
  signin: ["login", "account", "password", "email", "verification"],
  cant: ["cannot", "unable", "problem", "trouble", "error", "login"],
  cannot: ["cant", "unable", "problem", "trouble", "error"],
  help: ["guide", "documentation", "tutorial", "setup"],
  guide: ["help", "documentation", "tutorial", "setup"],
  logs: ["activity", "operations", "console", "agent"],
  terminal: ["console", "operator", "agent", "logs", "ssh"],
  ssh: ["terminal", "shell", "remote", "server", "access"],
  network: ["beta", "status", "readiness", "bootstrap", "peers", "sync"],
  live: ["status", "health", "readiness", "uptime"],
  region: ["location", "zone", "availability", "datacenter"],
  price: ["cost", "cheap", "affordable", "budget", "billing"],
  dark: ["theme", "appearance", "night"],
  theme: ["appearance", "dark", "light", "device"],
  digitalocean: ["digital", "ocean", "droplet"],
  hetzner: ["cloud", "server", "vps"],
  vultr: ["cloud", "compute", "server"],
  linode: ["akamai", "cloud", "compute"],
  akamai: ["linode", "cloud", "compute"],
  aws: ["amazon", "ec2", "lightsail"],
  amazon: ["aws", "ec2", "lightsail"],
  gcp: ["google", "cloud", "compute"],
  google: ["gcp", "cloud", "compute"],
  oci: ["oracle", "cloud", "infrastructure"],
  oracle: ["oci", "cloud", "compute"],
  azure: ["microsoft", "cloud", "virtual", "machine"],
  ram: ["memory", "gb", "gigabyte"],
  memory: ["ram", "gb", "gigabyte"],
  cpu: ["processor", "core", "vcpu", "compute"],
  vcpu: ["cpu", "processor", "core"],
  nigeria: ["country", "payment", "card", "verification"]
};

const STOP_WORDS = new Set([
  "a", "an", "the", "for", "to", "on", "and", "or", "of", "in", "at", "with",
  "from", "is", "are", "i", "me", "my", "we", "our", "please", "can", "could",
  "would", "want", "need", "show", "find", "look", "looking", "how", "do",
  "does", "what", "where", "which", "about", "please", "it", "its", "this",
  "that", "there", "any", "me", "get", "should", "the", "into", "use"
]);

function normalize(value: string) {
  return value.toLocaleLowerCase().normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/can't/g, "cannot")
    .replace(/won't/g, "will not")
    .replace(/n't\b/g, " not")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function editDistance(left: string, right: string) {
  if (Math.abs(left.length - right.length) > 2) return 3;
  const row = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (let i = 1; i <= left.length; i++) {
    let diagonal = row[0];
    row[0] = i;
    for (let j = 1; j <= right.length; j++) {
      const previous = row[j];
      row[j] = Math.min(
        row[j] + 1,
        row[j - 1] + 1,
        diagonal + (left[i - 1] === right[j - 1] ? 0 : 1)
      );
      diagonal = previous;
    }
  }
  return row[right.length];
}

function tokenMatch(term: string, token: string) {
  if (token === term) return 12;
  if (term.length < 2) return token.startsWith(term) ? 2 : 0;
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
  const category = normalize(item.category);
  const titleTokens = title.split(" ");
  const descriptionTokens = description.split(" ");
  const keywordTokens = keywords.split(" ");
  const categoryTokens = category.split(" ");
  let score = 0;

  if (title === normalizedQuery) score += 64;
  else if (title.includes(normalizedQuery)) score += 34;
  if (keywords.includes(normalizedQuery)) score += 12;

  let matchedTerms = 0;
  for (const term of queryTerms) {
    const variants = [term, ...(EXPANSIONS[term] || [])];
    let best = 0;
    for (const variant of variants) {
      for (const token of titleTokens) best = Math.max(best, tokenMatch(variant, token) * (variant === term ? 1.65 : 0.86));
      for (const token of keywordTokens) best = Math.max(best, tokenMatch(variant, token) * (variant === term ? 1 : 0.7));
      for (const token of categoryTokens) best = Math.max(best, tokenMatch(variant, token) * 0.76);
      for (const token of descriptionTokens) best = Math.max(best, tokenMatch(variant, token) * (variant === term ? 0.58 : 0.42));
    }
    if (best > 0) {
      matchedTerms += 1;
      score += best;
    }
  }

  if (!matchedTerms) return 0;
  const coverage = matchedTerms / queryTerms.length;
  if (queryTerms.length > 1 && coverage < 0.5) return 0;
  score += coverage * 22;
  score -= (queryTerms.length - matchedTerms) * 5;
  if (queryTerms.length > 1 && coverage === 1) score += 12;
  return score > 0 ? score + item.priority / 1000 : 0;
}

export default function SearchPanel() {
  const [query, setQuery] = useState("");
  const [submittedQuery, setSubmittedQuery] = useState("");
  const [activeCategory, setActiveCategory] = useState<"All" | Category>("All");
  const inputRef = useRef<HTMLInputElement>(null);
  const researchControllerRef = useRef<AbortController | null>(null);
  const [webResearch, setWebResearch] = useState<ResearchResult | null>(null);
  const [webResearchError, setWebResearchError] = useState("");
  const [webResearchBusy, setWebResearchBusy] = useState(false);
  const [conversations, setConversations] = useState<EveConversation[]>([]);
  const [conversationId, setConversationId] = useState("");
  const [chatMessages, setChatMessages] = useState<EveChatMessage[]>([]);
  const [eveBusy, setEveBusy] = useState(false);
  const [eveError, setEveError] = useState("");
  const [providerStatuses, setProviderStatuses] = useState<EveProviderStatus[]>([]);
  const [savedMemoryCount, setSavedMemoryCount] = useState(0);
  const activeQueryRef = useRef("");

  const runWebResearch = async (question: string): Promise<ResearchResult | null> => {
    if (question.length < 3) return null;
    researchControllerRef.current?.abort();
    const controller = new AbortController();
    researchControllerRef.current = controller;
    setWebResearch(null);
    setWebResearchError("");
    setWebResearchBusy(true);
    try {
      const response = await fetch("/api/intelligence/research", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query: question }),
        signal: controller.signal
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload?.error || "EVE could not complete web research.");
      if (researchControllerRef.current === controller) setWebResearch(payload as ResearchResult);
      return payload as ResearchResult;
    } catch (error) {
      if ((error as Error)?.name !== "AbortError" && researchControllerRef.current === controller) {
        setWebResearchError((error as Error)?.message || "EVE could not complete web research.");
      }
      return null;
    } finally {
      if (researchControllerRef.current === controller) {
        researchControllerRef.current = null;
        setWebResearchBusy(false);
      }
    }
  };

  const refreshEveWorkspace = async () => {
    try {
      const response = await fetch("/api/intelligence/chat", { cache: "no-store" });
      const payload = await response.json();
      if (!response.ok) return;
      setConversations((payload.conversations || []) as EveConversation[]);
      setProviderStatuses((payload.providers || []) as EveProviderStatus[]);
      setSavedMemoryCount(Array.isArray(payload.memories) ? payload.memories.length : 0);
    } catch {}
  };

  const loadConversation = async (id: string) => {
    const response = await fetch("/api/intelligence/chat?conversation=" + encodeURIComponent(id), { cache: "no-store" });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload?.error || "Eve could not open that conversation.");
    const history = (payload.messages || []) as EveChatMessage[];
    const lastUser = [...history].reverse().find(message => message.role === "user");
    setConversationId(id);
    setChatMessages(history);
    setProviderStatuses(payload.providers || []);
    setSavedMemoryCount(Array.isArray(payload.memories) ? payload.memories.length : 0);
    if (lastUser?.content) {
      activeQueryRef.current = lastUser.content;
      setQuery(lastUser.content);
      setSubmittedQuery(lastUser.content);
      setActiveCategory("All");
      setWebResearch(null);
      setWebResearchError("");
    }
  };

  const startNewChat = () => {
    activeQueryRef.current = "";
    researchControllerRef.current?.abort();
    researchControllerRef.current = null;
    setConversationId("");
    setChatMessages([]);
    setEveError("");
    setQuery("");
    setSubmittedQuery("");
    setActiveCategory("All");
    setWebResearch(null);
    setWebResearchError("");
    setWebResearchBusy(false);
    inputRef.current?.focus();
  };

  const askEve = async (question: string, matches: Array<{ item: SearchItem; score: number }>, research: ResearchResult | null) => {
    if (activeQueryRef.current !== question) return;
    setEveBusy(true);
    setEveError("");
    try {
      const response = await fetch("/api/intelligence/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: question,
          conversationId: conversationId || null,
          workspaceContext: {
            localMatches: matches.slice(0, 8).map(({ item }) => ({
              title: item.title, category: item.category, description: item.description, href: item.href
            })),
            publicResearch: research
          }
        })
      });
      const payload = await response.json();
      if (activeQueryRef.current !== question) return;
      if (!response.ok) throw new Error(payload?.error || "Eve could not complete this response.");
      setConversationId(payload.conversationId || "");
      setProviderStatuses(payload.providers || []);
      setChatMessages(current => [
        ...current,
        { id: "user-" + Date.now(), role: "user", content: question },
        { id: "assistant-" + Date.now(), role: "assistant", content: payload.answer || "", provider: payload.provider, model: payload.model }
      ]);
      void refreshEveWorkspace();
    } catch (error) {
      setEveError(error instanceof Error ? error.message : "Eve could not complete this response.");
    } finally {
      setEveBusy(false);
    }
  };

  useEffect(() => {
    void refreshEveWorkspace();
    const initial = new URLSearchParams(window.location.search).get("q") || "";
    setQuery(initial);
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const editing = !!target && (
        target.tagName === "INPUT" || target.tagName === "TEXTAREA" ||
        target.tagName === "SELECT" || target.isContentEditable
      );
      if (event.key === "/" && !editing && !event.metaKey && !event.ctrlKey && !event.altKey) {
        event.preventDefault();
        inputRef.current?.focus();
      }
      if (event.key === "Escape" && document.activeElement === inputRef.current) {
        researchControllerRef.current?.abort();
        researchControllerRef.current = null;
        setQuery("");
        setSubmittedQuery("");
        setWebResearch(null);
        setWebResearchError("");
        setWebResearchBusy(false);
        inputRef.current?.blur();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  // Eve quietly classifies the draft as it is typed. This is local preparation only:
  // no answer is rendered and no public research request starts until submission.
  const draftAnalysis = useMemo(() => {
    const question = query.trim();
    if (!question) return null;
    const matches = INDEX
      .map(item => ({ item, score: scoreItem(item, question) }))
      .filter(result => result.score > 0)
      .sort((left, right) => right.score - left.score || right.item.priority - left.item.priority);
    const knowledge = getKnowledgeAnswer(question);
    return {
      question,
      matchingResults: matches,
      knowledgeAnswer: knowledge,
      shouldResearch: !knowledge && shouldResearchPublicWeb(question, matches),
      shouldAskEve: shouldAskEve(question, matches)
    };
  }, [query]);
  const isThinking = !!query.trim() && query.trim() !== submittedQuery.trim();

  const matchingResults = useMemo(() => {
    if (!submittedQuery.trim()) return [];
    return INDEX
      .map(item => ({ item, score: scoreItem(item, submittedQuery) }))
      .filter(result => result.score > 0)
      .sort((left, right) => right.score - left.score || right.item.priority - left.item.priority);
  }, [submittedQuery]);

  const categoryCounts = useMemo(() => {
    const counts = new Map<Category, number>();
    for (const { item } of matchingResults) counts.set(item.category, (counts.get(item.category) || 0) + 1);
    return counts;
  }, [matchingResults]);

  const categories: Category[] = ["Workspace", "Infrastructure", "Operations", "Knowledge", "Account"];
  const filteredResults = activeCategory === "All"
    ? matchingResults
    : matchingResults.filter(result => result.item.category === activeCategory);
  const results = filteredResults.slice(0, 12);
  const topResult = results[0] || null;
  const TopResultIcon = topResult?.item.icon;
  const additionalResults = results.slice(1);
  const hasSubmittedQuery = submittedQuery.trim().length > 0;
  const intelligenceSummary = useMemo(
    () => buildIntelligenceSummary(submittedQuery, matchingResults.map(({ item }) => item), DIRECTORY),
    [submittedQuery, matchingResults]
  );
  const definitionQuestion = isDefinitionQuestion(submittedQuery);
  const knowledgeAnswer = getKnowledgeAnswer(submittedQuery);
  const eveSummary = knowledgeAnswer || (definitionQuestion ? null : intelligenceSummary);
  const handleSubmit = () => {
    const question = query.trim();
    if (!question) {
      inputRef.current?.focus();
      return;
    }

    activeQueryRef.current = question;
    const analysis = draftAnalysis?.question === question ? draftAnalysis : null;
    const matches = analysis?.matchingResults ?? INDEX
      .map(item => ({ item, score: scoreItem(item, question) }))
      .filter(result => result.score > 0)
      .sort((left, right) => right.score - left.score || right.item.priority - left.item.priority);
    const knowledge = analysis?.knowledgeAnswer ?? getKnowledgeAnswer(question);

    researchControllerRef.current?.abort();
    researchControllerRef.current = null;
    setSubmittedQuery(question);
    setActiveCategory("All");
    setWebResearch(null);
    setWebResearchError("");
    setWebResearchBusy(false);
    setEveError("");

    const needsResearch = !knowledge && (analysis?.shouldResearch ?? shouldResearchPublicWeb(question, matches));
    const needsEve = analysis?.shouldAskEve ?? shouldAskEve(question, matches);
    if (!needsEve) setChatMessages([]);
    if (needsEve) {
      void (async () => {
        const research = needsResearch ? await runWebResearch(question) : null;
        if (activeQueryRef.current !== question) return;
        await askEve(question, matches, research);
      })();
    } else if (needsResearch) {
      void runWebResearch(question);
    }
  };
  const suggestions = [
    "Connect a VPS provider",
    "Network status",
    "Cloud providers",
    "Node console"
  ];

  return (
    <>
      <OperationOverlay
        variant="intelligence"
        status={webResearchBusy || eveBusy ? "running" : webResearchError ? "error" : null}
        title={webResearchBusy ? "I'm analysing this for you" : eveBusy ? "Eve is reasoning" : "I couldn't complete this analysis"}
        message={webResearchBusy
          ? "I'm checking relevant public sources, comparing the information and preparing a verified analysis for:\n\n" + submittedQuery
          : eveBusy ? "I'm combining workspace matches, account memory and available AI reasoning." : webResearchError}
        actionLabel={webResearchError ? "Retry analysis" : undefined}
        onAction={() => void runWebResearch(submittedQuery)}
        onDismiss={() => {
          researchControllerRef.current?.abort();
          researchControllerRef.current = null;
          setWebResearchBusy(false);
          setWebResearchError("");
        }}
      />
      <main id="main-content" className="eve-intelligence-page">
      <div className="eve-intelligence-scroll">
        <div className="eve-intelligence-shell">
          <header className="eve-intelligence-heading">
            <span className="eve-intelligence-brand-mark" aria-label="Eve Intelligence bot">
              <Bot size={27} strokeWidth={1.75} aria-hidden="true"/>
            </span>
            <div className="min-w-0">
              <p className="mb-1 text-[9px] font-bold uppercase tracking-[.18em] text-blue-700 dark:text-blue-300">EVE INTELLIGENCE</p>
              <h1 className="font-display text-3xl font-semibold tracking-[-.045em] text-slate-950 dark:text-slate-50 sm:text-4xl">EVE Intelligence</h1>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Search, explore and reason across Evechain in one workspace.</p>
            </div>
            <button type="button" onClick={startNewChat}
              className="inline-flex h-9 shrink-0 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800">
              <Plus size={14}/> New chat
            </button>
          </header>

          <div className="mb-5 flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3 dark:border-slate-800">
            <div className="flex min-w-0 items-center gap-2 text-[11px] text-slate-500">
              <span className={"size-2 rounded-full " + (providerStatuses.some(provider => provider.available && provider.configured) ? "bg-emerald-500" : "bg-slate-300")}/>
              <span>{providerStatuses.some(provider => provider.available && provider.configured) ? "Eve intelligence connected" : "Workspace search available"}</span>
              {savedMemoryCount > 0 && <span>· {savedMemoryCount} saved memories</span>}
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {providerStatuses.filter(provider => provider.configured).map(provider => (
                <span key={provider.id} className="rounded-md border border-slate-200 px-2 py-1 text-[10px] text-slate-500 dark:border-slate-700">{provider.label}</span>
              ))}
            </div>
          </div>
          {conversations.length > 0 && (
            <nav aria-label="Recent Eve conversations" className="mb-5 flex items-center gap-2 overflow-x-auto pb-2">
              <span className="shrink-0 text-[9px] font-bold uppercase tracking-[.15em] text-slate-400">Recent</span>
              {conversations.slice(0, 6).map(conversation => (
                <button key={conversation.id} type="button" onClick={() => void loadConversation(conversation.id).catch(error => setEveError(error instanceof Error ? error.message : "Conversation could not be loaded."))}
                  aria-pressed={conversationId === conversation.id}
                  className={"max-w-48 shrink-0 truncate rounded-full border px-3 py-1.5 text-[10px] transition " + (conversationId === conversation.id
                    ? "border-slate-400 bg-slate-100 text-slate-900 dark:border-slate-600 dark:bg-slate-800 dark:text-white"
                    : "border-slate-200 text-slate-500 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-900")}>
                  {conversation.title}
                </button>
              ))}
            </nav>
          )}

          {!hasSubmittedQuery && !query.trim() ? (
            <section className="eve-intelligence-welcome" aria-label="Search suggestions">
              <p className="text-base font-medium tracking-tight text-slate-700 dark:text-slate-200">What are you looking for?</p>
              <div className="mt-4 flex flex-wrap gap-2">
                {suggestions.map(suggestion => (
                  <button key={suggestion} type="button" onClick={() => { setQuery(suggestion); setActiveCategory("All"); }}
                    className="eve-intelligence-suggestion">
                    {suggestion}<ArrowUpRight size={13}/>
                  </button>
                ))}
              </div>
            </section>
          ) : (
            <section className="eve-intelligence-results" aria-label={definitionQuestion ? "Documentation" : "Search results"}>
              <div className="flex flex-col gap-3 border-b border-slate-200 pb-4 dark:border-slate-700 sm:flex-row sm:items-end sm:justify-between">
                <div className="min-w-0">
                  <div className="eve-intelligence-section-label"><Search size={13}/> {definitionQuestion ? "DOCUMENTATION" : "SEARCH RESULTS"}</div>
                  <h2 className="mt-2 break-words text-lg font-semibold tracking-tight text-slate-900 dark:text-slate-100">
                    {knowledgeAnswer
                      ? knowledgeAnswer.title
                      : matchingResults.length
                        ? matchingResults.length + " matches for “" + query.trim() + "”"
                        : definitionQuestion
                          ? "Understanding “" + query.trim() + "”"
                          : "No exact matches for “" + query.trim() + "”"}
                  </h2>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    {knowledgeAnswer ? "Reference documentation for this concept." : definitionQuestion ? "I'm checking reliable sources for this topic." : matchingResults.length ? "Ranked by title relevance, related terms and query coverage." : "Try a provider name, a shorter phrase or one of the suggested searches below."}
                  </p>
                </div>
                {!definitionQuestion && (
                  <span className="shrink-0 text-xs font-medium tabular-nums text-slate-400">
                    {Math.min(filteredResults.length, results.length)} of {filteredResults.length} shown
                  </span>
                )}
              </div>

              {!definitionQuestion && matchingResults.length ? (
                <>
                  <div className="eve-intelligence-filters" aria-label="Filter results by category">
                    <button type="button" onClick={() => setActiveCategory("All")} aria-pressed={activeCategory === "All"}
                      className={"eve-intelligence-filter " + (activeCategory === "All" ? "is-active" : "")}>
                      All <span>{matchingResults.length}</span>
                    </button>
                    {categories.filter(category => categoryCounts.has(category)).map(category => (
                      <button key={category} type="button" onClick={() => setActiveCategory(category)}
                        aria-pressed={activeCategory === category}
                        className={"eve-intelligence-filter " + (activeCategory === category ? "is-active" : "")}>
                        {category} <span>{categoryCounts.get(category)}</span>
                      </button>
                    ))}
                  </div>

                  {topResult && TopResultIcon ? (
                    <section className="eve-intelligence-top-result" aria-label="Top result">
                      <div className="eve-intelligence-top-result-label">TOP RESULT</div>
                      <Link href={topResult.item.href} className="eve-intelligence-result group">
                        <span className="eve-intelligence-result-icon"><TopResultIcon size={18}/></span>
                        <span className="min-w-0 flex-1">
                          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                            <strong className="text-sm font-semibold text-slate-900 dark:text-slate-100">{topResult.item.title}</strong>
                            <span className="text-[10px] text-slate-400">{topResult.item.category}</span>
                          </span>
                          <span className="mt-1 block text-xs leading-5 text-slate-500 dark:text-slate-400">{topResult.item.description}</span>
                          {topResult.item.badges?.length ? (
                            <span className="mt-2 flex flex-wrap gap-1.5">
                              {topResult.item.badges.map(badge => (
                                <span key={badge} className="eve-intelligence-tag">{badge}</span>
                              ))}
                            </span>
                          ) : null}
                        </span>
                        <ArrowUpRight size={16} className="shrink-0 text-slate-300 transition group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-blue-700 dark:text-slate-600 dark:group-hover:text-blue-300"/>
                      </Link>
                    </section>
                  ) : (
                    <p className="py-5 text-sm text-slate-500">No matches in this category. Choose All to see the other results.</p>
                  )}
                </>
              ) : null}

              <section className="eve-intelligence-answer" aria-label={definitionQuestion ? "Eve documentation" : "Eve answer"} aria-live="polite">
                <div className="eve-intelligence-answer-heading">
                  <span className="eve-intelligence-answer-icon" aria-hidden="true"><Bot size={18}/></span>
                  <span className="eve-intelligence-answer-identity">
                    <strong>Eve</strong>
                    <span>{definitionQuestion ? "DOCUMENTATION" : "ANSWER"}</span>
                  </span>
                </div>

                {eveBusy && (
                  <div className="flex items-center gap-2 py-4 text-sm text-slate-500" role="status">
                    <LoaderCircle size={16} className="animate-spin"/> Eve is combining workspace context and reasoning…
                  </div>
                )}
                {eveError && <p className="my-3 rounded-lg border border-amber-200 px-3 py-2 text-xs text-amber-800 dark:border-amber-900/50 dark:text-amber-200" role="alert">{eveError}</p>}
                {chatMessages.length > 0 && (
                  <div className="mb-4 space-y-3">
                    {chatMessages.slice(-8).map(message => (
                      <article key={message.id} className={"rounded-xl px-3 py-3 " + (message.role === "assistant" ? "bg-white/80 dark:bg-slate-950/40" : "bg-slate-100/80 dark:bg-slate-800/50")}>
                        <div className="mb-1 flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[.12em] text-slate-400">
                          {message.role === "assistant" ? "Eve" : "You"}{message.role === "assistant" && message.provider ? " · " + message.provider : ""}
                        </div>
                        <p className="whitespace-pre-wrap break-words text-sm leading-6 text-slate-700 dark:text-slate-200">{message.content}</p>
                        {message.role === "assistant" && message.model && <p className="mt-2 text-[10px] text-slate-400">{message.model}</p>}
                      </article>
                    ))}
                  </div>
                )}
                {eveSummary && !chatMessages.length && (
                  <div className="eve-intelligence-answer-context">
                    {definitionQuestion && knowledgeAnswer ? (
                      <article className="eve-intelligence-documentation">
                        <h3 className="eve-intelligence-documentation-title">{eveSummary.title}</h3>
                        <p className="eve-intelligence-documentation-lead">{eveSummary.body}</p>
                        <div className="eve-intelligence-documentation-sections">
                          {knowledgeAnswer.sections.map((section, index) => (
                            <section key={section.heading || index} className="eve-intelligence-documentation-section">
                              <h4>{section.heading}</h4>
                              <p>{section.body}</p>
                            </section>
                          ))}
                        </div>
                      </article>
                    ) : (
                      <>
                        <strong className="eve-intelligence-answer-context-title">{eveSummary.title}</strong>
                        <p className="eve-intelligence-summary-body">{eveSummary.body}</p>
                        {eveSummary.details.length ? (
                          <ul className="eve-intelligence-summary-details">
                            {eveSummary.details.map((detail, index) => (
                              <li key={index}>{detail}</li>
                            ))}
                          </ul>
                        ) : null}
                      </>
                    )}
                  </div>
                )}

                {webResearch && webResearch.keyPoints.length > 0 && webResearch.sources.length > 0 ? (
                  <div className="eve-intelligence-answer-research">
                    <div className="eve-intelligence-web-points">
                      {webResearch.keyPoints.map((point, index) => (
                        <p key={index} className="eve-intelligence-web-point">
                          <span>{point.text}</span>
                          <span className="eve-intelligence-web-citations">
                            {point.sourceIds.map(sourceId => {
                              const sourceIndex = webResearch.sources.findIndex(source => source.id === sourceId);
                              return sourceIndex >= 0 ? (
                                <a key={sourceId} href={"#eve-web-source-" + sourceId} aria-label={"Open source " + (sourceIndex + 1)}>
                                  [{sourceIndex + 1}]
                                </a>
                              ) : null;
                            })}
                          </span>
                        </p>
                      ))}
                    </div>

                    <div className={"eve-intelligence-relation is-" + webResearch.relationship.level}>
                      <div className="eve-intelligence-relation-heading">
                        <strong>{webResearch.relationship.label}</strong>
                        <span className="eve-intelligence-summary-label">RELATION TO EVECHAIN INFRASTRUCTURE</span>
                      </div>
                      <p>{webResearch.relationship.explanation}</p>
                      {webResearch.relationship.components.length ? (
                        <div className="eve-intelligence-relation-tags">
                          {webResearch.relationship.components.map(item => <span key={item}>{item}</span>)}
                        </div>
                      ) : null}
                    </div>

                    <div className="eve-intelligence-web-sources">
                      <div className="eve-intelligence-web-sources-heading">Sources</div>
                      <ol>
                        {webResearch.sources.map((source, index) => (
                          <li key={source.id} id={"eve-web-source-" + source.id}>
                            <div className="eve-intelligence-web-source-title">
                              <span>{index + 1}.</span>
                              <a href={source.url} target="_blank" rel="noopener noreferrer">
                                {source.title}<ExternalLink size={12}/>
                              </a>
                            </div>
                            <div className="eve-intelligence-web-source-meta">
                              {source.publisher} · {source.publishedAt ? "Published " + new Date(source.publishedAt).toLocaleDateString() : "Publication date not supplied"}
                            </div>
                            {source.excerpt ? <p>{source.excerpt}</p> : null}
                          </li>
                        ))}
                      </ol>
                    </div>
                    <p className="eve-intelligence-web-footnote">
                      {webResearch.coverage.pagesRead} pages read · {webResearch.coverage.feedsChecked} public feeds checked · Retrieved {new Date(webResearch.coverage.fetchedAt).toLocaleString()}.
                      {" " + webResearch.coverage.scope}
                    </p>
                  </div>
                ) : null}
                {webResearch && (webResearch.sources.length === 0 || webResearch.keyPoints.length === 0) ? (
                  <p className="eve-intelligence-answer-muted" role="status">
                    I could not find enough relevant public source material to verify this answer.
                  </p>
                ) : null}
              </section>

              {!definitionQuestion && additionalResults.length > 0 ? (
                <div className="divide-y divide-slate-200 dark:divide-slate-700" aria-label="More search results" aria-live="polite">
                  {additionalResults.map(({ item }) => {
                    const Icon = item.icon;
                    return (
                      <Link key={item.title + item.href} href={item.href} className="eve-intelligence-result group">
                        <span className="eve-intelligence-result-icon"><Icon size={18}/></span>
                        <span className="min-w-0 flex-1">
                          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                            <strong className="text-sm font-semibold text-slate-900 dark:text-slate-100">{item.title}</strong>
                            <span className="text-[10px] text-slate-400">{item.category}</span>
                          </span>
                          <span className="mt-1 block text-xs leading-5 text-slate-500 dark:text-slate-400">{item.description}</span>
                          {item.badges?.length ? (
                            <span className="mt-2 flex flex-wrap gap-1.5">
                              {item.badges.map(badge => (
                                <span key={badge} className="eve-intelligence-tag">{badge}</span>
                              ))}
                            </span>
                          ) : null}
                        </span>
                        <ArrowUpRight size={16} className="shrink-0 text-slate-300 transition group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-blue-700 dark:text-slate-600 dark:group-hover:text-blue-300"/>
                      </Link>
                    );
                  })}
                </div>
              ) : null}
              {!definitionQuestion && filteredResults.length > results.length ? (
                <p className="border-t border-slate-200 py-4 text-center text-xs text-slate-500 dark:border-slate-700">
                  Showing the top {results.length} matches. Add a detail to narrow your search.
                </p>
              ) : null}
              {!definitionQuestion && !matchingResults.length ? (
                <div className="py-6">
                  <p className="text-center text-xs leading-6 text-slate-500">
                    I couldn't find an indexed workspace destination. Eve can still reason about this topic.
                  </p>
                </div>
              ) : null}
            </section>
          )}
        </div>
      </div>

      <div className="eve-intelligence-composer">
        <div className="eve-intelligence-composer-inner">
          <div className="eve-intelligence-search">
            <button
              type="button"
              onClick={handleSubmit}
              disabled={!query.trim()}
              className="eve-intelligence-submit"
              aria-label="Ask Eve"
              title="Ask Eve"
            >
              <Search size={19} strokeWidth={1.9} className="eve-intelligence-search-icon" aria-hidden="true"/>
            </button>
            <label htmlFor="eve-intelligence-search" className="sr-only">Search Evechain workspace and provider directory</label>
            <input
              ref={inputRef}
              id="eve-intelligence-search"
              type="search"
              value={query}
              onChange={event => {
                setQuery(event.target.value);
              }}
              onKeyDown={event => {
                if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  handleSubmit();
                }
              }}
              placeholder="Ask a question or search Evechain…"
              autoComplete="off"
              autoCorrect="on"
              spellCheck={true}
              enterKeyHint="search"
              className="eve-intelligence-input"
            />
            {query ? (
              <button type="button" onClick={() => {
                researchControllerRef.current?.abort();
                researchControllerRef.current = null;
                setQuery("");
                setSubmittedQuery("");
                setWebResearch(null);
                setWebResearchError("");
                setWebResearchBusy(false);
                setActiveCategory("All");
                inputRef.current?.focus();
              }}
                className="eve-intelligence-clear"
                aria-label="Clear search"><X size={17}/></button>
            ) : null}
          </div>
          {isThinking ? (
            <div className="eve-intelligence-thinking" role="status" aria-live="polite">
              <Bot size={15} aria-hidden="true"/>
              <span>I'm thinking through your question…</span>
              <span className="eve-intelligence-thinking-hint">Press Enter or tap search to get the answer</span>
            </div>
          ) : null}
        </div>
      </div>
    </main>
    </>
  );
}
