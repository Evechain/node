"use client";

import { Children, isValidElement, useEffect, useState } from "react";
import type { ReactElement, ReactNode } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { Check, Copy, ExternalLink } from "lucide-react";

type CodeProps = { children?: ReactNode; className?: string };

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
    const external = typeof href === "string" && /^https?:\/\//i.test(href);
    return (
      <a href={href} target={external ? "_blank" : undefined}
        rel={external ? "noopener noreferrer" : undefined}>
        {children}{external && <ExternalLink size={11} className="ml-1 inline-block align-baseline opacity-60"/>}
      </a>
    );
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

export default function EveMarkdown({ content }: { content: string }) {
  const source = String(content || "").trim();
  if (!source) return null;
  return (
    <div className="eve-markdown">
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={markdownComponents}>
        {source}
      </ReactMarkdown>
    </div>
  );
}
