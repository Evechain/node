"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { ArrowUp, Bot, Plus, Search, Sparkles, UserRound, WifiOff } from "lucide-react";

type EveMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  provider?: string | null;
  model?: string | null;
  createdAt?: number;
};
type Provider = { id: string; label: string; model: string; configured: boolean; available: boolean; cooldownUntil: number | null; lastErrorCode?: string | null; lastErrorAt?: number | null };
type Conversation = { id: string; title: string; createdAt: number; updatedAt: number };

const PROVIDER_ORDER = ["gemini", "cloudflare"];
const PROVIDER_NAMES: Record<string, string> = {
  gemini: "Gemini", cloudflare: "Cloudflare AI", local: "Eve local"
};

export default function EveIntelligenceChat() {
  const [messages, setMessages] = useState<EveMessage[]>([]);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [conversationId, setConversationId] = useState("");
  const [providers, setProviders] = useState<Provider[]>([]);
  const [memories, setMemories] = useState<Array<{id:string;content:string}>>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const loadWorkspace = async () => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/intelligence/chat", { cache: "no-store" });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "Eve could not load your conversations.");
      const list = (payload.conversations || []) as Conversation[];
      setConversations(list);
      setProviders(payload.providers || []);
      setMemories(payload.memories || []);
      if (list[0]?.id) await loadConversation(list[0].id);
      else setMessages([]);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Eve could not load your conversations.");
    } finally {
      setLoading(false);
    }
  };

  const loadConversation = async (id: string) => {
    const response = await fetch("/api/intelligence/chat?conversation=" + encodeURIComponent(id), { cache: "no-store" });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || "Conversation could not be loaded.");
    setConversationId(id);
    setMessages(payload.messages || []);
    setProviders(payload.providers || []);
    setMemories(payload.memories || []);
  };

  useEffect(() => { void loadWorkspace(); }, []);
  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [messages, busy]);

  const startNewChat = () => {
    setConversationId("");
    setMessages([]);
    setError("");
    setDraft("");
    inputRef.current?.focus();
  };

  const sendMessage = async (event?: FormEvent) => {
    event?.preventDefault();
    const content = draft.trim();
    if (!content || busy) return;
    setError("");
    setBusy(true);
    setDraft("");
    const temporaryId = "pending-" + Date.now();
    setMessages(current => [...current, { id: temporaryId, role: "user", content }]);
    try {
      const response = await fetch("/api/intelligence/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: content, conversationId: conversationId || null })
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "Eve could not answer this message.");
      setConversationId(payload.conversationId);
      setProviders(payload.providers || []);
      setMessages(current => [
        ...current.filter(message => message.id !== temporaryId),
        { id: "user-" + Date.now(), role: "user", content },
        { id: "assistant-" + Date.now(), role: "assistant", content: payload.answer, provider: payload.provider, model: payload.model }
      ]);
      void fetch("/api/intelligence/chat", { cache: "no-store" })
        .then(result => result.json())
        .then(data => { if (data.conversations) setConversations(data.conversations); if (data.memories) setMemories(data.memories); })
        .catch(() => {});
    } catch (cause) {
      setMessages(current => current.filter(message => message.id !== temporaryId));
      setDraft(content);
      setError(cause instanceof Error ? cause.message : "Eve could not answer this message.");
    } finally {
      setBusy(false);
      inputRef.current?.focus();
    }
  };

  const readyProvider = providers.find(item => item.available && item.configured);
  const attentionProvider = providers.find(item => item.configured && item.lastErrorCode);
  const configuredCount = providers.filter(item => item.configured).length;

  return (
    <main id="main-content" className="min-h-[calc(100vh-72px)] bg-white dark:bg-slate-950">
      <div className="mx-auto flex min-h-[calc(100vh-72px)] max-w-5xl flex-col px-4 pb-4 pt-7 sm:px-6 lg:px-8">
        <header className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-5 dark:border-slate-800">
          <div className="flex min-w-0 items-center gap-3">
            <span className="grid size-11 shrink-0 place-items-center rounded-2xl border border-slate-200 bg-slate-50 text-slate-900 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100">
              <Bot size={23} strokeWidth={1.7}/>
            </span>
            <div className="min-w-0">
              <p className="text-[10px] font-semibold uppercase tracking-[.2em] text-slate-500">EVE INTELLIGENCE</p>
              <h1 className="mt-0.5 text-xl font-semibold tracking-tight text-slate-950 dark:text-white sm:text-2xl">Ask Eve</h1>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">One intelligence. Two AI engines. One consistent identity.</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link href="/search/workspace" className="inline-flex h-9 items-center gap-2 rounded-lg border border-slate-200 px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-900">
              <Search size={14}/> Workspace search
            </Link>
            <button type="button" onClick={startNewChat} className="inline-flex h-9 items-center gap-2 rounded-lg bg-slate-950 px-3 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-white dark:text-slate-950">
              <Plus size={14}/> New chat
            </button>
          </div>
        </header>

        <section className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 py-3 dark:border-slate-900">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <span className={"size-2 rounded-full " + (!readyProvider || attentionProvider ? "bg-amber-500" : "bg-emerald-500")} />
            {readyProvider
              ? attentionProvider ? "AI fallback active · " + readyProvider.label : "AI configured · " + readyProvider.label
              : attentionProvider ? attentionProvider.label + " needs attention"
              : configuredCount ? "AI temporarily unavailable" : "AI providers not configured"}
            <span className="text-slate-300 dark:text-slate-700">·</span>
            <span>{configuredCount} of 2 engines configured</span>
            {memories.length > 0 && <span className="text-slate-400">· {memories.length} saved memories</span>}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {PROVIDER_ORDER.map(id => {
              const provider = providers.find(item => item.id === id);
              const detail = provider?.lastErrorCode
                ? provider.label + " needs attention (" + provider.lastErrorCode + ")"
                : provider?.available ? provider.label + " configured"
                : provider?.configured ? provider.label + " temporarily unavailable"
                : provider?.label + " not configured";
              return <span key={id} title={detail}
                className={"rounded-md border px-2 py-1 text-[10px] " + (provider?.available ? "border-slate-300 text-slate-700 dark:border-slate-600 dark:text-slate-200" : "border-slate-100 text-slate-400 dark:border-slate-800")}>
                {PROVIDER_NAMES[id]}
              </span>;
            })}
          </div>
        </section>

        <div className="mb-3 flex gap-2 overflow-x-auto pb-1 lg:hidden">
          {conversations.slice(0, 8).map(item => (
            <button type="button" key={item.id} onClick={() => void loadConversation(item.id).catch(cause => setError(cause instanceof Error ? cause.message : "Conversation could not be loaded."))}
              className={"max-w-52 shrink-0 truncate rounded-lg border px-3 py-2 text-xs " + (conversationId === item.id ? "border-slate-400 bg-slate-100 text-slate-900 dark:border-slate-600 dark:bg-slate-900 dark:text-white" : "border-slate-200 text-slate-600 dark:border-slate-800 dark:text-slate-400")}>
              {item.title}
            </button>
          ))}
        </div>

        <div className="grid min-h-0 flex-1 grid-cols-1 gap-5 pt-2 lg:grid-cols-[190px_minmax(0,1fr)]">
          <aside className="hidden lg:block">
            <p className="mb-3 text-[10px] font-semibold uppercase tracking-[.16em] text-slate-400">Recent chats</p>
            <div className="space-y-1">
              {conversations.slice(0, 12).map(item => (
                <button type="button" key={item.id} onClick={() => void loadConversation(item.id).catch(cause => setError(cause instanceof Error ? cause.message : "Conversation could not be loaded."))}
                  className={"block w-full truncate rounded-lg px-3 py-2 text-left text-xs " + (conversationId === item.id ? "bg-slate-100 font-semibold text-slate-900 dark:bg-slate-900 dark:text-white" : "text-slate-600 hover:bg-slate-50 dark:text-slate-400 dark:hover:bg-slate-900")}>
                  {item.title}
                </button>
              ))}
              {!conversations.length && <p className="px-2 text-xs leading-5 text-slate-400">Your chats will appear here.</p>}
            </div>
            <div className="mt-7 border-t border-slate-100 pt-4 dark:border-slate-900">
              <p className="text-[10px] font-semibold uppercase tracking-[.16em] text-slate-400">Eve memory</p>
              <p className="mt-2 text-xs leading-5 text-slate-500">{memories.length ? memories.length + " saved preferences" : "No saved preferences yet."}</p>
              <p className="mt-2 text-[11px] leading-5 text-slate-400">Use “Remember: …” or “Forget: …” in chat to manage what Eve remembers.</p>
            </div>
          </aside>

          <section className="flex min-h-[420px] min-w-0 flex-col overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-800">
            <div ref={scrollRef} className="flex-1 space-y-5 overflow-y-auto px-4 py-5 sm:px-6">
              {loading ? (
                <div className="flex min-h-64 items-center justify-center gap-3 text-sm text-slate-500"><Sparkles size={17} className="animate-pulse"/> Preparing Eve…</div>
              ) : !messages.length ? (
                <div className="flex min-h-72 flex-col items-center justify-center px-3 text-center">
                  <span className="grid size-12 place-items-center rounded-2xl border border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"><Sparkles size={21}/></span>
                  <h2 className="mt-4 text-lg font-semibold tracking-tight text-slate-900 dark:text-white">What shall we work on?</h2>
                  <p className="mt-2 max-w-md text-sm leading-6 text-slate-500">Ask Eve about Evechain, development, infrastructure, research or anything you need help thinking through.</p>
                  <div className="mt-5 flex flex-wrap justify-center gap-2">
                    {["Explain Evechain’s architecture","Help me debug an issue","Compare cloud AI providers"].map(item => (
                      <button key={item} type="button" onClick={() => setDraft(item)} className="rounded-full border border-slate-200 px-3 py-2 text-xs text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-900">{item}</button>
                    ))}
                  </div>
                </div>
              ) : messages.map(message => (
                <article key={message.id} className={"flex gap-3 " + (message.role === "user" ? "flex-row-reverse" : "")}>
                  <span className={"grid size-8 shrink-0 place-items-center rounded-xl " + (message.role === "assistant" ? "border border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200" : "bg-slate-950 text-white dark:bg-white dark:text-slate-950")}>
                    {message.role === "assistant" ? <Bot size={17}/> : <UserRound size={16}/>}
                  </span>
                  <div className={"min-w-0 max-w-[88%] rounded-2xl px-4 py-3 " + (message.role === "assistant" ? "bg-slate-50 text-slate-800 dark:bg-slate-900 dark:text-slate-200" : "bg-slate-950 text-white dark:bg-slate-800")}>
                    <p className="whitespace-pre-wrap break-words text-sm leading-6">{message.content}</p>
                    {message.role === "assistant" && message.provider && (
                      <p className="mt-3 border-t border-slate-200/70 pt-2 text-[10px] text-slate-400 dark:border-slate-700">
                        {PROVIDER_NAMES[message.provider] || message.provider}{message.model ? " · " + message.model : ""}
                      </p>
                    )}
                  </div>
                </article>
              ))}
              {busy && <div className="flex items-center gap-3 text-xs text-slate-500"><span className="grid size-8 place-items-center rounded-xl border border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-900"><Bot size={16}/></span><span className="animate-pulse">Eve is thinking…</span></div>}
            </div>

            {error && <div role="alert" className="mx-4 mb-3 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-900/40 dark:bg-amber-950/20 dark:text-amber-200"><WifiOff size={14} className="mt-0.5 shrink-0"/><span>{error}</span></div>}
            <form onSubmit={sendMessage} className="border-t border-slate-200 p-3 dark:border-slate-800 sm:p-4">
              <div className="flex items-end gap-2 rounded-xl border border-slate-200 bg-white p-2 focus-within:border-slate-400 dark:border-slate-700 dark:bg-slate-950">
                <textarea ref={inputRef} value={draft} onChange={event => setDraft(event.target.value)} onKeyDown={event => {
                  if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void sendMessage(); }
                }} rows={2} maxLength={4000} placeholder="Message Eve…" aria-label="Message Eve" className="max-h-36 min-h-12 flex-1 resize-y bg-transparent px-2 py-2 text-sm text-slate-900 outline-none placeholder:text-slate-400 dark:text-white" />
                <button type="submit" disabled={busy || !draft.trim()} aria-label="Send message" className="grid size-10 shrink-0 place-items-center rounded-lg bg-slate-950 text-white disabled:cursor-not-allowed disabled:opacity-40 dark:bg-white dark:text-slate-950"><ArrowUp size={18}/></button>
              </div>
              <div className="mt-2 flex flex-wrap justify-between gap-2 px-1 text-[10px] text-slate-400">
                <span>Enter to send · Shift + Enter for a new line</span>
                <span>{draft.length}/4,000</span>
              </div>
            </form>
          </section>
        </div>
      </div>
    </main>
  );
}
