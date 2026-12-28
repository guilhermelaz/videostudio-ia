import type { McpServer } from "@modelcontextprotocol/server";
import { desc, eq } from "drizzle-orm";
import * as z from "zod/v4";
import { agentBudget, entityProjectId, estimateImageUsd, reserveAgentSpend, settleAgentSpend, videoCostUsd } from "../cost";
import { loadCreationDetail, setCreationLinks } from "../creation";
import { getDb } from "../db/client";
import { creations, projects, scenes, versions, type Version } from "../db/schema";
import {
  createEntity,
  generateSheet,
  generateTurnaround,
  getEntity,
  updateEntity,
  type EntityKind,
} from "../entities";
import { planExport } from "../episode-export";
import {
  addNote,
  chosenVideo,
  createEpisode,
  createScene,
  deleteScene,
  frameTaskKey,
  generateSceneFrame,
  generateSceneVideo,
  generateWithBudget,
  getEpisode,
  listEpisodes,
  loadEpisodeDetail,
  planSceneFrame,
  planSceneVideo,
  reorderScenes,
  setTrim,
  StudioError,
  updateEpisode,
  updateNote,
  updateScene,
  videoTaskKey,
  type EpisodeDetail,
  type MediaState,
  type SceneDetail,
  type SceneInput,
} from "../episodes";
import { toPosterJpeg } from "../image";
import { advanceCreation } from "../jobs";
import { clampVideoParams, getCatalog, type FrameMode } from "../models";
import { FRAMINGS } from "../novela/script";
import { loadProjectDetail } from "../project";
import { hasApiKey } from "../providers";
import { readDefaults } from "../settings";
import { dataFileExists, readDataFile, resolveDataPath } from "../storage";
import { runTask, taskStatus } from "../tasks";
import { measureMedia, probeMedia, sampleFrames } from "../video";
import { createLink } from "./auth";
import { listSkills, readSkill } from "./skills";

/** Espera máxima dentro de uma chamada: vários clientes MCP cortam em 60s. */
const GRACE_MS = 45_000;

