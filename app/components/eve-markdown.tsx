"use client";

import { Children, isValidElement, useEffect, useState } from "react";
import type { ReactElement, ReactNode } from "react";
import Link from "next/link";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { ArrowUpRight, Check, Copy, ExternalLink, ShieldCheck } from "lucide-react";

type CodeProps = { children?: ReactNode; className?: string };

const APP_ROUTES = new Set([
  "/dashboard", "/deploy", "/deployments", "/providers", "/status",
  "/console", "/guide", "/search", "/settings"
]);

function normalizeInternalHref(value: unknown): string | null {
  if (typeof value !== "string" || !value.startsWith("/") || value.startsWith("//")) return null;
  try {
    const parsed = new URL(value, "https://node.evechain.org");
    if (parsed.origin !== "https://node.evechain.org" || !APP_ROUTES.has(parsed.pathname)) return null;
    if (parsed.username || parsed.password) return null;

    const entries = [...parsed.searchParams.entries()];
    if (entries.length) {
      const isProviderSetup = parsed.pathname === "/deploy" &&
        entries.length === 1 &&
        entries[0][0] === "provider" &&
        /^[a-z0-9-]{1,64}$/i.test(entries[0][1]);
      if (!isProviderSetup) return null;
    }

    if (parsed.hash && !/^#[a-z0-9_-]{1,80}$/i.test(parsed.hash)) return null;
    return parsed.pathname + parsed.search + parsed.hash;
  } catch {
    return null;
  }
}

function safeExternalHref(value: unknown): string | null {
  if (typeof value !== "string") return null;
  try {
    const parsed = new URL(value);
    if (!["http:", "https:"].includes(parsed.protocol) || parsed.username || parsed.password) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

type EveAction = { title: string; description: string; href: string };

function parseEveAction(code: string): EveAction | null {
  try {
    const value = JSON.parse(code);
    if (!value || typeof value !== "object" || Array.isArray(value) || value.type !== "open_page") return null;
    const href = normalizeInternalHref(value.href);
    const title = typeof value.title === "string" ? value.title.trim().slice(0, 80) : "";
    const description = typeof value.description === "string" ? value.description.trim().slice(0, 220) : "";
    if (!href || !title) return null;
    return { title, description, href };
  } catch {
    return null;
  }
}

function EveActionCard({ action }: { action: EveAction }) {
  return (
    <Link href={action.href} className="eve-markdown-action">
      <span className="eve-markdown-action-icon" aria-hidden="true"><ShieldCheck size={17}/></span>
      <span className="eve-markdown-action-copy">
        <strong>{action.title}</strong>
        {action.description ? <span>{action.description}</span> : null}
      </span>
      <span className="eve-markdown-action-open">Open <ArrowUpRight size={14}/></span>
    </Link>
  );
}

function CodeBlock({ code, language }: { code: string; language: string }) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1800);
    return () => window.clearTimeout(timer);
  }, [copied]);

  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  return (
    <section className="eve-markdown-code" aria-label={language + " code block"}>
      <header className="eve-markdown-code-header">
        <span>{language}</span>
        <button type="button" className="eve-markdown-code-copy" onClick={() => void copyCode()} aria-label="Copy code">
          {copied ? <Check size={13}/> : <Copy size={13}/>}
          {copied ? "Copied" : "Copy"}
        </button>
      </header>
      <pre><code>{code}</code></pre>
    </section>
  );
}

function nodeChildren(node: ReactNode): ReactNode[] {
  if (!isValidElement(node)) return [];
  return Children.toArray((node as ReactElement<{ children?: ReactNode }>).props.children);
}

function nodeText(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(nodeText).join(" ");
  if (isValidElement(node)) {
    return nodeText((node as ReactElement<{ children?: ReactNode }>).props.children);
  }
  return "";
}

