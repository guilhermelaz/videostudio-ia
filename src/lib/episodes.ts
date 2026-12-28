import { and, asc, desc, eq, inArray, max } from "drizzle-orm";
import {
  agentBudget,
  entityProjectId,
  estimateImageUsd,
  reserveAgentSpend,
  settleAgentSpend,
  videoCostUsd,
} from "./cost";
import { setCreationLinks } from "./creation";
import { getDb } from "./db/client";
import {
  chatMessages,
  creations,
  episodes,
  projects,
  reviewNotes,
  scenes,
  versions,
  type Episode,
  type ReviewNote,
  type Scene,
  type Version,
} from "./db/schema";
import { listEntities } from "./entities";
import { generateCreation, type GenerateInput, type GenerateResult, importImageVersion } from "./generate";
import { advanceCreation } from "./jobs";
import { clampVideoParams, getCatalog, type FrameMode, type ImageModelInfo, type VideoModelInfo } from "./models";
import {
  lintEpisode,
  normalizeShots,
  parseShots,
  shotsDuration,
  suggestedFrameMode,
  visibleCharacterIds,
  type LintIssue,
  type Shot,
} from "./novela/script";
import { composeDirectedSceneVideo, composeSceneFrame, composeSceneVideo, type ScenePrompt } from "./prompt";
import { readDefaults } from "./settings";
import { readDataFile } from "./storage";
import { taskStatus } from "./tasks";
import { extractLastFrame } from "./video";

export type Origin = "user" | "agent";

/** Pedido recusado por regra do estúdio (falta aprovação, parâmetro inválido). */
export class StudioError extends Error {}

// ── leitura ──────────────────────────────────────────────────────────────────

export type MediaState = {
  creationId: number | null;
  /** Versão pronta em uso (a escolhida no editor ou a mais nova). */
  current: Version | null;
  approved: Version | null;
  pending: boolean;
  /** Erro da tentativa mais recente, se ela falhou. */
  error: string | null;
  versionCount: number;
  costUsd: number;
};

export type SceneDetail = Omit<Scene, "shots"> & {
  number: number;
  shots: Shot[];
  duration: number;
  characterIds: number[];
  frameMode: FrameMode;
  image: MediaState;
  video: MediaState;
};

export type EpisodeEntity = {
  id: number;
  name: string;
  prompt: string | null;
  voice: string | null;
  sheetPath: string | null;
  turnaroundPath: string | null;
  approvedAt: number | null;
  /** Narração: só fala fora de quadro, então não tem folha nem aprovação. */
  voiceOnly: boolean;
};

export type BoardLine = { key: string; label: string; value: string; done: boolean };

export type EpisodeDetail = {
  episode: Episode;
  project: { id: number; name: string };
  scenes: SceneDetail[];
  characters: EpisodeEntity[];
  scenarios: EpisodeEntity[];
  notes: ReviewNote[];
  issues: LintIssue[];
  board: { lines: BoardLine[]; nextStep: string };
  budget: { limit: number; spent: number; remaining: number };
  costUsd: number;
};

function toEntity(row: ReturnType<typeof listEntities>[number], voiceOnly = false): EpisodeEntity {
  return {
    id: row.id,
    name: row.name,
    prompt: row.prompt,
    voice: "voice" in row ? row.voice : null,
    sheetPath: row.sheetPath,
    turnaroundPath: "turnaroundPath" in row ? row.turnaroundPath : null,
    approvedAt: row.approvedAt,
    voiceOnly,
  };
}

/** Personagens do projeto que falam, mas não aparecem em plano nenhum. */
export function voiceOnlyCharacterIds(projectId: number): Set<number> {
  const shots = getDb()
    .select({ shots: scenes.shots })
    .from(scenes)
    .innerJoin(episodes, eq(scenes.episodeId, episodes.id))
    .where(eq(episodes.projectId, projectId))
    .all()
    .flatMap((row) => parseShots(row.shots));
  const visible = new Set(shots.flatMap((s) => s.characterIds));
  return new Set(shots.flatMap((s) => (s.speakerId && !visible.has(s.speakerId) ? [s.speakerId] : [])));
}

export function getEpisode(id: number): Episode | null {
  return getDb().select().from(episodes).where(eq(episodes.id, id)).get() ?? null;
}

export function getScene(id: number): Scene | null {
  return getDb().select().from(scenes).where(eq(scenes.id, id)).get() ?? null;
}

function sceneRows(episodeId: number): Scene[] {
  return getDb()
    .select()
    .from(scenes)
    .where(eq(scenes.episodeId, episodeId))
    .orderBy(asc(scenes.position), asc(scenes.id))
    .all();
}

export function frameTaskKey(sceneId: number) {
  return `quadro:${sceneId}`;
}

export function videoTaskKey(sceneId: number) {
  return `video:${sceneId}`;
}

