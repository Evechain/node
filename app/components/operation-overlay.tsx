"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertTriangle,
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

  if (!portalReady || !status || dismissedKey === key) return null;

  const running = status === "running";
  const failed = status === "error";
  const Icon = running ? LoaderCircle : failed ? AlertTriangle : CheckCircle2;
  const tone = running
    ? {
        shell: "border-blue-200/90 dark:border-blue-900/80",
        icon: "bg-blue-50 text-blue-700 dark:bg-blue-950/70 dark:text-blue-300",
        eyebrow: "text-blue-700 dark:text-blue-300",
        title: "text-slate-950 dark:text-white",
        body: "text-slate-600 dark:text-slate-300",
        progress: "bg-blue-600"
      }
    : failed
      ? {
          shell: "border-rose-200/90 dark:border-rose-900/80",
          icon: "bg-rose-50 text-rose-700 dark:bg-rose-950/70 dark:text-rose-300",
          eyebrow: "text-rose-700 dark:text-rose-300",
          title: "text-slate-950 dark:text-white",
          body: "text-rose-900 dark:text-rose-200",
          progress: "bg-rose-600"
        }
      : {
          shell: "border-emerald-200/90 dark:border-emerald-900/80",
          icon: "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300",
          eyebrow: "text-emerald-700 dark:text-emerald-300",
          title: "text-slate-950 dark:text-white",
          body: "text-emerald-900 dark:text-emerald-200",
          progress: "bg-emerald-600"
        };

  async function copyError() {
    if (!message) return;
    try {
      await navigator.clipboard.writeText(message);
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
      className="pointer-events-none fixed inset-x-0 top-4 z-[9999] flex justify-center px-3 sm:right-6 sm:left-auto sm:w-[min(440px,calc(100vw-3rem))] sm:justify-end sm:px-0"
      style={{ top: "max(12px, env(safe-area-inset-top))" }}
    >
      <section
        role={failed ? "alert" : "status"}
        aria-live={failed ? "assertive" : "polite"}
        className={"pointer-events-auto w-full overflow-hidden rounded-2xl border bg-white/95 shadow-[0_18px_60px_-20px_rgba(15,23,42,.35)] backdrop-blur-xl dark:bg-slate-950/95 " + tone.shell}
      >
        <div className="flex items-start gap-3 p-4">
          <span className={"mt-0.5 grid size-9 shrink-0 place-items-center rounded-xl " + tone.icon}>
            <Icon size={17} className={running ? "animate-spin" : ""} aria-hidden="true"/>
          </span>
          <div className="min-w-0 flex-1">
            <div className={"text-[9px] font-bold uppercase tracking-[.16em] " + tone.eyebrow}>
              {running ? "Process running" : failed ? "Action required" : "Completed"}
            </div>
            <h2 className={"mt-1 text-sm font-semibold tracking-tight " + tone.title}>{title}</h2>
            {message ? (
              failed ? (
                <pre className={"mt-2 max-h-32 overflow-auto whitespace-pre-wrap break-words rounded-xl border border-rose-100 bg-rose-50/80 p-3 font-mono text-[10px] leading-5 " + tone.body + " dark:border-rose-900/70 dark:bg-rose-950/35"}>{message}</pre>
              ) : (
                <p className={"mt-1 break-words text-xs leading-5 " + tone.body}>{message}</p>
              )
            ) : null}
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {failed && message ? (
              <button
                type="button"
                onClick={() => void copyError()}
                aria-label="Copy error details"
                title={copiedKey === key ? "Copied" : copiedKey === "unavailable:" + key ? "Clipboard unavailable" : "Copy error details"}
                className="grid size-8 place-items-center rounded-lg text-rose-700 transition hover:bg-rose-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 dark:text-rose-300 dark:hover:bg-rose-950/60"
              >
                {copiedKey === key ? <Check size={15}/> : <Copy size={15}/>}
              </button>
            ) : null}
            <button
              type="button"
              onClick={dismiss}
              aria-label="Dismiss notification"
              title="Dismiss"
              className="grid size-8 place-items-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
            >
              <X size={15}/>
            </button>
          </div>
        </div>
        {running ? (
          <div className="h-1 overflow-hidden bg-blue-50 dark:bg-blue-950/60">
            <div className={"h-full w-2/5 animate-pulse rounded-full " + tone.progress}/>
          </div>
        ) : null}
        {actionLabel && onAction ? (
          <div className="flex justify-end border-t border-slate-100 px-4 py-2.5 dark:border-slate-800">
            <button
              type="button"
              onClick={() => {
                setDismissedKey(key);
                onAction();
              }}
              className="inline-flex min-h-8 items-center rounded-lg px-3 text-[11px] font-semibold text-slate-700 transition hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              {actionLabel}
            </button>
          </div>
        ) : null}
      </section>
    </div>,
    document.body
  );
}
