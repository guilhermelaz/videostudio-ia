import { asc, eq } from "drizzle-orm";
import { getDb } from "./db/client";
import {
  characterRefs,
  characters,
  scenarioRefs,
  scenarios,
  type Character,
  type Scenario,
} from "./db/schema";
import { downscaleForApi, toAssetPng } from "./image";
import { DEFAULT_IMAGE_MODEL, getCatalog } from "./models";
import { composeCharacterSheet, composeScenarioSheet } from "./prompt";
import { getProvider } from "./providers";
import type { InputImage } from "./providers/types";
import { deleteDataDir, readDataFile, writeDataFile } from "./storage";

export type EntityKind = "character" | "scenario";
export type Entity = Character | Scenario;

const TIMEOUT_MS = 180_000;

/** Personagem e cenário compartilham toda a mecânica; só mudam tabela, pasta e prompt. */
const CONFIG = {
  character: {
    table: characters,
    refTable: characterRefs,
    dir: "characters",
    aspectRatio: "3:4",
    compose: composeCharacterSheet,
    noun: "personagem",
  },
  scenario: {
    table: scenarios,
    refTable: scenarioRefs,
    dir: "scenarios",
    aspectRatio: "16:9",
    compose: composeScenarioSheet,
    noun: "cenário",
  },
} as const;

function refOwnerColumn(kind: EntityKind) {
  return kind === "character" ? characterRefs.characterId : scenarioRefs.scenarioId;
}

function refValues(kind: EntityKind, ownerId: number, path: string, label: string | null, now: number) {
  return kind === "character"
    ? { characterId: ownerId, path, label, createdAt: now }
    : { scenarioId: ownerId, path, label, createdAt: now };
}

export function entityDir(kind: EntityKind, projectId: number, id: number): string {
  return `uploads/${CONFIG[kind].dir}/${projectId}/${id}`;
}

export function listEntities(kind: EntityKind, projectId: number) {
  const db = getDb();
  const { table } = CONFIG[kind];
  const rows = db
    .select()
    .from(table)
    .where(eq(table.projectId, projectId))
    .orderBy(asc(table.createdAt), asc(table.id))
    .all();

  return rows.map((row) => ({
    ...row,
    refs: db
      .select()
      .from(CONFIG[kind].refTable)
      .where(eq(refOwnerColumn(kind), row.id))
      .orderBy(asc(CONFIG[kind].refTable.id))
      .all(),
  }));
}

export function getEntity(kind: EntityKind, id: number) {
  const db = getDb();
  const row = db.select().from(CONFIG[kind].table).where(eq(CONFIG[kind].table.id, id)).get();
  if (!row) return null;
  const refs = db
    .select()
    .from(CONFIG[kind].refTable)
    .where(eq(refOwnerColumn(kind), id))
    .orderBy(asc(CONFIG[kind].refTable.id))
    .all();
  return { ...row, refs };
}

/** Cria a linha + grava as referências enviadas. A folha é gerada num segundo passo. */
export function createEntity(
  kind: EntityKind,
  projectId: number,
  input: { name: string; prompt: string | null; files: { buffer: Buffer; label: string | null }[] },
) {
  const db = getDb();
  const now = Date.now();
  const row = db
    .insert(CONFIG[kind].table)
    .values({
      projectId,
      name: input.name,
      prompt: input.prompt,
      sheetPath: null,
      createdAt: now,
      updatedAt: now,
    })
    .returning()
    .get();

  for (const file of input.files) {
    const ref = db
      .insert(CONFIG[kind].refTable)
      .values(refValues(kind, row.id, "", file.label, now))
      .returning()
      .get();
    const path = writeDataFile(
      `${entityDir(kind, projectId, row.id)}/ref-${ref.id}.png`,
      file.buffer,
    );
    db.update(CONFIG[kind].refTable)
      .set({ path })
      .where(eq(CONFIG[kind].refTable.id, ref.id))
      .run();
  }

  return row;
}

export async function normalizeUpload(raw: Buffer): Promise<Buffer> {
  return toAssetPng(raw);
}

/**
 * Gera (ou regera) a folha canônica a partir das referências enviadas.
 * É ela que vira a identidade oficial da entidade nas gerações seguintes.
 */
