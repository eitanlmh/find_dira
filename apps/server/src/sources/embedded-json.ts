/**
 * Helpers for sites that server-render their state into the page (Next.js `__NEXT_DATA__`,
 * `window.__SSR_HYDRATED_CONTEXT__`, `application/json` script tags). Instead of hard-coding
 * the exact path to the listings (which changes with every redesign) we search the JSON tree
 * for objects that look like listings.
 */

export type Json = null | boolean | number | string | Json[] | { [k: string]: Json };
export type JsonObject = { [k: string]: Json };

export function extractEmbeddedJson(html: string): Json[] {
  const roots: Json[] = [];
  const tryParse = (s: string | undefined) => {
    if (!s) return;
    try {
      roots.push(JSON.parse(s) as Json);
    } catch {
      /* not strict JSON */
    }
  };
  for (const m of html.matchAll(/<script[^>]*type=["']application\/(?:ld\+)?json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    tryParse(m[1]?.trim());
  }
  for (const m of html.matchAll(/window\.(__[A-Z0-9_]+__)\s*=\s*(\{[\s\S]*?\})\s*;?\s*<\/script>/g)) {
    tryParse(m[2]);
  }
  return roots;
}

export function isObject(v: unknown): v is JsonObject {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** Depth-first search for objects matching `pred` (does not descend into matches). */
export function findObjects(root: Json, pred: (o: JsonObject) => boolean, limit = 2000): JsonObject[] {
  const out: JsonObject[] = [];
  const stack: Json[] = [root];
  let visited = 0;
  while (stack.length && out.length < limit && visited < 500_000) {
    const node = stack.pop();
    visited++;
    if (Array.isArray(node)) {
      for (let i = node.length - 1; i >= 0; i--) stack.push(node[i] as Json);
    } else if (isObject(node)) {
      if (pred(node)) {
        out.push(node);
        continue;
      }
      for (const v of Object.values(node)) if (typeof v === 'object' && v !== null) stack.push(v);
    }
  }
  return out;
}

/** Safe nested getter: get(o, 'address', 'city', 'text'). */
export function get(o: unknown, ...path: Array<string | number>): unknown {
  let cur: unknown = o;
  for (const key of path) {
    if (cur === null || cur === undefined) return undefined;
    cur = (cur as Record<string | number, unknown>)[key];
  }
  return cur;
}

export function str(v: unknown): string | undefined {
  if (typeof v === 'string') return v.trim() || undefined;
  if (typeof v === 'number') return String(v);
  if (isObject(v) && typeof v.text === 'string') return v.text.trim() || undefined;
  return undefined;
}

export function numOrUndef(v: unknown): number | undefined {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string') {
    const n = Number(v.replace(/[^\d.-]/g, ''));
    return v.trim() && Number.isFinite(n) ? n : undefined;
  }
  return undefined;
}
