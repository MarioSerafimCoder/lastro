import { test, expect, type Page } from "@playwright/test";
import { contentFixture, fixtureSource } from "./fixtures";
import { socialAnswer } from "../packages/contracts/jarvis-social";
import type {
  EditorialOverview,
  EditorialRun,
} from "../packages/contracts/editorial-autopilot";
const dialogueView = {
  id: "12345678-1234-4234-8234-123456789012",
  revision: 0,
  state: "idle",
  pending: null,
  topic: null,
  metric: "traffic",
  period: null,
  restored: false,
};
import { mkdir } from "node:fs/promises";

test("autopiloto editorial exibe controles funcionais, referências e rascunho no desktop e no celular", async ({
  page,
}) => {
  await mockApi(page);
  const run: EditorialRun = {
    id: "80000000-0000-4000-8000-000000000001",
    date: "2026-11-12",
    startedAt: "2026-11-12T11:00:00Z",
    updatedAt: "2026-11-12T11:00:00Z",
    title: "Onde a letra precisa agir",
    theme: "Tipografia",
    bodyCharacters: null,
    status: "failed",
    reason: "Envio ao Studio indisponível.",
    retryAt: null,
    studio: null,
    attempts: 1,
    canRetry: true,
    canRegenerate: false,
    contentVersion: 1,
    reviewState: null,
    findings: [],
    recoveredAt: null,
    sources: [1, 2, 3].map((n) => ({
      contentId: String(n),
      sourceId: String(n),
      title: `Fonte editorial ${n}`,
      publication: `Publicação ${n}`,
      url: `https://example.org/fonte-${n}`,
      publishedAt: "2026-11-11T15:00:00Z",
      kind: "authorized_feed_description",
    })),
  };
  const view: EditorialOverview = {
    reserve: [
      {
        id: "reserve-1",
        theme: "Tipografia em debate",
        category: "direcao-de-arte",
        relevance: "Em alta",
        validatedAt: "2026-11-12T09:00:00Z",
        expiresAt: "2026-11-13T09:00:00Z",
        sources: run.sources,
      },
    ],
    available: true,
    enabled: false,
    nextExecution: null,
    lastRunAt: null,
    lastBlock: null,
    counts: {
      generated: 0,
      delivered: 0,
      review: 0,
      integrationFailures: 0,
      validationFailures: 0,
    },
    latestDraft: null,
    history: [],
  };
  await page.route("**/api/editorial-autopilot/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/overview")) return route.fulfill({ json: view });
    if (path.endsWith("/eligibility"))
      return route.fulfill({
        json: {
          trends: [],
          trendsAvailable: true,
          trendsError: null,
          trendRegions: [
            { region: "BR", available: true },
            { region: "US", available: true },
          ],
          collection: { active: 8, functional: 7, issues: [] },
          recent: { references: 4, rssDescriptions: 2, eligible: 1 },
          eligible: 3,
          publications: 3,
          selection: { theme: "Tipografia", sources: run.sources },
          exclusions: [{ reason: "rights", count: 3, examples: [] }],
        },
      });
    if (path.endsWith("/settings")) {
      expect(route.request().method()).toBe("PUT");
      view.enabled = route.request().postDataJSON().enabled;
      view.nextExecution = view.enabled ? "2026-11-13T11:00:00Z" : null;
      return route.fulfill({ json: { enabled: view.enabled } });
    }
    expect(route.request().method()).toBe("POST");
    if (path.endsWith("/runs")) {
      view.history = [run];
      return route.fulfill({ json: run });
    }
    if (path.endsWith("/homologations")) {
      const id = route.request().postDataJSON().id;
      expect(id).toMatch(/^[0-9a-f-]{36}$/);
      const manual: EditorialRun = {
        ...run,
        id,
        kind: "homologation",
        status: "scheduled",
        reason: null,
      };
      view.history = [manual, ...view.history];
      return route.fulfill({ json: manual });
    }
    expect(path).toContain(run.id);
    const draft: EditorialRun = {
      ...run,
      canRetry: false,
      reason: null,
      status: "draft_created",
      studio: {
        version: "editorial-1.0",
        id: run.id,
        revision: 1,
        adminUrl: `https://studio.marioserafim.com.br/editor/${run.id}`,
      },
    };
    view.history = [draft];
    view.latestDraft = draft;
    return route.fulfill({ json: draft });
  });
  await page.goto("/autopiloto-editorial");
  page.on("dialog", (dialog) => dialog.accept());
  await expect(
    page.getByRole("heading", { name: "Autopiloto Editorial" }),
  ).toBeVisible();
  const reserve = page.getByRole("region", { name: "Reserva de pautas" });
  await expect(reserve.getByText("Em alta")).toBeVisible();
  await expect(reserve.getByRole("link")).toHaveCount(3);
  const eligibility = page.getByRole("region", {
    name: "Elegibilidade das fontes",
  });
  await expect(
    eligibility.getByRole("link", { name: /Fonte editorial/ }),
  ).toHaveCount(3);
  await eligibility.getByText("Motivos de exclusão nos últimos 7 dias").click();
  await expect(
    eligibility.getByText("Restrição de direitos · 3"),
  ).toBeVisible();
  await page.getByRole("button", { name: "Ativar automação" }).click();
  await expect(page.getByText("13/11/2026, 08:00")).toBeVisible();
  await page.getByRole("button", { name: "Executar agora" }).click();
  const history = page.getByRole("region", { name: "Histórico editorial" });
  await expect(
    history.getByText("Envio ao Studio indisponível."),
  ).toBeVisible();
  await expect(
    history.getByRole("link", { name: /Fonte editorial/ }),
  ).toHaveCount(3);
  await page.getByRole("button", { name: "Reprocessar falha" }).click();
  await expect(
    history.getByRole("link", { name: /Abrir no Studio/ }),
  ).toHaveAttribute(
    "href",
    `https://studio.marioserafim.com.br/editor/${run.id}`,
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(
    history.getByRole("link", { name: /Abrir no Studio/ }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Homologar agora" }).click();
  await expect(history.getByText(/· Homologação/)).toBeVisible();
  await expect(page.getByText("13/11/2026, 08:00")).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
  await page.getByRole("button", { name: "Desativar automação" }).click();
  await expect(
    page.getByRole("button", { name: "Ativar automação" }),
  ).toBeEnabled();
});

async function selectMenu(page: Page, label: string, choice: string) {
  await page.getByRole("combobox", { name: label, exact: true }).click();
  await page.getByRole("option", { name: choice, exact: true }).click();
}

async function mockApi(
  page: Page,
  count = 24,
  initialSession = true,
  withImage = false,
  editorial = false,
  radar2 = false,
) {
  const items = Array.from({ length: count }, (_, i) =>
    contentFixture({
      id: `00000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`,
      title: `TESTE ${i + 1} — ${i % 2 ? "Tipografia, percepção e novos contextos" : "Design de informação e cultura visual"}`,
      kind: radar2 && i % 5 === 0 ? "paper" : "article",
      collectedAt: new Date().toISOString(),
      publishedAt: new Date().toISOString(),
      topics: [i % 2 ? "typography" : "design"],
      imageUrl:
        withImage && i === 0
          ? "https://fixtures.example.test/feed-image.svg"
          : null,
      ...(radar2
        ? {
            language: i % 2 ? "en" : "pt",
            publishedAt: new Date().toISOString(),
            collectedAt: new Date().toISOString(),
            radar: {
              firstSeenAt: new Date().toISOString(),
              approvedAt: new Date().toISOString(),
              expiresAt: new Date(Date.now() + 9 * 86400000).toISOString(),
              expiredAt: null,
              country: i % 2 ? "GB" : "BR",
              category: "graphic_design" as const,
              level: "metadata" as const,
              triage: "novidade" as const,
            },
          }
        : {}),
      ...(editorial
        ? {
            title: [
              "Quando a tipografia organiza o cotidiano",
              "Projetar para quem perdeu a confiança online",
              "O que sustenta uma cultura de protótipos",
              "Criatividade na era dos arquivos abertos",
            ][i % 4],
            kind: "article" as const,
            sourceName: [
              "Entrelinha",
              "Design in government",
              "Cultura visual",
              "Repertório aberto",
            ][i % 4],
            synopsis: {
              text: "O artigo examina escolhas tipográficas em interfaces do cotidiano. Com exemplos de leitura, discute como o desenho das letras e a organização dos espaços participam da experiência. O enfoque está nas decisões de projeto e nas relações entre informação, contexto e legibilidade.",
              status: "validated" as const,
              evidenceUrl: "https://fixtures.example.test/evidence",
              validatedAt: "2026-10-24T00:00:00Z",
              generatorVersion: "fixture",
            },
          }
        : {}),
    }),
  );
  let authenticated = initialSession;
  let jarvisPreferences = {
    enabled: true,
    proactive: true,
    communication: "discreto",
    area: "for-you",
  };
  const collections: { id: string; name: string }[] = [];
  const members = new Set<string>();
  let selections: string[] = [];
  const calls: string[] = [];
  await page.route("**/api/**", async (route) => {
    const req = route.request();
    const u = new URL(req.url());
    const p = u.pathname;
    calls.push(`${req.method()} ${p}`);
    const body = req.postDataJSON() ?? {};
    let result: unknown;
    if (p === "/api/jarvis/conversation") result = dialogueView;
    else if (p === "/api/jarvis/state")
      result = {
        preferences: jarvisPreferences,
        notices: [],
        syncedAt: new Date().toISOString(),
        ai: { enabled: false, reason: "Modo determinístico" },
      };
    else if (p === "/api/jarvis/preferences") {
      jarvisPreferences = body;
      result = body;
    } else if (p === "/api/jarvis/actions")
      result = {
        navigation:
          body.kind === "references.open" && body.target === "queue"
            ? "queue"
            : body.kind === "workshop.prepare"
              ? "studio"
              : "workshop",
        action: body,
      };
    else if (p === "/api/auth/session") result = { authenticated };
    else if (p === "/api/auth/login") {
      authenticated = true;
      result = { authenticated };
    } else if (p === "/api/auth/logout") {
      authenticated = false;
      result = {};
    } else if (p === "/api/radar/status") {
      const fresh =
        (u.searchParams.get("since") ?? "") < "2026-10-22T00:00:00Z";
      result = {
        checkedAt: "2026-10-23T13:00:00Z",
        lastEditorialCheck: "2026-10-23T12:00:00Z",
        lastScientificRound: null,
        newApprovals: fresh ? 3 : 0,
        newContentIds: fresh ? items.slice(0, 3).map((item) => item.id) : [],
        recentTopics: fresh ? [{ name: "design", count: 3 }] : [],
      };
    } else if (p === "/api/feed") {
      const offset = Number(u.searchParams.get("cursor") ?? 0),
        limit = Number(u.searchParams.get("limit") ?? 12);
      result = {
        items: items
          .slice(offset, offset + limit)
          .filter((i) => !i.state.dismissed)
          .map((content) => ({
            content,
            explanation: {
              algorithmVersion: "TEST",
              score: 80,
              factors: {},
              reasons: ["TESTE: correspondência temática"],
              exploration: false,
            },
          })),
        nextCursor:
          offset + limit < items.length ? String(offset + limit) : null,
        snapshotId: "TEST",
        expiresAt: "2026-10-22T00:00:00Z",
        candidateLimit: 500,
        algorithmVersion: "TEST",
      };
    } else if (
      p === "/api/search" ||
      p === "/api/favorites" ||
      /^\/api\/collections\/[^/]+\/items$/.test(p)
    ) {
      const filtered = items.filter(
        (i) =>
          (p !== "/api/favorites" || i.state.favorite) &&
          (!p.startsWith("/api/collections/") || members.has(i.id)) &&
          (!u.searchParams.get("q") ||
            i.title.includes(u.searchParams.get("q")!)) &&
          (!u.searchParams.get("kind") ||
            i.kind === u.searchParams.get("kind")) &&
          (!u.searchParams.get("topic") ||
            i.topics.includes(u.searchParams.get("topic")!)),
      );
      const offset = Number(u.searchParams.get("offset") ?? 0),
        limit = Number(u.searchParams.get("limit") ?? 20);
      result = {
        items: filtered.slice(offset, offset + limit),
        nextCursor:
          offset + limit < filtered.length ? String(offset + limit) : null,
      };
    } else if (p === "/api/workshop/selection") {
      if (req.method() === "PUT") selections = body.contentIds;
      items.forEach((i) => (i.state.selected = selections.includes(i.id)));
      result = { items: items.filter((i) => i.state.selected) };
    } else if (p === "/api/collections") {
      if (req.method() === "POST") {
        const c = { id: "TEST-COLLECTION", name: body.name };
        collections.push(c);
        result = c;
      } else result = { items: collections, nextCursor: null };
    } else if (p.startsWith("/api/collections/")) {
      if (req.method() === "PUT") members.add(p.split("/").at(-1)!);
      result = {};
    } else if (p === "/api/research-packages") result = { id: "TEST-PACKAGE" };
    else if (p.endsWith("/prompt"))
      result = {
        id: "TEST-PROMPT",
        text: `TESTE — prompt isolado com ${selections.length} referências e limitações.`,
        packageId: "TEST-PACKAGE",
        version: "prompt-1.0",
      };
    else if (p === "/api/admin/overview")
      result = {
        ingestEnabled: false,
        sources: 1,
        pending: 3,
        approved: count,
        allowedHosts: ["fixtures.example.test"],
      };
    else if (p === "/api/admin/sources")
      result = { items: [fixtureSource], nextCursor: null };
    else if (p === "/api/admin/synopses")
      result = {
        items: [],
        counts: [],
        impact: {
          ready: 16,
          approved: 16,
          portuguese: 8,
          international: 8,
          publishedLast7Days: 0,
        },
        usage: { reserved_neurons: 0, calls: 0 },
        dailyBudget: 4500,
        measured: { providerNeurons: 0, calls: 0, unmeasured: 0 },
        scheduler: null,
        required: true,
        enabled: false,
      };
    else if (p === "/api/integrations/overview")
      result = {
        ...ecosystemFixture(),
        freshness: { last_success: null, error: null },
        tasks: [],
        articles: [],
        recommendations: {
          integrationAttention: [],
          articleWithoutNewsletter: [],
          continueDraft: [],
          unusedReferences: [],
        },
      };
    else if (p === "/api/integrations/weekly")
      result = {
        from: "2026-10-27T12:00:00Z",
        to: "2026-11-03T12:00:00Z",
        metrics: {
          approvedReferences: 0,
          researchPackages: 0,
          publishedArticles: null,
          pendingDrafts: null,
          preparedNewsletters: null,
          integrationFailures: 0,
        },
      };
    else if (p.startsWith("/api/admin/"))
      result = { items: [], nextCursor: null };
    else if (p.startsWith("/api/contents/")) {
      const item = items.find((i) => i.id === p.split("/")[3])!;
      if (p.endsWith("/favorite")) item.state.favorite = req.method() === "PUT";
      if (p.endsWith("/interactions"))
        item.state[body.type as "read"] = body.active;
      if (p.endsWith("/note")) item.state.note = body.text;
      result = item;
    } else throw new Error(`API de teste não prevista: ${p}`);
    await route.fulfill({ json: result });
  });
  return { calls };
}

async function mockIntelligenceApi(page: Page) {
  await page.route("**/api/intelligence/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/overview")) return route.fulfill({ json: {
      version: "intelligence-1.0", generatedAt: "2026-12-09T12:00:00.000Z", filters: { days: 28, scope: "all" },
      sources: Object.fromEntries(["ga4", "gsc", "studio"].map((source) => [source, { state: "pending", fetchedAt: null, stale: true, errorCode: null }])),
      metrics: ["active_users", "sessions", "views", "engagement_rate", "search_clicks", "generate_lead"].map((id) => ({ id, source: id === "search_clicks" ? "gsc" : "ga4", unit: "count", value: null, state: "pending" })),
      comparisons: [], insights: [], jobs: { pending: 0 }, realtime: { state: "conditioned", reason: "stream_not_verified" },
    } });
    if (path.endsWith("/content")) return route.fulfill({ json: { state: "pending", items: [], coverage: { complete: false, truncated: false }, strategy: null } });
    if (path.endsWith("/search")) return route.fulfill({ json: { state: "pending", items: [], aggregation: "byPage" } });
    if (path.endsWith("/conversions")) return route.fulfill({ json: { state: "pending", events: ["service_view", "contact_click", "whatsapp_click", "form_start", "generate_lead", "blog_to_service"].map((name) => ({ name, value: null, state: "pending", reason: "not_collected" })) } });
    if (path.endsWith("/insights")) return route.fulfill({ json: { state: "insufficient", items: [] } });
    return route.fulfill({ status: 202, json: { state: "quota_blocked", jobs: [] } });
  });
}

