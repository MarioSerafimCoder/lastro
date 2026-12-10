// editorial-1.0. Keep this dependency-free contract identical in Lastro and Studio.
export const EDITORIAL_VERSION = "editorial-1.0" as const;
export const EDITORIAL_ARTICLES = "/integration/v1/editorial-drafts";
export const EDITORIAL_RESERVE_DELIVERY = "/integration/v1/editorial-reserve-delivery";
export const EDITORIAL_MEMORY = "/integration/v1/editorial-memory";
export const EDITORIAL_REVIEW_QUEUE = "/integration/v1/editorial-review-queue";
export const editorialCategories = [
  "identidade-visual",
  "branding",
  "direcao-de-arte",
  "processo",
  "tecnologia",
  "referencias",
] as const;
export const evidenceKinds = [
  "authorized_feed_description",
  "authorized_abstract",
] as const;
export type EditorialReference = {
  contentId: string;
  sourceId: string;
  title: string;
  publication: string;
  url: string;
  publishedAt: string;
  kind: (typeof evidenceKinds)[number];
  attribution?: { authors: string[]; licenseUrl: string };
};
export type EditorialMemory = {
  title: string;
  summary: string;
  argument: string;
};
export const editorialRules = {
  length_short: "Corpo com menos de 1.900 caracteres.",
  length_long: "Corpo com mais de 2.000 caracteres.",
  citation_missing: "Uma das referências selecionadas não foi citada no corpo.",
  citation_invalid: "Marcador de fonte inválido ou fora do corpo.",
  quotation: "Aspas ou depoimento pessoal exigem revisão.",
  unsafe_content: "O conteúdo viola as restrições de segurança ou formato.",
  copied_evidence: "Trecho extenso coincide com a evidência autorizada.",
  factual_number: "Número ou data sem suporte no material indicado.",
  factual_scope: "A afirmação conflita com uma limitação da fonte.",
  unsupported_claim: "O verificador encontrou uma alegação sem suporte.",
  interpretation_claim:
    "O bloco interpretativo contém uma possível alegação factual ou citação.",
  quote_missing: "Falta um trecho literal de uma fonte citada no bloco.",
  quote_not_literal:
    "O trecho indicado pelo verificador não coincide literalmente com a fonte.",
  technical_support: "Termo técnico sem apoio literal no trecho indicado.",
  verification_format:
    "O verificador não devolveu um parecer completo para todos os blocos.",
  verification_unavailable: "A checagem factual automática não terminou.",
  language: "O idioma do texto exige revisão.",
  coherence: "O verificador sinalizou um problema de coerência.",
} as const;
export type EditorialFinding = {
  rule: keyof typeof editorialRules;
  block?: number;
  source?: number;
};
export type EditorialReview = {
  state: "needs_review";
  findings: EditorialFinding[];
};
export const EDITORIAL_CONTEXT_REVISION = "fase04-2026-12-10";
export const EDITORIAL_CONTEXT_PROMPT = "editorial-fase04-1";
export const editorialModes = [
  "autoral",
  "estrategica",
  "contemporanea",
] as const;
export const editorialClusters = ["C1", "C2", "C3", "C4"] as const;
export type EditorialDecision = {
  knowledgeVersion: string;
  mode: (typeof editorialModes)[number];
  cluster: (typeof editorialClusters)[number];
  briefId: string;
  theme: string;
  rationale: string;
  keyword?: string;
  link?: string;
  seoTitle: string;
  seoDescription: string;
  imageBrief: string;
};

export type EditorialArticle = EditorialMemory & {
  version: typeof EDITORIAL_VERSION;
  origin: "lastro-autopilot";
  runId: string;
  editorialDate: string;
  slug: string;
  category: (typeof editorialCategories)[number];
  markdown: string;
  references: EditorialReference[];
  review?: EditorialReview;
  editorial?: EditorialDecision;
  generation: {
    model: string;
    verificationModel: string;
    promptVersion: string;
    reservedNeurons: number;
  };
};
export type EditorialReceipt = {
  version: typeof EDITORIAL_VERSION;
  id: string;
  revision: number;
  adminUrl: string;
};
export const editorialId =
  /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const record = (value: unknown, keys: string[]) => {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const names = Object.keys(value);
  return (
    names.length === keys.length && names.every((name) => keys.includes(name))
  );
};
const plain = (value: unknown, limit: number) =>
  typeof value === "string" &&
  value.length <= limit &&
  value.trim() === value &&
  value.length > 0 &&
  !/[\u0000-\u001f\u007f<>{}]/u.test(value);
