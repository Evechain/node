"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertTriangle,
  Bot,
  Check,
  CheckCircle2,
  Copy,
  LoaderCircle,
  X
} from "lucide-react";

type OperationStatus = "running" | "error" | "success" | null;

type OperationOverlayProps = {
  status: OperationStatus;
  title: string;
  message?: string;
  actionLabel?: string;
  onAction?: () => void;
  onDismiss?: () => void;
};

export default function OperationOverlay({
  status,
  title,
  message = "",
  actionLabel,
  onAction,
  onDismiss
}: OperationOverlayProps) {
  const [dismissedKey, setDismissedKey] = useState("");
  const [copiedKey, setCopiedKey] = useState("");
  const [portalReady, setPortalReady] = useState(false);
  const key = [status, title, message].join("|");

  useEffect(() => {
    setPortalReady(true);
  }, []);

  useEffect(() => {
    setDismissedKey("");
    setCopiedKey("");
  }, [key]);

  useEffect(() => {
    if (!status) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [status]);

  if (!portalReady || !status || dismissedKey === key) return null;

  const running = status === "running";
  const failed = status === "error";
  const completed = status === "success";
  const Icon = running ? LoaderCircle : failed ? AlertTriangle : CheckCircle2;
  const tone = running
    ? {
        border: "border-blue-200 dark:border-blue-900",
        accent: "bg-blue-600",
        icon: "bg-blue-50 text-blue-700 ring-blue-100 dark:bg-blue-950 dark:text-blue-300 dark:ring-blue-900",
        eyebrow: "text-blue-700 dark:text-blue-300",
        status: "WORKING",
        surface: "border-blue-100 bg-blue-50/70 dark:border-blue-900/70 dark:bg-blue-950/30",
        body: "text-slate-700 dark:text-slate-200"
      }
    : failed
      ? {
          border: "border-rose-200 dark:border-rose-900",
          accent: "bg-rose-600",
          icon: "bg-rose-50 text-rose-700 ring-rose-100 dark:bg-rose-950 dark:text-rose-300 dark:ring-rose-900",
          eyebrow: "text-rose-700 dark:text-rose-300",
          status: "NEEDS ATTENTION",
          surface: "border-rose-200 bg-rose-50/80 dark:border-rose-900/70 dark:bg-rose-950/40",
          body: "text-rose-950 dark:text-rose-100"
        }
      : {
          border: "border-emerald-200 dark:border-emerald-900",
          accent: "bg-emerald-600",
          icon: "bg-emerald-50 text-emerald-700 ring-emerald-100 dark:bg-emerald-950 dark:text-emerald-300 dark:ring-emerald-900",
          eyebrow: "text-emerald-700 dark:text-emerald-300",
          status: "DONE",
          surface: "border-emerald-100 bg-emerald-50/70 dark:border-emerald-900/70 dark:bg-emerald-950/30",
          body: "text-emerald-950 dark:text-emerald-100"
        };

  async function copyError() {
    if (!message) return;
    try {
      await navigator.clipboard.writeText(title + "\n\n" + message);
      setCopiedKey(key);
      window.setTimeout(() => {
        setCopiedKey(current => current === key ? "" : current);
      }, 1800);
    } catch {
      setCopiedKey("unavailable:" + key);
    }
  }

  function dismiss() {
    setDismissedKey(key);
    onDismiss?.();
  }

  return createPortal(
    <div
      className="fixed inset-0 z-[99999] grid place-items-center overflow-y-auto bg-slate-950/65 px-3 py-3 backdrop-blur-md sm:px-6 sm:py-6"
      style={{
        paddingTop: "max(12px, env(safe-area-inset-top))",
        paddingBottom: "max(12px, env(safe-area-inset-bottom))"
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="eve-operation-title"
        aria-describedby="eve-operation-message"
        className={"relative flex min-h-[94dvh] max-h-[96dvh] w-full max-w-[1600px] flex-col overflow-hidden rounded-[18px] border bg-white shadow-[0_30px_120px_-24px_rgba(0,0,0,.6)] dark:bg-slate-950 sm:rounded-[28px] " + tone.border}
      >
        <div className={"absolute inset-x-0 top-0 h-1.5 " + tone.accent}/>
        <header className="flex items-start justify-between gap-4 border-b border-slate-200 px-5 pb-5 pt-7 dark:border-slate-800 sm:px-9 sm:pb-7 sm:pt-9">
          <div className="flex min-w-0 items-start gap-4 sm:gap-5">
            <span className="grid size-14 shrink-0 place-items-center rounded-2xl bg-slate-950 text-white shadow-lg shadow-slate-950/10 ring-1 ring-slate-800 dark:bg-white dark:text-slate-950 dark:ring-slate-600 sm:size-[68px] sm:rounded-[22px]">
              <Bot size={31} strokeWidth={1.7} aria-hidden="true"/>
            </span>
            <div className="min-w-0 pt-0.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[10px] font-extrabold tracking-[.2em] text-slate-900 dark:text-white">EVE INTELLIGENCE</span>
                <span className={"rounded-full border px-2.5 py-1 text-[9px] font-extrabold tracking-[.12em] " + tone.eyebrow + " " + tone.surface}>{tone.status}</span>
              </div>
              <h2 id="eve-operation-title" className="mt-2 break-words text-xl font-semibold tracking-[-.035em] text-slate-950 dark:text-white sm:text-3xl">{title}</h2>
              <p className="mt-2 text-xs font-medium text-slate-500 dark:text-slate-400 sm:text-sm">
                {running ? "I'm working on this for you." : failed ? "I couldn't complete this operation. Here's what happened." : "I've completed this for you."}
              </p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {failed && message ? (
              <button
                type="button"
                onClick={() => void copyError()}
                aria-label="Copy complete error details"
                title={copiedKey === key ? "Copied" : copiedKey === "unavailable:" + key ? "Clipboard unavailable" : "Copy error details"}
                className="grid size-10 place-items-center rounded-xl border border-rose-200 bg-rose-50 text-rose-700 transition hover:bg-rose-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-300"
              >
                {copiedKey === key ? <Check size={17}/> : <Copy size={17}/>}
              </button>
            ) : null}
            <button
              type="button"
              onClick={dismiss}
              aria-label="Close operation overlay"
              title="Close"
              className="grid size-10 place-items-center rounded-xl text-slate-400 transition hover:bg-slate-100 hover:text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
            >
              <X size={19}/>
            </button>
          </div>
        </header>

        <div className="flex min-h-0 flex-1 flex-col justify-center gap-6 overflow-y-auto px-5 py-6 sm:gap-8 sm:px-9 sm:py-9">
          {running ? (
            <div className="mx-auto flex w-full max-w-[780px] flex-col items-center text-center">
              <div className={"grid size-28 place-items-center rounded-full ring-1 sm:size-36 " + tone.icon}>
                <Icon size={54} className="animate-spin" strokeWidth={1.5} aria-hidden="true"/>
              </div>
              <h3 className="mt-8 text-lg font-semibold tracking-tight text-slate-950 dark:text-white sm:text-2xl">I'm taking care of this for you</h3>
              <p id="eve-operation-message" className="mt-3 max-w-2xl whitespace-pre-wrap break-words text-sm leading-7 text-slate-600 dark:text-slate-300 sm:text-base">{message || "I'm processing your request and waiting for the service to respond."}</p>
              <div className="mt-9 w-full max-w-xl">
                <div className="mb-2 flex items-center justify-between text-[10px] font-bold uppercase tracking-[.13em] text-slate-400">
                  <span>Operation in progress</span>
                  <span className="inline-flex items-center gap-2 text-blue-700 dark:text-blue-300"><span className="size-1.5 animate-pulse rounded-full bg-blue-600"/> Live</span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                  <div className="h-full w-2/5 animate-pulse rounded-full bg-blue-600"/>
                </div>
              </div>
              <p className="mt-5 text-[10px] leading-5 text-slate-400">Keep this page open while the operation completes. You can close this view without changing the request.</p>
            </div>
          ) : failed ? (
            <div className="mx-auto flex w-full max-w-[900px] flex-col gap-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-[10px] font-extrabold uppercase tracking-[.18em] text-rose-700 dark:text-rose-300">What went wrong</p>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">I've included the full error response so you can copy it.</p>
                </div>
                <button
                  type="button"
                  onClick={() => void copyError()}
                  className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 text-xs font-semibold text-rose-800 transition hover:bg-rose-100 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-200"
                >
                  {copiedKey === key ? <Check size={15}/> : <Copy size={15}/>}
                  {copiedKey === key ? "Copied" : "Copy error"}
                </button>
              </div>
              <div className={"min-h-[34vh] max-h-[52vh] overflow-auto rounded-2xl border p-5 sm:p-7 " + tone.surface}>
                <pre id="eve-operation-message" className={"whitespace-pre-wrap break-words font-mono text-xs leading-7 sm:text-sm " + tone.body}>{message || "The operation failed, but the service did not return additional diagnostic details."}</pre>
              </div>
              <p className="text-xs leading-6 text-slate-500 dark:text-slate-400">Copy the full message, including the operation title, when you share this with support.</p>
            </div>
          ) : (
            <div className="mx-auto flex w-full max-w-[780px] flex-col items-center text-center">
              <div className={"grid size-24 place-items-center rounded-full ring-1 sm:size-32 " + tone.icon}>
                <CheckCircle2 size={52} strokeWidth={1.5}/>
              </div>
              <h3 className="mt-7 text-xl font-semibold tracking-tight text-slate-950 dark:text-white sm:text-2xl">I've finished this for you</h3>
              <p id="eve-operation-message" className="mt-3 max-w-2xl whitespace-pre-wrap break-words text-sm leading-7 text-slate-600 dark:text-slate-300 sm:text-base">{message}</p>
            </div>
          )}
        </div>

        {(actionLabel && onAction) || completed ? (
          <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50/80 px-5 py-4 dark:border-slate-800 dark:bg-slate-900/60 sm:px-9 sm:py-5">
            <span className="inline-flex items-center gap-2 text-[10px] font-extrabold tracking-[.15em] text-slate-500"><Bot size={15}/> EVE INTELLIGENCE</span>
            <div className="flex items-center gap-2">
              {actionLabel && onAction ? (
                <button
                  type="button"
                  onClick={() => {
                    setDismissedKey(key);
                    onAction();
                  }}
                  className="inline-flex min-h-11 items-center rounded-xl bg-slate-950 px-5 text-xs font-semibold text-white transition hover:bg-slate-800 dark:bg-white dark:text-slate-950 dark:hover:bg-slate-200"
                >
                  {actionLabel}
                </button>
              ) : null}
              {completed ? (
                <button type="button" onClick={dismiss} className="inline-flex min-h-11 items-center rounded-xl border border-slate-200 px-5 text-xs font-semibold text-slate-700 hover:bg-white dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800">Close</button>
              ) : null}
            </div>
          </footer>
        ) : null}
      </section>
    </div>,
    document.body
  );
}
