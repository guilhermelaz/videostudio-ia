import { notFound } from "next/navigation";
import { asc, eq, inArray } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { creations, projectRefs, projects, versions } from "@/lib/db/schema";
import { listEntities } from "@/lib/entities";
import { listEpisodes, voiceOnlyCharacterIds } from "@/lib/episodes";
import { getCatalog } from "@/lib/models";
import { readDefaults } from "@/lib/settings";
import { ProjectHub, type CreationItem } from "@/components/project/ProjectHub";

export const dynamic = "force-dynamic";

export const metadata = { title: "Projeto · VideoStudio IA" };

export default async function ProjetoPage({ params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0) notFound();

  const db = getDb();
  const project = db.select().from(projects).where(eq(projects.id, id)).get();
  if (!project) notFound();

  const creationRows = db
    .select().from(creations)
    .where(eq(creations.projectId, id))
    .orderBy(asc(creations.sortOrder), asc(creations.id))
    .all();

  const versionRows = creationRows.length
    ? db
        .select().from(versions)
        .where(inArray(versions.creationId, creationRows.map((c) => c.id)))
        .orderBy(asc(versions.number))
        .all()
    : [];

  const items: CreationItem[] = creationRows.map((c) => {
    const own = versionRows.filter((v) => v.creationId === c.id);
    const current = own.find((v) => v.id === c.currentVersionId) ?? own[own.length - 1] ?? null;
    const cost = own.reduce((sum, v) => sum + (v.costUsd ?? 0), 0);
    return {
      id: c.id,
      kind: c.kind,
      name: c.name,
      currentVersion: current,
      versionCount: own.length,
      costUsd: cost || null,
    };
  });

  const refs = db
    .select().from(projectRefs)
    .where(eq(projectRefs.projectId, id))
    .orderBy(asc(projectRefs.createdAt), asc(projectRefs.id))
    .all();

  const voiceOnly = voiceOnlyCharacterIds(id);

  return (
    <ProjectHub
      project={project}
      projectCount={db.select().from(projects).all().length}
      catalog={await getCatalog()}
      defaults={readDefaults()}
      characters={listEntities("character", id).map((c) => ({ ...c, voiceOnly: voiceOnly.has(c.id) }))}
      scenarios={listEntities("scenario", id)}
      refs={refs}
      creations={items}
      episodes={listEpisodes(id)}
    />
  );
}
