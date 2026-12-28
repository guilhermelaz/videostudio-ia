import { NextRequest, NextResponse } from "next/server";
import { badRequest, parseId, studioRoute } from "@/lib/api/http";
import { createScene, loadEpisodeDetail } from "@/lib/episodes";

type Ctx = { params: Promise<{ id: string }> };

export async function POST(req: NextRequest, { params }: Ctx) {
  const id = parseId((await params).id);
  if (!id) return badRequest("ID inválido");
  const body = await req.json().catch(() => ({}));
  return studioRoute(() => {
    createScene(id, body ?? {}, "user");
    return NextResponse.json(loadEpisodeDetail(id), { status: 201 });
  });
}
