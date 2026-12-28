import { NextRequest, NextResponse } from "next/server";
import { asc, eq } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { chatMessages, creations, versions } from "@/lib/db/schema";
import { badRequest, notFound, parseId } from "@/lib/api/http";
import { advanceCreation } from "@/lib/jobs";

export const maxDuration = 300;

type Ctx = { params: Promise<{ id: string }> };

function reply(creationId: number) {
  const db = getDb();
  return NextResponse.json({
    creation: db.select().from(creations).where(eq(creations.id, creationId)).get(),
    versions: db
      .select()
      .from(versions)
      .where(eq(versions.creationId, creationId))
      .orderBy(asc(versions.number))
      .all(),
    messages: db
      .select()
      .from(chatMessages)
      .where(eq(chatMessages.creationId, creationId))
      .orderBy(asc(chatMessages.createdAt), asc(chatMessages.id))
      .all(),
  });
}

export async function GET(_req: NextRequest, { params }: Ctx) {
  const id = parseId((await params).id);
  if (!id) return badRequest("ID inválido");
  if (!getDb().select().from(creations).where(eq(creations.id, id)).get()) {
    return notFound("Criação não encontrada");
  }
  await advanceCreation(id);
  return reply(id);
}
