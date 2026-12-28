import { NextRequest, NextResponse } from "next/server";
import { asc, eq, inArray } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import {
  chatMessages,
  characterRefs,
  characters,
  creationLinks,
  creations,
  episodes,
  projectRefs,
  projects,
  scenarioRefs,
  scenarios,
  scenes,
  versions,
} from "@/lib/db/schema";
import { badRequest, notFound, parseId } from "@/lib/api/http";
import { creationDir } from "@/lib/creation";
import { entityDir } from "@/lib/entities";
import { normalizeShots, parseShots } from "@/lib/novela/script";
import { readDataFile, writeDataFile } from "@/lib/storage";

type Ctx = { params: Promise<{ id: string }> };

/** "Projeto" → "Projeto (cópia)"; "Projeto (cópia)" → "Projeto (cópia 2)". */
function copyName(name: string, taken: string[]): string {
  const base = name.replace(/ \(cópia( \d+)?\)$/, "");
  let candidate = `${base} (cópia)`;
  for (let n = 2; taken.includes(candidate); n++) candidate = `${base} (cópia ${n})`;
  return candidate;
}

/** Copia o arquivo; devolve o destino, ou null se o original sumiu do disco. */
function copyFile(from: string | null, to: string): string | null {
  if (!from) return null;
  try {
    return writeDataFile(to, readDataFile(from));
  } catch {
    return null;
  }
}

