"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import type { LucideIcon } from "lucide-react";
import {
  Activity, ArrowUpRight, BookOpen, Bot, Boxes, CheckCircle2, Cloud,
  ExternalLink, FileText, LayoutDashboard, LoaderCircle, LockKeyhole, Network, Search,
  Server, ShieldCheck, SlidersHorizontal, TerminalSquare, X
} from "lucide-react";
import OperationOverlay from "./operation-overlay";
import EveMarkdown from "./eve-markdown";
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
type EveChatMessage = { id: string; role: "user" | "assistant"; content: string; provider?: string | null; model?: string | null };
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

function buildSimilarSearches(query: string, results: SearchItem[]) {
  const first = results[0];
  if (first?.catalogEntry) {
    return [
      `Compare ${first.title} with other Evechain node providers`,
      `Check ${first.title} regions and server plans`,
      `Can ${first.title} host a persistent Evechain node?`
    ];
  }
  if (first?.category === "Infrastructure") {
    return [
      "Compare providers for persistent Evechain nodes",
      "Check available regions and server plans",
      "Find no-card hosting options for Evechain"
    ];
  }
  if (first?.category === "Operations") {
    return [
      "Check Evechain Beta network readiness",
      "Review node deployment and bootstrap status",
      "Connect an existing Evechain Node Agent"
    ];
  }
  if (first?.category === "Workspace") {
    return [
      "Review Evechain deployment readiness",
      "Check Beta network status",
      "Open the Node Console"
    ];
  }
  const subject = query.trim().replace(/[?!.]+$/, "").slice(0, 52);
  return [
    `What are the requirements for ${subject}?`,
    `How does ${subject} relate to Evechain?`,
    `Compare alternatives for ${subject}`
  ];
}

