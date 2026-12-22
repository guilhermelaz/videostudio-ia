import { NextRequest, NextResponse } from "next/server";
import { eq, max } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { chatMessages, creations, projects } from "@/lib/db/schema";
import { badRequest, notFound, parseId } from "@/lib/api/http";
import { setCreationLinks } from "@/lib/creation";

type Ctx = { params: Promise<{ id: string }> };

const WELCOME: Record<"image" | "video", string> = {
  image: "Descreva a imagem que você quer. Cite os personagens pelo nome — eles vão junto como referência.",
  video: "Descreva a cena: quem aparece, o que acontece e como a câmera se move. Um clipe = um plano só.",
};

function idList(raw: unknown): number[] {
  return Array.isArray(raw) ? raw.map(Number).filter((n) => Number.isInteger(n) && n > 0) : [];
}

export async function POST(req: NextRequest, { params }: Ctx) {
  const projectId = parseId((await params).id);
  if (!projectId) return badRequest("ID inválido");

  const db = getDb();
  if (!db.select().from(projects).where(eq(projects.id, projectId)).get()) {
    return notFound("Projeto não encontrado");
  }

  const body = await req.json().catch(() => null);
  const kind: "image" | "video" | null =
    body?.kind === "image" || body?.kind === "video" ? body.kind : null;
  if (!kind) return badRequest("Tipo inválido: use 'image' ou 'video'.");

  const name = typeof body?.name === "string" ? body.name.trim() : "";
  if (!name) return badRequest(`Dê um nome ${kind === "video" ? "ao vídeo" : "à imagem"}.`);

  const now = Date.now();
  const nextOrder =
    (db
      .select({ n: max(creations.sortOrder) })
      .from(creations)
      .where(eq(creations.projectId, projectId))
      .get()?.n ?? 0) + 1;

  const creation = db
    .insert(creations)
    .values({
      projectId,
      kind,
      name,
      settings: body?.settings ? JSON.stringify(body.settings) : null,
      sortOrder: nextOrder,
      createdAt: now,
      updatedAt: now,
    })
    .returning()
    .get();

  setCreationLinks(creation.id, {
    characterIds: idList(body?.characterIds),
    scenarioIds: idList(body?.scenarioIds),
    refIds: idList(body?.refIds),
    firstFrameVersionId: Number.isInteger(body?.firstFrameVersionId)
      ? Number(body.firstFrameVersionId)
      : null,
  });

  db.insert(chatMessages)
    .values({ creationId: creation.id, role: "ai", content: WELCOME[kind], createdAt: now })
    .run();

  db.update(projects).set({ updatedAt: now }).where(eq(projects.id, projectId)).run();

  return NextResponse.json({ creation }, { status: 201 });
}
