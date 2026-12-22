import { NextRequest, NextResponse } from "next/server";
import { asc, eq } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { projectRefs, projects } from "@/lib/db/schema";
import { badRequest, fileLabel, formFiles, formLabels, notFound, parseId } from "@/lib/api/http";
import { toAssetPng } from "@/lib/image";
import { writeDataFile } from "@/lib/storage";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: NextRequest, { params }: Ctx) {
  const id = parseId((await params).id);
  if (!id) return badRequest("ID inválido");
  const refs = getDb()
    .select()
    .from(projectRefs)
    .where(eq(projectRefs.projectId, id))
    .orderBy(asc(projectRefs.createdAt), asc(projectRefs.id))
    .all();
  return NextResponse.json(refs);
}

export async function POST(req: NextRequest, { params }: Ctx) {
  const id = parseId((await params).id);
  if (!id) return badRequest("ID inválido");

  const db = getDb();
  if (!db.select().from(projects).where(eq(projects.id, id)).get()) {
    return notFound("Projeto não encontrado");
  }

  const form = await req.formData().catch(() => null);
  if (!form) return badRequest("Envio inválido.");
  const files = formFiles(form, "file");
  const labels = formLabels(form, "labels");
  if (files.length === 0) return badRequest("Nenhuma imagem enviada.");

  const now = Date.now();
  const created = [];
  for (const [i, file] of files.entries()) {
    let png: Buffer;
    try {
      png = await toAssetPng(Buffer.from(await file.arrayBuffer()));
    } catch {
      continue; // anexo inválido não derruba os outros
    }
    const row = db
      .insert(projectRefs)
      .values({ projectId: id, path: "", label: fileLabel(file, labels[i]), createdAt: now })
      .returning()
      .get();
    const path = writeDataFile(`uploads/refs/${id}/${row.id}.png`, png);
    db.update(projectRefs).set({ path }).where(eq(projectRefs.id, row.id)).run();
    created.push({ ...row, path });
  }

  if (created.length === 0) return badRequest("Nenhuma imagem válida enviada.");
  return NextResponse.json(created, { status: 201 });
}
