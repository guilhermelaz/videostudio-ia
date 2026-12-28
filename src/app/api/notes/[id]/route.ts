import { NextRequest, NextResponse } from "next/server";
import { badRequest, parseId, studioRoute } from "@/lib/api/http";
import { updateNote } from "@/lib/episodes";

type Ctx = { params: Promise<{ id: string }> };

export async function PATCH(req: NextRequest, { params }: Ctx) {
  const id = parseId((await params).id);
  if (!id) return badRequest("ID inválido");
  const body = await req.json().catch(() => ({}));
  if (body?.status !== "open" && body?.status !== "closed") return badRequest("Situação inválida.");
  return studioRoute(() => NextResponse.json(updateNote(id, { status: body.status })));
}