export default function SearchPanel() {
  const [query, setQuery] = useState("");
  const [submittedQuery, setSubmittedQuery] = useState("");
  const [activeCategory, setActiveCategory] = useState<"All" | Category>("All");
  const inputRef = useRef<HTMLInputElement>(null);
  const researchControllerRef = useRef<AbortController | null>(null);
  const streamControllerRef = useRef<AbortController | null>(null);
  const [webResearch, setWebResearch] = useState<ResearchResult | null>(null);
  const [webResearchError, setWebResearchError] = useState("");
  const [webResearchBusy, setWebResearchBusy] = useState(false);
  const [conversationId, setConversationId] = useState("");
  const [sessionLocked, setSessionLocked] = useState(false);
  const sessionLockedRef = useRef(false);
  const [chatMessages, setChatMessages] = useState<EveChatMessage[]>([]);
  const [eveBusy, setEveBusy] = useState(false);
  const [eveError, setEveError] = useState("");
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

  const notifyHistoryChanged = () => {
    window.dispatchEvent(new Event("eve-intelligence-history-updated"));
  };

  const loadConversation = async (id: string) => {
    activeQueryRef.current = "";
    researchControllerRef.current?.abort();
    researchControllerRef.current = null;
    streamControllerRef.current?.abort();
    streamControllerRef.current = null;
    sessionLockedRef.current = true;
    setSessionLocked(true);
    setWebResearchBusy(false);
    const response = await fetch("/api/intelligence/chat?conversation=" + encodeURIComponent(id), { cache: "no-store" });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload?.error || "Eve could not open that session.");
    const history = (payload.messages || []) as EveChatMessage[];
    const lastUser = [...history].reverse().find(message => message.role === "user");
    const hasAnswer = history.some(message => message.role === "assistant");
    setConversationId(id);
    sessionLockedRef.current = true;
    setSessionLocked(true);
    setChatMessages(hasAnswer ? history : []);
    setEveBusy(false);
    setEveError("");
    setWebResearch(null);
    setWebResearchError("");
    setWebResearchBusy(false);
    setActiveCategory("All");
    if (lastUser?.content) {
      activeQueryRef.current = lastUser.content;
      setQuery(lastUser.content);
      setSubmittedQuery(lastUser.content);
    }
  };

  const closeActiveSession = () => {
    activeQueryRef.current = "";
    sessionLockedRef.current = false;
    researchControllerRef.current?.abort();
    researchControllerRef.current = null;
    streamControllerRef.current?.abort();
    streamControllerRef.current = null;
    setConversationId("");
    window.history.replaceState(window.history.state, "", window.location.pathname);
    setSessionLocked(false);
    setChatMessages([]);
    setEveBusy(false);
    setEveError("");
    setQuery("");
    setSubmittedQuery("");
    setActiveCategory("All");
    setWebResearch(null);
    setWebResearchError("");
    setWebResearchBusy(false);
    inputRef.current?.focus();
  };

  const askEve = async (question: string, matches: Array<{ item: SearchItem; score: number }>, research: ResearchResult | null, sessionId: string | null) => {
    if (activeQueryRef.current !== question) return;
    setEveBusy(true);
    setEveError("");
    const controller = new AbortController();
    streamControllerRef.current?.abort();
    streamControllerRef.current = controller;
    const userId = "user-" + Date.now();
    const assistantId = "assistant-" + Date.now();
    let assistantText = "";
    setChatMessages([
      { id: userId, role: "user", content: question },
      { id: assistantId, role: "assistant", content: "" }
    ]);

    const appendToken = (token: string) => {
      if (!token || activeQueryRef.current !== question) return;
      assistantText += token;
      setChatMessages(current => current.map(message =>
        message.id === assistantId ? { ...message, content: assistantText } : message
      ));
    };

    try {
      const response = await fetch("/api/intelligence/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Accept": "text/event-stream" },
        signal: controller.signal,
        body: JSON.stringify({
          message: question,
          conversationId: sessionId,
          stream: true,
          workspaceContext: {
            localMatches: matches.slice(0, 8).map(({ item }) => ({
              title: item.title, category: item.category, description: item.description, href: item.href
            })),
            publicResearch: research
          }
        })
      });
      if (!response.ok) {
        let payload: { error?: string } = {};
        try { payload = await response.json(); } catch {}
        throw new Error(payload.error || "Eve could not complete this response.");
      }
      if (!response.body) throw new Error("The response stream is unavailable. Please try again.");

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let completed = false;
      const processEvent = (frame: string) => {
        const data = frame.split(/\r?\n/)
          .filter(line => line.startsWith("data:"))
          .map(line => line.slice(5).trimStart())
          .join("\n");
        if (!data) return;
        let event: { type?: string; text?: string; conversationId?: string; error?: string };
        try { event = JSON.parse(data); } catch { return; }
        if (event.type === "start" && event.conversationId) setConversationId(event.conversationId);
        if (event.type === "token" && typeof event.text === "string") appendToken(event.text);
        if (event.type === "done") {
          completed = true;
          if (event.conversationId) setConversationId(event.conversationId);
        }
        if (event.type === "error") throw new Error(event.error || "Eve could not complete this response.");
      };

      try {
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          let boundary = buffer.search(/\r?\n\r?\n/);
          while (boundary >= 0) {
            const frame = buffer.slice(0, boundary);
            const separator = buffer.slice(boundary).startsWith("\r\n\r\n") ? 4 : 2;
            buffer = buffer.slice(boundary + separator);
            processEvent(frame);
            boundary = buffer.search(/\r?\n\r?\n/);
          }
        }
        buffer += decoder.decode();
        if (buffer.trim()) processEvent(buffer);
      } catch (error) {
        try { await reader.cancel(error); } catch {}
        throw error;
      }

      if (activeQueryRef.current === question && assistantText) notifyHistoryChanged();
      if (!completed && !assistantText && activeQueryRef.current === question) {
        throw new Error("Eve's response stream ended before any answer arrived.");
      }
    } catch (error) {
      if ((error as Error)?.name !== "AbortError" && activeQueryRef.current === question) {
        setEveError(error instanceof Error ? error.message : "Eve could not complete this response.");
      }
    } finally {
      if (streamControllerRef.current === controller) streamControllerRef.current = null;
      if (activeQueryRef.current === question) setEveBusy(false);
    }
  };

  const saveSearchSession = async (question: string): Promise<string | null> => {
    try {
      const response = await fetch("/api/intelligence/sessions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query: question })
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload?.error || "Eve could not save this search.");
      notifyHistoryChanged();
      if (activeQueryRef.current === question) setConversationId(payload.conversationId || "");
      return String(payload.conversationId || "") || null;
    } catch (error) {
      if (activeQueryRef.current === question) {
        setEveError(error instanceof Error ? error.message : "Eve could not save this search.");
      }
      return null;
    }
  };

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const savedSession = params.get("conversation");
    if (savedSession) {
      void loadConversation(savedSession).catch(error =>
        setEveError(error instanceof Error ? error.message : "Session could not be loaded.")
      );
    } else {
      setQuery(params.get("q") || "");
    }

    const onOpenSession = (event: Event) => {
      const id = (event as CustomEvent<{ id?: string }>).detail?.id;
      if (id) void loadConversation(id).catch(error =>
        setEveError(error instanceof Error ? error.message : "Session could not be loaded.")
      );
    };
    window.addEventListener("eve-intelligence-open-session", onOpenSession);
    return () => window.removeEventListener("eve-intelligence-open-session", onOpenSession);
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
        closeActiveSession();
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
  const matchingResults = useMemo(() => {
    if (!submittedQuery.trim()) return [];
    return INDEX
      .map(item => ({ item, score: scoreItem(item, submittedQuery) }))
      .filter(result => result.score > 0)
      .sort((left, right) => right.score - left.score || right.item.priority - left.item.priority);
  }, [submittedQuery]);

  const hasSubmittedQuery = submittedQuery.trim().length > 0;
  const isDrafting = Boolean(query.trim()) && !sessionLocked && !hasSubmittedQuery;
  const displayQuery = hasSubmittedQuery ? submittedQuery : query;
  const displayMatches = hasSubmittedQuery
    ? matchingResults
    : (draftAnalysis?.question === query.trim() ? draftAnalysis.matchingResults : []);
  const categoryCounts = useMemo(() => {
    const counts = new Map<Category, number>();
    for (const { item } of displayMatches) counts.set(item.category, (counts.get(item.category) || 0) + 1);
    return counts;
  }, [displayMatches]);

  const categories: Category[] = ["Workspace", "Infrastructure", "Operations", "Knowledge", "Account"];
  const filteredResults = activeCategory === "All"
    ? displayMatches
    : displayMatches.filter(result => result.item.category === activeCategory);
  const results = filteredResults.slice(0, 5);
  const topResult = results[0] || null;
  const TopResultIcon = topResult?.item.icon;
  const additionalResults = results.slice(1);
  const intelligenceSummary = useMemo(
    () => hasSubmittedQuery ? buildIntelligenceSummary(submittedQuery, matchingResults.map(({ item }) => item), DIRECTORY) : null,
    [hasSubmittedQuery, submittedQuery, matchingResults]
  );
  const definitionQuestion = hasSubmittedQuery && isDefinitionQuestion(submittedQuery);
  const knowledgeAnswer = hasSubmittedQuery ? getKnowledgeAnswer(submittedQuery) : null;
  const eveSummary = knowledgeAnswer || (definitionQuestion ? null : intelligenceSummary);
  const handleSubmit = () => {
    if (sessionLocked || sessionLockedRef.current) return;
    const question = query.trim();
    if (!question) {
      inputRef.current?.focus();
      return;
    }

    activeQueryRef.current = question;
    sessionLockedRef.current = true;
    setSessionLocked(true);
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
    const sessionPromise = saveSearchSession(question);
    if (needsEve) {
      void (async () => {
        const sessionId = await sessionPromise;
        if (activeQueryRef.current !== question) return;
        const research = needsResearch ? await runWebResearch(question) : null;
        if (activeQueryRef.current !== question) return;
        await askEve(question, matches, research, sessionId);
      })();
    } else {
      void sessionPromise;
      if (needsResearch) void runWebResearch(question);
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
        status={webResearchBusy || (eveBusy && !chatMessages.some(message => message.role === "assistant" && message.content.length > 0)) ? "running" : webResearchError ? "error" : null}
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
          {!displayQuery.trim() ? (
            <header className="eve-intelligence-heading">
              <span className="eve-intelligence-brand-mark" aria-hidden="true">
                <Bot size={25} strokeWidth={1.75}/>
              </span>
              <h1 className="font-display text-3xl font-semibold tracking-[-.045em] text-slate-950 dark:text-slate-50 sm:text-4xl">EVE Intelligence</h1>
            </header>
          ) : null}

          {!displayQuery.trim() ? (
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
                  <div className="eve-intelligence-section-label"><Search size={13}/> {isDrafting ? "LIVE MATCHES" : definitionQuestion ? "DOCUMENTATION" : "SEARCH RESULTS"}</div>
                  <h2 className="mt-2 break-words text-lg font-semibold tracking-tight text-slate-900 dark:text-slate-100">
                    {knowledgeAnswer
                      ? knowledgeAnswer.title
                      : displayMatches.length
                        ? isDrafting
                          ? displayMatches.length + " workspace matches"
                          : "Results for “" + displayQuery.trim() + "”"
                        : definitionQuestion
                          ? "Understanding “" + displayQuery.trim() + "”"
                          : "No exact matches for “" + displayQuery.trim() + "”"}
                  </h2>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    {isDrafting
                      ? "Matching Evechain pages and connected infrastructure as you type."
                      : knowledgeAnswer ? "Project documentation and verified workspace guidance." : definitionQuestion ? "Relevant references and context for this topic." : displayMatches.length ? displayMatches.length + " relevant workspace destinations, ranked by relevance." : "No indexed destination matched this query. Eve can still help using Evechain project context."}
                  </p>
                </div>
                {!definitionQuestion && (
                  <span className="shrink-0 text-xs font-medium tabular-nums text-slate-400">
                    {Math.min(filteredResults.length, results.length)} of {filteredResults.length} shown
                  </span>
                )}
              </div>

              {!isDrafting && !definitionQuestion && displayMatches.length ? (
                <>
                  <div className="eve-intelligence-filters" aria-label="Filter results by category">
                    <button type="button" onClick={() => setActiveCategory("All")} aria-pressed={activeCategory === "All"}
                      className={"eve-intelligence-filter " + (activeCategory === "All" ? "is-active" : "")}>
                      All <span>{displayMatches.length}</span>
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
                      <Link href={topResult.item.href} className="eve-intelligence-result eve-intelligence-result-featured group">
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

              {hasSubmittedQuery ? (
              <section className="eve-intelligence-answer" aria-label={definitionQuestion ? "Eve documentation" : "Eve answer"} aria-live="polite">
                <div className="eve-intelligence-answer-heading">
                  <span className="eve-intelligence-answer-icon" aria-hidden="true"><Bot size={18}/></span>
                  <span className="eve-intelligence-answer-identity">
                    <strong>Eve Intelligence</strong>
                    <span>{definitionQuestion ? "DOCUMENTATION" : "ANSWER"}</span>
                  </span>
                </div>

                {eveBusy && (
                  <div className="flex items-center gap-2 py-4 text-sm text-slate-500" role="status">
                    <LoaderCircle size={16} className="animate-spin"/> Eve is combining workspace context and reasoning…
                  </div>
                )}
                {eveError && <p className="eve-intelligence-inline-error" role="alert">{eveError}</p>}
                {chatMessages.length > 0 && (
                  <div className="eve-intelligence-transcript">
                    {chatMessages.slice(-2).map(message => message.role === "assistant" ? (
                      <article key={message.id} className="eve-intelligence-assistant-message">
                        {message.content
                          ? <EveMarkdown content={message.content} variant="chat"/>
                          : eveBusy
                            ? <span className="eve-intelligence-stream-placeholder"><LoaderCircle size={14} className="animate-spin"/> Eve is preparing a response…</span>
                            : null}
                      </article>
                    ) : (
                      <div key={message.id} className="eve-intelligence-user-message">
                        <p>{message.content}</p>
                      </div>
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
              ) : null}

              {!definitionQuestion && additionalResults.length > 0 ? (
                <div className="eve-intelligence-more-results" aria-label="More search results" aria-live="polite">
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
              {isDrafting && !displayMatches.length ? (
                <div className="eve-intelligence-live-empty">
                  <p>Keep typing to see matching Evechain destinations.</p>
                </div>
              ) : null}
              {!isDrafting && !definitionQuestion && !displayMatches.length ? (
                <div className="py-6">
                  <p className="text-center text-xs leading-6 text-slate-500">
                    No indexed result matched this exact query. Eve can still reason about it in the context of Evechain.
                  </p>
                </div>
              ) : null}
              {!isDrafting && hasSubmittedQuery && !definitionQuestion ? (
                <section className="eve-intelligence-related-searches" aria-label="Similar searches">
                  <h3>Similar searches</h3>
                  <div>
                    {buildSimilarSearches(submittedQuery, matchingResults.map(({ item }) => item)).map(search => (
                      <button key={search} type="button" onClick={() => {
                        closeActiveSession();
                        setQuery(search);
                      }} className="eve-intelligence-related-search">
                        <Search size={13} aria-hidden="true"/>
                        <span>{search}</span>
                        <ArrowUpRight size={13} aria-hidden="true"/>
                      </button>
                    ))}
                  </div>
                </section>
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
              disabled={!query.trim() || sessionLocked}
              className="eve-intelligence-submit"
              aria-label="Search Evechain"
              title="Search Evechain"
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
                if (!sessionLocked) setQuery(event.target.value);
              }}
              disabled={sessionLocked}
              onKeyDown={event => {
                if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  handleSubmit();
                }
              }}
              placeholder={sessionLocked ? "Session complete — close to start another" : "Ask Evechain…"}
              autoComplete="off"
              autoCorrect="on"
              spellCheck={true}
              enterKeyHint="search"
              className="eve-intelligence-input"
            />
            {(query || sessionLocked || conversationId) ? (
              <button type="button" onClick={closeActiveSession}
                className="eve-intelligence-clear"
                aria-label="Close search session"
                title="Close session"><X size={17}/></button>
            ) : null}
          </div>
          {isDrafting && displayMatches.length > 0 ? (
            <div className="eve-intelligence-draft-status" aria-live="polite">
              {displayMatches.length} matching {displayMatches.length === 1 ? "destination" : "destinations"}
            </div>
          ) : null}
        </div>
      </div>
    </main>
    </>
  );
}
