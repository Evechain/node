import test from "node:test";
import assert from "node:assert/strict";
import { cleanWorkspaceContext, formatWorkspaceContext } from "../lib/eve-research-context.mjs";

test("maps each research note to its actual source number and avoids forwarding the stitched draft", () => {
  const context = cleanWorkspaceContext({
    localMatches: [],
    publicResearch: {
      answer: "This concatenated draft must never reach the model.",
      keyPoints: [
        { text: "Evidence from the second source.", sourceIds: ["source-b"] },
        { text: "Evidence from the first source.", sourceIds: ["source-a"] },
        { text: "An unsupported fragment.", sourceIds: ["missing-source"] }
      ],
      sources: [
        { id: "source-a", title: "First source", publisher: "Publisher A", url: "https://example.com/a" },
        { id: "source-b", title: "Second source", publisher: "Publisher B", url: "https://example.com/b" }
      ]
    }
  });
  const formatted = formatWorkspaceContext(context);
  assert.match(formatted, /\[2\] Evidence from the second source/);
  assert.match(formatted, /\[1\] Evidence from the first source/);
  assert.doesNotMatch(formatted, /An unsupported fragment/);
  assert.doesNotMatch(formatted, /concatenated draft must never reach the model/);
  assert.match(formatted, /Do not quote or dump these excerpts/);
});

test("keeps only safe local workspace routes and valid HTTPS research sources", () => {
  const context = cleanWorkspaceContext({
    localMatches: [
      { title: "Deploy", category: "Operations", href: "/deploy", description: "Open deployment." },
      { title: "External", category: "Operations", href: "//outside.invalid", description: "Bad link." }
    ],
    publicResearch: {
      keyPoints: [{ text: "Unsafe note.", sourceIds: ["unsafe"] }],
      sources: [
        { id: "unsafe", title: "Unsafe source", publisher: "Bad", url: "javascript:alert(1)" }
      ]
    }
  });
  const formatted = formatWorkspaceContext(context);
  assert.match(formatted, /\/deploy/);
  assert.doesNotMatch(formatted, /outside.invalid|javascript:/);
  assert.doesNotMatch(formatted, /Unsafe note/);
});
