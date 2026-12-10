"use client";

import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { createPortal } from "react-dom";
import EveIntelligenceInsight from "./eve-intelligence-insight";
import {
  Bot,
  Check,
  CheckCircle2,
  Copy,
  X
} from "lucide-react";

type OperationStatus = "running" | "error" | "success" | "preflight" | "insight" | null;

type OperationOverlayProps = {
  status: OperationStatus;
  title: string;
  message?: string;
  actionLabel?: string;
  onAction?: () => void;
  onDismiss?: () => void;
  variant?: "standard" | "intelligence";
  insightContext?: Record<string, unknown>;
  insightKind?: "error" | "success" | "provider_setup" | "provider_check";
  content?: ReactNode;
};

export default function OperationOverlay({
  status,
  title,
  message = "",
  actionLabel,
  onAction,
  onDismiss,
  variant = "standard",
  insightContext,
  insightKind,
  content
}: OperationOverlayProps) {
  const pathname = usePathname();
  const [dismissedKey, setDismissedKey] = useState("");
  const [copiedKey, setCopiedKey] = useState("");
  const [portalReady, setPortalReady] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [dragOffset, setDragOffset] = useState(0);
  const [dragging, setDragging] = useState(false);
  const dragStartY = useRef<number | null>(null);
  const dragPointerId = useRef<number | null>(null);
  const didDrag = useRef(false);
  const key = [status, title, message].join("|");

  useEffect(() => {
    setPortalReady(true);
  }, []);

  useEffect(() => {
    setDismissedKey("");
    setCopiedKey("");
    setExpanded(false);
    setDragOffset(0);
  }, [key]);

  useEffect(() => {
    if (!status || dismissedKey === key) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [status, dismissedKey, key]);

  const dismiss = () => {
    setDismissedKey(key);
    setExpanded(false);
    setDragOffset(0);
    onDismiss?.();
  };

  useEffect(() => {
    if (!status || dismissedKey === key) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") dismiss();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [status, dismissedKey, key, onDismiss]);

  if (!portalReady || !status || dismissedKey === key) return null;

  const running = status === "running";
  const failed = status === "error";
  const completed = status === "success";
  const preflight = status === "preflight";
  const insight = status === "insight";
  const intelligenceMode = variant === "intelligence";
  const identityLabel = intelligenceMode ? "EVE INTELLIGENCE" : "EVE OPERATIONS";
  const tone = {
    border: "border-slate-200 dark:border-slate-800",
    eyebrow: "text-slate-600 dark:text-slate-300",
    status: insight ? "LIVE TELEMETRY" : running ? "WORKING" : failed ? "NEEDS ATTENTION" : preflight ? "PREFLIGHT" : "DONE",
    field: "border-slate-200 bg-slate-50/90 dark:border-slate-700 dark:bg-slate-900",
    body: "text-slate-700 dark:text-slate-200"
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

  function beginDrag(event: PointerEvent<HTMLButtonElement>) {
    if (event.button !== 0 && event.pointerType === "mouse") return;
    dragStartY.current = event.clientY;
    dragPointerId.current = event.pointerId;
    didDrag.current = false;
    setDragging(true);
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function moveDrag(event: PointerEvent<HTMLButtonElement>) {
    if (dragPointerId.current !== event.pointerId || dragStartY.current === null) return;
    const delta = event.clientY - dragStartY.current;
    if (Math.abs(delta) > 8) didDrag.current = true;
    setDragOffset(Math.max(0, delta));
  }

  function endDrag(event: PointerEvent<HTMLButtonElement>) {
    if (dragPointerId.current !== event.pointerId || dragStartY.current === null) return;
    const delta = event.clientY - dragStartY.current;
    dragStartY.current = null;
    dragPointerId.current = null;
    setDragging(false);
    setDragOffset(0);

    if (delta < -48) setExpanded(true);
    else if (delta > (expanded ? 105 : 84)) dismiss();
    else if (delta > 38 && expanded) setExpanded(false);
  }

  function cancelDrag() {
    dragStartY.current = null;
    dragPointerId.current = null;
    setDragging(false);
    setDragOffset(0);
  }

  return createPortal(
    <div
      className="eve-operation-backdrop fixed inset-0 z-[99999] flex items-end justify-center bg-slate-950/55 px-0 pt-3 backdrop-blur-md sm:px-4"
      style={{
        paddingTop: "max(12px, env(safe-area-inset-top))",
        paddingLeft: "max(0px, env(safe-area-inset-left))",
        paddingRight: "max(0px, env(safe-area-inset-right))"
      }}
      onMouseDown={event => {
        if (event.target === event.currentTarget) dismiss();
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="eve-operation-title"
        aria-describedby="eve-operation-message"
        className={[
          "eve-operation-sheet relative flex w-full max-w-[980px] flex-col overflow-hidden rounded-t-[28px] border border-b-0 bg-white shadow-[0_-24px_90px_-20px_rgba(0,0,0,.42)] dark:bg-slate-950 sm:rounded-t-[30px] sm:border-b",
          expanded ? "eve-operation-sheet-expanded" : "eve-operation-sheet-collapsed",
          dragging ? "eve-operation-sheet-dragging" : "",
          tone.border
        ].join(" ")}
        style={{ transform: dragging ? `translateY(${dragOffset}px)` : undefined }}
      >
<div className="flex shrink-0 flex-col items-center px-4 pb-1 pt-3">
          <button
            type="button"
            className="eve-operation-grabber-hit flex min-h-8 w-20 touch-none flex-col items-center justify-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-slate-400"
            aria-label={expanded ? "Drag down to close or tap to collapse" : "Drag up to expand or tap to expand"}
            aria-expanded={expanded}
            onPointerDown={beginDrag}
            onPointerMove={moveDrag}
            onPointerUp={endDrag}
            onPointerCancel={cancelDrag}
            onClick={() => {
              if (didDrag.current) {
                didDrag.current = false;
                return;
              }
              setExpanded(value => !value);
            }}
          >
            <span className="eve-operation-grabber block h-1.5 w-12 rounded-full bg-slate-300 transition-colors dark:bg-slate-600"/>
            <span className="mt-1 text-[9px] font-semibold tracking-[.1em] text-slate-400">{expanded ? "DRAG DOWN TO CLOSE" : "DRAG UP TO EXPAND"}</span>
          </button>
        </div>

        <header className="flex shrink-0 items-start justify-between gap-3 border-b border-slate-200 px-4 pb-4 pt-2 dark:border-slate-800 sm:gap-4 sm:px-7 sm:pb-5">
          <div className="flex min-w-0 items-start gap-3 sm:gap-4">
            <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-slate-950 text-white shadow-lg shadow-slate-950/10 ring-1 ring-slate-800 dark:bg-white dark:text-slate-950 dark:ring-slate-600 sm:size-14 sm:rounded-[19px]">
              <Bot size={25} strokeWidth={1.7} aria-hidden="true"/>
            </span>
            <div className="min-w-0 pt-0.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[9px] font-extrabold tracking-[.2em] text-slate-900 dark:text-white sm:text-[10px]">{identityLabel}</span>
                <span className={"rounded-full border px-2 py-1 text-[8px] font-extrabold tracking-[.12em] " + tone.eyebrow + " " + tone.field}>{tone.status}</span>
              </div>
              <h2 id="eve-operation-title" className="mt-1.5 break-words text-lg font-semibold tracking-[-.035em] text-slate-950 dark:text-white sm:mt-2 sm:text-2xl">{title}</h2>
              <p className="mt-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400 sm:text-sm">
                {insight ? "I'm showing the latest report received from the deployment provider or agent." : running ? "I'm working on this for you." : failed ? "I couldn't complete this operation. Here's what happened." : preflight ? "I've checked the provider. Review the details before starting your node." : "I've completed this for you."}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={dismiss}
            aria-label="Close operation sheet"
            title="Close"
            className="grid size-9 shrink-0 place-items-center rounded-xl text-slate-400 transition hover:bg-slate-100 hover:text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
          >
            <X size={18}/>
          </button>
        </header>

        <div className="eve-operation-content flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain px-4 py-5 sm:px-7 sm:py-6">
          {insight ? (
            <div id="eve-operation-message" className="mx-auto grid w-full max-w-[820px] gap-4" aria-live="polite">
              {content || <p className="text-xs leading-6 text-slate-600 dark:text-slate-300">{message || "No deployment telemetry is available yet."}</p>}
            </div>
          ) : preflight ? (
            <div id="eve-operation-message" className="mx-auto grid w-full max-w-[820px] gap-4" aria-live="polite">
              {message ? (
                <p className="rounded-xl bg-amber-50 px-4 py-3 text-xs leading-6 text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
                  {message}
                </p>
              ) : null}
              {content}
            </div>
          ) : running ? (
            intelligenceMode ? (
              <div className="mx-auto flex w-full max-w-[700px] flex-col items-center py-2 text-center sm:py-4">
                <div className="eve-generation-preview" role="img" aria-label="EVE Intelligence is preparing an answer">
                  <span className="eve-generation-light eve-generation-light-one"/>
                  <span className="eve-generation-light eve-generation-light-two"/>
                  <span className="eve-generation-light eve-generation-light-three"/>
                  <span className="eve-generation-grid"/>
                  <span className="eve-generation-shimmer"/>
                  <span className="eve-generation-brand"><Bot size={13}/><span>EVE INTELLIGENCE</span></span>
                  <span className="eve-generation-live"><span/> GENERATING</span>
                  <span className="eve-generation-caption">I'm putting this together for you</span>
                </div>
                <h3 className="mt-5 text-lg font-semibold tracking-tight text-slate-950 dark:text-white sm:text-2xl">I'm thinking through this</h3>
                <p id="eve-operation-message" aria-live="polite" className="mt-2 max-w-2xl whitespace-pre-wrap break-words text-xs leading-6 text-slate-600 dark:text-slate-300 sm:mt-3 sm:text-sm sm:leading-7">{message || "I'm processing your request and preparing an answer."}</p>
              </div>
            ) : (
              <div className="mx-auto flex w-full max-w-[700px] flex-col items-center py-3 text-center sm:py-5">
                <div className="eve-operation-spinner" role="img" aria-label="EVE is working">
                  <span className="eve-spinner-orbit eve-spinner-orbit-outer"/>
                  <span className="eve-spinner-orbit eve-spinner-orbit-inner"/>
                  <span className="eve-spinner-glint"/>
                  <span className="eve-operation-spinner-core"><Bot size={25} strokeWidth={1.7} aria-hidden="true"/></span>
                </div>
                <p className="eve-operation-spinner-label" aria-hidden="true">EVE · ACTIVE</p>
                <h3 className="mt-4 text-base font-semibold tracking-tight text-slate-950 dark:text-white sm:text-lg">I'm working on this for you</h3>
                <p id="eve-operation-message" aria-live="polite" className="mt-2 max-w-2xl whitespace-pre-wrap break-words text-xs leading-6 text-slate-600 dark:text-slate-300 sm:text-sm sm:leading-7">{message || "I'm processing your request and waiting for the service to respond."}</p>
              </div>
            )
          ) : failed ? (
            <div className="mx-auto flex w-full max-w-[820px] flex-col gap-3 sm:gap-4">
              <div>
                <p className="text-[9px] font-extrabold uppercase tracking-[.18em] text-slate-600 dark:text-slate-300">What went wrong</p>
                <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 sm:text-xs">I've placed the complete diagnostic in this field. Nothing has been shortened.</p>
              </div>
              <div className={"eve-error-field overflow-hidden rounded-2xl border " + tone.field}>
                <div className="flex items-center justify-between gap-3 border-b border-slate-200/80 px-3 py-2.5 dark:border-slate-700 sm:px-4">
                  <span className="text-[9px] font-bold tracking-[.16em] text-slate-400">ERROR DETAILS</span>
                  <button
                    type="button"
                    onClick={() => void copyError()}
                    aria-label="Copy complete error details"
                    title={copiedKey === key ? "Copied" : copiedKey === "unavailable:" + key ? "Clipboard unavailable" : "Copy error details"}
                    className="inline-flex min-h-8 items-center gap-2 rounded-lg border border-slate-200 bg-white px-2.5 text-[10px] font-semibold text-slate-600 shadow-sm transition hover:border-slate-300 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                  >
                    {copiedKey === key ? <Check size={14}/> : <Copy size={14}/>}
                    {copiedKey === key ? "Copied" : "Copy"}
                  </button>
                </div>
                <pre id="eve-operation-message" className={"eve-error-text max-h-[42dvh] overflow-auto whitespace-pre-wrap break-words px-3 py-3 font-mono text-[11px] leading-6 sm:px-4 sm:py-4 sm:text-xs sm:leading-7 " + tone.body}>{message || "The operation failed, but the service did not return additional diagnostic details."}</pre>
              </div>
              <p className="text-[10px] leading-5 text-slate-500 dark:text-slate-400">Copy includes the operation title and the full response so I can help you trace the cause.</p>
              {!intelligenceMode ? (
                <EveIntelligenceInsight
                  kind={insightKind || "error"}
                  title={title}
                  message={message}
                  context={insightContext}
                  page={pathname || ""}
                  compact
                />
              ) : null}
            </div>
          ) : (
            <div className="mx-auto flex w-full max-w-[700px] flex-col items-center py-3 text-center sm:py-5">
              <div className="grid size-20 place-items-center rounded-full border border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 sm:size-24">
                <CheckCircle2 size={43} strokeWidth={1.5}/>
              </div>
              <h3 className="mt-5 text-lg font-semibold tracking-tight text-slate-950 dark:text-white sm:text-2xl">I've finished this for you</h3>
              <p id="eve-operation-message" className="mt-2 max-w-2xl whitespace-pre-wrap break-words text-xs leading-6 text-slate-600 dark:text-slate-300 sm:text-sm sm:leading-7">{message}</p>
              {!intelligenceMode ? (
                <div className="mt-6 w-full max-w-[820px] text-left">
                  <EveIntelligenceInsight
                    kind={insightKind || "success"}
                    title={title}
                    message={message}
                    context={insightContext}
                    page={pathname || ""}
                    compact
                  />
                </div>
              ) : null}
            </div>
          )}
        </div>

        {(actionLabel && onAction) || completed ? (
          <footer className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50/90 px-4 py-3 dark:border-slate-800 dark:bg-slate-900/70 sm:px-7 sm:py-4">
            <span className="inline-flex items-center gap-2 text-[9px] font-extrabold tracking-[.15em] text-slate-500">
              <Bot size={14}/> {identityLabel}
            </span>
            <div className="flex items-center gap-2">
              {actionLabel && onAction ? (
                <button
                  type="button"
                  onClick={() => {
                    setDismissedKey(key);
                    onAction();
                  }}
                  className="inline-flex min-h-10 items-center rounded-xl bg-slate-950 px-4 text-xs font-semibold text-white transition hover:bg-slate-800 dark:bg-white dark:text-slate-950 dark:hover:bg-slate-200"
                >
                  {actionLabel}
                </button>
              ) : null}
              {completed ? (
                <button type="button" onClick={dismiss} className="inline-flex min-h-10 items-center rounded-xl border border-slate-200 px-4 text-xs font-semibold text-slate-700 hover:bg-white dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800">Close</button>
              ) : null}
            </div>
          </footer>
        ) : null}
        <div className="shrink-0 bg-white dark:bg-slate-950" style={{ height: "env(safe-area-inset-bottom)" }} aria-hidden="true"/>
      </section>
    </div>,
    document.body
  );
}
