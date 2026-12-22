import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { projects } from "@/lib/db/schema";
import { badRequest, notFound, parseId } from "@/lib/api/http";
import { loadProjectDetail } from "@/lib/project";
import { deleteDataDir } from "@/lib/storage";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: NextRequest, { params }: Ctx) {
  const id = parseId((await params).id);
  if (!id) return badRequest("ID inválido");

  const detail = loadProjectDetail(id);
  if (!detail) return notFound("Projeto não encontrado");
  return NextResponse.json(detail);
}

export async function PATCH(req: NextRequest, { params }: Ctx) {
  const id = parseId((await params).id);
  if (!id) return badRequest("ID inválido");

  const body = await req.json().catch(() => ({}));
  const name = typeof body?.name === "string" ? body.name.trim() : "";
  if (!name) return badRequest("Nada para atualizar");

  const project = getDb()
    .update(projects)
    .set({ name, updatedAt: Date.now() })
    .where(eq(projects.id, id))
    .returning()
    .get();
  if (!project) return notFound("Projeto não encontrado");
  return NextResponse.json({ project });
}

export async function DELETE(_req: NextRequest, { params }: Ctx) {
  const id = parseId((await params).id);
  if (!id) return badRequest("ID inválido");

  const deleted = getDb().delete(projects).where(eq(projects.id, id)).returning().get();
  if (!deleted) return notFound("Projeto não encontrado");

  deleteDataDir(`generated/${id}`);
  deleteDataDir(`uploads/characters/${id}`);
  deleteDataDir(`uploads/scenarios/${id}`);
  deleteDataDir(`uploads/refs/${id}`);
  return NextResponse.json({ ok: true });
}