test("Comparação premium: desktop/mobile, claro/escuro", async ({ page }) => {
  const stage = process.env.LASTRO_CAPTURE_STAGE ?? "after";
  await mkdir(`.wrangler/premium/${stage}`, { recursive: true });
  await mockApi(page, 24, true, false, true);
  for (const theme of ["dark", "light"]) {
    for (const width of [1440, 390]) {
      await page.setViewportSize({
        width,
        height: width === 1440 ? 1000 : 844,
      });
      await page.addInitScript((theme) => {
        localStorage.setItem("lastro:theme", theme);
        localStorage.setItem("lastro:motion", "full");
        localStorage.setItem("lastro-editorial-visit", "2026-10-20T00:00:00Z");
      }, theme);
      await page.goto("/");
      await expect(page.getByTestId("radar-card")).toHaveCount(24);
      await expect(page.locator(".radar-pulse")).toBeVisible();
      await page.screenshot({
        path: `.wrangler/premium/${stage}/${width}-${theme}.png`,
        animations: "disabled",
      });
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
    }
  }
});

test("Radar sinaliza a pesquisa em andamento e mostra vazio após a resposta", async ({
  page,
}) => {
  await mockApi(page);
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/search?**", async (route) => {
    await gate;
    await route.fulfill({ json: { items: [], nextCursor: null } });
  });
  await page.goto("/");
  await expect(page.getByTestId("radar-card")).toHaveCount(24);
  const search = page.locator("#global-search");
  await search.fill("Tipografia");
  await search.press("Enter");
  try {
    await expect(page.getByLabel("Carregando referências")).toBeVisible();
    await expect(
      page.getByText("Nenhum resultado.", { exact: false }),
    ).toHaveCount(0);
  } finally {
    release();
  }
  await expect(
    page.getByText("Nenhum resultado.", { exact: false }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Limpar pesquisa" }).click();
  await expect(page.getByTestId("radar-card")).toHaveCount(24);
});

test("Refinamento: feedback otimista e erro não deslocam os cards", async ({
  page,
}) => {
  await mockApi(page, 24, true, false, true);
  await page.route("**/api/contents/*/favorite", async (route) => {
    await new Promise((r) => setTimeout(r, 300));
    await route.fulfill({
      status: 503,
      json: {
        error: {
          code: "TEST",
          message: "TESTE: tente salvar novamente",
          requestId: "TEST",
        },
      },
    });
  });
  await page.goto("/");
  const card = page.getByTestId("radar-card").first();
  const y = await card.evaluate((e) => (e as HTMLElement).offsetTop);
  await card.getByRole("button", { name: /^Salvar / }).click();
  await expect(
    card.getByRole("button", { name: /^Remover dos salvos / }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(
    page.getByText("Ação não concluída. Tente novamente."),
  ).toBeVisible();
  await expect(card.getByRole("button", { name: /^Salvar / })).toBeEnabled();
  expect(
    Math.abs((await card.evaluate((e) => (e as HTMLElement).offsetTop)) - y),
  ).toBeLessThan(1);
});

test("Menu de ações do Radar abre e fecha pelo teclado com retorno de foco", async ({
  page,
}) => {
  await mockApi(page);
  await page.goto("/");
  const card = page.getByTestId("radar-card").first();
  const menu = card.getByLabel(/^Mais ações:/);
  await menu.focus();
  await menu.press("Enter");
  await expect(
    card.getByRole("button", { name: "Avaliar depois" }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(
    card.getByRole("button", { name: "Avaliar depois" }),
  ).not.toBeVisible();
  await expect(menu).toBeFocused();
  await menu.press("Enter");
  await card.getByRole("button", { name: "Avaliar depois" }).click();
  await expect(card).toHaveAttribute("data-triage", "para_avaliar");
});

test("Refinamento: mudança para movimento reduzido interrompe a animação atual", async ({
  page,
}) => {
  await mockApi(page, 24, true, false, true);
  await page.goto("/");
  await page
    .getByRole("combobox", { name: "Intensidade de movimento", exact: true })
    .click();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(page.locator("html")).toHaveAttribute("data-motion", "reduced");
  await expect(
    page.getByRole("listbox", {
      name: "Intensidade de movimento",
      exact: true,
    }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () =>
        document.getAnimations().filter((a) => a.playState === "running")
          .length,
    ),
  ).toBe(0);
  await page.keyboard.press("Escape");
  await expect(page.locator(".select-menu")).toHaveCount(0);
});

test("Refinamento: toque com alvos de 44px e sem hover de mouse", async ({
  browser,
}) => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  const page = await context.newPage();
  try {
    await mockApi(page, 24, true, false, true);
    await page.goto("http://127.0.0.1:5175/");
    await expect(page.getByTestId("radar-card")).toHaveCount(24);
    const button = page.getByRole("button", { name: /^Salvar / }).first();
    await button.scrollIntoViewIfNeeded();
    const box = await button.boundingBox();
    expect(box!.width).toBeGreaterThanOrEqual(44);
    expect(box!.height).toBeGreaterThanOrEqual(44);
    await button.tap();
    await expect(
      page.getByRole("button", { name: /^Remover dos salvos / }).first(),
    ).toHaveAttribute("aria-pressed", "true");
    expect(
      await page
        .getByTestId("radar-card")
        .first()
        .evaluate((e) => new DOMMatrix(getComputedStyle(e).transform).a),
    ).toBe(1);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  } finally {
    await context.close();
  }
});

test("Refinamento: Curadoria conserva controles e estados no tema claro", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await mockApi(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Curadoria", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Critério antes de volume." }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Sinopses", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Sinopses editoriais", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Ativar tema claro", exact: true })
    .click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await expect(
    page.getByText("Geração desativada.", { exact: false }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", {
      name: "Processar próxima referência",
      exact: true,
    }),
  ).toBeDisabled();
  expect(errors).toEqual([]);
});

test("Imagem autorizada, link externo e favorito persistente no celular", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route("https://fixtures.example.test/feed-image.svg", (route) =>
    route.fulfill({
      contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="40"><rect width="64" height="40" fill="red"/></svg>',
    }),
  );
  await mockApi(page, 12, true, true);
  await page.goto("/");
  const card = page.getByTestId("radar-card").first();
  await expect(card.locator("img")).toHaveJSProperty("naturalWidth", 64);
  const original = card.getByRole("link", { name: "Ler original" });
  await expect(original).toHaveAttribute("target", "_blank");
  await expect(original).toHaveAttribute("rel", "noopener noreferrer");
  await card.getByRole("button", { name: /^Salvar / }).click();
  await expect(
    card.getByRole("button", { name: /^Remover dos salvos / }),
  ).toHaveAttribute("aria-pressed", "true");
  await page.reload();
  await expect(
    card.getByRole("button", { name: /^Remover dos salvos / }),
  ).toHaveAttribute("aria-pressed", "true");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});

