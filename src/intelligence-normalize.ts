import { clusters, scopes, type IntelligenceState } from "../packages/contracts/intelligence";

const host = "marioserafim.com.br";
const tracking = /^(utm_[a-z0-9_]+|gclid|fbclid|msclkid)$/i;
const privatePath = /^\/(?:api|admin|login|studio|crm|lastro)(?:\/|$)/i;
export type CanonicalPage = { state: "included" | "excluded" | "unresolved"; pageKey: string | null; path: string | null; scope: typeof scopes[number] | null; reason: string };

export function canonicalPage(input: string, base = `https://${host}/`): CanonicalPage {
  try {
    if (typeof input !== "string" || input.length > 2048 || /[\\\u0000-\u001f]/.test(input)) throw new Error("invalid_path");
    const url = new URL(input, base);
    if (url.protocol !== "https:" || url.username || url.password || url.port || url.hostname.toLowerCase() !== host) return { state: "excluded", pageKey: null, path: null, scope: null, reason: "host_or_protocol_excluded" };
    if (/%(?:2f|5c)/i.test(url.pathname) || /%25(?:2f|5c)/i.test(url.pathname) || /(?:^|\/)\.{1,2}(?:\/|$)/.test(decodeURIComponent(url.pathname))) throw new Error("invalid_path");
    const path = url.pathname;
    if (privatePath.test(path)) return { state: "excluded", pageKey: null, path: null, scope: null, reason: "private_path" };
    const scope = resolveScope(path);
    if (!scope) return { state: "unresolved", pageKey: null, path, scope: null, reason: "catalogue_required" };
    return { state: "included", pageKey: `https://${host}${path}`, path, scope, reason: "exact_host" };
  } catch {
    return { state: "unresolved", pageKey: null, path: null, scope: null, reason: "invalid_url" };
  }
}

export function resolveScope(path: string): typeof scopes[number] | null {
  if (!path.startsWith("/") || /[\\\u0000-\u001f]/.test(path)) return null;
  if (/^\/(?:en\/)?blog(?:\/|$)/i.test(path)) return "blog";
  if (["/servicos/identidade-visual", "/servicos/design-editorial"].includes(path)) return "services";
  if (/^\/(?:projetos|en\/projects)(?:\/|$)/i.test(path)) return "projects";
  if (path === "/" || /^\/(?:en\/)?(?:sobre|about|contato|contact|servicos|services)(?:\/|$)/i.test(path)) return "portfolio";
  return null;
}

export function classifyExplicitCategory(category: string | null | undefined): { cluster: typeof clusters[number] | null; method: "explicit_category_map" | "unclassified" } {
  const key = (category ?? "").normalize("NFKC").trim().toLocaleLowerCase("pt-BR");
  const map: Record<string, typeof clusters[number]> = { "identidade-visual": "C1", branding: "C1", "direcao-de-arte": "C3", tecnologia: "C4", referencias: "C4" };
  return map[key] ? { cluster: map[key], method: "explicit_category_map" } : { cluster: null, method: "unclassified" };
}

const stop = new Set(["a", "o", "as", "os", "de", "da", "do", "das", "dos", "e", "em", "para", "com", "um", "uma"]);
export function normalizeTerms(value: string) {
  return value.normalize("NFKC").toLocaleLowerCase("pt-BR").replace(/\s+/g, " ").trim();
}
export function matchKeyword(query: string, keyword: string, approvedAliases: readonly string[] = []) {
  const q = normalizeTerms(query), k = normalizeTerms(keyword);
  if (!q || !k) return "unmatched" as const;
  if (q === k) return "exact" as const;
  if (approvedAliases.some((alias) => normalizeTerms(alias) === q)) return "curated_alias" as const;
  const significant = (s: string) => s.split(/[^\p{L}\p{N}]+/u).filter((t) => t && !stop.has(t));
  const qt = new Set(significant(q)), kt = significant(k);
  const shared = kt.filter((t) => qt.has(t)).length;
  if (kt.length >= 2 && shared >= 2 && shared / kt.length >= 0.8) return "lexical_candidate" as const;
  return "unmatched" as const;
}

export const sourceState = (available: boolean, stale: boolean, error?: string | null): IntelligenceState => error ? "error" : !available ? "pending" : stale ? "delayed" : "available";
