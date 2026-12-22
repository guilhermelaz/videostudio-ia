import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { creations, projects, versions } from "@/lib/db/schema";
import { badRequest, notFound, parseId } from "@/lib/api/http";
import { creationDir, loadCreationDetail, setCreationLinks } from "@/lib/creation";
import { deleteDataDir } from "@/lib/storage";

type Ctx = { params: Promise<{ id: string }> };

function idList(raw: unknown): number[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  return raw.map(Number).filter((n) => Number.isInteger(n) && n > 0);
}

export async function GET(_req: NextRequest, { params }: Ctx) {
  const id = parseId((await params).id);
  if (!id) return badRequest("ID inválido");
  const detail = loadCreationDetail(id);
  if (!detail) return notFound("Criação não encontrada");
  return NextResponse.json(detail);
}

export async function PATCH(req: NextRequest, { params }: Ctx) {
  const id = parseId((await params).id);
  if (!id) return badRequest("ID inválido");

  const db = getDb();
  const creation = db.select().from(creations).where(eq(creations.id, id)).get();
  if (!creation) return notFound("Criação não encontrada");

  const body = await req.json().catch(() => ({}));
  const updates: Record<string, unknown> = {};

  if (typeof body?.name === "string" && body.name.trim()) updates.name = body.name.trim();
  if (body?.settings && typeof body.settings === "object") {
    updates.settings = JSON.stringify(body.settings);
  }
  if (Number.isInteger(body?.currentVersionId)) {
    const version = db.select().from(versions).where(eq(versions.id, body.currentVersionId)).get();
    if (!version || version.creationId !== id) return badRequest("Versão inválida");
    updates.currentVersionId = body.currentVersionId;
  }

  const characterIds = idList(body?.characterIds);
  const scenarioIds = idList(body?.scenarioIds);
  const refIds = idList(body?.refIds);
  const touchesLinks =
    characterIds !== undefined ||
    scenarioIds !== undefined ||
    refIds !== undefined ||
    body?.firstFrameVersionId !== undefined;

  if (Object.keys(updates).length === 0 && !touchesLinks) {
    return badRequest("Nada para atualizar");
  }

  if (touchesLinks) {
    setCreationLinks(id, {
      characterIds,
      scenarioIds,
      refIds,
      firstFrameVersionId:
        body?.firstFrameVersionId === undefined
          ? undefined
          : Number.isInteger(body.firstFrameVersionId)
            ? Number(body.firstFrameVersionId)
            : null,
    });
  }

  updates.updatedAt = Date.now();
  const updated = db.update(creations).set(updates).where(eq(creations.id, id)).returning().get();
  db.update(projects)
    .set({ updatedAt: Date.now() })
    .where(eq(projects.id, creation.projectId))
    .run();

  return NextResponse.json({ creation: updated });
}

export async function DELETE(_req: NextRequest, { params }: Ctx) {
  const id = parseId((await params).id);
  if (!id) return badRequest("ID inválido");

  const db = getDb();
  const deleted = db.delete(creations).where(eq(creations.id, id)).returning().get();
  if (!deleted) return notFound("Criação não encontrada");

  deleteDataDir(creationDir(deleted.projectId, id));
  return NextResponse.json({ ok: true });
}
