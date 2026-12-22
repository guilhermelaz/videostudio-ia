import { Suspense } from "react";
import { desc } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { characters, creations, projects, versions } from "@/lib/db/schema";
import { ProjectsView, ProjectListItem } from "@/components/projects/ProjectsView";

export const dynamic = "force-dynamic";

export const metadata = { title: "Meus projetos · VideoStudio IA" };

export default function ProjetosPage() {
  const db = getDb();
  const list = db.select().from(projects).orderBy(desc(projects.updatedAt)).all();
  const allCreations = db.select().from(creations).all();
  const allVersions = db.select().from(versions).all();
  const allCharacters = db.select().from(characters).all();

  const items: ProjectListItem[] = list.map((p) => {
    const own = allCreations.filter((c) => c.projectId === p.id);
    const ownIds = new Set(own.map((c) => c.id));
    const ownVersions = allVersions.filter((v) => ownIds.has(v.creationId));

    // capa = versão pronta mais recente, preferindo vídeo (é o produto final)
    const done = ownVersions
      .filter((v) => v.status === "completed")
      .sort((a, b) => b.createdAt - a.createdAt);
    const cover = done.find((v) => v.kind === "video") ?? done[0];

    return {
      id: p.id,
      name: p.name,
      updatedAt: p.updatedAt,
      coverPath: cover ? cover.posterPath ?? cover.filePath : null,
      videoCount: own.filter((c) => c.kind === "video").length,
      imageCount: own.filter((c) => c.kind === "image").length,
      characterCount: allCharacters.filter((c) => c.projectId === p.id).length,
      costUsd: ownVersions.reduce((sum, v) => sum + (v.costUsd ?? 0), 0),
    };
  });

  return (
    <Suspense>
      <ProjectsView initialProjects={items} />
    </Suspense>
  );
}
