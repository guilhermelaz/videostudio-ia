import { NextRequest, NextResponse } from "next/server";
import { badRequest, notFound, parseId, studioRoute } from "@/lib/api/http";
import {
  deleteScene,
  getScene,
  loadEpisodeDetail,
  setSceneApproval,
  setTrim,
  updateScene,
  type SceneInput,
} from "@/lib/episodes";

type Ctx = { params: Promise<{ id: string }> };

const FIELDS = ["title", "summary", "scenarioId", "mood", "continuity", "onScreenText", "shots"] as const;

function versionOrNull(raw: unknown): number | null {
  return raw === null ? null : parseId(String(raw));
}

export async function PATCH(req: NextRequest, { params }: Ctx) {
  const id = parseId((await params).id);
  const scene = id ? getScene(id) : null;
  if (!id || !scene) return notFound("Cena não encontrada");
  const body = await req.json().catch(() => ({}));
  return studioRoute(() => {
    const input = Object.fromEntries(FIELDS.filter((k) => body?.[k] !== undefined).map((k) => [k, body[k]]));
    if (Object.keys(input).length) updateScene(id, input as SceneInput, "user");
    if (body?.trimStart !== undefined || body?.trimEnd !== undefined) {
      const end = body.trimEnd === undefined ? scene.trimEnd : body.trimEnd;
      setTrim(id, Number(body.trimStart ?? scene.trimStart), end === null ? null : Number(end));
    }
    if (body?.approvedImageVersionId !== undefined) setSceneApproval(id, "image", versionOrNull(body.approvedImageVersionId));
    if (body?.approvedVideoVersionId !== undefined) setSceneApproval(id, "video", versionOrNull(body.approvedVideoVersionId));
    return NextResponse.json(loadEpisodeDetail(scene.episodeId));
  });
}

export async function DELETE(_req: NextRequest, { params }: Ctx) {
  const id = parseId((await params).id);
  const scene = id ? getScene(id) : null;
  if (!id || !scene) return badRequest("Cena não encontrada");
  deleteScene(id, "user");
  return NextResponse.json(loadEpisodeDetail(scene.episodeId));
}
