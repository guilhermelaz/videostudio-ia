import { asc, eq, inArray, max } from "drizzle-orm";
import { getDb } from "./db/client";
import {
  chatMessages,
  characterRefs,
  characters,
  creationLinks,
  creations,
  projectRefs,
  projects,
  scenarioRefs,
  scenarios,
  versions,
  type Character,
  type Creation,
  type CreationLink,
  type Project,
  type ProjectRef,
  type Scenario,
  type Version,
} from "./db/schema";
import { listEntities } from "./entities";
import { downscaleForApi, originalForApi } from "./image";
import type { FrameMode } from "./models";
import type { InputImage } from "./providers/types";
import { readDataFile } from "./storage";

export type CreationContext = {
  creation: Creation;
  project: Project;
  links: CreationLink[];
  characters: (Character & { refs: { path: string; label: string | null }[] })[];
  scenarios: (Scenario & { refs: { path: string; label: string | null }[] })[];
  refs: ProjectRef[];
  frames: { role: "first_frame" | "last_frame"; version: Version }[];
};

/** Quantas fotos cruas de cada personagem acompanham a folha canônica. */
const RAW_REFS_PER_CHARACTER = 2;

export function loadCreationContext(creationId: number): CreationContext | null {
  const db = getDb();
  const creation = db.select().from(creations).where(eq(creations.id, creationId)).get();
  if (!creation) return null;
  const project = db.select().from(projects).where(eq(projects.id, creation.projectId)).get();
  if (!project) return null;

  const links = db
    .select()
    .from(creationLinks)
    .where(eq(creationLinks.creationId, creationId))
    .orderBy(asc(creationLinks.position), asc(creationLinks.id))
    .all();

  const characterIds = links.filter((l) => l.targetType === "character").map((l) => l.targetId);
  const scenarioIds = links.filter((l) => l.targetType === "scenario").map((l) => l.targetId);
  const refIds = links.filter((l) => l.targetType === "ref").map((l) => l.targetId);
  const versionIds = links.filter((l) => l.targetType === "version").map((l) => l.targetId);

  const charRows = characterIds.length
    ? db.select().from(characters).where(inArray(characters.id, characterIds)).all()
    : [];
  const charRefRows = characterIds.length
    ? db
        .select()
        .from(characterRefs)
        .where(inArray(characterRefs.characterId, characterIds))
        .orderBy(asc(characterRefs.id))
        .all()
    : [];
  const scenarioRows = scenarioIds.length
    ? db.select().from(scenarios).where(inArray(scenarios.id, scenarioIds)).all()
    : [];
  const scenarioRefRows = scenarioIds.length
    ? db
        .select()
        .from(scenarioRefs)
        .where(inArray(scenarioRefs.scenarioId, scenarioIds))
        .orderBy(asc(scenarioRefs.id))
        .all()
    : [];
  const refRows = refIds.length
    ? db.select().from(projectRefs).where(inArray(projectRefs.id, refIds)).all()
    : [];
  const versionRows = versionIds.length
    ? db.select().from(versions).where(inArray(versions.id, versionIds)).all()
    : [];

  // preserva a ordem dos links, que é a ordem da legenda numerada
  const orderedCharacters = characterIds
    .map((id) => charRows.find((c) => c.id === id))
    .filter((c): c is Character => Boolean(c))
    .map((c) => ({
      ...c,
      refs: charRefRows.filter((r) => r.characterId === c.id).map((r) => ({ path: r.path, label: r.label })),
    }));

  const orderedScenarios = scenarioIds
    .map((id) => scenarioRows.find((s) => s.id === id))
    .filter((s): s is Scenario => Boolean(s))
    .map((s) => ({
      ...s,
      refs: scenarioRefRows.filter((r) => r.scenarioId === s.id).map((r) => ({ path: r.path, label: r.label })),
    }));

  const orderedRefs = refIds
    .map((id) => refRows.find((r) => r.id === id))
    .filter((r): r is ProjectRef => Boolean(r));

  const frames = links
    .filter((l) => l.targetType === "version" && l.role !== "reference")
    .map((l) => {
      const version = versionRows.find((v) => v.id === l.targetId);
      return version ? { role: l.role as "first_frame" | "last_frame", version } : null;
    })
    .filter((f): f is { role: "first_frame" | "last_frame"; version: Version } => Boolean(f));

  return {
    creation,
    project,
    links,
    characters: orderedCharacters,
    scenarios: orderedScenarios,
    refs: orderedRefs,
    frames,
  };
}

async function load(
  path: string,
  role: InputImage["role"],
  label: string | null,
  max = 1280,
  keepOriginal = false,
): Promise<InputImage> {
  const original = keepOriginal ? await originalForApi(readDataFile(path)) : null;
  if (original) return { ...original, role, label };
  return {
    data: await downscaleForApi(readDataFile(path), max),
    mime: "image/png",
    role,
    label,
  };
}

/**
 * Monta a pilha de imagens na ordem da legenda numerada:
 * personagens (folha + fotos) → cenário → apoios. Os quadros de início/fim saem
 * separados porque a API os recebe em campo próprio.
 *
 * `noRealFaces` (Seedance): a folha vai com os bytes originais e as fotos cruas
 * ficam de fora quando há folha, porque foto de pessoa real derruba o pedido.
 */