function mediaState(
  creation: typeof creations.$inferSelect | undefined,
  own: Version[],
  approvedId: number | null,
): MediaState {
  const sorted = [...own].sort((a, b) => b.number - a.number);
  const latest = sorted[0];
  const ready = sorted.filter((v) => v.status === "completed" && v.filePath);
  return {
    creationId: creation?.id ?? null,
    current: ready.find((v) => v.id === creation?.currentVersionId) ?? ready[0] ?? null,
    approved: ready.find((v) => v.id === approvedId) ?? null,
    pending: sorted.some((v) => v.status === "pending" || v.status === "running"),
    error: latest?.status === "failed" ? latest.error : null,
    versionCount: own.length,
    costUsd: own.reduce((sum, v) => sum + (v.costUsd ?? 0), 0),
  };
}

function loadScenes(rows: Scene[]): SceneDetail[] {
  const db = getDb();
  const ids = rows
    .flatMap((s) => [s.imageCreationId, s.videoCreationId])
    .filter((n): n is number => n !== null);
  const creationRows = ids.length
    ? db.select().from(creations).where(inArray(creations.id, ids)).all()
    : [];
  const versionRows = ids.length
    ? db.select().from(versions).where(inArray(versions.creationId, ids)).all()
    : [];
  const media = (creationId: number | null, approvedId: number | null) =>
    mediaState(
      creationRows.find((c) => c.id === creationId),
      versionRows.filter((v) => v.creationId === creationId),
      approvedId,
    );

  return rows.map((row, i) => {
    const shots = parseShots(row.shots);
    const image = media(row.imageCreationId, row.approvedImageVersionId);
    const video = media(row.videoCreationId, row.approvedVideoVersionId);
    // entre o pedido e a primeira linha no banco, só a tarefa sabe que há geração
    const frameTask = taskStatus(frameTaskKey(row.id));
    if (frameTask?.state === "running") image.pending = true;
    else if (frameTask?.state === "failed" && !image.pending) image.error ??= frameTask.error;
    if (taskStatus(videoTaskKey(row.id))?.state === "running") video.pending = true;
    return {
      ...row,
      number: i + 1,
      shots,
      duration: shotsDuration(shots),
      characterIds: visibleCharacterIds(shots),
      frameMode: suggestedFrameMode(shots),
      image,
      video,
    };
  });
}

/** Aprovado, ou o melhor que existe: é o clipe que o player e a exportação usam. */
export function chosenVideo(scene: SceneDetail): Version | null {
  return scene.video.approved ?? scene.video.current;
}

export function loadEpisodeDetail(id: number): EpisodeDetail | null {
  const db = getDb();
  const episode = getEpisode(id);
  if (!episode) return null;
  const project = db.select().from(projects).where(eq(projects.id, episode.projectId)).get();
  if (!project) return null;

  const list = loadScenes(sceneRows(id));
  const voiceOnly = voiceOnlyCharacterIds(project.id);
  const characters = listEntities("character", project.id).map((c) => toEntity(c, voiceOnly.has(c.id)));
  const scenarios = listEntities("scenario", project.id).map((s) => toEntity(s));
  const usedCharacters = new Set(
    list.flatMap((s) => [...s.characterIds, ...s.shots.map((x) => x.speakerId ?? 0)]),
  );
  const usedScenarios = new Set(list.map((s) => s.scenarioId));

  const notes = db
    .select()
    .from(reviewNotes)
    .where(eq(reviewNotes.projectId, project.id))
    .orderBy(asc(reviewNotes.createdAt), asc(reviewNotes.id))
    .all()
    .filter(
      (n) =>
        n.episodeId === id ||
        (n.targetType === "character" && usedCharacters.has(n.targetId)) ||
        (n.targetType === "scenario" && usedScenarios.has(n.targetId)),
    );

  const issues = lintEpisode({
    logline: episode.logline,
    style: episode.style,
    cliffhanger: episode.cliffhanger,
    targetSeconds: episode.targetSeconds,
    scenes: list,
    characters,
    scenarios,
  });

  const budget = agentBudget(project.id);
  const castUsed = characters.filter((c) => usedCharacters.has(c.id) && !c.voiceOnly);
  const setsUsed = scenarios.filter((s) => usedScenarios.has(s.id));

  return {
    episode,
    project: { id: project.id, name: project.name },
    scenes: list,
    characters,
    scenarios,
    notes,
    issues,
    board: buildBoard(episode, list, castUsed, setsUsed, notes, issues),
    budget,
    costUsd: list.reduce((sum, s) => sum + s.image.costUsd + s.video.costUsd, 0),
  };
}

