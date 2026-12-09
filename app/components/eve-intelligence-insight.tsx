"use client";

import { useEffect, useState } from "react";
import { Bot, Check, Copy, LoaderCircle, Sparkles } from "lucide-react";
import EveMarkdown from "./eve-markdown";

type InsightKind = "error" | "success" | "provider_setup" | "provider_check";

type Props = {
  kind: InsightKind;
  title: string;
  message?: string;
  context?: Record<string, unknown>;
  page?: string;
  compact?: boolean;
};

export default function EveIntelligenceInsight({
  kind,
  title,
  message = "",
  context = {},
  page = "",
  compact = false
}: Props) {
  const [answer, setAnswer] = useState("");
  const [loading, setLoading] = useState(true);
  const [unavailable, setUnavailable] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [copied, setCopied] = useState(false);
  const requestKey = JSON.stringify({
    kind, title, message, page,
    context: context || {}
  });

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    setAnswer("");
    setUnavailable(false);
    setLoading(true);

    fetch("/api/intelligence/assist", {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: requestKey,
      cache: "no-store",
      signal: controller.signal
    })
      .then(async response => {
        const data = await response.json().catch(() => ({}));
        if (!response.ok || !data.ok || typeof data.answer !== "string") {
          throw new Error(data.error || "Contextual guidance is unavailable.");
        }
        if (active) {
          setAnswer(data.answer);
        }
      })
      .catch(error => {
        if (active && error?.name !== "AbortError") setUnavailable(true);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [requestKey, attempt]);

  useEffect(() => {
    setCopied(false);
  }, [requestKey, answer]);

  async function copyGuidance() {
    if (!answer) return;
    try {
      await navigator.clipboard.writeText(answer);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      setCopied(false);
    }
  }

  return (
    <section
      className={
        "eve-intelligence-insight" +
        (compact ? " eve-intelligence-insight-compact" : "") +
        (kind === "provider_setup" ? " eve-intelligence-insight-connection-guide" : "")
      }
      aria-label="Eve Intelligence guidance"
      aria-live="polite"
    >
      {kind === "provider_setup" ? (
        <header className="eve-intelligence-insight-heading is-connection-guide">
          <div className="min-w-0 eve-intelligence-insight-guide-title">
            <h2>Connection guidance</h2>
            <span>EVE INTELLIGENCE</span>
          </div>
        </header>
      ) : (
        <div className="eve-intelligence-insight-heading">
          <span className="eve-intelligence-insight-mark"><Bot size={15} strokeWidth={1.8}/></span>
          <div className="min-w-0">
            <p>EVE INTELLIGENCE</p>
            <span>{kind === "provider_check" ? "Connection diagnosis" : kind === "error" ? "What happened and what to do" : "What this confirms"}</span>
          </div>
          <Sparkles size={14} className="shrink-0 text-slate-400" aria-hidden="true"/>
        </div>
      )}
      {loading ? (
        <p className="eve-intelligence-insight-loading"><LoaderCircle size={13} className="animate-spin"/> Checking this against your Evechain workspace…</p>
      ) : answer ? (
        <div className="eve-intelligence-insight-answer">
          <div className="eve-intelligence-insight-answer-tools" aria-label="Guidance actions">
            <button type="button" onClick={() => void copyGuidance()} aria-label="Copy complete guidance" title="Copy guidance">
              {copied ? <Check size={14}/> : <Copy size={14}/>}
              <span>{copied ? "Copied" : "Copy"}</span>
            </button>
            {kind === "provider_setup" ? <span className="eve-intelligence-insight-tools-hint">Interactive checklist · progress stays in this view</span> : null}
          </div>
          <EveMarkdown content={answer} variant={kind === "provider_setup" ? "connection-guide" : "default"}/>
        </div>
      ) : (
        <div className="eve-intelligence-insight-unavailable">
          <p>{unavailable ? "Eve's live guidance could not be generated just now. The operation result above remains authoritative." : "No additional guidance is available."}</p>
          {unavailable ? <button type="button" onClick={() => setAttempt(value => value + 1)}>Try again</button> : null}
        </div>
      )}
    </section>
  );
}
