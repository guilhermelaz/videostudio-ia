import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { projectRefs, projects } from "@/lib/db/schema";
import { badRequest, notFound } from "@/lib/api/http";
import { addRefs, getEntity, importSheet, normalizeUpload } from "@/lib/entities";
import { importSceneFrame, StudioError } from "@/lib/episodes";
import { buildEpisodeZip, planExport } from "@/lib/episode-export";
import { readLink } from "@/lib/mcp/auth";
import { writeDataFile } from "@/lib/storage";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const MAX_UPLOAD = 25 * 1024 * 1024;

type Ctx = { params: Promise<{ token: string }> };

function expired() {
  return NextResponse.json({ error: "Link inválido ou vencido. Peça outro." }, { status: 403 });
}

/** Download da exportação, sem cookie: a assinatura do link é a autorização. */
export async function GET(_req: NextRequest, { params }: Ctx) {
  const link = readLink((await params).token);
  if (link?.kind !== "episode") return expired();
  const opts = { mediaRoot: link.mediaRoot, onlyApproved: link.onlyApproved };
  const plan = await planExport(link.id, opts);
  if (!plan) return notFound("Episódio não encontrado");
  const zip = await buildEpisodeZip(plan, opts);
  return new NextResponse(new Uint8Array(zip), {
    headers: {
      "Content-Type": "application/zip",
      "Content-Length": String(zip.length),
      "Content-Disposition": `attachment; filename="${plan.folder}.zip"`,
    },
  });
}

/** Recebe a imagem crua (curl -T). */
export async function PUT(req: NextRequest, { params }: Ctx) {
  const link = readLink((await params).token);
  if (link?.kind !== "upload") return expired();
  if (Number(req.headers.get("content-length") ?? 0) > MAX_UPLOAD) return badRequest("A imagem passa de 25 MB.");
  const raw = Buffer.from(await req.arrayBuffer());
  if (raw.length === 0 || raw.length > MAX_UPLOAD) return badRequest("Envie uma imagem de até 25 MB.");

  let buffer: Buffer;
  try {
    buffer = await normalizeUpload(raw);
  } catch {
    return badRequest("O arquivo não é uma imagem que eu consiga ler.");
  }

  if (link.target === "project") {
    const db = getDb();
    if (!db.select().from(projects).where(eq(projects.id, link.id)).get()) return notFound("Projeto não encontrado");
    const row = db
      .insert(projectRefs)
      .values({ projectId: link.id, path: "", label: link.label, createdAt: Date.now() })
      .returning()
      .get();
    const path = writeDataFile(`uploads/refs/${link.id}/${row.id}.png`, buffer);
    db.update(projectRefs).set({ path }).where(eq(projectRefs.id, row.id)).run();
    return NextResponse.json({ ok: true, imagemDeApoioId: row.id }, { status: 201 });
  }

  // folha e quadro prontos guardam o arquivo original; `buffer` só provou que é uma imagem
  if (link.target === "scene") {
    try {
      const version = await importSceneFrame(link.id, raw);
      return NextResponse.json({ ok: true, versaoId: version.id }, { status: 201 });
    } catch (e) {
      if (e instanceof StudioError) return badRequest(e.message);
      throw e;
    }
  }

  const entity = getEntity(link.target, link.id);
  if (!entity) return notFound("Destino não encontrado");
  if (link.asSheet) {
    await importSheet(link.target, link.id, raw);
    return NextResponse.json({ ok: true, folha: true }, { status: 201 });
  }
  addRefs(link.target, link.id, entity.projectId, [{ buffer, label: link.label }]);
  return NextResponse.json({ ok: true, referencias: entity.refs.length + 1 }, { status: 201 });
}

export { PUT as POST };