function buildBoard(
  episode: Episode,
  list: SceneDetail[],
  cast: EpisodeEntity[],
  sets: EpisodeEntity[],
  notes: ReviewNote[],
  issues: LintIssue[],
): EpisodeDetail["board"] {
  const total = list.length;
  const count = (fn: (s: SceneDetail) => boolean) => list.filter(fn).length;
  const castOk = cast.filter((c) => c.approvedAt).length;
  const setsOk = sets.filter((c) => c.approvedAt).length;
  const framesOk = count((s) => Boolean(s.image.approved));
  const videosOk = count((s) => Boolean(s.video.approved));
  const open = notes.filter((n) => n.status === "open").length;
  const errors = issues.filter((i) => i.level === "erro").length;

  const lines: BoardLine[] = [
    {
      key: "script",
      label: "Roteiro",
      value: episode.scriptApprovedAt ? "aprovado" : total ? `${total} ${total === 1 ? "cena" : "cenas"}, a aprovar` : "vazio",
      done: Boolean(episode.scriptApprovedAt),
    },
    { key: "cast", label: "Personagens", value: `${castOk} de ${cast.length}`, done: cast.length > 0 && castOk === cast.length },
    { key: "sets", label: "Cenários", value: `${setsOk} de ${sets.length}`, done: sets.length > 0 && setsOk === sets.length },
    { key: "frames", label: "Quadros", value: `${framesOk} de ${total}`, done: total > 0 && framesOk === total },
    { key: "videos", label: "Vídeos", value: `${videosOk} de ${total}`, done: total > 0 && videosOk === total },
    { key: "notes", label: "Ajustes abertos", value: String(open), done: open === 0 },
  ];

  const waiting = (pick: (s: SceneDetail) => MediaState) =>
    list.find((s) => pick(s).current && !pick(s).approved && !pick(s).pending);
  const names = (items: EpisodeEntity[]) => items.map((c) => c.name).join(", ");

  let nextStep: string;
  if (total === 0) nextStep = "Escrever o roteiro.";
  else if (errors > 0) nextStep = `Corrigir ${errors} ${errors === 1 ? "erro" : "erros"} do roteiro.`;
  else if (!episode.scriptApprovedAt) nextStep = "Aprovar o roteiro.";
  else if (cast.some((c) => !c.sheetPath))
    nextStep = `Gerar a folha de ${names(cast.filter((c) => !c.sheetPath))}.`;
  else if (castOk < cast.length) nextStep = `Aprovar ${names(cast.filter((c) => !c.approvedAt))}.`;
  else if (sets.some((c) => !c.sheetPath))
    nextStep = `Gerar a arte de ${names(sets.filter((c) => !c.sheetPath))}.`;
  else if (setsOk < sets.length) nextStep = `Aprovar ${names(sets.filter((c) => !c.approvedAt))}.`;
  else if (open > 0) nextStep = `Resolver ${open} ${open === 1 ? "ajuste aberto" : "ajustes abertos"}.`;
  else if (waiting((s) => s.image)) nextStep = `Aprovar o quadro da cena ${waiting((s) => s.image)!.number}.`;
  else if (waiting((s) => s.video)) nextStep = `Assistir e aprovar o vídeo da cena ${waiting((s) => s.video)!.number}.`;
  else if (list.some((s) => s.image.pending || s.video.pending)) nextStep = "Aguardar as gerações em andamento.";
  else if (framesOk < total)
    nextStep = `Gerar o quadro da cena ${list.find((s) => !s.image.approved)!.number}.`;
  else if (videosOk < total)
    nextStep = `Gerar o vídeo da cena ${list.find((s) => !s.video.approved)!.number}.`;
  else nextStep = "Assistir ao episódio inteiro e exportar a timeline.";

  return { lines, nextStep };
}

/** Faz andar os vídeos pendentes do episódio inteiro. */
export async function advanceEpisode(id: number): Promise<void> {
  const list = loadScenes(sceneRows(id));
  await Promise.all(
    list
      .filter((s) => s.video.pending && s.video.creationId)
      .map((s) => advanceCreation(s.video.creationId!)),
  );
}

export function listEpisodes(projectId: number) {
  const rows = getDb()
    .select()
    .from(episodes)
    .where(eq(episodes.projectId, projectId))
    .orderBy(asc(episodes.number), asc(episodes.id))
    .all();
  return rows.map((episode) => {
    const list = loadScenes(sceneRows(episode.id));
    const cover = list
      .map((s) => chosenVideo(s)?.posterPath ?? s.image.approved?.posterPath ?? s.image.current?.posterPath)
      .find(Boolean);
    return {
      id: episode.id,
      number: episode.number,
      title: episode.title,
      logline: episode.logline,
      scriptApproved: Boolean(episode.scriptApprovedAt),
      sceneCount: list.length,
      videosReady: list.filter((s) => chosenVideo(s)).length,
      seconds: list.reduce((sum, s) => sum + s.duration, 0),
      pending: list.some((s) => s.image.pending || s.video.pending),
      coverPath: cover ?? null,
    };
  });
}

export type EpisodeSummary = ReturnType<typeof listEpisodes>[number];

// ── escrita ──────────────────────────────────────────────────────────────────

function touch(episode: Pick<Episode, "id" | "projectId">) {
  const now = Date.now();
  const db = getDb();
  db.update(episodes).set({ updatedAt: now }).where(eq(episodes.id, episode.id)).run();
  db.update(projects).set({ updatedAt: now }).where(eq(projects.id, episode.projectId)).run();
}

export type EpisodeInput = Partial<
  Pick<
    Episode,
    | "title"
    | "logline"
    | "synopsis"
    | "style"
    | "cliffhanger"
    | "language"
    | "aspectRatio"
    | "targetSeconds"
    | "number"
  >
>;

const TEXT_FIELDS = ["logline", "synopsis", "style", "cliffhanger"] as const;