export async function generateSheet(
  kind: EntityKind,
  id: number,
  opts: { model?: string | null } = {},
): Promise<{ sheetPath: string; costUsd: number | null; isStub: boolean }> {
  const db = getDb();
  const entity = getEntity(kind, id);
  if (!entity) throw new Error(`${CONFIG[kind].noun} não encontrado`);

  const images: InputImage[] = [];
  for (const ref of entity.refs) {
    try {
      images.push({
        data: await downscaleForApi(readDataFile(ref.path), 1024),
        mime: "image/png",
        role: kind === "character" ? "character_ref" : "scenario",
        label: entity.name,
      });
    } catch {
      // referência sumiu do disco: ignora em vez de travar a geração inteira
    }
  }

  if (images.length === 0 && !entity.prompt?.trim()) {
    throw new Error(
      `Envie ao menos uma imagem de referência ou escreva a descrição do ${CONFIG[kind].noun}.`,
    );
  }

  const catalog = await getCatalog();
  const modelId = opts.model && catalog.image.some((m) => m.id === opts.model)
    ? opts.model
    : DEFAULT_IMAGE_MODEL;
  const info = catalog.image.find((m) => m.id === modelId);

  const prompt = CONFIG[kind].compose({
    name: entity.name,
    userPrompt: entity.prompt ?? "",
    images,
  });

  const provider = getProvider();
  const aspectRatio = info?.aspectRatios.includes(CONFIG[kind].aspectRatio)
    ? CONFIG[kind].aspectRatio
    : info?.aspectRatios[0] ?? null;
  const resolution = info?.resolutions.includes("2K")
    ? "2K"
    : info?.resolutions[0] ?? null;

  const result = await provider.generateImage(modelId, {
    prompt,
    references: images,
    aspectRatio,
    resolution,
    timeoutMs: TIMEOUT_MS,
  });

  const sheetPath = writeDataFile(
    `${entityDir(kind, entity.projectId, id)}/sheet.png`,
    result.image,
  );
  db.update(CONFIG[kind].table)
    .set({ sheetPath, updatedAt: Date.now() })
    .where(eq(CONFIG[kind].table.id, id))
    .run();

  return { sheetPath, costUsd: result.costUsd, isStub: provider.isStub };
}

export function updateEntity(
  kind: EntityKind,
  id: number,
  updates: { name?: string; prompt?: string | null },
): Entity | null {
  const db = getDb();
  const values: Record<string, unknown> = { updatedAt: Date.now() };
  if (typeof updates.name === "string" && updates.name.trim()) values.name = updates.name.trim();
  if (updates.prompt !== undefined) values.prompt = updates.prompt;
  return (
    db
      .update(CONFIG[kind].table)
      .set(values)
      .where(eq(CONFIG[kind].table.id, id))
      .returning()
      .get() ?? null
  );
}

export function deleteEntity(kind: EntityKind, id: number): boolean {
  const db = getDb();
  const row = db
    .delete(CONFIG[kind].table)
    .where(eq(CONFIG[kind].table.id, id))
    .returning()
    .get();
  if (!row) return false;
  deleteDataDir(entityDir(kind, row.projectId, id));
  return true;
}

export function addRefs(
  kind: EntityKind,
  id: number,
  projectId: number,
  files: { buffer: Buffer; label: string | null }[],
) {
  const db = getDb();
  const now = Date.now();
  const created = [];
  for (const file of files) {
    const ref = db
      .insert(CONFIG[kind].refTable)
      .values(refValues(kind, id, "", file.label, now))
      .returning()
      .get();
    const path = writeDataFile(`${entityDir(kind, projectId, id)}/ref-${ref.id}.png`, file.buffer);
    db.update(CONFIG[kind].refTable)
      .set({ path })
      .where(eq(CONFIG[kind].refTable.id, ref.id))
      .run();
    created.push({ ...ref, path });
  }
  return created;
}

export function deleteRef(kind: EntityKind, refId: number): boolean {
  const db = getDb();
  const row = db
    .delete(CONFIG[kind].refTable)
    .where(eq(CONFIG[kind].refTable.id, refId))
    .returning()
    .get();
  return Boolean(row);
}
