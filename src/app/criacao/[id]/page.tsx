import { notFound } from "next/navigation";
import { asc, eq, inArray } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import {
  characterRefs,
  characters,
  chatMessages,
  creationLinks,
  creations,
  projectRefs,
  projects,
  scenarioRefs,
  scenarios,
  versions,
} from "@/lib/db/schema";
import { getCatalog } from "@/lib/models";
import { CreationView } from "@/components/editor/CreationView";

export const dynamic = "force-dynamic";

export const metadata = { title: "Criação · VideoStudio IA" };

export default async function CreationPage({ params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0) notFound();

  const db = getDb();
  const creation = db.select().from(creations).where(eq(creations.id, id)).get();
  if (!creation) notFound();

  const project = db.select().from(projects).where(eq(projects.id, creation.projectId)).get();
  if (!project) notFound();

  const creationVersions = db
    .select().from(versions)
    .where(eq(versions.creationId, id))
    .orderBy(asc(versions.number))
    .all();

  const messages = db
    .select().from(chatMessages)
    .where(eq(chatMessages.creationId, id))
    .orderBy(asc(chatMessages.createdAt), asc(chatMessages.id))
    .all();

  const links = db
    .select().from(creationLinks)
    .where(eq(creationLinks.creationId, id))
    .orderBy(asc(creationLinks.position), asc(creationLinks.id))
    .all();

  // o chat vincula/desvincula, então precisa do elenco do projeto inteiro, não só do já vinculado
  const projectCharacters = db
    .select().from(characters)
    .where(eq(characters.projectId, project.id))
    .orderBy(asc(characters.createdAt), asc(characters.id))
    .all();
  const charRefRows = projectCharacters.length
    ? db
        .select().from(characterRefs)
        .where(inArray(characterRefs.characterId, projectCharacters.map((c) => c.id)))
        .orderBy(asc(characterRefs.id))
        .all()
    : [];

  const projectScenarios = db
    .select().from(scenarios)
    .where(eq(scenarios.projectId, project.id))
    .orderBy(asc(scenarios.createdAt), asc(scenarios.id))
    .all();
  const scenarioRefRows = projectScenarios.length
    ? db
        .select().from(scenarioRefs)
        .where(inArray(scenarioRefs.scenarioId, projectScenarios.map((s) => s.id)))
        .orderBy(asc(scenarioRefs.id))
        .all()
    : [];

  const refs = db
    .select().from(projectRefs)
    .where(eq(projectRefs.projectId, project.id))
    .orderBy(asc(projectRefs.createdAt), asc(projectRefs.id))
    .all();

  const catalog = await getCatalog();

  return (
    <CreationView
      creation={creation}
      project={project}
      versions={creationVersions}
      messages={messages}
      links={links}
      characters={projectCharacters.map((c) => ({
        ...c,
        refs: charRefRows.filter((r) => r.characterId === c.id),
      }))}
      scenarios={projectScenarios.map((s) => ({
        ...s,
        refs: scenarioRefRows.filter((r) => r.scenarioId === s.id),
      }))}
      refs={refs}
      catalog={catalog}
    />
  );
}