function cleanEpisode(input: EpisodeInput): EpisodeInput {
  const out: EpisodeInput = {};
  if (input.title !== undefined) {
    if (!input.title.trim()) throw new StudioError("Dê um título ao episódio.");
    out.title = input.title.trim();
  }
  for (const key of TEXT_FIELDS) {
    if (input[key] !== undefined) out[key] = input[key]?.trim() || null;
  }
  if (input.language?.trim()) out.language = input.language.trim();
  if (input.aspectRatio !== undefined) {
    if (!/^\d+:\d+$/.test(input.aspectRatio)) throw new StudioError("Formato inválido. Use 9:16, 16:9 ou 1:1.");
    out.aspectRatio = input.aspectRatio;
  }
  if (input.targetSeconds !== undefined) {
    const n = Math.round(Number(input.targetSeconds));
    if (!(n >= 5 && n <= 600)) throw new StudioError("A duração alvo vai de 5 a 600 segundos.");
    out.targetSeconds = n;
  }
  if (input.number !== undefined) {
    const n = Number(input.number);
    if (!Number.isInteger(n) || n < 1) throw new StudioError("Número de episódio inválido.");
    out.number = n;
  }
  return out;
}

export function createEpisode(projectId: number, input: EpisodeInput): Episode {
  const db = getDb();
  if (!db.select().from(projects).where(eq(projects.id, projectId)).get()) {
    throw new StudioError("Projeto não encontrado.");
  }
  const values = cleanEpisode({ ...input, title: input.title ?? "" });
  const last = db
    .select()
    .from(episodes)
    .where(eq(episodes.projectId, projectId))
    .orderBy(desc(episodes.number))
    .get();
  const now = Date.now();
  const episode = db
    .insert(episodes)
    .values({
      // estilo, idioma e formato seguem a série, a menos que venham no pedido
      ...(last ? { style: last.style, language: last.language, aspectRatio: last.aspectRatio } : {}),
      ...values,
      title: values.title!,
      number: values.number ?? (last?.number ?? 0) + 1,
      projectId,
      createdAt: now,
      updatedAt: now,
    })
    .returning()
    .get();
  touch(episode);
  return episode;
}

export function updateEpisode(id: number, input: EpisodeInput, origin: Origin): Episode {
  const episode = getEpisode(id);
  if (!episode) throw new StudioError("Episódio não encontrado.");
  const values = cleanEpisode(input);
  // o estilo entra em todo quadro e todo clipe: mudou pelo agente, precisa de novo aval
  const changesLook =
    (values.style !== undefined && values.style !== episode.style) ||
    (values.aspectRatio !== undefined && values.aspectRatio !== episode.aspectRatio);
  getDb()
    .update(episodes)
    .set({ ...values, ...(origin === "agent" && changesLook ? { scriptApprovedAt: null } : {}) })
    .where(eq(episodes.id, id))
    .run();
  touch(episode);
  return getEpisode(id)!;
}

export function deleteEpisode(id: number): boolean {
  // as mídias são criações do projeto e continuam nas abas Imagens e Vídeos
  return Boolean(getDb().delete(episodes).where(eq(episodes.id, id)).returning().get());
}

export type SceneInput = {
  title?: string;
  summary?: string | null;
  scenarioId?: number | null;
  mood?: string | null;
  continuity?: string | null;
  onScreenText?: string | null;
  shots?: unknown;
};

function checkSceneIds(projectId: number, scenarioId: number | null | undefined, shots: Shot[] | undefined) {
  if (scenarioId && !listEntities("scenario", projectId).some((s) => s.id === scenarioId)) {
    throw new StudioError(`O cenário ${scenarioId} não existe neste projeto.`);
  }
  if (!shots) return;
  const known = new Set(listEntities("character", projectId).map((c) => c.id));
  for (const shot of shots) {
    for (const c of [...shot.characterIds, ...(shot.speakerId ? [shot.speakerId] : [])]) {
      if (!known.has(c)) throw new StudioError(`O personagem ${c} não existe neste projeto.`);
    }
  }
}

function cleanScene(projectId: number, input: SceneInput) {
  const out: Partial<typeof scenes.$inferInsert> = {};
  if (input.title !== undefined) out.title = input.title.trim() || "Cena";
  for (const key of ["summary", "mood", "continuity", "onScreenText"] as const) {
    if (input[key] !== undefined) out[key] = input[key]?.trim() || null;
  }
  if (input.scenarioId !== undefined) out.scenarioId = input.scenarioId || null;
  const shots = input.shots !== undefined ? normalizeShots(input.shots) : undefined;
  checkSceneIds(projectId, out.scenarioId, shots);
  if (shots) out.shots = JSON.stringify(shots);
  return out;
}

/** O que, se mudar, exige gerar a cena de novo. */
const CONTENT_FIELDS = ["shots", "scenarioId", "mood", "continuity"] as const;

export function createScene(episodeId: number, input: SceneInput, origin: Origin): Scene {
  const episode = getEpisode(episodeId);
  if (!episode) throw new StudioError("Episódio não encontrado.");
  const values = cleanScene(episode.projectId, input);
  const db = getDb();
  const last = db.select({ n: max(scenes.position) }).from(scenes).where(eq(scenes.episodeId, episodeId)).get();
  const now = Date.now();
  const scene = db
    .insert(scenes)
    .values({
      ...values,
      title: values.title ?? "Cena",
      episodeId,
      position: (last?.n ?? 0) + 1,
      createdAt: now,
      updatedAt: now,
    })
    .returning()
    .get();
  if (origin === "agent") clearScriptApproval(episodeId);
  touch(episode);
  return scene;
}

