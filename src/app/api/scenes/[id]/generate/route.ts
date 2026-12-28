import { NextRequest, NextResponse } from "next/server";
import { badRequest, notFound, parseId, studioRoute } from "@/lib/api/http";
import {
  frameTaskKey,
  generateSceneFrame,
  generateSceneVideo,
  getScene,
  loadEpisodeDetail,
  videoTaskKey,
} from "@/lib/episodes";
import { runTask } from "@/lib/tasks";

export const maxDuration = 300;

type Ctx = { params: Promise<{ id: string }> };

/** Responde rápido: a página acompanha o resto pela consulta do episódio. */
const GRACE_MS = 4_000;

export async function POST(req: NextRequest, { params }: Ctx) {
  const id = parseId((await params).id);
  const scene = id ? getScene(id) : null;
  if (!id || !scene) return notFound("Cena não encontrada");
  const body = await req.json().catch(() => ({}));
  const text = (key: string) => (typeof body?.[key] === "string" && body[key].trim() ? body[key].trim() : null);

  return studioRoute(async () => {
    if (body?.kind === "image") {
      await runTask(
        frameTaskKey(id),
        "Quadro",
        () => generateSceneFrame(id, { origin: "user", model: text("model"), instruction: text("instruction") }),
        GRACE_MS,
      );
    } else if (body?.kind === "video") {
      await runTask(
        videoTaskKey(id),
        "Vídeo",
        () =>
          generateSceneVideo(id, {
            origin: "user",
            model: text("model"),
            resolution: text("resolution"),
            instruction: text("instruction"),
            audio: body?.audio !== false,
            frameMode: body?.frameMode === "exact" || body?.frameMode === "reference" ? body.frameMode : null,
          }),
        GRACE_MS,
      );
    } else return badRequest("Escolha quadro ou vídeo.");
    return NextResponse.json(loadEpisodeDetail(scene.episodeId), { status: 202 });
  });
}
