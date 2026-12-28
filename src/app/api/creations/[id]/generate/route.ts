import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { creations } from "@/lib/db/schema";
import { badRequest, notFound, parseId } from "@/lib/api/http";
import { generateCreation } from "@/lib/generate";

export const maxDuration = 300;

type Ctx = { params: Promise<{ id: string }> };

function decodeDataUrl(raw: unknown): Buffer | null {
  if (typeof raw !== "string") return null;
  const match = /^data:image\/[a-z+]+;base64,(.+)$/i.exec(raw.trim());
  if (!match) return null;
  try {
    return Buffer.from(match[1], "base64");
  } catch {
    return null;
  }
}

export async function POST(req: NextRequest, { params }: Ctx) {
  const id = parseId((await params).id);
  if (!id) return badRequest("ID inválido");

  const creation = getDb().select().from(creations).where(eq(creations.id, id)).get();
  if (!creation) return notFound("Criação não encontrada");

  const body = await req.json().catch(() => null);
  const prompt = typeof body?.prompt === "string" ? body.prompt.trim() : "";
  if (!prompt) {
    return badRequest(
      creation.kind === "video" ? "Descreva a cena desejada." : "Descreva a imagem desejada.",
    );
  }

  const attachments: { buffer: Buffer; label: string | null }[] = [];
  if (Array.isArray(body?.attachments)) {
    for (const raw of body.attachments.slice(0, 6)) {
      const buffer = decodeDataUrl(raw?.dataUrl ?? raw);
      if (!buffer) continue;
      attachments.push({
        buffer,
        label: typeof raw?.name === "string" ? raw.name.slice(0, 60) : null,
      });
    }
  }

  const result = await generateCreation(id, {
    prompt,
    settings: body?.settings && typeof body.settings === "object" ? body.settings : undefined,
    attachments,
    annotation: decodeDataUrl(body?.annotationPng),
    firstFrame: decodeDataUrl(body?.firstFramePng) ?? undefined,
    continuation: body?.continuation === true,
  });
  if (!result) return notFound("Criação não encontrada");

  const { userMessage, aiMessage, version } = result;
  const pending = version?.status === "pending" || version?.status === "running";
  return NextResponse.json({ userMessage, aiMessage, version }, { status: pending ? 202 : 200 });
}