export function editorialUrl(value: unknown): value is string {
  if (
    typeof value !== "string" ||
    value.length > 2000 ||
    /[\s<>"\\]/u.test(value)
  )
    return false;
  try {
    const url = new URL(value);
    return (
      url.protocol === "https:" &&
      !url.username &&
      !url.password &&
      !url.port &&
      url.hostname.includes(".") &&
      !url.hash
    );
  } catch {
    return false;
  }
}
export function editorialReference(value: EditorialReference) {
  return (
    record(value, [
      "contentId",
      "sourceId",
      "title",
      "publication",
      "url",
      "publishedAt",
      "kind",
      ...(value?.attribution !== undefined ? ["attribution"] : []),
    ]) &&
    typeof value.contentId === "string" &&
    editorialId.test(value.contentId) &&
    typeof value.sourceId === "string" &&
    editorialId.test(value.sourceId) &&
    plain(value.title, 240) &&
    plain(value.publication, 160) &&
    editorialUrl(value.url) &&
    typeof value.publishedAt === "string" &&
    /^\d{4}-\d{2}-\d{2}T/.test(value.publishedAt) &&
    Number.isFinite(Date.parse(value.publishedAt)) &&
    evidenceKinds.includes(value.kind) &&
    (value.attribution === undefined ||
      (record(value.attribution, ["authors", "licenseUrl"]) &&
        Array.isArray(value.attribution.authors) &&
        value.attribution.authors.length <= 8 &&
        value.attribution.authors.every((author) => plain(author, 100)) &&
        typeof value.attribution.licenseUrl === "string" &&
        Object.hasOwn(licenseLabels, value.attribution.licenseUrl)))
  );
}
const licenseLabels: Record<string, string> = {
  "https://creativecommons.org/licenses/by/4.0/": "CC BY 4.0",
  "https://creativecommons.org/licenses/by/3.0/": "CC BY 3.0",
  "https://creativecommons.org/licenses/by-sa/4.0/": "CC BY-SA 4.0",
  "https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/":
    "OGL 3.0",
};
export const evidenceLabel = (kind: EditorialReference["kind"]) =>
  kind === "authorized_abstract"
    ? "Resumo autorizado"
    : "Trecho autorizado do feed";
const escapeLabel = (label: string) =>
  label.replace(/[\\\x60*_[\]()#!|]/g, "\\$&");
export function editorialReferences(references: EditorialReference[]) {
  if (!references.length) return "";
  return (
    "\n\n## Referências consultadas\n\n" +
    references
      .map((r, i) => {
        const credit = r.attribution;
        const author = credit?.authors.length
          ? ` Crédito no feed: ${credit.authors.map(escapeLabel).join(", ")}.`
          : "";
        const license = credit
          ? ` [${licenseLabels[credit.licenseUrl]}](<${credit.licenseUrl}>).`
          : "";
        return `${i + 1}. [${escapeLabel(r.title)}](<${r.url}>) — ${escapeLabel(r.publication)}. ${evidenceLabel(r.kind)}.${author}${license}`;
      })
      .join("\n") +
    "\n"
  );
}
export const EDITORIAL_PROMPT_VERSION = "lastro-editorial-1.3";
export const EDITORIAL_MIN_CHARACTERS = 1900;
export const EDITORIAL_MAX_CHARACTERS = 2000;

export const criticalEditorialRules = new Set<EditorialFinding["rule"]>([
  "citation_invalid",
  "unsafe_content",
  "copied_evidence",
  "factual_number",
  "factual_scope",
  "unsupported_claim",
]);

export function editorialFindingLabel(finding: EditorialFinding) {
  const block = finding.block;
  const label =
    block === undefined
      ? ""
      : (["Título", "Resumo", "Tese"][block] ?? `Bloco ${block - 2} do corpo`) +
        " · ";
  const source =
    finding.source === undefined ? "" : ` Fonte S${finding.source}.`;
  return label + editorialRules[finding.rule] + source;
}

function validReview(review: EditorialReview, sourceCount: number) {
  return (
    record(review, ["state", "findings"]) &&
    review.state === "needs_review" &&
    Array.isArray(review.findings) &&
    review.findings.length > 0 &&
    review.findings.length <= 120 &&
    review.findings.every(
      (f) =>
        record(f, [
          "rule",
          ...(f?.block === undefined ? [] : ["block"]),
          ...(f?.source === undefined ? [] : ["source"]),
        ]) &&
        Object.hasOwn(editorialRules, f.rule) &&
        (!criticalEditorialRules.has(f.rule) || f.rule === "unsupported_claim") &&
        (f.block === undefined ||
          (Number.isInteger(f.block) && f.block >= 0 && f.block < 24)) &&
        (f.source === undefined ||
          (Number.isInteger(f.source) &&
            f.source >= 1 &&
            f.source <= sourceCount)),
    )
  );
}

export function editorialBodyCharacters(body: string) {
  const visible = body
    .normalize("NFC")
    .replace(/(?<=[\p{L}\p{N}])(?:\[S[1-3]\])+(?=[\p{L}\p{N}])/gu, " ")
    .replace(/\[S[1-3]\]/g, "")
    .replace(/^ {0,3}#{1,6}[ \t]+/gm, "")
    .replace(/^( {0,3})(?:[-+*]|\d+[.)]|>)[ \t]+/gm, "$1")
    .replace(/(\*{1,3}|_{1,3})(?=\S)([^\n]+?)(?<=\S)\1/g, "$2")
    .replace(/\s+/gu, " ")
    .trim();
  return [...visible].length;
}

export function editorialBodySafe(body: string) {
  return (
    body.length <= 10000 &&
    body.trim().length > 0 &&
    !/^ {0,3}#(?:[ \t]|$)/m.test(body) &&
    !/[\u0000-\u0008\u000b-\u001f\u007f<>{}`\\]|https?:|www\.|!\[|\]\s*\(|^\s*\[[^\]]+\]:|^\s*(?:---+|===+)\s*$/im.test(
      body,
    )
  );
}

export function editorialBodyFindings(
  body: string,
  sourceCount: number,
  legacy = false,
): EditorialFinding[] {
  const findings: EditorialFinding[] = [];
  if (!editorialBodySafe(body)) findings.push({ rule: "unsafe_content" });
  const characters = editorialBodyCharacters(body);
  const words = legacy
    ? (body
        .replace(/\[S[1-3]\]/g, "")
        .match(/[\p{L}\p{N}]+(?:[-’'][\p{L}\p{N}]+)*/gu)?.length ?? 0)
    : 0;
  const cites = [...body.matchAll(/\[S\d[^\]\n]*(?:\]|$)/gim)].map(
    (match) => match[0],
  );
  if (legacy ? words < 600 : characters < EDITORIAL_MIN_CHARACTERS)
    findings.push({ rule: "length_short" });
  if (legacy ? words > 900 : characters > EDITORIAL_MAX_CHARACTERS)
    findings.push({ rule: "length_long" });
  if (
    cites.some(
      (cite) => !/^\[S[1-3]\]$/.test(cite) || Number(cite[2]) > sourceCount,
    )
  )
    findings.push({ rule: "citation_invalid" });
  for (let source = 1; source <= sourceCount; source++)
    if (!cites.includes(`[S${source}]`))
      findings.push({ rule: "citation_missing", source });
  return findings;
}

export function editorialBodyValid(
  body: string,
  legacy = false,
  sourceCount = 3,
) {
  return editorialBodyFindings(body, sourceCount, legacy).length === 0;
}
export function validEditorialDecision(value: EditorialDecision) {
  return (
    record(value, [
      "knowledgeVersion",
      "mode",
      "cluster",
      "briefId",
      "theme",
      "rationale",
      "seoTitle",
      "seoDescription",
      "imageBrief",
      ...(value?.keyword === undefined ? [] : ["keyword"]),
      ...(value?.link === undefined ? [] : ["link"]),
    ]) &&
    plain(value.knowledgeVersion, 60) &&
    editorialModes.includes(value.mode) &&
    editorialClusters.includes(value.cluster) &&
    plain(value.briefId, 30) &&
    plain(value.theme, 140) &&
    plain(value.rationale, 260) &&
    (value.keyword === undefined || plain(value.keyword, 90)) &&
    (value.link === undefined ||
      (typeof value.link === "string" &&
        value.link.length <= 180 &&
        /^\/(?:servicos|projetos|blog)\/[a-z0-9-]+$/.test(value.link))) &&
    plain(value.seoTitle, 85) &&
    plain(value.seoDescription, 170) &&
    plain(value.imageBrief, 240)
  );
}

export function parseEditorialArticle(value: unknown): EditorialArticle {
  const article = value as EditorialArticle;
  if (
    !record(article, [
      "version",
      "origin",
      "runId",
      "editorialDate",
      "title",
      "slug",
      "summary",
      "argument",
      "category",
      "markdown",
      "references",
      "generation",
      ...(article?.review === undefined ? [] : ["review"]),
      ...(article?.editorial === undefined ? [] : ["editorial"]),
    ]) ||
    article.version !== EDITORIAL_VERSION ||
    article.origin !== "lastro-autopilot" ||
    typeof article.runId !== "string" ||
    !editorialId.test(article.runId) ||
    typeof article.editorialDate !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(article.editorialDate) ||
    !Number.isFinite(Date.parse(article.editorialDate)) ||
    new Date(article.editorialDate).toISOString().slice(0, 10) !==
      article.editorialDate ||
    !plain(article.title, 160) ||
    !plain(article.summary, 300) ||
    !plain(article.argument, 600) ||
    typeof article.slug !== "string" ||
    !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(article.slug) ||
    article.slug.length > 150 ||
    !editorialCategories.includes(article.category) ||
    !Array.isArray(article.references) ||
    (article.editorial !== undefined &&
      !validEditorialDecision(article.editorial)) ||
    (article.editorial
      ? article.editorial.mode === "contemporanea" &&
        article.references.length === 0
      : article.references.length < 2) ||
    article.references.length > 3 ||
    !article.references.every(editorialReference) ||
    new Set(article.references.map((r) => r.contentId)).size !==
      article.references.length ||
    new Set(article.references.map((r) => r.sourceId)).size !==
      article.references.length ||
    new Set(article.references.map((r) => r.url)).size !==
      article.references.length ||
    (article.review !== undefined &&
      !validReview(article.review, article.references.length)) ||
    !record(article.generation, [
      "model",
      "verificationModel",
      "promptVersion",
      "reservedNeurons",
    ]) ||
    !plain(article.generation.model, 150) ||
    !plain(article.generation.verificationModel, 150) ||
    !plain(article.generation.promptVersion, 60) ||
    (article.generation.promptVersion === EDITORIAL_CONTEXT_PROMPT) !==
      (article.editorial !== undefined) ||
    !Number.isSafeInteger(article.generation.reservedNeurons) ||
    article.generation.reservedNeurons < 0 ||
    (article.generation.reservedNeurons === 0 &&
      (article.generation.model !== "reserva-editorial" ||
        article.generation.verificationModel !== "reserva-editorial" ||
        !article.editorial ||
        !article.review ||
        article.references.length !== 0)) ||
    article.generation.reservedNeurons > 1000 ||
    typeof article.markdown !== "string" ||
    article.markdown.length > 18000
  )
    throw Error("invalid_editorial_article");
  const references = editorialReferences(article.references);
  const findings = editorialBodyFindings(
    article.markdown.slice(0, article.markdown.length - references.length),
    article.references.length,
    ["lastro-editorial-1.0", "lastro-editorial-1.1"].includes(
      article.generation.promptVersion,
    ),
  );
  if (
    !article.markdown.endsWith(references) ||
    findings.some(
      ({ rule, source }) =>
        !article.review?.findings.some(
          (f) => f.rule === rule && f.source === source,
        ),
    )
  )
    throw Error("invalid_editorial_markdown");
  return article;
}
