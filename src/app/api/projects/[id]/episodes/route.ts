import { NextRequest, NextResponse } from "next/server";
import { badRequest, parseId, studioRoute } from "@/lib/api/http";
import { createEpisode, listEpisodes } from "@/lib/episodes";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: NextRequest, { params }: Ctx) {
  const id = parseId((await params).id);
  if (!id) return badRequest("ID inválido");
  return NextResponse.json(listEpisodes(id));
}

export async function POST(req: NextRequest, { params }: Ctx) {
  const id = parseId((await params).id);
  if (!id) return badRequest("ID inválido");
  const body = await req.json().catch(() => ({}));
  return studioRoute(() => {
    const episode = createEpisode(id, {
      title: String(body?.title ?? ""),
      ...(typeof body?.logline === "string" ? { logline: body.logline } : {}),
      ...(typeof body?.aspectRatio === "string" ? { aspectRatio: body.aspectRatio } : {}),
      ...(body?.targetSeconds !== undefined ? { targetSeconds: Number(body.targetSeconds) } : {}),
    });
    return NextResponse.json({ id: episode.id }, { status: 201 });
  });
}