export function updateScene(id: number, input: SceneInput, origin: Origin): { scene: Scene; contentChanged: boolean } {
  const scene = getScene(id);
  const episode = scene && getEpisode(scene.episodeId);
  if (!scene || !episode) throw new StudioError("Cena não encontrada.");
  const values = cleanScene(episode.projectId, input);
  const contentChanged = CONTENT_FIELDS.some((k) => values[k] !== undefined && values[k] !== scene[k]);
  const reset =
    origin === "agent" && contentChanged
      ? { approvedImageVersionId: null, approvedVideoVersionId: null }
      : {};
  getDb()
    .update(scenes)
    .set({ ...values, ...reset, updatedAt: Date.now() })
    .where(eq(scenes.id, id))
    .run();
  if (origin === "agent" && contentChanged) clearScriptApproval(episode.id);
  touch(episode);
  return { scene: getScene(id)!, contentChanged };
}

function clearScriptApproval(episodeId: number) {
  getDb().update(episodes).set({ scriptApprovedAt: null }).where(eq(episodes.id, episodeId)).run();
}

export function deleteScene(id: number, origin: Origin): boolean {
  const scene = getScene(id);
  const episode = scene && getEpisode(scene.episodeId);
  if (!scene || !episode) return false;
  const db = getDb();
  db.delete(reviewNotes)
    .where(and(eq(reviewNotes.targetType, "scene"), eq(reviewNotes.targetId, id)))
    .run();
  db.delete(scenes).where(eq(scenes.id, id)).run();
  if (origin === "agent") clearScriptApproval(episode.id);
  touch(episode);
  return true;
}

export function reorderScenes(episodeId: number, order: number[]) {
  const episode = getEpisode(episodeId);
  if (!episode) throw new StudioError("Episódio não encontrado.");
  const current = sceneRows(episodeId).map((s) => s.id);
  if (order.length !== current.length || !current.every((id) => order.includes(id))) {
    throw new StudioError(`Envie todas as cenas do episódio, uma vez cada: ${current.join(", ")}.`);
  }
  const db = getDb();
  order.forEach((id, i) => {
    db.update(scenes).set({ position: i + 1 }).where(eq(scenes.id, id)).run();
  });
  touch(episode);
}

export function setTrim(id: number, start: number, end: number | null): Scene {
  const scene = getScene(id);
  const episode = scene && getEpisode(scene.episodeId);
  if (!scene || !episode) throw new StudioError("Cena não encontrada.");
  if (!(start >= 0) || (end !== null && !(end > start))) {
    throw new StudioError("Corte inválido: o fim precisa ser maior que o início.");
  }
  getDb().update(scenes).set({ trimStart: start, trimEnd: end }).where(eq(scenes.id, id)).run();
  touch(episode);
  return getScene(id)!;
}

// ── aprovações (só a interface chama) ────────────────────────────────────────

export function setScriptApproval(id: number, approved: boolean) {
  const detail = loadEpisodeDetail(id);
  if (!detail) throw new StudioError("Episódio não encontrado.");
  if (approved && detail.issues.some((i) => i.level === "erro")) {
    throw new StudioError("O roteiro ainda tem erros. Corrija antes de aprovar.");
  }
  getDb()
    .update(episodes)
    .set({ scriptApprovedAt: approved ? Date.now() : null })
    .where(eq(episodes.id, id))
    .run();
  touch(detail.episode);
}

export function setGateMode(id: number, mode: Episode["gateMode"]) {
  getDb().update(episodes).set({ gateMode: mode }).where(eq(episodes.id, id)).run();
}

export function setSceneApproval(id: number, kind: "image" | "video", versionId: number | null) {
  const scene = getScene(id);
  const episode = scene && getEpisode(scene.episodeId);
  if (!scene || !episode) throw new StudioError("Cena não encontrada.");
  const db = getDb();
  if (versionId !== null) {
    const version = db.select().from(versions).where(eq(versions.id, versionId)).get();
    const owner = kind === "image" ? scene.imageCreationId : scene.videoCreationId;
    if (!version || version.creationId !== owner || version.status !== "completed") {
      throw new StudioError("Essa versão não pertence à cena ou ainda não ficou pronta.");
    }
  }
  db.update(scenes)
    .set(kind === "image" ? { approvedImageVersionId: versionId } : { approvedVideoVersionId: versionId })
    .where(eq(scenes.id, id))
    .run();
  touch(episode);
}

// ── revisão ──────────────────────────────────────────────────────────────────