export async function buildImageStack(
  ctx: CreationContext,
  { noRealFaces = false }: { noRealFaces?: boolean } = {},
): Promise<{
  references: InputImage[];
  firstFrame: InputImage | null;
  lastFrame: InputImage | null;
}> {
  const references: InputImage[] = [];

  for (const character of ctx.characters) {
    if (character.sheetPath) {
      references.push(await load(character.sheetPath, "character_sheet", character.name, 1280, noRealFaces));
    }
    if (character.turnaroundPath) {
      references.push(
        await load(character.turnaroundPath, "character_turnaround", character.name, 1536, noRealFaces),
      );
    }
    // folha + prancha já descrevem o personagem: aí uma foto crua basta
    const rawLimit = noRealFaces ? 0 : character.turnaroundPath ? 1 : RAW_REFS_PER_CHARACTER;
    const raw = character.sheetPath ? character.refs.slice(0, rawLimit) : character.refs;
    for (const ref of raw) {
      references.push(await load(ref.path, "character_ref", character.name, 1024));
    }
  }

  for (const scenario of ctx.scenarios) {
    if (scenario.sheetPath) {
      references.push(await load(scenario.sheetPath, "scenario", scenario.name, 1280, noRealFaces));
    } else {
      for (const ref of scenario.refs.slice(0, 2)) {
        references.push(await load(ref.path, "scenario", scenario.name, 1024));
      }
    }
  }

  for (const ref of ctx.refs) {
    references.push(await load(ref.path, "ref", ref.label, 1024));
  }

  let firstFrame: InputImage | null = null;
  let lastFrame: InputImage | null = null;
  for (const frame of ctx.frames) {
    const source = frame.version.kind === "image" ? frame.version.filePath : frame.version.posterPath;
    if (!source) continue;
    const image = await load(source, frame.role, `v${frame.version.number}`, 1536, noRealFaces);
    if (frame.role === "first_frame") firstFrame = image;
    else lastFrame = image;
  }

  return { references, firstFrame, lastFrame };
}

export type CreationSettings = {
  model: string;
  duration: number;
  resolution: string;
  aspectRatio: string;
  generateAudio: boolean;
  seed: number | null;
  /** Só para vídeo: como usar o primeiro quadro quando também há referências. */
  frameMode?: FrameMode;
};

export function parseSettings(raw: string | null | undefined): Partial<CreationSettings> {
  if (!raw) return {};
  try {
    return JSON.parse(raw) as Partial<CreationSettings>;
  } catch {
    return {};
  }
}

/**
 * Reescreve os vínculos da criação. Recebe as listas completas (não incrementos),
 * que é como a UI trabalha: o usuário marca/desmarca e manda o estado final.
 */
export function setCreationLinks(
  creationId: number,
  input: {
    characterIds?: number[];
    scenarioIds?: number[];
    refIds?: number[];
    firstFrameVersionId?: number | null;
  },
) {
  const db = getDb();
  const current = db
    .select()
    .from(creationLinks)
    .where(eq(creationLinks.creationId, creationId))
    .all();

  const keep = (type: CreationLink["targetType"], role: CreationLink["role"] = "reference") =>
    current.filter((l) => l.targetType === type && l.role === role).map((l) => l.targetId);

  const characterIds = input.characterIds ?? keep("character");
  const scenarioIds = input.scenarioIds ?? keep("scenario");
  const refIds = input.refIds ?? keep("ref");
  const firstFrame =
    input.firstFrameVersionId !== undefined
      ? input.firstFrameVersionId
      : current.find((l) => l.role === "first_frame")?.targetId ?? null;

  db.delete(creationLinks).where(eq(creationLinks.creationId, creationId)).run();

  let position = 0;
  const insert = (
    targetType: CreationLink["targetType"],
    targetId: number,
    role: CreationLink["role"] = "reference",
  ) => {
    db.insert(creationLinks)
      .values({ creationId, targetType, targetId, role, position: position++ })
      .run();
  };

  for (const id of characterIds) insert("character", id);
  for (const id of scenarioIds) insert("scenario", id);
  for (const id of refIds) insert("ref", id);
  if (firstFrame) insert("version", firstFrame, "first_frame");
}

export function nextVersionNumber(creationId: number): number {
  const db = getDb();
  const row = db
    .select({ n: max(versions.number) })
    .from(versions)
    .where(eq(versions.creationId, creationId))
    .get();
  return (row?.n ?? 0) + 1;
}

/** Caminho base dos arquivos gerados de uma criação. */
export function creationDir(projectId: number, creationId: number): string {
  return `generated/${projectId}/${creationId}`;
}

/**
 * Tudo que o editor precisa. `characters`/`scenarios`/`refs` trazem o projeto
 * INTEIRO (é o que alimenta os seletores); o que está vinculado sai de `links`.
 */
export function loadCreationDetail(creationId: number) {
  const db = getDb();
  const creation = db.select().from(creations).where(eq(creations.id, creationId)).get();
  if (!creation) return null;
  const project = db.select().from(projects).where(eq(projects.id, creation.projectId)).get();
  if (!project) return null;

  return {
    creation,
    project,
    versions: db
      .select()
      .from(versions)
      .where(eq(versions.creationId, creationId))
      .orderBy(asc(versions.number))
      .all(),
    messages: db
      .select()
      .from(chatMessages)
      .where(eq(chatMessages.creationId, creationId))
      .orderBy(asc(chatMessages.createdAt), asc(chatMessages.id))
      .all(),
    links: db
      .select()
      .from(creationLinks)
      .where(eq(creationLinks.creationId, creationId))
      .orderBy(asc(creationLinks.position), asc(creationLinks.id))
      .all(),
    characters: listEntities("character", creation.projectId),
    scenarios: listEntities("scenario", creation.projectId),
    refs: db
      .select()
      .from(projectRefs)
      .where(eq(projectRefs.projectId, creation.projectId))
      .orderBy(asc(projectRefs.createdAt), asc(projectRefs.id))
      .all(),
  };
}
