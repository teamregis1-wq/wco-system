"use client";

/**
 * Wraps the parts of `text` that match `query` in <mark> (mint, emerald, 650).
 * Matching is case- and accent-insensitive; every whitespace-separated word
 * of the query is highlighted.
 */
import type { ReactNode } from "react";

const fold = (s: string) => s.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase();

export function Highlight({ text, query }: { text: string; query: string }) {
  const words = fold(query).split(/\s+/).filter(w => w.length > 0);
  if (!words.length || !text) return <>{text}</>;
  const folded = fold(text);
  // Mark every character covered by any word match.
  const on = new Array(text.length).fill(false);
  for (const w of words) {
    let i = folded.indexOf(w);
    while (i >= 0) { for (let k = i; k < i + w.length && k < on.length; k++) on[k] = true; i = folded.indexOf(w, i + w.length); }
  }
  const out: ReactNode[] = [];
  let start = 0;
  for (let i = 1; i <= text.length; i++) {
    if (i === text.length || on[i] !== on[start]) {
      const part = text.slice(start, i);
      out.push(on[start] ? <mark key={start}>{part}</mark> : part);
      start = i;
    }
  }
  return <>{out}</>;
}