export function addNote(input: {
  targetType: ReviewNote["targetType"];
  targetId: number;
  author: Origin;
  content: string;
  severity?: ReviewNote["severity"];
  versionId?: number | null;
  timecode?: number | null;
}): ReviewNote {
  const db = getDb();
  const content = input.content.trim();
  if (!content) throw new StudioError("Escreva o que precisa mudar.");

  let projectId: number | undefined;
  let episodeId: number | null = null;
  if (input.targetType === "script") {
    const episode = getEpisode(input.targetId);
    projectId = episode?.projectId;
    episodeId = episode?.id ?? null;
  } else if (input.targetType === "scene") {
    const scene = getScene(input.targetId);
    const episode = scene && getEpisode(scene.episodeId);
    projectId = episode?.projectId;
    episodeId = episode?.id ?? null;
  } else {
    projectId = entityProjectId(input.targetType, input.targetId) ?? undefined;
  }
  if (!projectId) throw new StudioError("O alvo da nota não existe.");

  const now = Date.now();
  return db
    .insert(reviewNotes)
    .values({
      projectId,
      episodeId,
      targetType: input.targetType,
      targetId: input.targetId,
      versionId: input.versionId ?? null,
      timecode: input.timecode ?? null,
      severity: input.severity ?? "medium",
      author: input.author,
      content,
      createdAt: now,
      updatedAt: now,
    })
    .returning()
    .get();
}

export function updateNote(
  id: number,
  input: { status?: ReviewNote["status"]; resolution?: string | null },
): ReviewNote {
  const row = getDb()
    .update(reviewNotes)
    .set({
      ...(input.status ? { status: input.status } : {}),
      ...(input.resolution !== undefined ? { resolution: input.resolution?.trim() || null } : {}),
      updatedAt: Date.now(),
    })
    .where(eq(reviewNotes.id, id))
    .returning()
    .get();
  if (!row) throw new StudioError("Nota não encontrada.");
  return row;
}

// ── geração ──────────────────────────────────────────────────────────────────

/** Vídeos que o agente pode deixar esperando aprovação depois do piloto. */
const MAX_UNAPPROVED_VIDEOS = 3;

function loadForGeneration(sceneId: number) {
  const row = getScene(sceneId);
  const detail = row && loadEpisodeDetail(row.episodeId);
  const scene = detail?.scenes.find((s) => s.id === sceneId);
  if (!detail || !scene) throw new StudioError("Cena não encontrada.");
  const errors = detail.issues.filter((i) => i.level === "erro" && i.sceneId === sceneId);
  if (errors.length) {
    throw new StudioError(`Corrija a cena ${scene.number} antes de gerar: ${errors.map((e) => e.message).join(" ")}`);
  }
  return { detail, scene };
}

function requireApprovals(detail: EpisodeDetail, scene: SceneDetail) {
  if (detail.episode.gateMode === "auto") return;
  if (!detail.episode.scriptApprovedAt) {
    throw new StudioError("O roteiro ainda não foi aprovado. Peça para a pessoa revisar na página do episódio.");
  }
  const missing = [
    ...detail.characters.filter((c) => scene.characterIds.includes(c.id) && !c.approvedAt),
    ...detail.scenarios.filter((s) => s.id === scene.scenarioId && !s.approvedAt),
  ];
  if (missing.length) {
    throw new StudioError(`Falta a pessoa aprovar: ${missing.map((m) => m.name).join(", ")}.`);
  }
}

function requirePilot(detail: EpisodeDetail, scene: SceneDetail) {
  if (detail.episode.gateMode === "auto") return;
  if (!scene.image.approved) {
    throw new StudioError(`O quadro da cena ${scene.number} ainda não foi aprovado pela pessoa.`);
  }
  const others = detail.scenes.filter((s) => s.id !== scene.id);
  const waiting = others.filter((s) => !s.video.approved && (s.video.pending || s.video.current));
  if (!detail.scenes.some((s) => s.video.approved) && waiting.length > 0) {
    throw new StudioError(
      `A cena ${waiting[0].number} é o piloto: espere a pessoa aprovar o vídeo dela antes de gerar as outras.`,
    );
  }
  if (waiting.length >= MAX_UNAPPROVED_VIDEOS) {
    throw new StudioError(
      `Já há ${waiting.length} vídeos esperando aprovação (cenas ${waiting.map((s) => s.number).join(", ")}). Espere a revisão.`,
    );
  }
}

function sceneText(detail: EpisodeDetail, scene: SceneDetail, extra: string | null): ScenePrompt {
  const ids = new Set([...scene.characterIds, ...scene.shots.map((s) => s.speakerId ?? 0)]);
  const scenario = detail.scenarios.find((s) => s.id === scene.scenarioId);
  return {
    style: detail.episode.style,
    language: detail.episode.language,
    aspectRatio: detail.episode.aspectRatio,
    title: scene.title,
    summary: scene.summary,
    mood: scene.mood,
    continuity: scene.continuity,
    scenario: scenario ? { name: scenario.name, prompt: scenario.prompt } : null,
    people: detail.characters.filter((c) => ids.has(c.id)),
    shots: scene.shots,
    extra,
  };
}