export async function POST(_req: NextRequest, { params }: Ctx) {
  const id = parseId((await params).id);
  if (!id) return badRequest("ID inválido");

  const db = getDb();
  const source = db.select().from(projects).where(eq(projects.id, id)).get();
  if (!source) return notFound("Projeto não encontrado");

  const now = Date.now();
  const names = db
    .select({ name: projects.name })
    .from(projects)
    .all()
    .map((p) => p.name);

  const copy = db
    .insert(projects)
    .values({
      name: copyName(source.name, names),
      agentBudgetUsd: source.agentBudgetUsd,
      createdAt: now,
      updatedAt: now,
    })
    .returning()
    .get();

  // ── personagens e cenários ────────────────────────────────────────────────
  const characterMap = new Map<number, number>();
  const sourceCharacters = db
    .select()
    .from(characters)
    .where(eq(characters.projectId, id))
    .orderBy(asc(characters.id))
    .all();
  const sourceCharacterRefs = sourceCharacters.length
    ? db
        .select()
        .from(characterRefs)
        .where(inArray(characterRefs.characterId, sourceCharacters.map((c) => c.id)))
        .orderBy(asc(characterRefs.id))
        .all()
    : [];

  for (const character of sourceCharacters) {
    const inserted = db
      .insert(characters)
      .values({
        projectId: copy.id,
        name: character.name,
        prompt: character.prompt,
        voice: character.voice,
        sheetPath: null,
        createdAt: character.createdAt,
        updatedAt: now,
      })
      .returning()
      .get();
    characterMap.set(character.id, inserted.id);

    const dir = entityDir("character", copy.id, inserted.id);
    const sheetPath = copyFile(character.sheetPath, `${dir}/sheet.png`);
    if (sheetPath) {
      const turnaroundPath = copyFile(character.turnaroundPath, `${dir}/turnaround.png`);
      db.update(characters).set({ sheetPath, turnaroundPath, approvedAt: character.approvedAt }).where(eq(characters.id, inserted.id)).run();
    }

    for (const ref of sourceCharacterRefs.filter((r) => r.characterId === character.id)) {
      const row = db
        .insert(characterRefs)
        .values({ characterId: inserted.id, path: "", label: ref.label, createdAt: ref.createdAt })
        .returning()
        .get();
      const path = copyFile(ref.path, `${dir}/ref-${row.id}.png`);
      if (path) db.update(characterRefs).set({ path }).where(eq(characterRefs.id, row.id)).run();
      else db.delete(characterRefs).where(eq(characterRefs.id, row.id)).run();
    }
  }

  const scenarioMap = new Map<number, number>();
  const sourceScenarios = db
    .select()
    .from(scenarios)
    .where(eq(scenarios.projectId, id))
    .orderBy(asc(scenarios.id))
    .all();
  const sourceScenarioRefs = sourceScenarios.length
    ? db
        .select()
        .from(scenarioRefs)
        .where(inArray(scenarioRefs.scenarioId, sourceScenarios.map((s) => s.id)))
        .orderBy(asc(scenarioRefs.id))
        .all()
    : [];

  for (const scenario of sourceScenarios) {
    const inserted = db
      .insert(scenarios)
      .values({
        projectId: copy.id,
        name: scenario.name,
        prompt: scenario.prompt,
        sheetPath: null,
        createdAt: scenario.createdAt,
        updatedAt: now,
      })
      .returning()
      .get();
    scenarioMap.set(scenario.id, inserted.id);

    const dir = entityDir("scenario", copy.id, inserted.id);
    const sheetPath = copyFile(scenario.sheetPath, `${dir}/sheet.png`);
    if (sheetPath) {
      db.update(scenarios).set({ sheetPath, approvedAt: scenario.approvedAt }).where(eq(scenarios.id, inserted.id)).run();
    }

    for (const ref of sourceScenarioRefs.filter((r) => r.scenarioId === scenario.id)) {
      const row = db
        .insert(scenarioRefs)
        .values({ scenarioId: inserted.id, path: "", label: ref.label, createdAt: ref.createdAt })
        .returning()
        .get();
      const path = copyFile(ref.path, `${dir}/ref-${row.id}.png`);
      if (path) db.update(scenarioRefs).set({ path }).where(eq(scenarioRefs.id, row.id)).run();
      else db.delete(scenarioRefs).where(eq(scenarioRefs.id, row.id)).run();
    }
  }

  // ── referências soltas ────────────────────────────────────────────────────
  const refMap = new Map<number, number>();
  for (const ref of db.select().from(projectRefs).where(eq(projectRefs.projectId, id)).all()) {
    const row = db
      .insert(projectRefs)
      .values({ projectId: copy.id, path: "", label: ref.label, createdAt: ref.createdAt })
      .returning()
      .get();
    const path = copyFile(ref.path, `uploads/refs/${copy.id}/${row.id}.png`);
    if (path) {
      db.update(projectRefs).set({ path }).where(eq(projectRefs.id, row.id)).run();
      refMap.set(ref.id, row.id);
    } else {
      db.delete(projectRefs).where(eq(projectRefs.id, row.id)).run();
    }
  }

  // ── criações, versões, chat e vínculos ────────────────────────────────────
  const sourceCreations = db
    .select()
    .from(creations)
    .where(eq(creations.projectId, id))
    .orderBy(asc(creations.sortOrder), asc(creations.id))
    .all();

  const creationMap = new Map<number, number>();
  const versionMap = new Map<number, number>();

  for (const creation of sourceCreations) {
    const inserted = db
      .insert(creations)
      .values({
        projectId: copy.id,
        kind: creation.kind,
        name: creation.name,
        currentVersionId: null,
        settings: creation.settings,
        sortOrder: creation.sortOrder,
        createdAt: creation.createdAt,
        updatedAt: now,
      })
      .returning()
      .get();
    creationMap.set(creation.id, inserted.id);

    const dir = creationDir(copy.id, inserted.id);
    const sourceVersions = db
      .select()
      .from(versions)
      .where(eq(versions.creationId, creation.id))
      .orderBy(asc(versions.number))
      .all();

    for (const version of sourceVersions) {
      const ext = version.kind === "video" ? "mp4" : "png";
      const filePath = copyFile(version.filePath, `${dir}/v${version.number}.${ext}`);
      const posterPath = copyFile(version.posterPath, `${dir}/v${version.number}.poster.jpg`);

      // um job em andamento não é transferível: a cópia nasce como falha explícita
      const pending = version.status === "pending" || version.status === "running";
      const status = pending ? "failed" : filePath ? version.status : "failed";

      const row = db
        .insert(versions)
        .values({
          creationId: inserted.id,
          number: version.number,
          kind: version.kind,
          filePath,
          posterPath,
          model: version.model,
          prompt: version.prompt,
          params: version.params,
          status,
          jobId: null,
          error: pending
            ? "Geração em andamento não foi copiada — gere de novo nesta cópia."
            : filePath
              ? version.error
              : "Arquivo original não estava mais no disco.",
          costUsd: version.costUsd,
          durationMs: version.durationMs,
          parentVersionId: version.parentVersionId
            ? versionMap.get(version.parentVersionId) ?? null
            : null,
          label: version.label,
          createdAt: version.createdAt,
        })
        .returning()
        .get();
      versionMap.set(version.id, row.id);
    }

    for (const message of db
      .select()
      .from(chatMessages)
      .where(eq(chatMessages.creationId, creation.id))
      .orderBy(asc(chatMessages.createdAt), asc(chatMessages.id))
      .all()) {
      db.insert(chatMessages)
        .values({
          creationId: inserted.id,
          role: message.role,
          content: message.content,
          versionId: message.versionId ? versionMap.get(message.versionId) ?? null : null,
          error: message.error,
          createdAt: message.createdAt,
        })
        .run();
    }

    if (creation.currentVersionId) {
      const mapped = versionMap.get(creation.currentVersionId);
      if (mapped) {
        db.update(creations)
          .set({ currentVersionId: mapped })
          .where(eq(creations.id, inserted.id))
          .run();
      }
    }
  }

  // os vínculos só podem ser remapeados depois que tudo acima existe
  for (const creation of sourceCreations) {
    const target = creationMap.get(creation.id);
    if (!target) continue;
    for (const link of db
      .select()
      .from(creationLinks)
      .where(eq(creationLinks.creationId, creation.id))
      .orderBy(asc(creationLinks.position), asc(creationLinks.id))
      .all()) {
      const mapped =
        link.targetType === "character"
          ? characterMap.get(link.targetId)
          : link.targetType === "scenario"
            ? scenarioMap.get(link.targetId)
            : link.targetType === "ref"
              ? refMap.get(link.targetId)
              : versionMap.get(link.targetId);
      if (!mapped) continue;
      db.insert(creationLinks)
        .values({
          creationId: target,
          targetType: link.targetType,
          targetId: mapped,
          role: link.role,
          position: link.position,
        })
        .run();
    }
  }

  // ── episódios e cenas ─────────────────────────────────────────────────────
  // os ajustes da revisão ficam de fora: são conversa sobre o trabalho original
  const mapped = (map: Map<number, number>, old: number | null) => (old ? map.get(old) ?? null : null);
  for (const { id: episodeId, ...episode } of db
    .select()
    .from(episodes)
    .where(eq(episodes.projectId, id))
    .orderBy(asc(episodes.number), asc(episodes.id))
    .all()) {
    const target = db
      .insert(episodes)
      .values({ ...episode, projectId: copy.id, updatedAt: now })
      .returning()
      .get();
    for (const { id: _sceneId, ...scene } of db
      .select()
      .from(scenes)
      .where(eq(scenes.episodeId, episodeId))
      .orderBy(asc(scenes.position), asc(scenes.id))
      .all()) {
      const shots = parseShots(scene.shots).map((shot) => ({
        ...shot,
        characterIds: shot.characterIds.flatMap((c) => characterMap.get(c) ?? []),
        speakerId: mapped(characterMap, shot.speakerId),
      }));
      db.insert(scenes)
        .values({
          ...scene,
          episodeId: target.id,
          scenarioId: mapped(scenarioMap, scene.scenarioId),
          shots: JSON.stringify(normalizeShots(shots)),
          imageCreationId: mapped(creationMap, scene.imageCreationId),
          videoCreationId: mapped(creationMap, scene.videoCreationId),
          approvedImageVersionId: mapped(versionMap, scene.approvedImageVersionId),
          approvedVideoVersionId: mapped(versionMap, scene.approvedVideoVersionId),
          updatedAt: now,
        })
        .run();
    }
  }

  return NextResponse.json({ id: copy.id }, { status: 201 });
}