for (const count of [2, 12, 24, 100]) {
  test(`Radar com ${count} referências, paginação e detalhes preservados`, async ({
    page,
  }) => {
    const { calls } = await mockApi(page, count);
    await page.goto("/");
    const cards = page.getByTestId("radar-card");
    await expect(cards).toHaveCount(Math.min(50, count));
    const initialRequests = calls.filter((c) => c === "GET /api/feed").length;
    if (count > 50) {
      await page
        .getByRole("button", { name: "Carregar mais matérias" })
        .click();
      await expect(cards).toHaveCount(count);
    }
    expect(calls.filter((c) => c === "GET /api/feed")).toHaveLength(
      initialRequests + (count > 50 ? 1 : 0),
    );
    const title = cards.last().locator(".radar-title");
    await title.click();
    const detail = page.getByRole("dialog");
    await expect(detail).toBeVisible();
    await detail.getByRole("button", { name: "Fechar detalhes" }).click();
    await expect(title).toBeFocused();
  });
}

test("Favorito, leitura, coleção, nota, seleção independente e prompt", async ({
  page,
}) => {
  await mockApi(page);
  await page.goto("/");
  const card = page.getByTestId("radar-card").first();
  await card.getByRole("button", { name: /^Salvar / }).click();
  await card.locator(".radar-title").click();
  const detail = page.getByRole("dialog");
  await detail.getByRole("button", { name: "Enviar para a Oficina" }).click();
  await expect(
    detail.getByRole("button", { name: "Remover da Oficina" }),
  ).toBeVisible();
  await detail
    .getByRole("button", { name: "Marcar lido", exact: true })
    .click();
  await expect(
    detail.getByRole("button", { name: "Marcar não lido" }),
  ).toBeVisible();
  await detail.getByRole("button", { name: "Fechar detalhes" }).click();
  await page.getByRole("button", { name: "Salvos", exact: true }).click();
  await expect(page.locator(".content-card")).toHaveCount(1);
  await page.getByLabel("Nome da nova coleção").fill("TESTE Projeto");
  await page
    .getByRole("button", { name: "Criar coleção", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "TESTE Projeto", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Todos os salvos", exact: true })
    .click();
  await page
    .getByRole("combobox", { name: /Adicionar TESTE.*à coleção/ })
    .click();
  await page
    .getByRole("option", { name: "TESTE Projeto", exact: true })
    .click();
  await page
    .getByRole("button", { name: "TESTE Projeto", exact: true })
    .click();
  await expect(page.locator(".content-card")).toHaveCount(1);
  await page.getByRole("button", { name: "Editar nota pessoal" }).click();
  await page.getByLabel("Texto da nota pessoal").fill("TESTE nota");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("dialog")).toBeVisible();
  expect(
    await page
      .getByRole("dialog")
      .evaluate((dialog) => dialog.contains(document.activeElement)),
  ).toBe(true);
  await page.getByRole("button", { name: "Salvar nota", exact: true }).click();
  await expect(page.locator(".saved-note")).toContainText("TESTE nota");
  await page.getByRole("button", { name: "Oficina", exact: true }).click();
  await page
    .getByLabel("Objetivo da publicação", { exact: false })
    .fill("TESTE proposta editorial");
  await page.getByRole("button", { name: "Gerar prompt com 1 fonte" }).click();
  await expect(page.getByLabel("Prompt gerado")).toHaveValue(
    /TESTE — prompt isolado/,
  );
  await page
    .getByRole("button", { name: "Voltar e editar parâmetros" })
    .click();
  await expect(
    page.getByLabel("Objetivo da publicação", { exact: false }),
  ).toHaveValue("TESTE proposta editorial");
});

test("Jarvis: contexto real, uma sugestão, preferências e desativação persistentes", async ({
  page,
}) => {
  await mockApi(page);
  await page.goto("/");
  await expect(page.locator(".jarvis-hint")).toHaveCount(0);
  await page
    .getByRole("button", { name: "Jarvis Seu próximo caminho" })
    .click();
  await page.getByText("Preferências e contexto", { exact: true }).click();
  await page.getByLabel("Receber sugestões espontâneas").uncheck();
  await page
    .getByRole("button", { name: "Minimizar Jarvis", exact: true })
    .click();
  await expect(page.locator(".jarvis-panel")).toHaveCount(0);
  await page
    .getByRole("button", { name: "Jarvis Seu próximo caminho" })
    .click();
  await page.getByText("Preferências e contexto", { exact: true }).click();
  await page
    .getByRole("button", { name: "Desativar Jarvis", exact: true })
    .click();
  await expect(
    page.getByText("Jarvis desativado", { exact: true }),
  ).toBeVisible();
  await page.reload();
  await expect(
    page.getByText("Jarvis desativado", { exact: true }),
  ).toBeVisible();
  await expect(page.locator(".jarvis-hint")).toHaveCount(0);
  await page.getByRole("button", { name: "Reativar Jarvis" }).click();
  await page
    .getByRole("button", { name: "Jarvis Seu próximo caminho" })
    .click();
  await page.getByText("Preferências e contexto", { exact: true }).click();
  await expect(
    page.getByLabel("Receber sugestões espontâneas"),
  ).not.toBeChecked();
  await page.getByRole("button", { name: "Curadoria", exact: true }).click();
  await page
    .getByRole("button", { name: "Fila de revisão", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Fila de revisão", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
});

test("Saúde do Ecossistema e Pesquisa Orgânica no celular", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockApi(page, 0);
  let healthUpdates = 0;
  let searchUpdates = 0;
  let analyticsReads = 0;
  const now = new Date().toISOString();
  await page.route(/\/api\/ecosystem\/health(?:\/refresh)?$/, async (route) => {
    const refresh = route.request().method() === "POST";
    if (refresh) healthUpdates++;
    await route.fulfill({
      json: {
        enabled: true,
        nextRefresh: null,
        stale: false,
        snapshot: refresh
          ? {
              checkedAt: now,
              metrics: [
                {
                  id: "d1-reads",
                  label: "Leituras D1",
                  scope: "Lastro",
                  unit: "linhas",
                  value: 100,
                  limit: 1000,
                  detail: "Cloudflare",
                },
                {
                  id: "worker-cpu",
                  label: "CPU Workers",
                  scope: "Lastro",
                  unit: "ms",
                  value: null,
                  limit: null,
                  detail: "Sem amostra",
                },
              ],
              events: [
                {
                  id: "crm-sync",
                  label: "Leitura de campanhas do CRM",
                  state: "healthy",
                  detail: "Última leitura de dados concluída.",
                  at: now,
                },
              ],
              items: [
                {
                  id: "assets",
                  label: "Arquivos estáticos",
                  kind: "service",
                  state: "healthy",
                  detail: "Disponível.",
                },
                {
                  id: "catalogue",
                  label: "Catálogo do Studio",
                  state: "warning",
                  kind: "integration",
                  detail: "Sincronização atrasada.",
                  href: "/publicacoes",
                  pending: 2,
                  failures: 0,
                },
                {
                  id: "tasks-studio",
                  label: "Oficina → Studio",
                  state: "failed",
                  kind: "integration",
                  detail:
                    "Há tarefas com falha. Abra Publicações para consultar ou retentar.",
                  href: "/publicacoes",
                  lastAttempt: now,
                  failures: 1,
                },
                {
                  id: "portfolio",
                  label: "Blog e Portfólio",
                  state: "unknown",
                  kind: "service",
                  detail:
                    "Sem operação autenticada recente para confirmar a disponibilidade.",
                },
                {
                  id: "drive",
                  label: "Google Drive do Jarvis",
                  state: "disabled",
                  kind: "integration",
                  detail: "Integração desativada.",
                },
              ],
            }
          : null,
      },
    });
  });
  await page.route("**/api/analytics/overview?**", (route) => {
    analyticsReads++;
    const totals = {
      activeUsers: 15,
      sessions: 20,
      screenPageViews: 25,
      engagementRate: 0.5,
      userEngagementDuration: 120,
    };
    return route.fulfill({
      json: {
        version: "analytics-1.0",
        propertyId: "test",
        status: "available",
        data: {
          range: { start: "2026-11-01", end: "2026-11-07" },
          reports: [
            {
              dimension: "total",
              rows: [totals],
              rowCount: 1,
              limited: false,
              privacyFiltered: false,
            },
            {
              dimension: "date",
              rows: [
                { ...totals, date: "20261101", sessions: 5 },
                { ...totals, date: "20261103", sessions: 15 },
              ],
              rowCount: 2,
              limited: false,
              privacyFiltered: false,
            },
          ],
        },
        error: null,
        freshness: { fetchedAt: now, nextAttemptAt: null, stale: false },
      },
    });
  });
  await page.route(
    /\/api\/analytics\/search-console(?:\/refresh)?\?days=/,
    async (route) => {
      const refresh = route.request().method() === "POST";
      if (refresh) searchUpdates++;
      const total = {
        clicks: 34,
        impressions: 900,
        ctr: 0.0378,
        position: 8.4,
      };
      await route.fulfill({
        json: {
          status: refresh ? "available" : "pending",
          property: "sc-domain:marioserafim.com.br",
          fetchedAt: refresh ? now : null,
          nextAttemptAt: null,
          stale: false,
          error: null,
          data: refresh
            ? {
                range: { start: "2026-10-07", end: "2026-11-03" },
                previousRange: { start: "2026-09-09", end: "2026-10-06" },
                total,
                previous: null,
                daily: [],
                pages: [],
                queries: [],
                queryOpportunities: [],
                opportunities: [],
                ga4: "unavailable",
              }
            : null,
        },
      });
    },
  );
  await page.goto("/saude");
  await expect(
    page.getByText("Aguardando o primeiro diagnóstico."),
  ).toBeVisible();
  await page.getByRole("button", { name: "Atualizar diagnóstico" }).click();
  await expect(page.getByText("Sincronização atrasada.")).toBeVisible();
  expect(healthUpdates).toBe(1);
  const attention = page.getByRole("region", {
    name: "Precisa da sua atenção",
  });
  await expect(page.getByText("Há falhas para resolver")).toBeVisible();
  await expect(attention.getByRole("article").first()).toContainText(
    "Oficina → Studio",
  );
  await expect(attention.getByRole("article")).toHaveCount(2);
  await expect(
    page.getByRole("region", { name: "Funcionando normalmente" }),
  ).toContainText("Arquivos estáticos");
  await expect(
    page.getByRole("region", { name: "Sem dados ou desativados" }),
  ).toContainText("Blog e Portfólio");
  await expect(
    page.getByRole("region", { name: "Sem dados ou desativados" }),
  ).toContainText("Google Drive do Jarvis");
  await expect(
    page.getByRole("region", { name: "Mudanças recentes" }),
  ).toContainText("Funcionamento confirmado");
  await expect(page.getByRole("meter", { name: /Leituras D1/ })).toBeHidden();
  const advanced = page.locator(".health-infrastructure > summary");
  await advanced.press("Enter");
  await expect(page.getByRole("meter", { name: /Leituras D1/ })).toHaveCount(1);
  await expect(page.getByText("Uma métrica está sem dados.")).toBeVisible();
  await expect(page.getByText("CPU Workers")).toHaveCount(0);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await attention
    .getByRole("button", { name: "Ver tarefas com falha" })
    .click();
  await expect(page).toHaveURL(/\/publicacoes$/);
  await mockIntelligenceApi(page);
  await page.goto("/analytics");
  await expect(page).toHaveURL(/\/inteligencia$/);
  const intelligence = page.getByRole("region", { name: "Inteligência" });
  await expect(intelligence.getByRole("heading", { name: "Visão geral" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Busca orgânica" })).toBeVisible();
  expect(analyticsReads).toBe(0);
  expect(searchUpdates).toBe(0);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByRole("button", { name: "Ativar tema claro" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await expect(
    intelligence.getByRole("heading", { name: "Visão geral" }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});

test("Login e erro recuperável de rede", async ({ page }) => {
  await mockApi(page, 0, false);
  await page.goto("/");
  await page.getByLabel("Senha de acesso").fill("TESTE-SENHA-SEM-VALOR");
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(
    page.getByText("Nenhuma referência disponível no momento."),
  ).toBeVisible();
  await page.route("**/api/feed?**", (route) =>
    route.fulfill({
      status: 503,
      json: {
        error: {
          code: "TEST",
          message: "TESTE falha de rede",
          requestId: "TEST",
        },
      },
    }),
  );
  await page.getByRole("button", { name: "Atualizar", exact: true }).click();
  await expect(
    page.getByText("Não foi possível carregar as referências."),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Tentar novamente", exact: false }),
  ).toBeVisible();
});

for (const [width, height] of [
  [1440, 900],
  [1366, 768],
  [768, 1024],
  [390, 844],
  [320, 720],
])
  test(`Responsivo ${width}x${height}, teclado e movimento reduzido`, async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await mockApi(page);
    await page.goto("/");
    await expect(page.getByTestId("radar-card")).toHaveCount(24);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.getByTestId("radar-card").first().scrollIntoViewIfNeeded();
    const first = await page.getByTestId("radar-card").first().boundingBox();
    expect(first!.y).toBeLessThan(height);
    if (width === 1440 || width === 390)
      await page.screenshot({
        path: `.wrangler/visual-check/for-you-2-${width}-dark.png`,
        fullPage: false,
      });
    await page.keyboard.press("Tab");
    await expect(
      page.getByRole("link", { name: "Ir para o conteúdo" }),
    ).toBeFocused();

    await page
      .getByRole("button", { name: /^Salvar / })
      .first()
      .click();
    await page
      .getByTestId("radar-card")
      .first()
      .locator(".radar-title")
      .click();
    const detail = page.getByRole("dialog");
    await detail.getByRole("button", { name: "Enviar para a Oficina" }).click();
    await expect(
      detail.getByRole("button", { name: "Remover da Oficina" }),
    ).toBeVisible();
    await detail.getByRole("button", { name: "Fechar detalhes" }).click();
    for (const area of ["Salvos", "Oficina", "Curadoria", "Publicações"]) {
      if (width <= 390)
        await page.getByRole("button", { name: "Abrir menu" }).click();
      await page.getByRole("button", { name: area, exact: true }).click();
      if (area === "Oficina")
        await expect(
          page.getByLabel("Objetivo da publicação", { exact: false }),
        ).toBeVisible();
      if (area === "Curadoria")
        await expect(
          page.getByRole("button", { name: "Fila de revisão", exact: true }),
        ).toBeVisible();
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
    }
    expect(errors).toEqual([]);
  });

test("Temas: paleta medida, contraste, ausência de verde e persistência", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mockApi(page);
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  for (const theme of ["dark", "light"]) {
    if (theme === "light")
      await page.getByRole("button", { name: "Ativar tema claro" }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    const palette = await page.evaluate(() => {
      const root = getComputedStyle(document.documentElement);
      const green = [...document.querySelectorAll("*")]
        .filter((e) => e.getClientRects().length)
        .flatMap((e) => {
          const style = getComputedStyle(e);
          return [style.color, style.backgroundColor, style.borderColor].filter(
            (v) => {
              const c = v.match(/[\d.]+/g)?.map(Number);
              return (
                c &&
                c.length >= 3 &&
                (c.length < 4 || c[3] > 0) &&
                c[1] > c[0] + 8 &&
                c[1] > c[2] + 5
              );
            },
          );
        });
      return {
        accent: root.getPropertyValue("--accent").trim(),
        paper: root.getPropertyValue("--paper").trim(),
        ink: root.getPropertyValue("--ink").trim(),
        muted: root.getPropertyValue("--muted").trim(),
        surface: root.getPropertyValue("--surface").trim(),
        green,
      };
    });
    expect(palette.accent).toBe("#e50914");
    expect(palette.green).toEqual([]);
    const luminance = (hex: string) => {
      const raw = hex.replace("#", "");
      const c = raw.length === 3 ? [...raw].map((v) => v + v).join("") : raw;
      return [0, 2, 4]
        .map((i) => parseInt(c.slice(i, i + 2), 16) / 255)
        .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
        .reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
    };
    const contrast = (a: string, b: string) => {
      const x = luminance(a),
        y = luminance(b);
      return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
    };
    expect(contrast(palette.ink, palette.paper)).toBeGreaterThan(4.5);
    expect(contrast(palette.muted, palette.surface)).toBeGreaterThan(4.5);
    if (theme === "light") {
      await page.waitForTimeout(500);
    }
    if (theme === "light")
      await page.screenshot({
        path: ".wrangler/visual-check/stage04-3-1440-light.png",
      });
  }
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
});

test("Movimento: órbitas reais, intensidade persistente e preferência do sistema", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await mockApi(page);
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("data-motion", "full");
  const orbit = page.locator(".jarvis-toggle .jarvis-orbit").first();
  const before = await orbit.evaluate((e) => getComputedStyle(e).transform);
  await page.waitForTimeout(150);
  expect(await orbit.evaluate((e) => getComputedStyle(e).transform)).not.toBe(
    before,
  );
  await selectMenu(page, "Intensidade de movimento", "Movimento desativado");
  await expect(page.locator("html")).toHaveAttribute("data-motion", "off");
  expect(
    await page.evaluate(
      () =>
        document.getAnimations().filter((a) => a.playState === "running")
          .length,
    ),
  ).toBe(0);
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-motion", "off");
  await selectMenu(page, "Intensidade de movimento", "Movimento reduzido");
  expect(await orbit.evaluate((e) => getComputedStyle(e).animationName)).toBe(
    "none",
  );
  await selectMenu(page, "Intensidade de movimento", "Movimento completo");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(page.locator("html")).toHaveAttribute("data-motion", "reduced");
  expect(await orbit.evaluate((e) => getComputedStyle(e).animationName)).toBe(
    "none",
  );
});

for (const width of [1440, 768, 390])
  test(`Jarvis ${width}: faixa segura, painel sem cobrir conteúdo e seleção`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await mockApi(page);
    await page.goto("/");
    await page
      .getByTestId("radar-card")
      .first()
      .locator(".radar-title")
      .click();
    const detail = page.getByRole("dialog");
    await detail.getByRole("button", { name: "Enviar para a Oficina" }).click();
    await expect(
      detail.getByRole("button", { name: "Remover da Oficina" }),
    ).toBeVisible();
    await detail.getByRole("button", { name: "Fechar detalhes" }).click();
    const overlaps = (
      a: { x: number; y: number; width: number; height: number },
      b: { x: number; y: number; width: number; height: number },
    ) =>
      a.x < b.x + b.width &&
      a.x + a.width > b.x &&
      a.y < b.y + b.height &&
      a.y + a.height > b.y;
    const main = await page.locator("#main").boundingBox(),
      toggle = await page.locator(".jarvis-toggle").boundingBox(),
      selection = await page.locator(".selection-bar").boundingBox();
    expect(overlaps(main!, toggle!)).toBe(false);
    expect(overlaps(selection!, toggle!)).toBe(false);
    await page
      .getByRole("button", { name: "Jarvis Seu próximo caminho" })
      .click();
    await expect(
      page.getByRole("region", { name: "Painel Jarvis" }),
    ).toBeVisible();
    const chatBox = await page.locator(".jarvis-panel").boundingBox();
    expect(chatBox!.x).toBeGreaterThanOrEqual(0);
    expect(chatBox!.y).toBeGreaterThanOrEqual(0);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.keyboard.press("Escape");
    await expect(page.locator(".jarvis-panel")).toHaveCount(0);
    await expect(page.locator(".jarvis-toggle")).toBeFocused();
  });

test("Radar abre detalhes de um cartão, mantém procedência e retorna o foco", async ({
  page,
}) => {
  await mockApi(page);
  await page.goto("/");
  const cards = page.getByTestId("radar-card");
  await expect(cards).toHaveCount(24);
  const first = cards.first().locator(".radar-title");
  await first.click();
  const detail = page.getByRole("dialog");
  await expect(detail.getByRole("heading")).toContainText("TESTE 1");
  await detail.getByText("Metadados e procedência").click();
  await expect(detail.getByText("Assuntos", { exact: true })).toBeVisible();
  await expect(
    detail.getByRole("link", { name: "Ler original" }),
  ).toHaveAttribute("href", /^https:/);
  await page.keyboard.press("Escape");
  await expect(detail).not.toBeVisible();
  await expect(first).toBeFocused();
});

test("Pulso do Radar mostra a última atualização e mantém o acervo após recarregar", async ({
  page,
}) => {
  const { calls } = await mockApi(page);
  await page.goto("/");
  await expect(page.locator(".radar-pulse")).toContainText("Atualizado em");
  await expect(page.getByTestId("radar-card")).toHaveCount(24);
  const initialRequests = calls.filter(
    (call) => call === "GET /api/radar/status",
  ).length;
  await page.reload();
  await expect(page.locator(".radar-pulse")).toContainText("Atualizado em");
  await expect(page.getByTestId("radar-card")).toHaveCount(24);
  expect(
    calls.filter((call) => call === "GET /api/radar/status").length,
  ).toBeGreaterThan(initialRequests);
});

test("Busca do Radar funciona por teclado e mantém o recorte no celular", async ({
  page,
}) => {
  await mockApi(page);
  await page.goto("/");
  await page.setViewportSize({ width: 390, height: 844 });
  const search = page.locator("#global-search");
  await search.focus();
  await search.fill("Tipografia");
  await search.press("Enter");
  await expect(
    page.getByText("Resultados para", { exact: false }),
  ).toContainText("Tipografia");
  await expect(page.getByTestId("radar-card")).toHaveCount(12);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.getByRole("button", { name: "Limpar pesquisa" }).click();
  await expect(search).toBeFocused();
  await expect(page.getByTestId("radar-card")).toHaveCount(24);
});

for (const viewport of [
  { width: 1440, height: 900, theme: "dark" },
  { width: 390, height: 844, theme: "light" },
  { width: 568, height: 320, theme: "dark" },
]) {
  test(`Acessos rápidos: nova aba e sessão preservada em ${viewport.width}px`, async ({
    page,
    context,
  }) => {
    await page.setViewportSize(viewport);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.addInitScript(
      (theme) => localStorage.setItem("lastro:theme", theme),
      viewport.theme,
    );
    const { calls } = await mockApi(page);
    await context.route(
      /^https:\/\/(marioserafim\.com\.br|studio\.marioserafim\.com\.br)\//,
      (route) =>
        route.fulfill({
          contentType: "text/html",
          body: "<title>Destino externo</title>",
        }),
    );
    await page.goto("/");
    await expect(page.getByTestId("radar-card")).toHaveCount(24);
    if (viewport.width <= 620)
      await page
        .getByRole("button", { name: "Abrir menu", exact: true })
        .click();
    const shortcuts = page.getByRole("group", {
      name: "Acessos rápidos",
      exact: true,
    });
    await expect(shortcuts).toBeVisible();
    const initialUrl = page.url();
    const initialMutations = calls.filter((call) => !call.startsWith("GET "));
    for (const [name, url] of [
      ["Portfólio", "https://marioserafim.com.br/"],
      ["Novo artigo", "https://studio.marioserafim.com.br/"],
    ]) {
      const link = shortcuts.getByRole("link", {
        name: `${name} (abre em nova aba)`,
        exact: true,
      });
      await link.scrollIntoViewIfNeeded();
      await page.keyboard.press("Tab");
      await link.focus();
      await expect(link).toBeFocused();
      await expect(link).toHaveCSS("outline-style", "solid");
      await expect(link).toHaveAttribute("target", "_blank");
      await expect(link).toHaveAttribute("rel", "noopener noreferrer");
      const bounds = await link.boundingBox();
      expect(bounds!.height).toBeGreaterThanOrEqual(
        viewport.width <= 620 ? 44 : 36,
      );
      expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(viewport.height);
      const position = await page
        .locator("#main")
        .evaluate((el) => el.scrollTop);
      const popupPromise = page.waitForEvent("popup");
      await link.press("Enter");
      const popup = await popupPromise;
      await popup.waitForLoadState();
      expect(popup.url()).toBe(url);
      expect(await popup.evaluate(() => window.opener === null)).toBe(true);
      await popup.close();
      expect(page.url()).toBe(initialUrl);
      expect(await page.locator("#main").evaluate((el) => el.scrollTop)).toBe(
        position,
      );
      await expect(page.getByTestId("radar-card")).toHaveCount(24);
    }
    expect(calls.filter((call) => !call.startsWith("GET "))).toEqual(
      initialMutations,
    );
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await mkdir(".wrangler/quick-access", { recursive: true });
    await page.screenshot({
      path: `.wrangler/quick-access/${viewport.width}.png`,
    });
  });
}

test.describe("Demonstração animada 04.3", () => {
  test.skip(
    !process.env.LASTRO_RECORD_DEMO,
    "Gravação opt-in; execute com LASTRO_RECORD_DEMO=1 e FFmpeg do Playwright instalado.",
  );
  test("gravar experiência real da interface com fixtures isoladas", async ({
    browser,
  }) => {
    test.setTimeout(90000);
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      reducedMotion: "no-preference",
      recordVideo: {
        dir: ".wrangler/motion-demo",
        size: { width: 1440, height: 900 },
      },
    });
    const page = await context.newPage();
    await mockApi(page);
    const video = page.video()!;
    await page.goto("http://127.0.0.1:5175/");
    await expect(page.getByTestId("radar-card")).toHaveCount(24);
    await page.waitForTimeout(1300);
    for (const index of [0, 1]) {
      await page.getByTestId("radar-card").nth(index).hover();
      await page.waitForTimeout(700);
    }
    await page
      .getByRole("button", { name: "Salvar referência", exact: true })
      .first()
      .click();
    for (let i = 0; i < 2; i++) {
      await page
        .getByRole("button", { name: "Selecionar para a Oficina", exact: true })
        .first()
        .click();
      await page.waitForTimeout(650);
    }
    await page.getByRole("button", { name: "Salvos", exact: true }).click();
    await page.waitForTimeout(850);
    await page.getByRole("button", { name: "Oficina", exact: true }).click();
    await page.waitForTimeout(900);
    await page.getByRole("button", { name: "For You", exact: true }).click();
    await page.waitForTimeout(900);
    await page
      .getByRole("button", { name: "Jarvis Seu próximo caminho" })
      .click();
    await page.waitForTimeout(1700);
    await page
      .getByRole("button", { name: "Minimizar Jarvis", exact: true })
      .click();
    await page.waitForTimeout(650);
    await page
      .getByRole("button", { name: "Surpreenda-me", exact: true })
      .click();
    await page.waitForTimeout(2200);
    await page.getByRole("combobox", { name: "Assunto", exact: true }).click();
    await page.waitForTimeout(900);
    await page
      .getByRole("combobox", { name: "Assunto", exact: true })
      .press("Escape");
    await page.getByRole("button", { name: "Ativar tema claro" }).click();
    await page.waitForTimeout(1200);
    await page.getByRole("button", { name: "Ver lista", exact: true }).click();
    await page.waitForTimeout(1100);
    await page.getByRole("button", { name: "Ver cards", exact: true }).click();
    await page.waitForTimeout(750);
    await page.getByRole("button", { name: "Ativar tema escuro" }).click();
    await page.waitForTimeout(1200);
    await page.close();
    await context.close();
    await video.saveAs("docs/examples/stage04-3-motion.webm");
  });
});

const ecosystemFixture = () => ({
  version: "ecosystem-1.0",
  enabled: false,
  freshness: { last_success: "2026-11-03T12:00:00Z", error: null },
  tasks: [
    {
      id: "historical",
      kind: "article",
      source_id: "artigo-historico",
      version: "sha",
      state: "intervention",
      error: "backlog_review",
      created_at: "2026-11-03T12:00:00Z",
      updated_at: "2026-11-03T12:00:00Z",
      next_at: 0,
    },
  ],
  studioDrafts: [],
  articles: [
    {
      slug: "agendado",
      title: "Artigo agendado",
      state: "scheduled",
      publish_at: "2026-11-04T13:00:00Z",
    },
  ],
  newsletters: [],
  withoutNewsletter: [],
  recommendations: {
    integrationAttention: [{ id: "historical" }],
    articleWithoutNewsletter: [],
    continueDraft: [],
    unusedReferences: [],
  },
});
for (const width of [1280, 390])
  test(`Ecossistema: snapshot, histórico, calendário e resumo em ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 850 });
    await mockApi(page, 2);
    const overview = ecosystemFixture();
    let approvals = 0;
    await page.route("**/api/integrations/**", async (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path.endsWith("/weekly"))
        return route.fulfill({
          json: {
            from: "2026-10-27T12:00:00Z",
            to: "2026-11-03T12:00:00Z",
            metrics: {
              approvedReferences: 0,
              researchPackages: 2,
              publishedArticles: null,
              pendingDrafts: null,
              preparedNewsletters: 0,
              integrationFailures: 0,
            },
          },
        });
      if (path.endsWith("/retry")) {
        approvals++;
        return route.fulfill({ json: { id: "historical", state: "pending" } });
      }
      return route.fulfill({ json: overview });
    });
    await page.goto("/publicacoes");
    await expect(
      page.getByRole("heading", { name: "Calendário editorial" }),
    ).toBeVisible();
    await expect(page.getByText("04/11/2026, 10:00").first()).toBeVisible();
    await expect(page.getByText("Indisponível", { exact: true })).toHaveCount(
      2,
    );
    expect(approvals).toBe(0);
    await page
      .getByRole("button", { name: "Aprovar rascunho para este artigo" })
      .click();
    expect(approvals).toBe(1);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page
      .getByRole("button", { name: "Jarvis", exact: false })
      .first()
      .click();
    await expect(page.getByLabel("Consultar o ecossistema")).toBeVisible();
    await page.getByRole("button", { name: "Minimizar Jarvis" }).click();
    await page.route("**/api/integrations/overview", (route) =>
      route.fulfill({ status: 503, json: { error: { message: "Offline" } } }),
    );
    await page.getByRole("button", { name: "Atualizar consulta" }).click();
    await expect(
      page.getByText("Integração indisponível.", { exact: false }),
    ).toBeVisible();
  });
test("Ecossistema: rascunho assíncrono preserva prompt e reutiliza vínculo", async ({
  page,
}) => {
  await mockApi(page, 2, true, false, false, true);
  const overview = ecosystemFixture();
  overview.tasks = [];
  let requests = 0;
  await page.route("**/api/integrations/overview", (route) =>
    route.fulfill({ json: overview }),
  );
  await page.route("**/api/research-packages/*/studio-draft", async (route) => {
    requests++;
    await route.fulfill({
      status: 202,
      json: { id: "draft-task", state: "pending", attempts: 0 },
    });
  });
  await page.goto("/");
  await page.getByTestId("radar-card").first().locator(".radar-title").click();
  await page.getByRole("button", { name: "Enviar para a Oficina" }).click();
  await expect(page.getByRole("dialog").getByRole("status")).toContainText(
    "Enviada para a Oficina.",
  );
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Oficina", exact: true }).click();
  await page
    .getByLabel("Objetivo da publicação", { exact: false })
    .fill("Título editorial");
  await page.getByRole("button", { name: "Gerar prompt com 1 fonte" }).click();
  await page
    .getByRole("button", { name: "Criar rascunho no Studio", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Criar rascunho no Studio", exact: true }),
  ).toBeDisabled();
  expect(requests).toBe(1);
  await expect(page.getByLabel("Prompt gerado")).toHaveValue(/TESTE/);
  await page.route("**/api/integrations/overview", (route) =>
    route.fulfill({
      json: {
        ...overview,
        studioDrafts: [
          {
            id: "draft",
            package_id: "TEST-PACKAGE",
            slug: "titulo",
            admin_url: "https://studio.marioserafim.com.br/editor/draft",
          },
        ],
      },
    }),
  );
  await page.getByRole("button", { name: "Consultar estado" }).click();
  await expect(
    page.getByRole("link", { name: "Abrir no Studio" }),
  ).toHaveAttribute("href", "https://studio.marioserafim.com.br/editor/draft");
});

for (const width of [1280, 390])
  test(`legacy opportunity alias redirects; private API and newsletters remain available at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await mockApi(page, 0);
    await mockIntelligenceApi(page);
    const item = {
      id: "12345678-1234-4234-8234-123456789012",
      name: "Contato sintético",
      email: "synthetic@example.invalid",
      whatsapp: "5511999999999",
      project_type: "Branding",
      area: "Design",
      budget: "A combinar",
      description: "Solicitação sintética para homologação privada.",
      received_at: "2026-11-01T12:00:00Z",
      status: "novo",
      notes: "",
      next_contact: null as string | null,
    };
    await page.route("**/api/opportunities**", async (route) => route.fulfill({ json: { items: [item] } }));
    await page.route("**/api/newsletters?*", (route) =>
      route.fulfill({
        json: {
          analytics: {
            status: "available",
            freshness: { fetchedAt: "2026-11-03T12:00:00Z", stale: false },
            error: null,
            data: {
              reports: [
                {
                  dimension: "sessionCampaignName",
                  rows: [
                    {
                      sessionCampaignName: "edicao-sintetica",
                      sessions: 2,
                      screenPageViews: 3,
                      engagementRate: 0.5,
                    },
                  ],
                },
                { dimension: "pagePath", rows: [] },
                { dimension: "date", rows: [] },
              ],
            },
          },
          crm: null,
        },
      }),
    );
    await page.goto("/oportunidades");
    await expect(page).toHaveURL(/\/inteligencia#conversao$/);
    await expect(page.getByRole("heading", { name: "Conversão" })).toBeVisible();
    const records = await page.evaluate(async () => (await fetch("/api/opportunities")).json()) as { items: unknown[] };
    expect(records.items).toHaveLength(1);
    await expect(page.getByText("Contato sintético")).toHaveCount(0);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    await page.goto("/newsletters");
    await expect(
      page.getByRole("heading", { name: "Comparar campanhas" }),
    ).toBeVisible();
    await expect(
      page.getByRole("rowheader", { name: "edicao-sintetica" }),
    ).toBeVisible();
    await expect(
      page.getByText("Informações do CRM indisponíveis."),
    ).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
  });

for (const width of [1280, 390])
  test(`Jarvis 2 answers, clarification and supervised navigation at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await mockApi(page, 0);
    const preferences = {
      enabled: true,
      proactive: true,
      communication: "discreto",
      area: "for-you",
    };
    const notice = {
      id: "a".repeat(64),
      priority: 95,
      text: "Há uma oportunidade com acompanhamento atrasado.",
      changedAt: new Date().toISOString(),
      action: {
        kind: "opportunity.open",
        target: "12345678-1234-4234-8234-123456789012",
      },
    };
    let dismissed = false,
      questions = 0;
    await page.route("**/api/jarvis/**", async (route) => {
      const request = route.request(),
        path = new URL(request.url()).pathname,
        body = request.method() === "GET" ? {} : request.postDataJSON();
      let result: unknown = {};
      if (path.endsWith("/state"))
        result = {
          preferences,
          notices: dismissed ? [] : [notice],
          syncedAt: new Date().toISOString(),
          ai: { enabled: false, reason: "Modo determinístico" },
        };
      if (path.endsWith("/notices")) {
        if (body.operation === "dismiss") dismissed = true;
        result = { allowed: true };
      }
      if (path.endsWith("/preferences")) result = body;
      if (path.endsWith("/conversation") && request.method() !== "POST")
        return route.fulfill({ json: dialogueView });
      if (path.endsWith("/conversation")) {
        questions++;
        result = {
          conversation: { ...dialogueView, revision: body.revision + 1 },
          text:
            body.text === "as atrasadas"
              ? "Há uma oportunidade atrasada."
              : "Qual consulta deseja fazer?",
          source: "D1 · oportunidades",
          period: {
            label: "Estado atual",
            from: null,
            to: new Date().toISOString(),
            days: null,
          },
          syncedAt: new Date().toISOString(),
          incomplete: false,
          stale: false,
          ai: { enabled: false, reason: "Modo determinístico" },
          ...(body.text === "as atrasadas"
            ? { action: notice.action }
            : {
                choices: [
                  {
                    intent: "opportunities.overdue",
                    label: "Acompanhamentos atrasados",
                  },
                ],
              }),
        };
      }
      if (path.endsWith("/actions"))
        result = { navigation: "opportunities", action: notice.action };
      await route.fulfill({ json: result });
    });
    await mockIntelligenceApi(page);
    await page.route("**/api/opportunities", (route) =>
      route.fulfill({
        json: {
          items: [
            {
              id: notice.action.target,
              name: "Contato sintético",
              email: "synthetic@example.invalid",
              whatsapp: "",
              project_type: "Branding",
              area: "Design",
              budget: "",
              description: "Teste isolado de navegação supervisionada.",
              received_at: new Date().toISOString(),
              status: "novo",
              next_contact: null,
              notes: "",
            },
          ],
        },
      }),
    );
    await page.goto("/");
    await expect(page.getByText(notice.text).first()).toBeVisible();
    await expect(
      page.getByRole("region", { name: "Painel Jarvis" }),
    ).toHaveCount(0);
    await page
      .getByRole("button", { name: "Dispensar sugestão", exact: true })
      .click();
    await expect.poll(() => dismissed).toBe(true);
    await page
      .getByRole("button", { name: "Jarvis Seu próximo caminho", exact: true })
      .click();
    await page.getByLabel("Consultar o ecossistema").fill("oportunidades");
    await page.getByRole("button", { name: "Enviar", exact: true }).click();
    await expect(
      page.getByText("Qual consulta deseja fazer?", { exact: true }),
    ).toBeVisible();
    await page.getByLabel("Consultar o ecossistema").fill("as atrasadas");
    await page.getByLabel("Consultar o ecossistema").press("Enter");
    await expect(
      page.getByText("Há uma oportunidade atrasada.", { exact: true }),
    ).toBeVisible();
    expect(questions).toBe(2);
    await page
      .getByRole("button", { name: "Revisar ação", exact: true })
      .click();
    await expect(page).toHaveURL(/\/inteligencia#conversao$/);
    await expect(page.getByRole("heading", { name: "Conversão" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Oportunidades", exact: true })).toHaveCount(0);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  });

test("Jarvis defers balloons while editing and shares initial state requests", async ({
  page,
}) => {
  await mockApi(page, 0);
  let states = 0,
    shown = 0;
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/jarvis/**", async (route) => {
    if (route.request().url().endsWith("/conversation"))
      return route.fulfill({ json: dialogueView });
    if (route.request().method() === "GET") {
      states++;
      await gate;
      await route.fulfill({
        json: {
          preferences: {
            enabled: true,
            proactive: true,
            communication: "formal",
            area: "for-you",
          },
          notices: [
            {
              id: "b".repeat(64),
              priority: 90,
              text: "Há um pedido de orçamento aguardando atendimento.",
              changedAt: new Date().toISOString(),
              action: { kind: "opportunity.open" },
            },
          ],
          syncedAt: new Date().toISOString(),
          ai: { enabled: false, reason: "Modo determinístico" },
        },
      });
    } else {
      shown++;
      await route.fulfill({ json: { allowed: true } });
    }
  });
  await page.goto("/");
  await page.locator("#global-search").fill("trabalho em andamento");
  release();
  await page
    .getByRole("button", { name: "Jarvis Seu próximo caminho" })
    .click();
  await expect(page.getByLabel("Consultar o ecossistema")).toBeVisible();
  expect(states).toBe(1);
  expect(shown).toBe(0);
  await expect(
    page.getByRole("button", { name: "Dispensar sugestão" }),
  ).toHaveCount(0);
});

for (const width of [1280])
  test(`Jarvis conversation keyboard, errors, clearing and logout ${width}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await mockApi(page, 0);
    let queries: string[] = [];
    let fail = true;
    let hold = false;
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => {
      release = r;
    });
    await page.route("**/api/jarvis/**", async (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path.endsWith("/state"))
        return route.fulfill({
          json: {
            preferences: {
              enabled: true,
              proactive: false,
              communication: "formal",
              area: "for-you",
            },
            notices: [],
            syncedAt: new Date().toISOString(),
            ai: { enabled: false, reason: "Determinístico" },
          },
        });
      if (path.endsWith("/conversation") && route.request().method() !== "POST")
        return route.fulfill({ json: dialogueView });
      if (path.endsWith("/conversation")) {
        const body = route.request().postDataJSON();
        queries.push(body.text);
        if (hold) await gate;
        if (fail) {
          fail = false;
          await route.fulfill({ status: 503, json: { error: "unavailable" } });
          return;
        }
        try {
          await route.fulfill({
            json: {
              conversation: { ...dialogueView, revision: body.revision + 1 },
              text: "Há duas oportunidades aguardando acompanhamento.",
              action: { kind: "article.open", target: "teste" },
              source: "D1 · oportunidades",
              period: { label: "Estado atual" },
              syncedAt: "2026-11-03T20:00:00Z",
              incomplete: false,
              stale: false,
              ai: { enabled: false, reason: "Determinístico" },
            },
          });
        } catch {}
        return;
      }
      await route.fulfill({
        json: path.endsWith("/actions")
          ? {
              navigation: "publications",
              url: "https://marioserafim.com.br/blog/teste",
            }
          : { allowed: true },
      });
    });
    await page.goto("/");
    await page
      .getByRole("button", { name: "Jarvis Seu próximo caminho" })
      .click();
    const input = page.getByLabel("Consultar o ecossistema");
    await expect(input).toBeFocused();
    await input.fill("primeira linha");
    await input.press("Shift+Enter");
    await input.press("x");
    await expect(input).toHaveValue("primeira linha\nx");
    expect(queries.length).toBe(0);
    await input.press("Enter");
    await expect(
      page.getByText(
        "A consulta está indisponível. Nenhuma ação foi executada.",
      ),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "Tentar novamente", exact: true })
      .click();
    await expect(
      page.getByText("Há duas oportunidades aguardando acompanhamento."),
    ).toBeVisible();
    await expect(
      page.getByText("D1 · oportunidades · Estado atual"),
    ).toBeVisible();
    expect(queries.length).toBe(2);
    await page.screenshot({ path: `.wrangler/jarvis-chat-${width}.png` });
    await page
      .getByRole("button", { name: "Revisar ação", exact: true })
      .click();
    await expect(
      page.getByRole("link", { name: "Abrir destino revisado ↗" }),
    ).toHaveAttribute("href", "https://marioserafim.com.br/blog/teste");
    await page.getByRole("button", { name: "Limpar conversa" }).click();
    await expect(
      page.getByText("Há duas oportunidades aguardando acompanhamento."),
    ).toHaveCount(0);
    await expect(input).toBeFocused();
    hold = true;
    await input.fill("consulta privada pendente");
    await input.press("Enter");
    await expect(page.locator(".jarvis-loading[role=status]")).toContainText(
      "Consultando",
    );
    await page.getByRole("button", { name: "Sair", exact: true }).click();
    release();
    await expect(page.getByLabel("Senha de acesso")).toBeVisible();
    await expect(page.getByText("consulta privada pendente")).toHaveCount(0);
  });