/** A mídia da cena é uma criação comum do projeto, criada na primeira geração. */
function ensureCreation(detail: EpisodeDetail, scene: SceneDetail, kind: "image" | "video"): number {
  const db = getDb();
  const state = kind === "image" ? scene.image : scene.video;
  const characterIds = kind === "image" ? scene.shots[0].characterIds : scene.characterIds;
  const scenarioIds = scene.scenarioId ? [scene.scenarioId] : [];

  let id = state.creationId;
  if (!id) {
    const last = db
      .select({ n: max(creations.sortOrder) })
      .from(creations)
      .where(eq(creations.projectId, detail.project.id))
      .get();
    const now = Date.now();
    id = db
      .insert(creations)
      .values({
        projectId: detail.project.id,
        kind,
        name: `Ep ${detail.episode.number} · Cena ${scene.number}: ${scene.title}`,
        sortOrder: (last?.n ?? 0) + 1,
        createdAt: now,
        updatedAt: now,
      })
      .returning()
      .get().id;
    db.insert(chatMessages)
      .values({
        creationId: id,
        role: "ai",
        content: `${kind === "image" ? "Quadro inicial" : "Vídeo"} da cena ${scene.number} do episódio ${detail.episode.number}, "${detail.episode.title}".`,
        createdAt: now,
      })
      .run();
    db.update(scenes)
      .set(kind === "image" ? { imageCreationId: id } : { videoCreationId: id })
      .where(eq(scenes.id, scene.id))
      .run();
  }
  setCreationLinks(id, { characterIds, scenarioIds });
  return id;
}

function pickModel<T extends ImageModelInfo | VideoModelInfo>(
  list: T[],
  requested: string | null | undefined,
  fallback: string,
): T {
  if (requested) {
    const found = list.find((m) => m.id === requested);
    if (!found) throw new StudioError(`Modelo desconhecido: ${requested}. Disponíveis: ${list.map((m) => m.id).join(", ")}.`);
    return found;
  }
  const model = list.find((m) => m.id === fallback) ?? list[0];
  if (!model) throw new StudioError("Nenhum modelo disponível agora.");
  return model;
}

function hasOpenJob(creationId: number | null): boolean {
  if (!creationId) return false;
  const open = getDb()
    .select({ id: versions.id })
    .from(versions)
    .where(and(eq(versions.creationId, creationId), inArray(versions.status, ["pending", "running"])))
    .get();
  return Boolean(open);
}

/** Reserva o gasto do agente, gera e acerta a conta com o que de fato aconteceu. */
export async function generateWithBudget(
  creationId: number,
  input: GenerateInput,
  spend: { origin: Origin; projectId: number; episodeId?: number | null; label: string; estimatedUsd: number },
): Promise<GenerateResult> {
  const reservation = spend.origin === "agent" ? reserveAgentSpend(spend) : null;
  let result: GenerateResult | null = null;
  try {
    result = await generateCreation(creationId, input);
  } finally {
    if (reservation) {
      settleAgentSpend(reservation, { versionId: result?.version?.id, failed: !result?.version });
    }
  }
  if (!result) throw new StudioError("Criação não encontrada.");
  if (!result.version) throw new StudioError(result.error ?? "A geração falhou.");
  return result;
}

export type FrameOptions = {
  origin: Origin;
  model?: string | null;
  /** Pedido de ajuste sobre a versão atual. */
  instruction?: string | null;
  /** Ignora a versão atual mesmo com instrução. */
  fresh?: boolean;
};

export async function planSceneFrame(sceneId: number, opts: FrameOptions) {
  const { detail, scene } = loadForGeneration(sceneId);
  if (opts.origin === "agent") requireApprovals(detail, scene);
  const catalog = await getCatalog();
  const model = pickModel(catalog.image, opts.model, readDefaults().imageModel);
  if (!model.aspectRatios.includes(detail.episode.aspectRatio)) {
    throw new StudioError(`${model.label} não gera em ${detail.episode.aspectRatio}.`);
  }
  return { detail, scene, model, estimatedUsd: estimateImageUsd(model.id) };
}

export async function generateSceneFrame(sceneId: number, opts: FrameOptions): Promise<GenerateResult> {
  const { detail, scene, model, estimatedUsd } = await planSceneFrame(sceneId, opts);
  const instruction = opts.instruction?.trim() || null;
  const text = sceneText(detail, scene, instruction);
  const creationId = ensureCreation(detail, scene, "image");
  const editing = Boolean(instruction && !opts.fresh && scene.image.current);

  // mesma locação da cena anterior: o fim dela segura roupa, luz e posição
  const attachments: GenerateInput["attachments"] = [];
  const previous = detail.scenes[scene.number - 2];
  const clip = previous && previous.scenarioId === scene.scenarioId ? chosenVideo(previous) : null;
  if (!editing && clip?.filePath) {
    const frame = await extractLastFrame(readDataFile(clip.filePath)).catch(() => null);
    if (frame) attachments.push({ buffer: frame, label: null, role: "previous_scene" });
  }

  return generateWithBudget(
    creationId,
    {
      prompt: instruction ?? `Quadro inicial: ${scene.shots[0].framing}. ${scene.shots[0].action}`,
      settings: {
        model: model.id,
        aspectRatio: detail.episode.aspectRatio,
        resolution: model.resolutions.includes("1K") ? "1K" : model.resolutions[0],
      },
      attachments,
      fresh: !editing,
      composeImage: (images) => composeSceneFrame(text, images),
    },
    {
      origin: opts.origin,
      projectId: detail.project.id,
      episodeId: detail.episode.id,
      label: `Quadro da cena ${scene.number}`,
      estimatedUsd,
    },
  );
}

