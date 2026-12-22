import { NextRequest, NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { creations, versions } from "@/lib/db/schema";
import { badRequest, notFound, parseId } from "@/lib/api/http";
import { slug } from "@/lib/settings";
import { readDataFile } from "@/lib/storage";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: NextRequest, { params }: Ctx) {
  const id = parseId((await params).id);
  if (!id) return badRequest("ID inválido");

  const db = getDb();
  const creation = db.select().from(creations).where(eq(creations.id, id)).get();
  if (!creation) return notFound("Criação não encontrada");

  const number = Number(req.nextUrl.searchParams.get("version"));
  const version = Number.isInteger(number)
    ? db
        .select()
        .from(versions)
        .where(and(eq(versions.creationId, id), eq(versions.number, number)))
        .get()
    : db.select().from(versions).where(eq(versions.id, creation.currentVersionId ?? -1)).get();

  if (!version) return notFound("Versão não encontrada");
  if (!version.filePath || version.status !== "completed") {
    return badRequest("Essa versão ainda não ficou pronta.");
  }

  let data: Buffer;
  try {
    data = readDataFile(version.filePath);
  } catch {
    return notFound("Arquivo não encontrado no disco");
  }

  const isVideo = version.kind === "video";
  const filename = `${slug(creation.name, "criacao")}-v${version.number}.${isVideo ? "mp4" : "png"}`;

  return new NextResponse(new Uint8Array(data), {
    headers: {
      "Content-Type": isVideo ? "video/mp4" : "image/png",
      "Content-Disposition": `attachment; filename="${filename}"`,
    },
  });
}
