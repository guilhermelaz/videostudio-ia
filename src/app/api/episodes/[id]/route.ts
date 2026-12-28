import { NextRequest, NextResponse } from "next/server";
import { badRequest, notFound, parseId, studioRoute } from "@/lib/api/http";
import {
  advanceEpisode,
  deleteEpisode,
  loadEpisodeDetail,
  reorderScenes,
  setGateMode,
  setScriptApproval,
  updateEpisode,
  type EpisodeInput,
} from "@/lib/episodes";

export const maxDuration = 300;

type Ctx = { params: Promise<{ id: string }> };

const TEXT = ["title", "logline", "synopsis", "style", "cliffhanger", "language", "aspectRatio"] as const;

/** A página consulta aqui a cada poucos segundos: também faz andar os vídeos pendentes. */
export async function GET(_req: NextRequest, { params }: Ctx) {
  const id = parseId((await params).id);
  if (!id) return badRequest("ID inválido");
  await advanceEpisode(id);
  const detail = loadEpisodeDetail(id);
  return detail ? NextResponse.json(detail) : notFound("Episódio não encontrado");
}

export async function PATCH(req: NextRequest, { params }: Ctx) {
  const id = parseId((await params).id);
  if (!id) return badRequest("ID inválido");
  const body = await req.json().catch(() => ({}));
  return studioRoute(() => {
    const input: EpisodeInput = {};
    for (const key of TEXT) if (typeof body?.[key] === "string") input[key] = body[key];
    if (body?.targetSeconds !== undefined) input.targetSeconds = Number(body.targetSeconds);
    if (Object.keys(input).length) updateEpisode(id, input, "user");
    if (body?.gateMode === "review" || body?.gateMode === "auto") setGateMode(id, body.gateMode);
    if (typeof body?.scriptApproved === "boolean") setScriptApproval(id, body.scriptApproved);
    if (Array.isArray(body?.order)) reorderScenes(id, body.order.map(Number));
    const detail = loadEpisodeDetail(id);
    return detail ? NextResponse.json(detail) : notFound("Episódio não encontrado");
  });
}

export async function DELETE(_req: NextRequest, { params }: Ctx) {
  const id = parseId((await params).id);
  if (!id) return badRequest("ID inválido");
  return deleteEpisode(id) ? NextResponse.json({ ok: true }) : notFound("Episódio não encontrado");
}