/** Quadro feito fora do app: vira uma versão comum da cena, sem custo, e espera a aprovação da pessoa. */
export async function importSceneFrame(sceneId: number, image: Buffer): Promise<Version> {
  const { detail, scene } = loadForGeneration(sceneId);
  requireApprovals(detail, scene);
  return importImageVersion(ensureCreation(detail, scene, "image"), image);
}

export type VideoOptions = {
  origin: Origin;
  model?: string | null;
  resolution?: string | null;
  audio?: boolean;
  /** Sem valor, o roteiro decide: ver `suggestedFrameMode`. */
  frameMode?: FrameMode | null;
  instruction?: string | null;
  /** Pedido completo, plano a plano, no lugar do montado pelo app. As falas têm que ser as do roteiro. */
  direction?: string | null;
  seed?: number | null;
};

export async function planSceneVideo(sceneId: number, opts: VideoOptions) {
  const { detail, scene } = loadForGeneration(sceneId);
  if (opts.origin === "agent") {
    requireApprovals(detail, scene);
    requirePilot(detail, scene);
  }
  if (opts.direction?.trim()) {
    // a pessoa aprovou o roteiro: a direção muda a câmera, não o que é dito
    const missing = scene.shots.filter((s) => s.line && !opts.direction!.includes(s.line));
    if (missing.length) {
      throw new StudioError(`A direção precisa ter as falas aprovadas, iguais ao roteiro. Falta: ${missing.map((s) => s.line).join(" / ")}`);
    }
  }
  const catalog = await getCatalog();
  const model = pickModel(catalog.video, opts.model, readDefaults().videoModel);
  const wanted = opts.resolution ?? (model.resolutions.includes("720p") ? "720p" : undefined);
  if (opts.resolution && !model.resolutions.includes(opts.resolution)) {
    throw new StudioError(`${model.label} não gera em ${opts.resolution}. Aceita: ${model.resolutions.join(", ")}.`);
  }
  if (!model.aspectRatios.includes(detail.episode.aspectRatio)) {
    throw new StudioError(`${model.label} não gera em ${detail.episode.aspectRatio}. Aceita: ${model.aspectRatios.join(", ")}.`);
  }
  if (!model.durations.includes(scene.duration)) {
    throw new StudioError(
      `A cena ${scene.number} tem ${scene.duration}s e o ${model.label} só gera ${model.durations.join(", ")}s. Ajuste os planos ou troque o modelo.`,
    );
  }
  const params = clampVideoParams(model, {
    duration: scene.duration,
    resolution: wanted,
    aspectRatio: detail.episode.aspectRatio,
  });
  const audio = model.audio === "always" || (model.audio === "optional" && opts.audio !== false);

  const frame = scene.image.approved ?? scene.image.current;
  if (opts.frameMode === "exact" && !frame) throw new StudioError("Não há quadro pronto para começar a cena.");
  if (opts.frameMode === "exact" && !model.frameImages.includes("first_frame")) {
    throw new StudioError(`O ${model.label} não trava o primeiro quadro. Use o modo aproximado ou outro modelo.`);
  }
  if (model.maxReferences === 0) {
    // a identidade vem só do quadro: quem não está nele sairia inventado
    if (!frame) throw new StudioError(`O ${model.label} parte sempre de um quadro. Gere ou envie o quadro da cena ${scene.number} primeiro.`);
    if (opts.frameMode === "reference") throw new StudioError(`O ${model.label} não aceita referências. Use o quadro exato.`);
  }
  const exact = Boolean(frame) && model.frameImages.includes("first_frame");
  const suggested: FrameMode = model.maxReferences === 0 ? "exact" : scene.frameMode;
  const frameMode: FrameMode = exact ? opts.frameMode ?? suggested : "reference";
  return {
    detail,
    scene,
    model,
    params,
    audio,
    frameMode,
    frame,
    estimatedUsd: videoCostUsd(model, params),
  };
}

export async function generateSceneVideo(sceneId: number, opts: VideoOptions): Promise<GenerateResult> {
  const plan = await planSceneVideo(sceneId, opts);
  const { detail, scene, model, params, audio, frameMode, frame } = plan;
  if (hasOpenJob(scene.video.creationId)) {
    throw new StudioError(`A cena ${scene.number} já tem um vídeo sendo gerado.`);
  }
  const instruction = opts.instruction?.trim() || null;
  const direction = opts.direction?.trim() || null;
  const text = sceneText(detail, scene, instruction);
  const creationId = ensureCreation(detail, scene, "video");
  const frameFile = frame?.filePath ? readDataFile(frame.filePath) : null;

  return generateWithBudget(
    creationId,
    {
      prompt: direction ?? instruction ?? scene.shots.map((s) => s.action).join(" "),
      settings: { ...params, model: model.id, generateAudio: audio, seed: opts.seed ?? null, frameMode },
      firstFrame: frameFile,
      firstFrameIsOriginal: true,
      composeVideo: (args) =>
        direction ?? (model.needsDirection ? composeDirectedSceneVideo(text, args) : composeSceneVideo(text, args)),
    },
    {
      origin: opts.origin,
      projectId: detail.project.id,
      episodeId: detail.episode.id,
      label: `Vídeo da cena ${scene.number}`,
      estimatedUsd: plan.estimatedUsd,
    },
  );
}