/** Aspas simples: o caminho vem de fora e o agente vai colar isto num terminal. */
const sh = (value: string) => `'${value.replaceAll("'", `'\\''`)}'`;

const SHEET_KIND = { personagem: "character", cenario: "scenario" } as const;
const AUDIO_LABEL = { optional: "opcional", always: "sempre com áudio", none: "sem áudio" } as const;
const FRAME_MODE = { exato: "exact", aproximado: "reference" } as const satisfies Record<string, FrameMode>;
const frameModeLabel = (mode: FrameMode) => (mode === "exact" ? "exato" : "aproximado");
const SEVERITY = { grave: "blocker", media: "medium", pequena: "small" } as const;
const STATUS = { open: "aberta", fixed: "corrigida, falta a pessoa conferir", closed: "fechada" } as const;

type Content =
  | { type: "text"; text: string }
  | { type: "image"; data: string; mimeType: string };

const id = (what: string) => z.number().int().positive().describe(`ID ${what}`);

const shotSchema = z.object({
  segundos: z.number().min(0.5).max(15).describe("Duração do plano. Aceita meio segundo; a cena inteira precisa somar segundos inteiros."),
  enquadramento: z.string().describe(`Em palavras simples: ${FRAMINGS.join(", ")}`),
  acao: z.string().describe("O que se vê: corpo, gesto, objeto. Emoção vira movimento do corpo, não adjetivo."),
  personagens: z.array(z.number().int().positive()).default([]).describe("IDs de quem está visível no plano"),
  quemFala: z.number().int().positive().nullish().describe("ID de quem diz a fala"),
  fala: z.string().nullish().describe("A fala exata. No máximo uma por plano, de 2 a 3 palavras por segundo."),
  jeito: z.string().nullish().describe("Como a fala é dita: onde sobe, onde cai, que palavra estica"),
  foraDeQuadro: z.boolean().optional().describe("true quando só a voz aparece (telefone, narrador)"),
});

const sceneSchema = z.object({
  id: z.number().int().positive().nullish().describe("ID da cena já existente. Sem ele, cria uma nova."),
  titulo: z.string(),
  resumo: z.string().nullish().describe("O que muda na história nesta cena"),
  cenarioId: z.number().int().positive().nullish(),
  luzEClima: z.string().nullish().describe("Hora do dia, direção e cor da luz"),
  continuidade: z.string().nullish().describe("Roupa, lado de cada um, objetos com quantidade e mão"),
  textoDeTela: z.string().nullish().describe("Entra na edição; nunca é pedido à IA"),
  planos: z.array(shotSchema).min(1),
});

function toSceneInput(scene: z.infer<typeof sceneSchema>): SceneInput {
  return {
    title: scene.titulo,
    summary: scene.resumo,
    scenarioId: scene.cenarioId,
    mood: scene.luzEClima,
    continuity: scene.continuidade,
    onScreenText: scene.textoDeTela,
    shots: scene.planos.map((p) => ({
      seconds: p.segundos,
      framing: p.enquadramento,
      action: p.acao,
      characterIds: p.personagens,
      speakerId: p.quemFala,
      line: p.fala,
      delivery: p.jeito,
      offscreen: p.foraDeQuadro,
    })),
  };
}

const usd = (n: number) => Number(n.toFixed(4));

function viewVersion(v: Version | null) {
  if (!v) return null;
  return { versaoId: v.id, numero: v.number, modelo: v.model, custoUsd: v.costUsd === null ? null : usd(v.costUsd) };
}

function viewMedia(m: MediaState) {
  return {
    situacao: m.pending
      ? "gerando"
      : m.approved
        ? "aprovado"
        : m.current
          ? "esperando aprovação"
          : m.error
            ? "falhou"
            : "não gerado",
    criacaoId: m.creationId,
    atual: viewVersion(m.current),
    aprovada: viewVersion(m.approved),
    ...(m.error ? { erro: m.error } : {}),
  };
}

function viewScene(s: SceneDetail) {
  return {
    id: s.id,
    numero: s.number,
    titulo: s.title,
    resumo: s.summary,
    cenarioId: s.scenarioId,
    luzEClima: s.mood,
    continuidade: s.continuity,
    textoDeTela: s.onScreenText,
    segundos: s.duration,
    primeiroQuadroSugerido: frameModeLabel(s.frameMode),
    corte: { inicio: s.trimStart, fim: s.trimEnd },
    planos: s.shots.map((p) => ({
      segundos: p.seconds,
      enquadramento: p.framing,
      acao: p.action,
      personagens: p.characterIds,
      ...(p.line
        ? { quemFala: p.speakerId, fala: p.line, jeito: p.delivery, ...(p.offscreen ? { foraDeQuadro: true } : {}) }
        : {}),
    })),
    quadro: viewMedia(s.image),
    video: viewMedia(s.video),
  };
}

function viewIssues(d: EpisodeDetail) {
  const number = new Map(d.scenes.map((s) => [s.id, s.number]));
  return d.issues.map((i) => ({
    nivel: i.level,
    ...(i.sceneId ? { cena: number.get(i.sceneId) } : {}),
    ...(i.shot ? { plano: i.shot } : {}),
    mensagem: i.message,
  }));
}

function viewBoard(d: EpisodeDetail) {
  return {
    quadroGeral: Object.fromEntries(d.board.lines.map((l) => [l.label, l.value])),
    proximoPasso: d.board.nextStep,
    modo:
      d.episode.gateMode === "auto"
        ? "automático: a pessoa liberou gerar sem esperar aprovação, dentro do teto"
        : "revisão: espere a pessoa aprovar cada etapa",
    tetoDosAgentes: {
      limiteUsd: usd(d.budget.limit),
      usadoUsd: usd(d.budget.spent),
      restanteUsd: usd(d.budget.remaining),
    },
  };
}

function viewEntity(e: EpisodeDetail["characters"][number], kind: EntityKind) {
  return {
    id: e.id,
    nome: e.name,
    descricao: e.prompt,
    ...(kind === "character" ? { voz: e.voice, temPranchaDeAngulos: Boolean(e.turnaroundPath) } : {}),
    ...(e.voiceOnly ? { soVoz: true } : { temFolha: Boolean(e.sheetPath), aprovado: Boolean(e.approvedAt) }),
  };
}

export function registerTools(server: McpServer, base: string) {
  const reviewUrl = (episodeId: number) => `${base}/episodio/${episodeId}`;

  const ok = (data: unknown, extra: Content[] = []) => ({
    content: [
      { type: "text" as const, text: typeof data === "string" ? data : JSON.stringify(data, null, 1) },
      ...extra,
    ],
  });

  /** Regra do estúdio e falha do provedor viram texto que o agente consegue tratar. */
  const guard =
    <A>(fn: (args: A) => Promise<ReturnType<typeof ok>> | ReturnType<typeof ok>) =>
    async (args: A) => {
      try {
        return await fn(args);
      } catch (e) {
        return { ...ok(e instanceof Error ? e.message : String(e)), isError: true };
      }
    };

  const READ = { readOnlyHint: true, openWorldHint: false };
  const WRITE = { readOnlyHint: false, destructiveHint: false, openWorldHint: false };
  const SPEND = { readOnlyHint: false, destructiveHint: false, openWorldHint: true };

  const episode = (episodeId: number) => {
    const detail = loadEpisodeDetail(episodeId);
    if (!detail) throw new StudioError(`O episódio ${episodeId} não existe.`);
    return detail;
  };

  const jpeg = async (path: string, max = 1100): Promise<Content> => ({
    type: "image",
    data: (await toPosterJpeg(readDataFile(path), max)).toString("base64"),
    mimeType: "image/jpeg",
  });

  // ── orientação ──────────────────────────────────────────────────────────
  server.registerTool(
    "ler_skill",
    {
      title: "Ler skill",
      description:
        "Lê o guia de uma etapa do estúdio. Sem nome, lista todos. Comece por 'produtor' e leia o guia de cada etapa antes de executá-la.",
      inputSchema: z.object({ nome: z.string().optional() }),
      annotations: READ,
    },
    guard(({ nome }) => {
      if (!nome) return ok(listSkills());
      const text = readSkill(nome);
      if (!text) throw new StudioError(`Skill desconhecida. Existem: ${listSkills().map((s) => s.name).join(", ")}.`);
      return ok(text);
    }),
  );

  server.registerTool(
    "listar_modelos",
    {
      title: "Listar modelos",
      description: "Modelos de imagem e vídeo disponíveis agora, com limites e preço. Nunca escolha um modelo de memória.",
      inputSchema: z.object({}),
      annotations: READ,
    },
    guard(async () => {
      const catalog = await getCatalog();
      const defaults = readDefaults();
      return ok({
        modoTeste: !hasApiKey(),
        padrao: { imagem: defaults.imageModel, video: defaults.videoModel },
        video: catalog.video.map((m) => ({
          id: m.id,
          nome: m.label,
          perfil: m.hint,
          duracoes: m.durations,
          formatos: m.aspectRatios,
          audio: AUDIO_LABEL[m.audio],
          travaPrimeiroQuadro: m.frameImages.includes("first_frame"),
          maxReferencias: m.maxReferences,
          recusaPessoasReais: m.rejectsRealFaces,
          usdPorSegundo: Object.fromEntries(Object.entries(m.usdPerSecond).map(([r, price]) => [r, usd(price)])),
        })),
        imagem: catalog.image.map((m) => ({
          id: m.id,
          nome: m.label,
          perfil: m.hint,
          formatos: m.aspectRatios,
          resolucoes: m.resolutions,
          maxReferencias: m.maxReferences,
          usdPorImagemAprox: usd(estimateImageUsd(m.id)),
        })),
      });
    }),
  );

  // ── projetos ────────────────────────────────────────────────────────────
  server.registerTool(
    "listar_projetos",
    {
      title: "Listar projetos",
      description: "Projetos do app, do mais recente ao mais antigo, com os episódios de cada um.",
      inputSchema: z.object({}),
      annotations: READ,
    },
    guard(() => {
      const rows = getDb().select().from(projects).orderBy(desc(projects.updatedAt)).all();
      return ok(
        rows.map((p) => ({
          id: p.id,
          nome: p.name,
          episodios: listEpisodes(p.id).map((e) => ({ id: e.id, numero: e.number, titulo: e.title, cenas: e.sceneCount })),
        })),
      );
    }),
  );

  server.registerTool(
    "ver_projeto",
    {
      title: "Ver projeto",
      description:
        "Personagens, cenários, imagens de apoio, episódios e criações avulsas de um projeto. Olhe antes de criar: reaproveitar é de graça.",
      inputSchema: z.object({ projetoId: id("do projeto") }),
      annotations: READ,
    },
    guard(({ projetoId }) => {
      const detail = loadProjectDetail(projetoId);
      if (!detail) throw new StudioError(`O projeto ${projetoId} não existe.`);
      const db = getDb();
      const used = new Set(
        db.select({ i: scenes.imageCreationId, v: scenes.videoCreationId }).from(scenes).all().flatMap((s) => [s.i, s.v]),
      );
      const budget = agentBudget(projetoId);
      const entity = (kind: EntityKind) => (e: (typeof detail.characters)[number]) => ({
        id: e.id,
        nome: e.name,
        descricao: e.prompt,
        ...("voice" in e ? { voz: e.voice, temPranchaDeAngulos: Boolean(e.turnaroundPath) } : {}),
        referencias: e.refs.length,
        temFolha: Boolean(e.sheetPath),
        aprovado: Boolean(e.approvedAt),
        tipo: kind === "character" ? "personagem" : "cenario",
      });
      return ok({
        id: detail.project.id,
        nome: detail.project.name,
        abrirEm: `${base}/projeto/${projetoId}`,
        tetoDosAgentes: { limiteUsd: usd(budget.limit), usadoUsd: usd(budget.spent), restanteUsd: usd(budget.remaining) },
        personagens: detail.characters.map(entity("character")),
        cenarios: detail.scenarios.map(entity("scenario")),
        imagensDeApoio: detail.refs.map((r) => ({ id: r.id, rotulo: r.label })),
        episodios: listEpisodes(projetoId),
        criacoesAvulsas: detail.creations
          .filter((c) => !used.has(c.id))
          .map((c) => ({
            id: c.id,
            tipo: c.kind === "video" ? "video" : "imagem",
            nome: c.name,
            versoes: c.versionCount,
            atual: viewVersion(c.currentVersion),
          })),
      });
    }),
  );

  server.registerTool(
    "criar_projeto",
    {
      title: "Criar projeto",
      description: "Cria um projeto (a série). Personagens e cenários ficam nele e valem para todos os episódios.",
      inputSchema: z.object({ nome: z.string().min(1) }),
      annotations: WRITE,
    },
    guard(({ nome }) => {
      if (!nome.trim()) throw new StudioError("Dê um nome ao projeto.");
      const now = Date.now();
      const row = getDb().insert(projects).values({ name: nome.trim(), createdAt: now, updatedAt: now }).returning().get();
      return ok({ projetoId: row.id, abrirEm: `${base}/projeto/${row.id}` });
    }),
  );

  // ── elenco e cenários ───────────────────────────────────────────────────
  server.registerTool(
    "salvar_elemento",
    {
      title: "Salvar personagem ou cenário",
      description:
        "Cria (com projetoId) ou atualiza (com id) um personagem ou cenário. Só grava o texto: a imagem sai em gerar_folha. Leia a skill 'elenco' ou 'cenarios' antes.",
      inputSchema: z.object({
        tipo: z.enum(["personagem", "cenario"]),
        id: z.number().int().positive().optional().describe("ID, para atualizar"),
        projetoId: z.number().int().positive().optional().describe("ID do projeto, para criar"),
        nome: z.string().optional(),
        descricao: z.string().optional().describe("Aparência completa, sem aspas. Vai em todo quadro e todo vídeo."),
        voz: z.string().optional().describe("Só personagem: entonação, ritmo e sotaque. Repetida igual em toda cena."),
      }),
      annotations: WRITE,
    },
    guard(({ tipo, id: entityId, projetoId, nome, descricao, voz }) => {
      const kind = SHEET_KIND[tipo];
      if (entityId) {
        const before = getEntity(kind, entityId);
        if (!before) throw new StudioError(`O ${tipo} ${entityId} não existe.`);
        updateEntity(kind, entityId, { name: nome, prompt: descricao, voice: voz });
        return ok({
          id: entityId,
          aviso:
            before.sheetPath && descricao !== undefined && descricao !== before.prompt
              ? "A descrição mudou, mas a folha continua a antiga. Gere outra só se a aparência precisar mudar."
              : undefined,
        });
      }
      if (!projetoId || !nome?.trim()) throw new StudioError("Para criar, informe projetoId e nome.");
      if (!getDb().select().from(projects).where(eq(projects.id, projetoId)).get()) {
        throw new StudioError(`O projeto ${projetoId} não existe.`);
      }
      const row = createEntity(kind, projetoId, {
        name: nome.trim(),
        prompt: descricao?.trim() || null,
        voice: voz?.trim() || null,
        files: [],
      });
      return ok({ id: row.id, proximo: "Envie fotos com criar_link_upload, se houver, ou use gerar_folha." });
    }),
  );

  server.registerTool(
    "criar_link_upload",
    {
      title: "Link para enviar imagem",
      description:
        "Cria um link de 15 minutos para enviar uma imagem do computador como referência. Envie com: curl -T arquivo.png \"LINK\". Um link serve para várias imagens do mesmo destino. Imagem já pronta, feita fora do app, entra sem custo: uso folha para personagem ou cenário, destino cena para o quadro inicial.",
      inputSchema: z.object({
        destino: z
          .enum(["personagem", "cenario", "projeto", "cena"])
          .describe("projeto = imagem de apoio solta (produto, logo, objeto); cena = quadro inicial pronto"),
        uso: z
          .enum(["referencia", "folha"])
          .default("referencia")
          .describe("Personagem ou cenário: folha = a imagem vira a folha oficial, sem gerar outra. Troca a folha atual e derruba a aprovação."),
        id: id("do destino"),
        rotulo: z.string().max(60).optional().describe("Nome curto da imagem"),
      }),
      annotations: WRITE,
    },
    guard(({ destino, id: targetId, rotulo, uso }) => {
      const target = destino === "projeto" ? "project" : destino === "cena" ? "scene" : SHEET_KIND[destino];
      const exists =
        target === "project"
          ? getDb().select().from(projects).where(eq(projects.id, targetId)).get()
          : target === "scene"
            ? getDb().select().from(scenes).where(eq(scenes.id, targetId)).get()
            : getEntity(target, targetId);
      if (!exists) throw new StudioError(`O ${destino} ${targetId} não existe.`);
      const link = createLink(base, { kind: "upload", target, id: targetId, label: rotulo ?? null, asSheet: uso === "folha" }, 15);
      return ok({ link, comando: `curl -T imagem.png "${link}"`, validade: "15 minutos" });
    }),
  );

  server.registerTool(
    "gerar_folha",
    {
      title: "Gerar folha de referência",
      description:
        "GASTA DINHEIRO. Gera a folha principal (a identidade) de um personagem ou cenário, ou a prancha de ângulos de um personagem. Regerar a folha apaga a aprovação e a prancha. Pode responder que ainda está gerando: use consultar_geracao.",
      inputSchema: z.object({
        tipo: z.enum(["personagem", "cenario"]),
        id: id("do personagem ou cenário"),
        parte: z.enum(["principal", "angulos"]).default("principal").describe("angulos só depois da principal aprovada"),
        modelo: z.string().optional(),
      }),
      annotations: SPEND,
    },
    guard(async ({ tipo, id: entityId, parte, modelo }) => {
      const kind = SHEET_KIND[tipo];
      const projectId = entityProjectId(kind, entityId);
      const entity = getEntity(kind, entityId);
      if (!projectId || !entity) throw new StudioError(`O ${tipo} ${entityId} não existe.`);
      if (parte === "angulos") {
        if (kind !== "character") throw new StudioError("Prancha de ângulos só existe para personagem.");
        if (!entity.sheetPath) throw new StudioError("Gere a folha principal primeiro.");
        const auto = listEpisodes(projectId).some((e) => getEpisode(e.id)?.gateMode === "auto");
        if (!entity.approvedAt && !auto) {
          throw new StudioError(`A pessoa ainda não aprovou a folha de ${entity.name}. A prancha sai dela, então espere.`);
        }
      }
      const catalog = await getCatalog();
      const model = modelo ?? readDefaults().imageModel;
      if (modelo && !catalog.image.some((m) => m.id === modelo)) {
        throw new StudioError(`Modelo desconhecido. Disponíveis: ${catalog.image.map((m) => m.id).join(", ")}.`);
      }
      const label = `${parte === "angulos" ? "Prancha" : "Folha"} de ${entity.name}`;
      const outcome = await runTask(
        `folha:${tipo}:${entityId}`,
        label,
        async () => {
          const reservation = reserveAgentSpend({ projectId, label, estimatedUsd: estimateImageUsd(model) });
          try {
            const r = parte === "angulos" ? await generateTurnaround(entityId, { model }) : await generateSheet(kind, entityId, { model });
            settleAgentSpend(reservation, { actualUsd: r.costUsd });
            return { path: "turnaroundPath" in r ? r.turnaroundPath : r.sheetPath, costUsd: r.costUsd };
          } catch (e) {
            settleAgentSpend(reservation, { failed: true });
            throw e;
          }
        },
        GRACE_MS,
      );
      if (outcome.state === "running") {
        return ok(`${label}: ainda gerando. Chame consultar_geracao com tipo "${tipo}" e id ${entityId}.`);
      }
      return ok(
        {
          pronto: label,
          custoUsd: outcome.result.costUsd,
          proximo: `Confira a imagem. Depois peça para a pessoa aprovar em ${base}/projeto/${projectId}.`,
        },
        [await jpeg(outcome.result.path)],
      );
    }),
  );

  // ── episódio e roteiro ──────────────────────────────────────────────────
  const episodeFields = {
    titulo: z.string().optional(),
    conflito: z.string().optional().describe("Uma frase: quem quer o quê, o que impede, o que se perde"),
    sinopse: z.string().optional(),
    estilo: z.string().optional().describe("Estilo visual único do episódio. Vai em todo quadro e todo vídeo."),
    gancho: z.string().optional().describe("O ponto de tensão do final, que puxa o próximo episódio"),
    idioma: z.string().optional().describe("Idioma e país das falas. Padrão: português do Brasil"),
    formato: z.string().optional().describe("9:16 (padrão), 16:9 ou 1:1"),
    segundosAlvo: z.number().int().optional().describe("Duração desejada. Padrão: 45"),
  };
  const toEpisode = (a: { [K in keyof typeof episodeFields]?: z.infer<(typeof episodeFields)[K]> }) => ({
    title: a.titulo,
    logline: a.conflito,
    synopsis: a.sinopse,
    style: a.estilo,
    cliffhanger: a.gancho,
    language: a.idioma,
    aspectRatio: a.formato,
    targetSeconds: a.segundosAlvo,
  });

  server.registerTool(
    "salvar_episodio",
    {
      title: "Salvar episódio",
      description:
        "Cria (com projetoId e titulo) ou atualiza (com episodioId) os dados gerais do episódio. Um episódio novo herda estilo, idioma e formato do anterior.",
      inputSchema: z.object({
        projetoId: z.number().int().positive().optional(),
        episodioId: z.number().int().positive().optional(),
        ...episodeFields,
      }),
      annotations: WRITE,
    },
    guard(({ projetoId, episodioId, ...fields }) => {
      const input = Object.fromEntries(Object.entries(toEpisode(fields)).filter(([, v]) => v !== undefined));
      if (!episodioId && !projetoId) throw new StudioError("Informe projetoId para criar ou episodioId para atualizar.");
      const row = episodioId ? updateEpisode(episodioId, input, "agent") : createEpisode(projetoId!, input);
      return ok({ episodioId: row.id, numero: row.number, revisarEm: reviewUrl(row.id) });
    }),
  );

  server.registerTool(
    "ver_episodio",
    {
      title: "Ver episódio",
      description:
        "Tudo do episódio: quadro geral, próximo passo, roteiro com IDs, situação de cada mídia, problemas encontrados e ajustes pedidos pela pessoa. Chame ao retomar o trabalho e depois de cada revisão.",
      inputSchema: z.object({ episodioId: id("do episódio") }),
      annotations: READ,
    },
    guard(({ episodioId }) => {
      const d = episode(episodioId);
      const castIds = new Set(d.scenes.flatMap((s) => [...s.characterIds, ...s.shots.map((x) => x.speakerId ?? 0)]));
      return ok({
        id: d.episode.id,
        projetoId: d.project.id,
        projeto: d.project.name,
        numero: d.episode.number,
        titulo: d.episode.title,
        revisarEm: reviewUrl(d.episode.id),
        ...viewBoard(d),
        conflito: d.episode.logline,
        sinopse: d.episode.synopsis,
        estilo: d.episode.style,
        gancho: d.episode.cliffhanger,
        idioma: d.episode.language,
        formato: d.episode.aspectRatio,
        segundosAlvo: d.episode.targetSeconds,
        segundosNoRoteiro: d.scenes.reduce((sum, s) => sum + s.duration, 0),
        roteiroAprovado: Boolean(d.episode.scriptApprovedAt),
        ajustes: d.notes.filter((n) => n.status !== "closed").map(viewNote),
        problemas: viewIssues(d),
        personagens: d.characters.filter((c) => castIds.has(c.id)).map((c) => viewEntity(c, "character")),
        cenarios: d.scenarios.filter((s) => d.scenes.some((x) => x.scenarioId === s.id)).map((s) => viewEntity(s, "scenario")),
        cenas: d.scenes.map(viewScene),
      });
    }),
  );

  server.registerTool(
    "salvar_roteiro",
    {
      title: "Salvar roteiro completo",
      description:
        "Grava todas as cenas na ordem enviada. Cenas com id são atualizadas, sem id são criadas, e as omitidas são removidas (recusa se já tiverem mídia). Mudar o conteúdo derruba a aprovação do roteiro e das cenas alteradas. Devolve os problemas encontrados: corrija os erros antes de pedir aprovação.",
      inputSchema: z.object({ episodioId: id("do episódio"), cenas: z.array(sceneSchema).min(1).max(40) }),
      annotations: { ...WRITE, destructiveHint: true },
    },
    guard(({ episodioId, cenas }) => {
      const before = episode(episodioId);
      const known = new Map(before.scenes.map((s) => [s.id, s]));
      for (const c of cenas) {
        if (c.id && !known.has(c.id)) throw new StudioError(`A cena ${c.id} não é deste episódio.`);
      }
      const kept = new Set(cenas.map((c) => c.id).filter(Boolean));
      const removed = before.scenes.filter((s) => !kept.has(s.id));
      const paid = removed.filter((s) => s.image.creationId || s.video.creationId);
      if (paid.length) {
        throw new StudioError(
          `Estas cenas já têm mídia gerada e ficaram de fora: ${paid.map((s) => `${s.number} (id ${s.id})`).join(", ")}. Inclua-as ou use remover_cena.`,
        );
      }
      // tudo ou nada: um personagem inválido na última cena não deixa roteiro pela metade
      const changed = getDb().transaction(() => {
        const order: number[] = [];
        const touched: number[] = [];
        for (const c of cenas) {
          if (c.id) {
            const r = updateScene(c.id, toSceneInput(c), "agent");
            if (r.contentChanged) touched.push(c.id);
            order.push(c.id);
          } else order.push(createScene(episodioId, toSceneInput(c), "agent").id);
        }
        for (const s of removed) deleteScene(s.id, "agent");
        reorderScenes(episodioId, order);
        return touched;
      });
      const d = episode(episodioId);
      const redo = d.scenes.filter((s) => changed.includes(s.id) && (s.image.current || s.video.current));
      return ok({
        cenas: d.scenes.map((s) => ({ id: s.id, numero: s.number, titulo: s.title, segundos: s.duration })),
        problemas: viewIssues(d),
        ...(redo.length ? { precisamSerRefeitas: redo.map((s) => `Cena ${s.number}: o conteúdo mudou depois de gerada.`) } : {}),
        ...viewBoard(d),
        revisarEm: reviewUrl(episodioId),
      });
    }),
  );

  server.registerTool(
    "salvar_cena",
    {
      title: "Alterar uma cena",
      description: "Muda uma cena só, sem reenviar o roteiro. Envie a cena completa. Derruba a aprovação do roteiro e a da cena se o conteúdo mudar.",
      inputSchema: z.object({ cena: sceneSchema.extend({ id: id("da cena") }) }),
      annotations: WRITE,
    },
    guard(({ cena }) => {
      const { scene, contentChanged } = updateScene(cena.id, toSceneInput(cena), "agent");
      const d = episode(scene.episodeId);
      return ok({ mudouConteudo: contentChanged, problemas: viewIssues(d), ...viewBoard(d), revisarEm: reviewUrl(scene.episodeId) });
    }),
  );

  server.registerTool(
    "remover_cena",
    {
      title: "Remover cena",
      description: "Tira a cena do episódio. Imagens e vídeos já gerados continuam no projeto, nas abas Imagens e Vídeos.",
      inputSchema: z.object({ cenaId: id("da cena") }),
      annotations: { ...WRITE, destructiveHint: true },
    },
    guard(({ cenaId }) => {
      if (!deleteScene(cenaId, "agent")) throw new StudioError(`A cena ${cenaId} não existe.`);
      return ok("Cena removida.");
    }),
  );

  // ── custo e geração ─────────────────────────────────────────────────────
  server.registerTool(
    "estimar_custo",
    {
      title: "Estimar custo do episódio",
      description: "De graça. Soma o que falta gerar no episódio com os modelos escolhidos e compara com o teto. Diga o valor à pessoa antes de gerar.",
      inputSchema: z.object({
        episodioId: id("do episódio"),
        modeloVideo: z.string().optional(),
        resolucao: z.string().optional(),
        modeloImagem: z.string().optional(),
        audio: z.boolean().default(true),
      }),
      annotations: READ,
    },
    guard(async ({ episodioId, modeloVideo, resolucao, modeloImagem, audio }) => {
      const d = episode(episodioId);
      const catalog = await getCatalog();
      const defaults = readDefaults();
      const video = catalog.video.find((m) => m.id === (modeloVideo ?? defaults.videoModel)) ?? (modeloVideo ? null : catalog.video[0]);
      const image = catalog.image.find((m) => m.id === (modeloImagem ?? defaults.imageModel)) ?? (modeloImagem ? null : catalog.image[0]);
      if (!video || !image) throw new StudioError("Modelo desconhecido. Veja listar_modelos.");
      const perImage = estimateImageUsd(image.id);
      const castIds = new Set(d.scenes.flatMap((s) => [...s.characterIds, ...s.shots.map((x) => x.speakerId ?? 0)]));
      const sheets =
        d.characters.filter((c) => castIds.has(c.id) && !c.voiceOnly).reduce((n, c) => n + (c.sheetPath ? 0 : 1) + (c.turnaroundPath ? 0 : 1), 0) +
        d.scenarios.filter((s) => d.scenes.some((x) => x.scenarioId === s.id) && !s.sheetPath).length;
      const frames = d.scenes.filter((s) => !s.image.current).length;
      const clips = d.scenes.filter((s) => !s.video.current);
      const videoUsd = clips.reduce((sum, s) => {
        const p = clampVideoParams(video, {
          duration: s.duration,
          resolution: resolucao ?? (video.resolutions.includes("720p") ? "720p" : undefined),
          aspectRatio: d.episode.aspectRatio,
        });
        return sum + videoCostUsd(video, p);
      }, 0);
      const total = (sheets + frames) * perImage + videoUsd;
      const badDurations = clips.filter((s) => !video.durations.includes(s.duration));
      return ok({
        folhas: { quantidade: sheets, usd: usd(sheets * perImage) },
        quadros: { quantidade: frames, usd: usd(frames * perImage), modelo: image.id },
        videos: { quantidade: clips.length, segundos: clips.reduce((n, s) => n + s.duration, 0), usd: usd(videoUsd), modelo: video.id },
        totalUsd: usd(total),
        margemParaRefazerUsd: usd(total / 3),
        tetoRestanteUsd: usd(d.budget.remaining),
        cabeNoTeto: total <= d.budget.remaining,
        ...(badDurations.length
          ? { atencao: `O ${video.label} não gera a duração das cenas ${badDurations.map((s) => `${s.number} (${s.duration}s)`).join(", ")}. Aceita ${video.durations.join(", ")}s.` }
          : {}),
        ...(hasApiKey() ? {} : { modoTeste: "Sem chave da OpenRouter: nada é cobrado e os resultados são de mentira." }),
      });
    }),
  );

  server.registerTool(
    "gerar_quadro",
    {
      title: "Gerar quadro inicial da cena",
      description:
        "GASTA DINHEIRO. Gera a imagem de abertura da cena a partir do roteiro, das folhas do elenco e do cenário. Sem instrucao, gera do zero. Com instrucao, edita a versão atual mudando só o pedido. Devolve a imagem para você conferir.",
      inputSchema: z.object({
        cenaId: id("da cena"),
        instrucao: z.string().optional().describe("O ajuste a fazer na versão atual"),
        doZero: z.boolean().optional().describe("Com instrucao, ignora a versão atual"),
        modelo: z.string().optional(),
      }),
      annotations: SPEND,
    },
    guard(async ({ cenaId, instrucao, doZero, modelo }) => {
      const opts = { origin: "agent" as const, instruction: instrucao, fresh: doZero, model: modelo };
      const plan = await planSceneFrame(cenaId, opts);
      const outcome = await runTask(frameTaskKey(cenaId), `Quadro da cena ${plan.scene.number}`, () => generateSceneFrame(cenaId, opts), GRACE_MS);
      if (outcome.state === "running") {
        return ok(`Quadro da cena ${plan.scene.number}: ainda gerando. Chame consultar_geracao com tipo "cena" e id ${cenaId}.`);
      }
      const v = outcome.result.version!;
      return ok(
        {
          versaoId: v.id,
          versao: v.number,
          custoUsd: v.costUsd,
          proximo: `Confira rosto, roupa, mãos e quantas pessoas aparecem. Se passou, peça a aprovação em ${reviewUrl(plan.detail.episode.id)}.`,
        },
        [await jpeg(v.filePath!)],
      );
    }),
  );

  server.registerTool(
    "gerar_video",
    {
      title: "Gerar vídeo da cena",
      description:
        "GASTA DINHEIRO. Envia a cena inteira (planos, falas, vozes) para o modelo de vídeo. Precisa do quadro aprovado. primeiroQuadro 'exato' começa do quadro e a identidade vem só dele; 'aproximado' manda o quadro junto com as folhas do elenco e serve quando alguém entra depois do primeiro plano. 'auto' escolhe pelo roteiro. Responde na hora: acompanhe com consultar_geracao.",
      inputSchema: z.object({
        cenaId: id("da cena"),
        modelo: z.string().optional(),
        resolucao: z.string().optional().describe("Padrão 720p. Teste em 480p quando o modelo tiver."),
        audio: z.boolean().default(true).describe("Só vale nos modelos com áudio opcional"),
        primeiroQuadro: z.enum(["auto", "exato", "aproximado"]).default("auto"),
        instrucao: z.string().optional().describe("Correção para esta versão. Nunca repita o mesmo pedido que deu errado."),
        direcao: z
          .string()
          .optional()
          .describe("Pedido completo, plano a plano, no lugar do montado pelo app. Use no Mischief 2, no formato da skill diretor. As falas precisam ser iguais às do roteiro."),
        semente: z.number().int().optional(),
      }),
      annotations: SPEND,
    },
    guard(async ({ cenaId, modelo, resolucao, audio, primeiroQuadro, instrucao, direcao, semente }) => {
      const opts = { origin: "agent" as const, model: modelo, resolution: resolucao, audio, frameMode: primeiroQuadro === "auto" ? null : FRAME_MODE[primeiroQuadro], instruction: instrucao, direction: direcao, seed: semente };
      const plan = await planSceneVideo(cenaId, opts);
      const outcome = await runTask(videoTaskKey(cenaId), `Vídeo da cena ${plan.scene.number}`, () => generateSceneVideo(cenaId, opts), GRACE_MS);
      return ok({
        situacao: "gerando",
        cena: plan.scene.number,
        modelo: plan.model.id,
        segundos: plan.params.duration,
        resolucao: plan.params.resolution,
        primeiroQuadro: frameModeLabel(plan.frameMode),
        custoEstimadoUsd: usd(plan.estimatedUsd),
        ...(outcome.state === "done" ? { versaoId: outcome.result.version?.id } : {}),
        proximo: `consultar_geracao com tipo "cena", id ${cenaId} e esperarSegundos 45.`,
      });
    }),
  );

  server.registerTool(
    "consultar_geracao",
    {
      title: "Consultar geração",
      description: "Diz se uma geração terminou, falhou ou continua, e baixa o vídeo quando fica pronto. Espera até 45 segundos se você pedir.",
      inputSchema: z.object({
        tipo: z.enum(["cena", "criacao", "personagem", "cenario"]),
        id: id("do item"),
        esperarSegundos: z.number().int().min(0).max(45).default(0),
      }),
      annotations: READ,
    },
    guard(async ({ tipo, id: itemId, esperarSegundos }) => {
      const until = Date.now() + esperarSegundos * 1000;
      for (;;) {
        const state = await generationState(tipo, itemId);
        if (!state.gerando || Date.now() + 4000 > until) return ok(state);
        await new Promise((r) => setTimeout(r, 4000));
      }
    }),
  );

  async function generationState(tipo: "cena" | "criacao" | "personagem" | "cenario", itemId: number) {
    if (tipo === "personagem" || tipo === "cenario") {
      const entity = getEntity(SHEET_KIND[tipo], itemId);
      if (!entity) throw new StudioError(`O ${tipo} ${itemId} não existe.`);
      const task = taskStatus(`folha:${tipo}:${itemId}`);
      return {
        gerando: task?.state === "running",
        ...(task?.state === "running" ? { haSegundos: task.seconds } : {}),
        ...(task?.state === "failed" ? { erro: task.error } : {}),
        temFolha: Boolean(entity.sheetPath),
      };
    }
    if (tipo === "cena") {
      const row = getDb().select().from(scenes).where(eq(scenes.id, itemId)).get();
      if (!row) throw new StudioError(`A cena ${itemId} não existe.`);
      if (row.videoCreationId) await advanceCreation(row.videoCreationId);
      const scene = episode(row.episodeId).scenes.find((s) => s.id === itemId)!;
      return {
        gerando: scene.image.pending || scene.video.pending,
        cena: scene.number,
        quadro: viewMedia(scene.image),
        video: viewMedia(scene.video),
        revisarEm: reviewUrl(row.episodeId),
      };
    }
    await advanceCreation(itemId);
    const detail = loadCreationDetail(itemId);
    if (!detail) throw new StudioError(`A criação ${itemId} não existe.`);
    const task = taskStatus(`criacao:${itemId}`);
    const latest = detail.versions[detail.versions.length - 1];
    return {
      gerando: task?.state === "running" || detail.versions.some((v) => v.status === "pending" || v.status === "running"),
      ...(task?.state === "failed" ? { erro: task.error } : {}),
      ...(latest?.status === "failed" ? { erro: latest.error } : {}),
      versoes: detail.versions.map((v) => ({ ...viewVersion(v), situacao: v.status })),
    };
  }

  // ── ver e medir ─────────────────────────────────────────────────────────
  server.registerTool(
    "ver_midia",
    {
      title: "Ver imagem ou vídeo",
      description:
        "Mostra a você a mídia de verdade: a folha de um personagem ou cenário, ou uma versão gerada. Vídeo volta como quadros espaçados com o segundo de cada um, mais uma medição (tela preta, imagem congelada, silêncio, cortes, volume). Você não ouve o áudio: diga isso à pessoa.",
      inputSchema: z.object({
        tipo: z.enum(["versao", "personagem", "cenario"]),
        id: id("da versão, do personagem ou do cenário"),
        quadros: z.number().int().min(2).max(12).default(6).describe("Quantos quadros do vídeo"),
      }),
      annotations: READ,
    },
    guard(async ({ tipo, id: itemId, quadros }) => {
      if (tipo !== "versao") {
        const entity = getEntity(SHEET_KIND[tipo], itemId);
        if (!entity?.sheetPath) throw new StudioError("Ainda não há folha gerada.");
        const paths = [entity.sheetPath, "turnaroundPath" in entity ? entity.turnaroundPath : null].filter(
          (p): p is string => Boolean(p && dataFileExists(p)),
        );
        return ok(`${entity.name}: folha principal${paths.length > 1 ? " e prancha de ângulos" : ""}.`, await Promise.all(paths.map((p) => jpeg(p))));
      }
      const version = getDb().select().from(versions).where(eq(versions.id, itemId)).get();
      if (!version?.filePath || version.status !== "completed") throw new StudioError("Essa versão não existe ou não ficou pronta.");
      if (version.kind === "image") return ok({ ...viewVersion(version), pedido: version.prompt }, [await jpeg(version.filePath)]);

      const file = resolveDataPath(version.filePath);
      const [report, frames] = await Promise.all([measureMedia(file), sampleFrames(file, quadros)]);
      if (!report) throw new StudioError("Não consegui abrir o vídeo. O ffmpeg está instalado no servidor?");
      const range = (r: { start: number; end: number }) => `${r.start.toFixed(2)}s a ${r.end.toFixed(2)}s`;
      return ok(
        {
          ...viewVersion(version),
          segundos: Number(report.info.duration.toFixed(2)),
          tamanho: `${report.info.width}x${report.info.height}`,
          temAudio: Boolean(report.info.audio),
          medicao: {
            telaPreta: report.black.map(range),
            imagemCongelada: report.frozen.map(range),
            silencios: report.silences.map(range),
            cortesEncontrados: report.cuts.map((c) => `${c.toFixed(2)}s`),
            volumeMedioDb: report.meanVolume,
            picoDb: report.peakVolume,
          },
          naoVerificado: "O que é dito, a voz e a sincronia da boca: precisam de alguém ouvindo.",
          quadros: frames.map((f) => `${f.at.toFixed(2)}s`),
        },
        frames.map((f) => ({ type: "image" as const, data: f.jpeg.toString("base64"), mimeType: "image/jpeg" })),
      );
    }),
  );

  // ── revisão ─────────────────────────────────────────────────────────────
  function viewNote(n: EpisodeDetail["notes"][number]) {
    return {
      id: n.id,
      de: n.author === "user" ? "pessoa" : "agente",
      sobre: { tipo: { script: "roteiro", scene: "cena", character: "personagem", scenario: "cenario" }[n.targetType], id: n.targetId },
      ...(n.versionId ? { versaoId: n.versionId } : {}),
      ...(n.timecode !== null ? { segundo: n.timecode } : {}),
      gravidade: { blocker: "grave", medium: "media", small: "pequena" }[n.severity],
      situacao: STATUS[n.status],
      texto: n.content,
      ...(n.resolution ? { oQueFoiFeito: n.resolution } : {}),
    };
  }

  server.registerTool(
    "anotar_ajuste",
    {
      title: "Anotar ajuste",
      description:
        "Registra um problema encontrado na revisão, para a pessoa ver no app. Um problema por nota, com a menor correção que resolve. Só anote o que você viu nos quadros ou mediu.",
      inputSchema: z.object({
        sobre: z.enum(["roteiro", "cena", "personagem", "cenario"]),
        id: id("do episódio (roteiro), da cena, do personagem ou do cenário"),
        texto: z.string().min(3),
        gravidade: z.enum(["grave", "media", "pequena"]).default("media"),
        versaoId: z.number().int().positive().optional(),
        segundo: z.number().min(0).optional(),
      }),
      annotations: WRITE,
    },
    guard(({ sobre, id: targetId, texto, gravidade, versaoId, segundo }) => {
      const note = addNote({
        targetType: ({ roteiro: "script", cena: "scene", personagem: "character", cenario: "scenario" } as const)[sobre],
        targetId,
        author: "agent",
        content: texto,
        severity: SEVERITY[gravidade],
        versionId: versaoId,
        timecode: segundo,
      });
      return ok({ notaId: note.id });
    }),
  );

  server.registerTool(
    "marcar_corrigido",
    {
      title: "Marcar ajuste como corrigido",
      description: "Diz que um ajuste foi resolvido e o que mudou. Quem fecha a nota é a pessoa, depois de conferir.",
      inputSchema: z.object({ notaId: id("da nota"), oQueFoiFeito: z.string().min(3) }),
      annotations: WRITE,
    },
    guard(({ notaId, oQueFoiFeito }) => ok(viewNote(updateNote(notaId, { status: "fixed", resolution: oQueFoiFeito })))),
  );

  // ── montagem e entrega ──────────────────────────────────────────────────
  server.registerTool(
    "montar_timeline",
    {
      title: "Ajustar ordem e cortes",
      description:
        "De graça. Muda a ordem das cenas e o corte de cada clipe, em segundos do próprio clipe. Vale para o player do app e para a timeline exportada. Corte o tempo morto do começo e do fim, nunca em cima de uma fala.",
      inputSchema: z.object({
        episodioId: id("do episódio"),
        ordem: z.array(z.number().int().positive()).optional().describe("Todos os IDs de cena, na nova ordem"),
        cortes: z
          .array(z.object({ cenaId: id("da cena"), inicio: z.number().min(0), fim: z.number().positive().nullable().describe("null = até o fim do clipe") }))
          .default([]),
      }),
      annotations: WRITE,
    },
    guard(async ({ episodioId, ordem, cortes }) => {
      const { scenes: own } = episode(episodioId);
      for (const c of cortes) {
        const scene = own.find((s) => s.id === c.cenaId);
        if (!scene) throw new StudioError(`A cena ${c.cenaId} não é deste episódio.`);
        const clip = chosenVideo(scene);
        const length = clip?.filePath ? (await probeMedia(resolveDataPath(clip.filePath)))?.duration : null;
        if (length && (c.inicio >= length || (c.fim ?? 0) > length + 0.05)) {
          throw new StudioError(`O clipe da cena ${scene.number} tem ${length.toFixed(2)}s. Use fim: null para ir até o final.`);
        }
      }
      getDb().transaction(() => {
        if (ordem) reorderScenes(episodioId, ordem);
        for (const c of cortes) setTrim(c.cenaId, c.inicio, c.fim);
      });
      const d = episode(episodioId);
      return ok(d.scenes.map((s) => ({ id: s.id, numero: s.number, titulo: s.title, corte: { inicio: s.trimStart, fim: s.trimEnd }, versaoId: chosenVideo(s)?.id ?? null })));
    }),
  );

  server.registerTool(
    "exportar_episodio",
    {
      title: "Exportar timeline e arquivos",
      description:
        "De graça. Devolve um link de 60 minutos para um ZIP com timeline.xml (Premiere e DaVinci Resolve), os vídeos, os quadros, as folhas, o roteiro e as legendas.",
      inputSchema: z.object({
        episodioId: id("do episódio"),
        somenteAprovados: z.boolean().default(false),
        pastaDeDestino: z
          .string()
          .optional()
          .describe("Caminho absoluto da pasta onde o ZIP será aberto. Com ele o editor acha os vídeos sozinho."),
      }),
      annotations: READ,
    },
    guard(async ({ episodioId, somenteAprovados, pastaDeDestino }) => {
      const plan = await planExport(episodioId, { onlyApproved: somenteAprovados, mediaRoot: pastaDeDestino });
      if (!plan) throw new StudioError(`O episódio ${episodioId} não existe.`);
      if (plan.items.length === 0) {
        throw new StudioError(`Nada para exportar. ${plan.skipped.map((s) => `Cena ${s.number}: ${s.reason}.`).join(" ")}`);
      }
      const link = createLink(base, { kind: "episode", id: episodioId, mediaRoot: pastaDeDestino ?? null, onlyApproved: somenteAprovados }, 60);
      return ok({
        link,
        comando: pastaDeDestino
          ? `mkdir -p ${sh(pastaDeDestino)} && curl -fL ${sh(link)} -o ${sh(`${pastaDeDestino}/${plan.folder}.zip`)} && unzip -o ${sh(`${pastaDeDestino}/${plan.folder}.zip`)} -d ${sh(pastaDeDestino)}`
          : `curl -fL ${sh(link)} -o ${plan.folder}.zip`,
        segundos: Number(plan.seconds.toFixed(2)),
        sequencia: `${plan.width}x${plan.height}, ${Number(plan.fps.toFixed(3))} qps`,
        cenas: plan.items.map((i) => i.scene.number),
        ficaramDeFora: plan.skipped,
        avisos: plan.warnings,
      });
    }),
  );

  // ── criações avulsas ────────────────────────────────────────────────────
  server.registerTool(
    "criar_avulsa",
    {
      title: "Criar imagem ou vídeo avulso",
      description: "Cria uma imagem ou vídeo fora de episódio, já ligado a personagens, cenários e imagens de apoio. Não gera: use gerar_avulsa.",
      inputSchema: z.object({
        projetoId: id("do projeto"),
        tipo: z.enum(["imagem", "video"]),
        nome: z.string().min(1),
        personagens: z.array(z.number().int().positive()).default([]),
        cenarios: z.array(z.number().int().positive()).default([]),
        imagensDeApoio: z.array(z.number().int().positive()).default([]),
        quadroInicialVersaoId: z.number().int().positive().optional().describe("Versão de imagem usada como primeiro quadro do vídeo"),
      }),
      annotations: WRITE,
    },
    guard((a) => {
      const detail = loadProjectDetail(a.projetoId);
      if (!detail) throw new StudioError(`O projeto ${a.projetoId} não existe.`);
      const check = (what: string, ids: number[], list: { id: number }[]) => {
        const wrong = ids.filter((n) => !list.some((x) => x.id === n));
        if (wrong.length) throw new StudioError(`Não existe neste projeto: ${what} ${wrong.join(", ")}.`);
      };
      check("personagem", a.personagens, detail.characters);
      check("cenário", a.cenarios, detail.scenarios);
      check("imagem de apoio", a.imagensDeApoio, detail.refs);
      if (a.quadroInicialVersaoId) {
        const v = getDb().select().from(versions).where(eq(versions.id, a.quadroInicialVersaoId)).get();
        check("versão", [a.quadroInicialVersaoId], v && detail.creations.some((c) => c.id === v.creationId) ? [v] : []);
      }
      const now = Date.now();
      const row = getDb()
        .insert(creations)
        .values({
          projectId: a.projetoId,
          kind: a.tipo === "video" ? "video" : "image",
          name: a.nome.trim(),
          sortOrder: Math.max(0, ...detail.creations.map((c) => c.sortOrder)) + 1,
          createdAt: now,
          updatedAt: now,
        })
        .returning()
        .get();
      setCreationLinks(row.id, {
        characterIds: a.personagens,
        scenarioIds: a.cenarios,
        refIds: a.imagensDeApoio,
        firstFrameVersionId: a.quadroInicialVersaoId ?? null,
      });
      return ok({ criacaoId: row.id, abrirEm: `${base}/criacao/${row.id}` });
    }),
  );

  server.registerTool(
    "gerar_avulsa",
    {
      title: "Gerar imagem ou vídeo avulso",
      description: "GASTA DINHEIRO. Gera uma nova versão de uma criação avulsa. Em imagem, edita a versão atual, a menos que doZero seja true.",
      inputSchema: z.object({
        criacaoId: id("da criação"),
        pedido: z.string().min(3),
        modelo: z.string().optional(),
        formato: z.string().optional(),
        resolucao: z.string().optional(),
        segundos: z.number().int().positive().optional(),
        audio: z.boolean().optional(),
        primeiroQuadro: z.enum(["exato", "aproximado"]).optional().describe("Vídeo com quadro inicial e referências: exato ignora as referências; aproximado manda tudo junto"),
        doZero: z.boolean().default(false),
      }),
      annotations: SPEND,
    },
    guard(async (a) => {
      const creation = getDb().select().from(creations).where(eq(creations.id, a.criacaoId)).get();
      if (!creation) throw new StudioError(`A criação ${a.criacaoId} não existe.`);
      const inScene = getDb().select().from(scenes).all().find((s) => s.imageCreationId === creation.id || s.videoCreationId === creation.id);
      if (inScene) throw new StudioError(`Essa mídia é de uma cena. Use gerar_quadro ou gerar_video com cenaId ${inScene.id}.`);

      const catalog = await getCatalog();
      const defaults = readDefaults();
      let estimatedUsd: number;
      let settings;
      if (creation.kind === "video") {
        const m = catalog.video.find((x) => x.id === (a.modelo ?? defaults.videoModel)) ?? (a.modelo ? null : catalog.video[0]);
        if (!m) throw new StudioError("Modelo de vídeo desconhecido. Veja listar_modelos.");
        const p = clampVideoParams(m, { duration: a.segundos, resolution: a.resolucao, aspectRatio: a.formato });
        estimatedUsd = videoCostUsd(m, p);
        settings = {
          ...p,
          model: m.id,
          generateAudio: a.audio !== false,
          ...(a.primeiroQuadro ? { frameMode: FRAME_MODE[a.primeiroQuadro] } : {}),
        };
      } else {
        const m = catalog.image.find((x) => x.id === (a.modelo ?? defaults.imageModel)) ?? (a.modelo ? null : catalog.image[0]);
        if (!m) throw new StudioError("Modelo de imagem desconhecido. Veja listar_modelos.");
        estimatedUsd = estimateImageUsd(m.id);
        settings = { model: m.id, ...(a.formato ? { aspectRatio: a.formato } : {}), ...(a.resolucao ? { resolution: a.resolucao } : {}) };
      }
      const outcome = await runTask(
        `criacao:${creation.id}`,
        creation.name,
        () =>
          generateWithBudget(
            creation.id,
            { prompt: a.pedido, settings, fresh: a.doZero },
            { origin: "agent", projectId: creation.projectId, label: creation.name, estimatedUsd },
          ),
        GRACE_MS,
      );
      const v = outcome.state === "done" ? outcome.result.version : null;
      if (!v || v.status !== "completed" || !v.filePath) {
        return ok({ situacao: "gerando", custoEstimadoUsd: usd(estimatedUsd), proximo: `consultar_geracao com tipo "criacao" e id ${creation.id}.` });
      }
      return ok({ ...viewVersion(v), abrirEm: `${base}/criacao/${creation.id}` }, [await jpeg(v.filePath)]);
    }),
  );
}
