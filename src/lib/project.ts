import { asc, eq, inArray } from "drizzle-orm";
import { getDb } from "./db/client";
import {
  creations,
  projectRefs,
  projects,
  versions,
  type Creation,
  type Version,
} from "./db/schema";
import { listEntities } from "./entities";

export type CreationSummary = Creation & {
  currentVersion: Version | null;
  versionCount: number;
  costUsd: number;
};

export type ProjectDetail = {
  project: typeof projects.$inferSelect;
  characters: ReturnType<typeof listEntities>;
  scenarios: ReturnType<typeof listEntities>;
  refs: (typeof projectRefs.$inferSelect)[];
  creations: CreationSummary[];
};

export function loadProjectDetail(id: number): ProjectDetail | null {
  const db = getDb();
  const project = db.select().from(projects).where(eq(projects.id, id)).get();
  if (!project) return null;

  const rows = db
    .select()
    .from(creations)
    .where(eq(creations.projectId, id))
    .orderBy(asc(creations.sortOrder), asc(creations.id))
    .all();

  const ids = rows.map((c) => c.id);
  const allVersions = ids.length
    ? db.select().from(versions).where(inArray(versions.creationId, ids)).all()
    : [];

  return {
    project,
    characters: listEntities("character", id),
    scenarios: listEntities("scenario", id),
    refs: db
      .select()
      .from(projectRefs)
      .where(eq(projectRefs.projectId, id))
      .orderBy(asc(projectRefs.createdAt), asc(projectRefs.id))
      .all(),
    creations: rows.map((c) => {
      const own = allVersions.filter((v) => v.creationId === c.id);
      const current =
        own.find((v) => v.id === c.currentVersionId) ??
        [...own].sort((a, b) => b.number - a.number)[0] ??
        null;
      return {
        ...c,
        currentVersion: current,
        versionCount: own.length,
        costUsd: own.reduce((sum, v) => sum + (v.costUsd ?? 0), 0),
      };
    }),
  };
}
