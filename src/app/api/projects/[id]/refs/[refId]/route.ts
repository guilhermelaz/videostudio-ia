import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { projectRefs } from "@/lib/db/schema";
import { badRequest, notFound, parseId } from "@/lib/api/http";
import { deleteDataFile } from "@/lib/storage";

type Ctx = { params: Promise<{ id: string; refId: string }> };

export async function PATCH(req: NextRequest, { params }: Ctx) {
  const { id, refId } = await params;
  const projectId = parseId(id);
  const ref = parseId(refId);
  if (!projectId || !ref) return badRequest("ID inválido");

  const body = await req.json().catch(() => ({}));
  if (typeof body?.label !== "string") return badRequest("Nada para atualizar");

  const db = getDb();
  const existing = db.select().from(projectRefs).where(eq(projectRefs.id, ref)).get();
  if (!existing || existing.projectId !== projectId) return notFound("Referência não encontrada");

  const updated = db
    .update(projectRefs)
    .set({ label: body.label.trim() || null })
    .where(eq(projectRefs.id, ref))
    .returning()
    .get();
  return NextResponse.json({ ref: updated });
}

export async function DELETE(_req: NextRequest, { params }: Ctx) {
  const { id, refId } = await params;
  const projectId = parseId(id);
  const ref = parseId(refId);
  if (!projectId || !ref) return badRequest("ID inválido");

  const db = getDb();
  const existing = db.select().from(projectRefs).where(eq(projectRefs.id, ref)).get();
  if (!existing || existing.projectId !== projectId) return notFound("Referência não encontrada");

  db.delete(projectRefs).where(eq(projectRefs.id, ref)).run();
  deleteDataFile(existing.path);
  return NextResponse.json({ ok: true });
}