function ConnectionGuideTable({ children }: { children?: ReactNode }) {
  const sections = Children.toArray(children).filter(isValidElement);
  const body = sections.find(section => (section as ReactElement).type === "tbody");
  const rows = body ? nodeChildren(body).filter(isValidElement) : [];

  if (!rows.length) {
    return <div className="eve-markdown-guide-table-fallback">{children}</div>;
  }

  return (
    <ol className="eve-markdown-guide-steps">
      {rows.map((row, index) => {
        const cells = nodeChildren(row).filter(isValidElement);
        const firstCellText = cells[0] ? nodeText((cells[0] as ReactElement<{ children?: ReactNode }>).props.children).trim() : "";
        const hasOrdinalCell = /^(?:step\\s*)?\\d+[.):\\s–-]*$/i.test(firstCellText);
        const titleCell = hasOrdinalCell && cells.length > 1 ? cells[1] : cells[0];
        const detailCells = hasOrdinalCell ? cells.slice(2) : cells.slice(1);
        const title = titleCell
          ? (titleCell as ReactElement<{ children?: ReactNode }>).props.children
          : `Step ${index + 1}`;

        return (
          <li key={index}>
            <span className="eve-markdown-guide-step-number" aria-hidden="true">{String(index + 1).padStart(2, "0")}</span>
            <div className="eve-markdown-guide-step-copy">
              <h3>{title}</h3>
              {detailCells.map((cell, detailIndex) => (
                <div className="eve-markdown-guide-step-detail" key={detailIndex}>
                  {(cell as ReactElement<{ children?: ReactNode }>).props.children}
                </div>
              ))}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

const markdownComponents: Components = {
  h1: ({ children }) => <h1>{children}</h1>,
  h2: ({ children }) => <h2>{children}</h2>,
  h3: ({ children }) => <h3>{children}</h3>,
  h4: ({ children }) => <h4>{children}</h4>,
  p: ({ children }) => <p>{children}</p>,
  ul: ({ children, className }) => <ul className={className?.includes("contains-task-list") ? "eve-markdown-task-list" : undefined}>{children}</ul>,
  ol: ({ children }) => <ol>{children}</ol>,
  li: ({ children }) => <li>{children}</li>,
  blockquote: ({ children }) => <blockquote>{children}</blockquote>,
  hr: () => <hr/>,
  strong: ({ children }) => <strong>{children}</strong>,
  em: ({ children }) => <em>{children}</em>,
  del: ({ children }) => <del>{children}</del>,
  a: ({ href, children }) => {
    const internalHref = normalizeInternalHref(href);
    if (internalHref) {
      return (
        <Link href={internalHref} className="eve-markdown-app-link">
          <span>{children}</span><ArrowUpRight size={13} aria-hidden="true"/>
        </Link>
      );
    }

    const externalHref = safeExternalHref(href);
    if (externalHref) {
      return (
        <a href={externalHref} target="_blank" rel="noopener noreferrer" className="eve-markdown-external-link">
          <span>{children}</span><ExternalLink size={12} aria-hidden="true"/>
        </a>
      );
    }

    if (typeof href === "string" && /^#[a-z0-9_-]{1,80}$/i.test(href)) {
      return <a href={href} className="eve-markdown-anchor">{children}</a>;
    }
    return <span>{children}</span>;
  },
  code: ({ children, className }) => <code className={className || "eve-markdown-inline-code"}>{children}</code>,
  pre: ({ children }) => {
    const codeElement = Children.toArray(children).find(
      (child): child is ReactElement<CodeProps> => isValidElement(child)
    );
    const codeClass = codeElement?.props.className || "";
    const language = codeClass.match(/language-([a-z0-9_+-]+)/i)?.[1] || "Code";
    const rawCode = codeElement?.props.children;
    const code = typeof rawCode === "string"
      ? rawCode.replace(/\n$/, "")
      : Children.toArray(rawCode)
        .map(part => typeof part === "string" || typeof part === "number" ? String(part) : "")
        .join("")
        .replace(/\n$/, "");
    if (language.toLowerCase() === "eve-action") {
      const action = parseEveAction(code);
      if (action) return <EveActionCard action={action}/>;
    }
    return <CodeBlock code={code} language={language}/>;
  },
  table: ({ children }) => <div className="eve-markdown-table-wrap"><table>{children}</table></div>,
  thead: ({ children }) => <thead>{children}</thead>,
  tbody: ({ children }) => <tbody>{children}</tbody>,
  tr: ({ children }) => <tr>{children}</tr>,
  th: ({ children }) => <th>{children}</th>,
  td: ({ children }) => <td>{children}</td>,
  input: ({ checked }) => <input type="checkbox" checked={Boolean(checked)} readOnly aria-label="Task status"/>,
};

export default function EveMarkdown({
  content,
  variant = "default"
}: {
  content: string;
  variant?: "default" | "connection-guide";
}) {
  const source = String(content || "").trim();
  const [completedSteps, setCompletedSteps] = useState<number[]>([]);
  const [guideFontSize, setGuideFontSize] = useState(1);
  const stepHeadings = variant === "connection-guide"
    ? Array.from(source.matchAll(/^###\s+Step\s+\d+\b[^\n]*/gim))
    : [];
  const stepCount = stepHeadings.length;

  useEffect(() => {
    setCompletedSteps([]);
    setGuideFontSize(1);
  }, [source, variant]);

  if (!source) return null;
  let renderedStepIndex = 0;
  const components: Components = variant === "connection-guide"
    ? {
        ...markdownComponents,
        h3: ({ children }) => {
          const headingText = nodeText(children).trim();
          if (!/^Step\s+\d+\b/i.test(headingText)) return <h3>{children}</h3>;
          const stepIndex = renderedStepIndex++;
          const done = completedSteps.includes(stepIndex);
          return (
            <h3 className={"eve-markdown-guide-step-heading" + (done ? " is-complete" : "")}>
              <button
                type="button"
                className="eve-markdown-guide-step-toggle"
                aria-pressed={done}
                aria-label={(done ? "Mark" : "Complete") + " step " + (stepIndex + 1)}
                title={done ? "Mark as not complete" : "Mark as complete"}
                onClick={() => setCompletedSteps(current =>
                  done ? current.filter(item => item !== stepIndex) : [...current, stepIndex]
                )}
              >
                {done ? <Check size={12} strokeWidth={2.5}/> : <span/>}
              </button>
              <span>{children}</span>
            </h3>
          );
        },
        table: ({ children }) => <ConnectionGuideTable>{children}</ConnectionGuideTable>
      }
    : markdownComponents;

  const completedCount = completedSteps.length;
  const progress = stepCount ? Math.round((completedCount / stepCount) * 100) : 0;

  return (
    <div className={"eve-markdown" + (variant === "connection-guide" ? " eve-markdown-connection-guide" : "")}>
      {variant === "connection-guide" ? (
        <div className="eve-markdown-guide-toolbar">
          {stepCount > 0 ? (
            <div className="eve-markdown-guide-progress" aria-label="Connection checklist progress">
              <div className="eve-markdown-guide-progress-copy">
                <span>Connection checklist</span>
                <strong>{completedCount} of {stepCount} complete</strong>
              </div>
              <div className="eve-markdown-guide-progress-track" role="progressbar" aria-valuemin={0} aria-valuemax={stepCount} aria-valuenow={completedCount} aria-label="Steps completed">
                <span style={{ width: progress + "%" }}/>
              </div>
            </div>
          ) : <span className="eve-markdown-guide-toolbar-label">Reading preferences</span>}
          <div className="eve-markdown-guide-font-controls" aria-label="Guidance text size">
            <span>Text size</span>
            <button type="button" aria-label="Decrease text size" title="Decrease text size" disabled={guideFontSize <= 0.9} onClick={() => setGuideFontSize(size => Math.max(0.9, Number((size - 0.05).toFixed(2))))}>A−</button>
            <button type="button" aria-label="Increase text size" title="Increase text size" disabled={guideFontSize >= 1.15} onClick={() => setGuideFontSize(size => Math.min(1.15, Number((size + 0.05).toFixed(2))))}>A+</button>
          </div>
        </div>
      ) : null}
      <div className={variant === "connection-guide" ? "eve-markdown-guide-content" : undefined} style={variant === "connection-guide" ? { fontSize: guideFontSize + "rem" } : undefined}>
        <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
          {source}
        </ReactMarkdown>
      </div>
    </div>
  );
}