test("Jarvis clears private conversation when the session expires", async ({
  page,
}) => {
  await mockApi(page, 0);
  await page.route("**/api/jarvis/**", async (route) => {
    if (
      route.request().url().endsWith("/conversation") &&
      route.request().method() === "GET"
    )
      return route.fulfill({ json: dialogueView });
    if (route.request().method() === "GET")
      await route.fulfill({
        json: {
          preferences: {
            enabled: true,
            proactive: false,
            communication: "formal",
            area: "for-you",
          },
          notices: [],
          syncedAt: new Date().toISOString(),
          ai: { enabled: false },
        },
      });
    else await route.fulfill({ status: 401, json: { error: "unauthorized" } });
  });
  await page.goto("/");
  await page
    .getByRole("button", { name: "Jarvis Seu próximo caminho" })
    .click();
  await page
    .getByLabel("Consultar o ecossistema")
    .fill("consulta confidencial da sessão");
  await page.getByLabel("Consultar o ecossistema").press("Enter");
  await expect(page.getByLabel("Senha de acesso")).toBeVisible();
  await expect(page.getByText("consulta confidencial da sessão")).toHaveCount(
    0,
  );
  await expect(page.getByRole("log")).toHaveCount(0);
});
for (const width of [1440, 1280, 390])
  test(`Jarvis social local and stable layout ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await mockApi(page, 0);
    let queries = 0;
    await page.route("**/api/jarvis/**", async (route) => {
      if (
        route.request().url().endsWith("/conversation") &&
        route.request().method() !== "POST"
      )
        return route.fulfill({ json: dialogueView });
      if (route.request().url().endsWith("/conversation")) {
        const body = route.request().postDataJSON();
        const social = socialAnswer(body.text, body.revision, "discreto");
        if (social)
          return route.fulfill({
            json: {
              ...social,
              conversation: { ...dialogueView, revision: body.revision + 1 },
            },
          });
        queries++;
        await route.fulfill({
          json: {
            conversation: { ...dialogueView, revision: body.revision + 1 },
            text: "Uma consulta operacional.",
            source: "D1",
            period: {
              label: "Estado atual",
              from: null,
              to: new Date().toISOString(),
              days: null,
            },
            syncedAt: null,
            incomplete: true,
            stale: false,
            ai: { enabled: false, reason: "Teste" },
          },
        });
      } else
        await route.fulfill({
          json: {
            preferences: {
              enabled: true,
              proactive: false,
              communication: "discreto",
              area: "for-you",
            },
            notices: [],
            ai: { enabled: false, reason: "Teste" },
          },
        });
    });
    await page.goto("/");
    await page
      .getByRole("button", { name: "Jarvis Seu próximo caminho", exact: true })
      .click();
    const input = page.getByLabel("Consultar o ecossistema");
    await expect(input).toBeFocused();
    await page.locator(".jarvis-chat").evaluate(async (el) => {
      await Promise.all(
        el.getAnimations().map((a) => a.finished.catch(() => {})),
      );
    });
    const heading = page.locator(".jarvis-chat .jarvis-heading");
    const before = await heading.boundingBox();
    const composer = await input.boundingBox();
    let bodyCount = 0;
    for (const text of [
      "olá Jarvis está por ai?",
      "Quem é você?",
      "Obrigado",
      "Até mais",
      "Oi",
      "Como vai?",
    ]) {
      await input.fill(text);
      await input.press("Enter");
      await expect(
        page.getByRole("button", { name: "Enviar", exact: true }),
      ).toBeDisabled();
      await expect
        .poll(() =>
          page
            .getByRole("article", { name: "Resposta do Jarvis", exact: true })
            .count(),
        )
        .toBeGreaterThan(bodyCount++);
    }
    await expect(
      page.getByRole("article", { name: "Resposta do Jarvis" }),
    ).toHaveCount(6);
    expect(queries).toBe(0);
    await expect(
      page.getByText("Sincronização:", { exact: false }),
    ).toHaveCount(0);
    expect((await heading.boundingBox())!.y).toBeCloseTo(before!.y, 0);
    expect((await input.boundingBox())!.y).toBeCloseTo(composer!.y, 0);
    await input.fill("Bom dia, Jarvis. Tenho clientes pendentes?");
    await input.press("Enter");
    await expect.poll(() => queries).toBe(1);
    await input.fill("x".repeat(500));
    await input.press("Enter");
    await expect.poll(() => queries).toBe(2);
    expect(
      await page.locator(".jarvis-chat").evaluate((el) =>
        [el, ...el.querySelectorAll("*")]
          .filter((e) => e.clientWidth > 0 && !e.classList.contains("sr-only"))
          .filter((e) => e.scrollWidth > e.clientWidth + 1)
          .map((e) => ({
            tag: e.tagName,
            class: e.className,
            width: e.clientWidth,
            scroll: e.scrollWidth,
          })),
      ),
    ).toEqual([]);
    await page.getByText("Preferências e contexto", { exact: true }).click();
    expect((await input.boundingBox())!.y).toBeCloseTo(composer!.y, 0);
    const log = page.getByRole("log");
    await log.focus();
    await page.keyboard.press("Home");
    await page.screenshot({ path: `.wrangler/jarvis-21-${width}.png` });
    await input.focus();
    await input.press("Escape");
    await expect(
      page.getByRole("button", {
        name: "Jarvis Seu próximo caminho",
        exact: true,
      }),
    ).toBeFocused();
  });

test("Jarvis Brain: selective memory management, correction, archive and exact deletion confirmation", async ({
  page,
}) => {
  await mockApi(page);
  let memories: any[] = [];
  await page.route("**/api/jarvis/drive", (route) =>
    route.fulfill({
      json: { enabled: false, connected: false, message: "Drive desativado." },
    }),
  );
  await page.route("**/api/jarvis/brain**", async (route) => {
    const request = route.request();
    if (request.method() === "GET") {
      const state = new URL(request.url()).searchParams.get("state");
      await route.fulfill({
        json: {
          memories: memories.filter((m) =>
            state ? m.state === state : m.state !== "arquivada",
          ),
        },
      });
    } else {
      const input = request.postDataJSON();
      if (request.method() === "POST")
        memories.push({
          ...input.draft,
          id: input.id,
          state: input.state,
          version: 1,
          createdAt: "2026-11-04T12:00:00Z",
          updatedAt: "2026-11-04T12:00:00Z",
          driveId: null,
          driveVersion: null,
          sync: "local",
        });
      else {
        const id = new URL(request.url()).pathname.split("/").pop();
        const memory = memories.find((m) => m.id === id);
        expect(input.version).toBe(memory.version);
        if (input.operation === "excluir") {
          expect(input.confirmation).toBe(`EXCLUIR ${id}`);
          memories = memories.filter((m) => m.id !== id);
        } else
          Object.assign(memory, input.draft ?? {}, {
            version: memory.version + 1,
            ...(input.operation === "arquivar" ? { state: "arquivada" } : {}),
          });
      }
      await route.fulfill({ json: memories.at(-1) ?? null });
    }
  });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/");
  await page
    .getByRole("button", { name: "Jarvis Seu próximo caminho" })
    .click();
  const memory = page.locator(".jarvis-memory");
  await memory.locator("summary").click();
  await expect(memory.getByText("Nenhuma memória neste filtro.")).toBeVisible();
  await memory
    .getByRole("button", { name: "Adicionar memória", exact: true })
    .click();
  await memory
    .getByRole("textbox", { name: "Título", exact: true })
    .fill("Direção do portfólio");
  await memory
    .getByRole("textbox", { name: "Resumo", exact: true })
    .fill("Usar identidade minimalista no portfólio.");
  await memory
    .locator(".jarvis-memory-form")
    .getByRole("combobox", { name: "Tipo", exact: true })
    .selectOption("decisao");
  await memory
    .locator(".jarvis-memory-form")
    .getByRole("combobox", { name: "Natureza", exact: true })
    .selectOption("fato");
  await memory
    .locator(".jarvis-memory-form")
    .getByRole("textbox", { name: "Projeto", exact: true })
    .fill("Portfólio");
  await memory
    .getByRole("button", { name: "Salvar memória confirmada", exact: true })
    .click();
  await expect(memory.locator("article")).toContainText(
    "Usar identidade minimalista",
  );
  await memory.getByRole("button", { name: "Corrigir", exact: true }).click();
  await memory
    .getByRole("textbox", { name: "Resumo", exact: true })
    .fill("Identidade minimalista aprovada; revisar na próxima fase.");
  await memory
    .getByRole("button", { name: "Salvar correção", exact: true })
    .click();
  await expect(memory.locator("article")).toContainText("versão 2");
  await page.screenshot({
    path: ".wrangler/jarvis-brain-desktop.png",
  });
  await memory.getByRole("button", { name: "Arquivar", exact: true }).click();
  await expect(memory.locator("article")).toHaveCount(0);
  await memory
    .getByRole("combobox", { name: "Estado", exact: true })
    .selectOption("arquivada");
  await memory
    .getByRole("button", { name: "Buscar / atualizar", exact: true })
    .click();
  await expect(memory.locator("article")).toContainText("arquivada");
  const id = memories[0].id;
  await memory.getByRole("button", { name: "Excluir", exact: true }).click();
  await expect(
    memory.getByRole("button", { name: "Confirmar exclusão", exact: true }),
  ).toBeDisabled();
  await memory.locator("form").last().getByRole("textbox").fill("sim");
  await expect(
    memory.getByRole("button", { name: "Confirmar exclusão", exact: true }),
  ).toBeDisabled();
  await memory
    .locator("form")
    .last()
    .getByRole("textbox")
    .fill(`EXCLUIR ${id}`);
  await memory
    .getByRole("button", { name: "Confirmar exclusão", exact: true })
    .click();
  await expect(memory.locator("article")).toHaveCount(0);
});

test("Jarvis Brain: revoked Google access preserves the authenticated Lastro chat", async ({
  page,
}) => {
  await mockApi(page);
  const m = {
    id: "12345678-1234-4234-8234-123456789099",
    type: "preferencia",
    certainty: "preferencia",
    title: "Preferência de teste",
    summary: "Usar humor seco.",
    keywords: [],
    project: null,
    origin: "Proprietário",
    state: "confirmada",
    version: 1,
    createdAt: "2026-11-04T12:00:00Z",
    updatedAt: "2026-11-04T12:00:00Z",
    driveId: "mock-drive-id",
    driveVersion: 1,
    sync: "sincronizada",
  };
  await page.route("**/api/jarvis/drive", (route) =>
    route.fulfill({
      json: { enabled: true, connected: true, message: "Teste de conexão." },
    }),
  );
  await page.route("**/api/jarvis/brain**", (route) =>
    route.request().url().includes("/document")
      ? route.fulfill({
          status: 401,
          json: {
            error: {
              code: "drive_authorization",
              message: "Reconecte o Drive.",
            },
          },
        })
      : route.fulfill({ json: { memories: [m] } }),
  );
  await page.goto("/");
  await page
    .getByRole("button", { name: "Jarvis Seu próximo caminho" })
    .click();
  const memory = page.locator(".jarvis-memory");
  await memory.locator("summary").click();
  await memory
    .getByRole("button", { name: "Ler documento", exact: true })
    .click();
  await expect(memory.getByRole("alert")).toHaveText("Reconecte o Drive.");
  await expect(
    memory.getByRole("button", {
      name: "Reconectar Google Drive",
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    page.getByRole("region", { name: "Painel Jarvis" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Sair", exact: true }),
  ).toBeVisible();
});

test("Radar 2: grade, 32 cards, triagem, detalhes e Oficina", async ({
  page,
}) => {
  await mockApi(page, 40, true, false, false, true);
  await page.route("https://api.mymemory.translated.net/**", (route) =>
    route.abort(),
  );
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/");
  const board = page.getByRole("region", {
    name: "Mesa editorial",
    exact: true,
  });
  await expect(board.getByTestId("radar-card")).toHaveCount(32);
  const first = board.getByTestId("radar-card").first();
  await first.getByLabel(/^Mais ações:/).click();
  await first
    .getByRole("button", { name: "Avaliar depois", exact: true })
    .click();
  await expect(board.locator('[data-triage="para_avaliar"]')).toHaveCount(1);
  await board
    .locator('[data-triage="para_avaliar"]')
    .getByRole("button", { name: /^Salvar / })
    .click();
  await expect(board.locator('[data-triage="favorito"]')).toHaveCount(1);
  await first.getByLabel(/^Mais ações:/).click();
  await first.getByRole("button", { name: "Descartar", exact: true }).click();
  await expect(board.locator('[data-triage="favorito"]')).toHaveCount(1);
  await expect(board.getByRole("status")).toContainText("Remova dos Favoritos");
  await page.reload();
  await expect(board.locator('[data-triage="favorito"]')).toHaveCount(1);
  await expect(board.getByRole("combobox")).toHaveCount(0);
  await expect(board.getByTestId("radar-card")).toHaveCount(32);
  const trigger = board
    .getByTestId("radar-card")
    .first()
    .getByRole("button")
    .first();
  const openedTitle = await trigger.innerText();
  await trigger.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.getByRole("button", { name: "Enviar para a Oficina" }).click();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).not.toBeVisible();
  await expect(
    board.getByRole("button", { name: openedTitle, exact: true }),
  ).toBeFocused();
  await mkdir(".wrangler/radar-country-mock", { recursive: true });
  await page.screenshot({
    path: ".wrangler/radar-country-mock/desktop-dark.png",
    fullPage: true,
  });
  await page.evaluate(() => (document.documentElement.dataset.theme = "light"));
  await page.screenshot({
    path: ".wrangler/radar-country-mock/desktop-light.png",
    fullPage: true,
  });
  await expect(board.locator(".radar-grid")).toBeVisible();
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(board).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBeTruthy();
});

test("Radar 2: falha da API e recuperação", async ({ page }) => {
  await mockApi(page, 24, true, false, false, true);
  let fail = true;
  await page.route("**/api/feed?**", (route) =>
    fail
      ? route.fulfill({
          status: 503,
          json: { error: { message: "Serviço indisponível" } },
        })
      : route.fallback(),
  );
  await page.goto("/");
  const board = page.getByRole("region", {
    name: "Mesa editorial",
    exact: true,
  });
  await expect(board.getByRole("alert")).toBeVisible();
  fail = false;
  await board.getByRole("button", { name: "Tentar novamente" }).click();
  await expect(board.getByTestId("radar-card")).toHaveCount(19);
});

test("Radar 2: favoritos sobrevivem à expiração e itens não favoritos podem ser descartados", async ({
  page,
}) => {
  await page.clock.install({ time: new Date() });
  await mockApi(page, 24, true, false, false, true);
  await page.goto("/");
  const board = page.getByRole("region", {
    name: "Mesa editorial",
    exact: true,
  });
  await expect(board.getByTestId("radar-card")).toHaveCount(19);
  const last = board.getByTestId("radar-card").last();
  await last.getByLabel(/^Mais ações:/).click();
  await last.getByRole("button", { name: "Descartar", exact: true }).click();
  await expect(board.getByTestId("radar-card")).toHaveCount(18);
  await board.getByRole("button", { name: "Desfazer descarte" }).click();
  await expect(board.getByTestId("radar-card")).toHaveCount(19);
  await board
    .getByTestId("radar-card")
    .first()
    .getByRole("button", { name: /^Salvar / })
    .click();
  await expect(board.locator('[data-triage="favorito"]')).toHaveCount(1);
  await page.clock.fastForward(9 * 86400000 + 60001);
  await expect(board.getByTestId("radar-card")).toHaveCount(1);
  const saved = board.getByTestId("radar-card").first();
  await saved.getByLabel(/^Mais ações:/).click();
  await saved.getByRole("button", { name: "Descartar", exact: true }).click();
  await expect(board.getByTestId("radar-card")).toHaveCount(1);
  await expect(board.getByRole("status")).toContainText("Remova dos Favoritos");
  await board
    .getByTestId("radar-card")
    .first()
    .getByRole("button", { name: /^Remover dos salvos / })
    .click();
  await expect(board.getByTestId("radar-card")).toHaveCount(0);
  await expect(board.getByRole("combobox")).toHaveCount(0);
});

test("Busca única no topo abre resultados no Radar sem controles de filtro", async ({
  page,
}) => {
  await mockApi(page, 24, true, false, false, true);
  await page.goto("/");
  const search = page.getByRole("searchbox", { name: "Buscar no Lastro" });
  await expect(search).toHaveCount(1);
  await expect(page.getByLabel("Filtros do Radar")).toHaveCount(0);
  await search.fill("TESTE 2");
  await search.press("Enter");
  await expect(
    page
      .getByRole("region", { name: "Mesa editorial" })
      .getByTestId("radar-card"),
  ).toHaveCount(6);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(search).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});

test("Fase 05C: Inteligência apresenta evidência sintética, revisão humana e alias em desktop/mobile", async ({ page }) => {
  await mockApi(page);
  let audienceReads = 0;
  let audienceRequested = "";
  const syntheticInsight = {
    id: "R01:ga4:fixture", ruleId: "R01", ruleVersion: "rules-1", maturity: "initial",
    evidenceIds: ["ga4:fixture", "ga4:fixture:totals"],
    periods: [{ start: "2026-11-30", end: "2026-12-06", timeZone: "America/Rio_Branco" }, { start: "2026-11-23", end: "2026-11-29", timeZone: "America/Rio_Branco" }],
    changed: "+50 sessões · 33,3%", interpretation: "As sessões cresceram acima do limiar definido para a janela comparada.",
    action: "Revise páginas e canais do período para localizar o contexto do aumento.",
    limitations: ["A variação é descritiva e não demonstra causalidade."], articleIds: [], keywordIds: [], briefId: null,
    evidence: { snapshotIds: ["ga4:fixture", "ga4:fixture:totals"], rowKeys: ["ga4:fixture:totals"],
      values: { current: 200, previous: 150, absoluteDelta: 50, relativeDelta: 0.3333 }, denominators: { previous: 150 },
      effectivePeriods: [{ start: "2026-11-30", end: "2026-12-06", timeZone: "America/Rio_Branco" }, { start: "2026-11-23", end: "2026-11-29", timeZone: "America/Rio_Branco" }],
      filters: { scope: "all", hostName: "marioserafim.com.br" }, strategyVersion: "fixture-strategy-v1",
      coverage: [{ id: "ga4:fixture", source: "ga4", state: "available", complete: true, truncated: false, privacy: false, sampled: false, rowCount: 1, returnedRows: 1, timeZone: "America/Rio_Branco", limitations: [] }] },
  };
  await page.route("**/api/intelligence/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/audience")) {
      audienceReads++;
      const dimension = new URL(route.request().url()).searchParams.get("dimension");
      return route.fulfill({ json: { state: "available", stale: false,
        items: [{ label: dimension === "city" ? "Fortaleza · BR" : "Organic Search", activeUsers: 5, sessions: 7, engagementRate: null, totalUsers: null }],
        coverage: { complete: dimension !== "city", omitted: dimension === "city" ? 1 : 0 },
      } });
    }
    if (path.endsWith("/refresh") && route.request().method() === "POST") {
      audienceRequested = route.request().postDataJSON().audience;
      return route.fulfill({ status: 202, json: { state: "pending", jobs: [{ source: "ga4", state: "pending" }] } });
    }
    if (path.endsWith("/decision") && route.request().method() === "POST") return route.fulfill({ json: { id: syntheticInsight.id, revision: 1, action: route.request().postDataJSON().action, decided_at: Date.now() } });
    if (path.endsWith("/overview")) return route.fulfill({ json: {
      version: "intelligence-1.0", generatedAt: "2026-12-09T12:00:00.000Z", filters: { days: 28, scope: "all" },
      sources: { ga4: { state: "available", stale: false }, gsc: { state: "available", stale: false }, studio: { state: "available", stale: false } },
      metrics: [
        { id: "active_users", value: 128, state: "available" }, { id: "sessions", value: 200, state: "available" },
        { id: "views", value: 246, state: "available" }, { id: "engagement_rate", value: 0.52, state: "available" },
        { id: "search_clicks", value: 39, state: "available" }, { id: "generate_lead", value: null, state: "conditioned" },
      ], insights: [syntheticInsight], realtime: { state: "conditioned", reason: "stream_not_verified" },
    } });
    if (path.endsWith("/content")) return route.fulfill({ json: { state: "insufficient", items: [{ id: "blog:fixture", title: "Como uma identidade visual continua útil", category: "identidade-visual", status: "published", canonicalVerified: false, sourceRevision: "synthetic-v1", classification: { revision: 0, cluster: "C1", topicId: null }, metrics: null, metricsState: "conditioned" }], coverage: { complete: false }, metricSource: { state: "conditioned", effective: null, coverage: { sourceTimeZone: "America/Rio_Branco" } } } });
    if (path.endsWith("/search")) return route.fulfill({ json: { state: "pending", aggregation: "byPage", data: null } });
    if (path.endsWith("/conversions")) return route.fulfill({ json: { state: "conditioned",
      confirmedContacts: { value: 2, start: "2026-12-03T12:00:00Z", end: "2026-12-09T12:00:00Z" },
      events: ["service_view","contact_click","whatsapp_click","form_start","generate_lead","blog_to_service"].map((name) => ({ name, value: null, state: "conditioned", reason: "fixture" })) } });
    if (path.endsWith("/insights")) return route.fulfill({ json: { state: "available", items: [syntheticInsight], decisions: {} } });
    return route.fulfill({ status: 404, json: { error: { message: "fixture route missing" } } });
  });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/analytics");
  await expect(page).toHaveURL(/\/inteligencia$/);
  await expect(page.getByRole("heading", { name: "Inteligência", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Inteligência", exact: true })).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Analytics", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Oportunidades", exact: true })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Conteúdo e interesses" })).toBeVisible();
  await expect(page.getByText(/Métricas condicionadas: canonical público não verificado/)).toBeVisible();
  expect(audienceReads).toBe(0);
  await page.getByText("Recortes de audiência").click();
  await expect(page.getByText("Organic Search", { exact: true })).toBeVisible();
  await page.getByRole("combobox", { name: "Recorte", exact: true }).selectOption("city");
  await expect(page.getByText("Fortaleza · BR", { exact: true })).toBeVisible();
  await expect(page.getByText("Cidades com menos de cinco usuários ativos são omitidas.")).toBeVisible();
  await page.getByRole("button", { name: "Solicitar atualização", exact: true }).click();
  await expect.poll(() => audienceRequested).toBe("city");
  await page.getByText("Recortes de audiência").click();
  await page.evaluate(() => { const main = document.querySelector("main#main"); if (main) main.scrollTop = 0; });
  await mkdir(".wrangler/intelligence-preview", { recursive: true });
  await page.screenshot({ path: ".wrangler/intelligence-preview/desktop-fixture.png", animations: "disabled" });
  await page.getByRole("link", { name: "Inteligência estratégica" }).click();
  await page.getByText("Ver evidências reproduzíveis").click();
  await expect(page.getByText(/ga4:fixture, ga4:fixture:totals/)).toBeVisible();
  await page.getByRole("button", { name: "Registrar como aceita" }).click();
  await expect(page.getByText("Decisão registrada: aceita · revisão 1")).toBeVisible();
  await page.screenshot({ path: ".wrangler/intelligence-preview/desktop-evidence-fixture.png", animations: "disabled" });
  for (const width of [1024, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(page.locator(".intelligence")).toBeVisible();
    expect(await page.locator("main").evaluate((main) => main.scrollWidth <= main.clientWidth)).toBe(true);
    await page.locator("main").evaluate((main) => { main.scrollTop = 0; });
    await page.screenshot({ path: `.wrangler/intelligence-preview/${width}-fixture.png`, animations: "disabled" });
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator(".intelligence")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.evaluate(() => { const main = document.querySelector("main#main"); if (main) main.scrollTop = 430; });
  await page.screenshot({ path: ".wrangler/intelligence-preview/mobile-fixture.png", animations: "disabled" });
  await page.goto("/oportunidades");
  await expect(page).toHaveURL(/\/inteligencia#conversao$/);
  await expect(page.locator("#conversao")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Formulários com recibo assinado" })).toBeVisible();
  await expect(page.locator("#conversao .intel-value")).toHaveText("2");
});
