import { XMLParser, XMLValidator } from "fast-xml-parser";
import {
  candidateSchema,
  type Candidate,
  type Source,
} from "../packages/contracts/index";
import type { Env } from "./env";
import { inferTitleLanguage, plainText } from "./normalize";
import { generateFeedSummary } from "./feed-summary";
import { sha256 } from "./hash";
import {
  captureEvidence,
  processingAllowed,
  itemRightsAllowed,
  sufficientEvidence,
  type EvidenceCapture,
} from "./synopsis-evidence";
export type Fetcher = (
  input: string | URL | Request,
  init?: RequestInit,
) => Promise<Response>;
export class UpstreamError extends Error {
  constructor(
    status: number,
    public retryAt = 0,
  ) {
    super(`upstream_${status}`);
  }
}
const list = (v: any): any[] => (v == null ? [] : Array.isArray(v) ? v : [v]);
const feedValue = (value: unknown) =>
  typeof value === "string"
    ? value.replace(/^<!\[CDATA\[([\s\S]*?)\]\]>$/, "$1")
    : value;
const feedText = (value: unknown, limit = 1200) =>
  plainText(
    feedValue(
      value && typeof value === "object"
        ? (value as Record<string, unknown>)["#text"]
        : value,
    ),
    limit,
  );
const val = (v: any, n = 1200) => plainText(feedValue(v), n);
const boundedBodyExcerpt = (body: string | null) => {
  if (!body) return null;
  // Always leave part of the body behind, including for short RSS/Atom posts.
  return (
    body
      .slice(0, Math.min(1200, body.length - 1))
      .match(/^[\s\S]*[.!?](?=\s|$)/u)?.[0] ?? null
  );
};
const imageFromFeed = (entry: any): string | null => {
  const media = [
    ...list(entry["media:content"]),
    ...list(entry["media:thumbnail"]),
    ...list(entry.enclosure),
  ].find(
    (item: any) =>
      item &&
      typeof item === "object" &&
      (!item["@type"] || String(item["@type"]).startsWith("image/")),
  );
  const raw = val(media?.["@url"], 2000);
  if (!raw) return null;
  try {
    const url = new URL(raw);
    return url.protocol === "https:" && !url.username && !url.password
      ? url.href
      : null;
  } catch {
    return null;
  }
};
export function parseRss(
  xml: string,
  s: Source,
  forSynopsis = false,
  onCapture?: (capture: EvidenceCapture) => void,
): Candidate[] {
  // BaixaCultura sometimes emits a PHP warning ahead of its XML declaration.
  // Discard only that known prefix and still validate the complete XML.
  if (s.url === "https://baixacultura.org/feed/") {
    xml = xml.replace(
      /^<br \/>\s*<b>Warning<\/b>:\s+preg_match\(\): Allocation of JIT memory failed,[^<>]{1,512}<b>[^<>]{1,512}<\/b> on line <b>\d+<\/b><br \/>\s*(?=<\?xml\b)/,
      "",
    );
  }
  if (/<!DOCTYPE|<!ENTITY/i.test(xml) || XMLValidator.validate(xml) !== true)
    throw new Error("invalid_feed_xml");
  const doc = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: "@",
    parseTagValue: false,
    processEntities: false,
    stopNodes: ["*.content:encoded", "*.description", "*.summary", "*.content"],
  }).parse(xml);
  const feed = doc.rss?.channel ?? doc.feed ?? doc["rdf:RDF"];
  if (!feed) throw new Error("unsupported_feed");
  const publication = val(feed.title, 300) ?? s.name;
  const feedLanguage = val(
    feed.language ?? feed["dc:language"] ?? feed["@xml:lang"],
    20,
  );
  const feedRightsNotice = val(
    feed.rights ?? feed["dc:rights"] ?? feed.copyright,
    1000,
  );
  // This publisher's feed points to its attribution policy in plain text.
  const globalVoicesLicense = "https://creativecommons.org/licenses/by/3.0/";
  const globalVoices =
    s.url === "https://globalvoices.org/-/topics/digital-activism/feed/" &&
    s.synopsisLicenseUrl === globalVoicesLicense;
  const feedRights =
    globalVoices &&
    feedRightsNotice === "Creative Commons Attribution, see our Attribution Policy for details."
      ? globalVoicesLicense
      : feedRightsNotice;
  // Ignore only this publisher's credit to itself.
  const withoutPublisherCredit = (value: unknown) => {
    if (!globalVoices) return value;
    const raw = feedValue(value);
    return typeof raw === "string"
      ? raw.replace(
          /<p class=['"]originally-published['"]><small>Originally published on <a href=['"]https:\/\/globalvoices\.org\/[^'"<>]+['"]>Global Voices<\/a>[^<>]*<\/small><\/p>/gi,
          "",
        )
      : value;
  };
  const mayProcess = processingAllowed(s);
  const licensedEvidence =
    (forSynopsis || !!onCapture) && mayProcess && !!s.synopsisLicenseUrl;
  return list(feed.item ?? feed.entry ?? doc["rdf:RDF"]?.item)
    .filter((e: any) => {
      const language = (
        val(e["dc:language"] ?? e["@xml:lang"], 20) ?? feedLanguage
      )
        ?.toLowerCase()
        .split(/[-_]/)[0];
      return !language || language === "pt" || language === "en";
    })
    .slice(0, 25)
    .map((e: any) => {
      const links = list(e.link);
      const alternate = links.find(
        (l: any) =>
          typeof l === "object" && (!l["@rel"] || l["@rel"] === "alternate"),
      );
      const url =
        val(
          alternate?.["@href"] ??
            links.find((l: any) => typeof l === "string") ??
            "",
          2000,
        ) ?? "";
      const names = list(e.author ?? e["dc:creator"])
        .map((a: any) => val(a?.name ?? a?.a?.["#text"] ?? a?.a ?? a, 100))
        .filter((n): n is string => n !== null);
      const doi = val(e["prism:doi"] ?? e["dc:identifier"], 500);
      const guid = val(e.guid ?? e.id, 500);
      const categories = list(e.category)
        .map((t: any) => val(t?.["@term"] ?? t, 100))
        .filter((t): t is string => !!t)
        .slice(0, 30);
      const kind = categories.some((t) =>
        /\b(opinion|commentary|editorial|essay)\b/i.test(t),
      )
        ? "opinion"
        : categories.some((t) => /\b(news|notícias|noticias)\b/i.test(t))
          ? "news"
          : "article";
      const title = val(e.title, 500) ?? "";
      // Full feed text is evidence only with an audited adaptation licence.
      // Normal ingestion still honours summaryAllowed and never stores the body.
      const itemRights = val(e.rights ?? e["dc:rights"] ?? e.copyright, 1000);
      const license = val(
        e["cc:license"] ??
          e["creativeCommons:license"] ??
          links.find((link: any) => link?.["@rel"] === "license")?.["@href"],
        1000,
      );
      const entryRights =
        [itemRights, license].filter(Boolean).join(" ") || feedRights;
      const conflictingRights = !itemRightsAllowed(
        entryRights,
        s.synopsisLicenseUrl,
      );
      const description =
        feedText(withoutPublisherCredit(e.description)) ??
        feedText(withoutPublisherCredit(e.summary));
      const body =
        onCapture || licensedEvidence
          ? feedText(withoutPublisherCredit(e["content:encoded"] ?? e.content), 1201)
          : null;
      const rightsText = [description, body].filter(Boolean).join(" ");
      const thirdParty =
        /\b(?:originally published (?:by|on|in)|republished (?:from|with permission)|reproduced with permission|texto (?:publicado originalmente|republicado com permiss[aã]o)|conte[uú]do de terceiros)\b/iu.test(
          rightsText,
        );
      const rights = thirdParty ? "third-party material" : entryRights;
      const summary =
        description && (!body || !description.includes(body))
          ? description
          : null;
      const excerpt =
        licensedEvidence && !conflictingRights
          ? boundedBodyExcerpt(body)
          : null;
      const synopsisText =
        (forSynopsis || onCapture) &&
        mayProcess &&
        !conflictingRights &&
        !thirdParty
          ? excerpt &&
            (sufficientEvidence(excerpt, title) ||
              !summary ||
              !sufficientEvidence(summary, title))
            ? excerpt
            : (summary ?? excerpt)
          : null;
      const candidate = candidateSchema.parse({
        title,
        url,
        authors: names.slice(0, 50).map((name: string) => ({ name })),
        publication,
        publishedAt: val(e.pubDate ?? e.published ?? e["dc:date"], 100),
        language:
          val(e["dc:language"] ?? e["@xml:lang"], 20) ??
          feedLanguage ??
          inferTitleLanguage(title) ??
          (s.languages.length === 1 ? s.languages[0] : null),
        kind,
        description: forSynopsis
          ? synopsisText
          : s.summaryAllowed && !conflictingRights && !thirdParty
            ? generateFeedSummary(
                feedValue(e.description ?? e.summary),
                s.feedTextSummaryAllowed
                  ? feedValue(e["content:encoded"] ?? e.content)
                  : null,
                title,
              )
            : null,
        imageUrl: s.imageAllowed ? imageFromFeed(e) : null,
        identifiers: [
          ...(doi ? [{ scheme: "doi", value: doi }] : []),
          ...(guid ? [{ scheme: "source_guid", value: guid }] : []),
        ],
        topics: categories,
        access: "unknown",
        accessNote:
          "Somente metadados do feed; página original não foi consultada. Na ausência de idioma declarado, a inferência conservadora usa apenas o título.",
      });
      if (onCapture) {
        const captured = captureEvidence(
          s,
          url,
          synopsisText && sufficientEvidence(synopsisText, title)
            ? synopsisText
            : null,
          rights,
          new Date().toISOString(),
          { descriptionPresent: !!description, bodyPresent: !!body },
        );
        if (captured) onCapture(captured);
      }
      return candidate;
    });
}
export function parseOpenAlex(data: any, s: Source): Candidate[] {
  if (!Array.isArray(data?.results))
    throw new Error("invalid_openalex_response");
  return data.results
    .filter(
      (w: any) =>
        !w.language ||
        ["pt", "en"].includes(
          String(w.language).toLowerCase().split(/[-_]/)[0],
        ),
    )
    .slice(0, 25)
    .map((w: any) =>
      candidateSchema.parse({
        title: val(w.display_name ?? w.title, 500) ?? "",
        url:
          val(w.primary_location?.landing_page_url ?? w.doi ?? w.id, 2000) ??
          "",
        authors: list(w.authorships)
          .slice(0, 50)
          .flatMap((a: any) =>
            a.author?.display_name
              ? [
                  {
                    name: val(a.author.display_name, 100),
                    orcid: val(a.author.orcid, 100),
                    openalex: val(a.author.id, 100),
                  },
                ]
              : [],
          ),
        publication: val(w.primary_location?.source?.display_name, 300),
        publishedAt: val(w.publication_date, 100),
        kind: "paper",
        language: val(w.language, 20),
        identifiers: [
          ...(w.doi ? [{ scheme: "doi", value: w.doi }] : []),
          ...(w.id ? [{ scheme: "openalex", value: w.id }] : []),
        ],
        topics: list(w.topics)
          .map((t: any) => val(t.display_name, 100))
          .filter(Boolean)
          .slice(0, 30),
        // Do not reconstruct abstracts or download full text. The provider's access flag is contextual.
        access:
          w.open_access?.is_oa === true
            ? "open"
            : w.open_access?.is_oa === false
              ? "restricted"
              : "unknown",
        license: val(w.primary_location?.license, 300),
        accessNote:
          "Acesso informado pelo OpenAlex; texto integral não consultado.",
        retracted: w.is_retracted === true,
      }),
    );
}
export function validateFetchUrl(
  raw: string,
  env: Env,
  connector?: Source["connector"],
): URL {
  const u = new URL(raw),
    hosts = (env.ALLOWED_FETCH_HOSTS ?? "")
      .split(",")
      .map((x) => x.trim().toLowerCase());
  if (
    u.protocol !== "https:" ||
    u.username ||
    u.password ||
    u.port ||
    !hosts.includes(u.hostname) ||
    /^[\d.]+$|:/.test(u.hostname) ||
    u.hostname === "localhost" ||
    /\.(local|internal|localhost)$/.test(u.hostname)
  )
    throw new Error("fetch_host_not_allowed");
  if (
    [...u.searchParams.keys()].some((k) =>
      /token|key|secret|password|auth/i.test(k),
    )
  )
    throw new Error("credential_in_source_url");
  if (
    connector === "openalex" &&
    (u.hostname !== "api.openalex.org" || u.pathname !== "/works")
  )
    throw new Error("invalid_openalex_endpoint");
  return u;
}
export async function readBounded(
  response: Response,
  max = 2_000_000,
): Promise<string> {
  if (Number(response.headers.get("content-length")) > max) {
    await response.body?.cancel();
    throw new Error("response_too_large");
  }
  const reader = response.body?.getReader();
  if (!reader) return "";
  let buffer = new Uint8Array(Math.min(max, 16_384));
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (total + value.length > max) throw new Error("response_too_large");
      if (total + value.length > buffer.length) {
        const next = new Uint8Array(
          Math.min(max, Math.max(total + value.length, buffer.length * 2)),
        );
        next.set(buffer.subarray(0, total));
        buffer = next;
      }
      buffer.set(value, total);
      total += value.length;
    }
  } finally {
    await reader.cancel();
  }
  return new TextDecoder().decode(buffer.subarray(0, total));
}
export async function collect(
  s: Source,
  env: Env,
  conditional: { etag: string | null; last_modified: string | null },
  fetcher: Fetcher = fetch,
  sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms)),
  forSynopsis = false,
  rssRevision?: { sourceKey: string; previous: string | null },
): Promise<{
  items: Candidate[];
  notModified: boolean;
  etag: string | null;
  lastModified: string | null;
  captures?: EvidenceCapture[];
  rssFingerprint?: string | null;
}> {
  const url = validateFetchUrl(s.url, env, s.connector);
  if (s.connector === "openalex") {
    url.searchParams.set("per-page", "25");
    url.searchParams.set("page", "1");
    url.searchParams.delete("cursor");
    url.searchParams.set("sort", "publication_date:desc");
  }
  const headers: Record<string, string> = {
    "User-Agent": forSynopsis
      ? "Lastro/0.2 (private editorial research; authorized feed excerpts)"
      : "Lastro/0.1 (metadata-only private research)",
    Accept:
      s.connector === "rss"
        ? "application/rss+xml, application/atom+xml, application/xml, text/xml"
        : "application/json",
  };
  if (conditional.etag) headers["If-None-Match"] = conditional.etag;
  if (conditional.last_modified)
    headers["If-Modified-Since"] = conditional.last_modified;
  if (s.connector === "openalex" && env.OPENALEX_API_KEY)
    headers.Authorization = `Bearer ${env.OPENALEX_API_KEY}`;
  for (let attempt = 0; attempt < 3; attempt++) {
    let response: Response;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    try {
      let target = url;
      for (let redirects = 0; ; redirects++) {
        response = await fetcher(target, {
          headers,
          redirect: "manual",
          signal: controller.signal,
        });
        if (![301, 302, 303, 307, 308].includes(response.status)) break;
        const location = response.headers.get("Location");
        await response.body?.cancel();
        if (!location) throw new UpstreamError(response.status);
        if (redirects >= 2 || s.connector !== "rss")
          throw new Error("invalid_feed_redirect");
        target = validateFetchUrl(new URL(location, target).href, env, "rss");
        if (
          processingAllowed(s) &&
          target.hostname.replace(/^www\./, "") !==
            url.hostname.replace(/^www\./, "")
        )
          throw new Error("invalid_feed_redirect");
      }
      if (response.status === 304)
        return {
          items: [],
          notModified: true,
          etag: conditional.etag,
          lastModified: conditional.last_modified,
        };
      if (response.status === 429 || response.status >= 500) {
        const retry = response.headers.get("Retry-After");
        await response.body?.cancel();
        const seconds = retry
          ? /^\d+$/.test(retry)
            ? Number(retry)
            : Math.ceil((Date.parse(retry) - Date.now()) / 1000)
          : 0;
        if (attempt === 2 || seconds > 5)
          throw new UpstreamError(
            response.status,
            seconds > 0 ? Date.now() + seconds * 1000 : 0,
          );
        await sleep(Math.max(500 * 2 ** attempt, (seconds || 0) * 1000));
        continue;
      }
      if (!response.ok) {
        await response.body?.cancel();
        throw new Error(`upstream_${response.status}`);
      }
      const text = await readBounded(response);
      // Evidence refresh has its own expiry. Only metadata feeds can reuse an
      // identical response without rerunning the evidence pipeline.
      const rssFingerprint = s.connector === "rss" && !forSynopsis && rssRevision && !processingAllowed(s)
        ? await sha256(rssRevision.sourceKey + "\n" + text)
        : null;
      const etag = response.headers.get("etag"), lastModified = response.headers.get("last-modified");
      if (rssFingerprint && rssFingerprint === rssRevision?.previous)
        return { items: [], notModified: true, etag, lastModified, rssFingerprint };
      const captures: EvidenceCapture[] = [];
      return {
        items:
          s.connector === "rss"
            ? parseRss(text, s, forSynopsis, (capture) =>
                captures.push(capture),
              )
            : parseOpenAlex(JSON.parse(text), s),
        notModified: false,
        etag,
        lastModified,
        rssFingerprint,
        captures,
      };
    } catch (e) {
      if (
        e instanceof Error &&
        (/^(upstream_|invalid_|unsupported_|response_|fetch_host_not_allowed|credential_in_source_url)/.test(
          e.message,
        ) ||
          e instanceof SyntaxError)
      )
        throw e;
      if (attempt === 2) throw new Error("network_or_parse_error");
      await sleep(500 * 2 ** attempt);
    } finally {
      clearTimeout(timer);
    }
  }
  throw new Error("retry_exhausted");
}
