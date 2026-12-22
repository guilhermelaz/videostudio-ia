import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { chatMessages, creations, projects, versions } from "@/lib/db/schema";
import { badRequest, notFound, parseId } from "@/lib/api/http";
import {
  buildImageStack,
  creationDir,
  loadCreationContext,
  nextVersionNumber,
  parseSettings,
  type CreationSettings,
} from "@/lib/creation";
import { downscaleForApi, keepPng, toPosterJpeg } from "@/lib/image";
import {
  clampVideoParams,
  DEFAULT_IMAGE_MODEL,
  DEFAULT_VIDEO_MODEL,
  estimateVideoUsd,
  getCatalog,
  modelLabel,
} from "@/lib/models";
import { composeImage, composeVideo, intentLabel } from "@/lib/prompt";
import { explainProviderError } from "@/lib/provider-errors";
import { getProvider } from "@/lib/providers";
import type { InputImage } from "@/lib/providers";
import { readDataFile, writeDataFile } from "@/lib/storage";
import { planVideoInputs } from "@/lib/video-inputs";

export const maxDuration = 300;

const IMAGE_TIMEOUT_MS = 180_000;
const SUBMIT_TIMEOUT_MS = 120_000;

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

  const db = getDb();
  const creation = db.select().from(creations).where(eq(creations.id, id)).get();
  if (!creation) return notFound("Criação não encontrada");

  const body = await req.json().catch(() => null);
  const prompt = typeof body?.prompt === "string" ? body.prompt.trim() : "";
  if (!prompt) {
    return badRequest(
      creation.kind === "video" ? "Descreva a cena desejada." : "Descreva a imagem desejada.",
    );
  }

  const catalog = await getCatalog();
  const requested: Partial<CreationSettings> = {
    ...parseSettings(creation.settings),
    ...(body?.settings && typeof body.settings === "object" ? body.settings : {}),
  };

  const context = loadCreationContext(id);
  if (!context) return notFound("Criação não encontrada");

  const now = Date.now();
  const userMessage = db
    .insert(chatMessages)
    .values({ creationId: id, role: "user", content: prompt, createdAt: now })
    .returning()
    .get();

  const fail = (reason: string) => {
    const aiMessage = db
      .insert(chatMessages)
      .values({
        creationId: id,
        role: "ai",
        content: `Não consegui gerar: ${reason}`,
        error: reason,
        createdAt: Date.now(),
      })
      .returning()
      .get();
    return NextResponse.json({ userMessage, aiMessage, version: null });
  };

  const videoModelId =
    requested.model && catalog.video.some((m) => m.id === requested.model)
      ? requested.model
      : DEFAULT_VIDEO_MODEL;
  const videoInfo = catalog.video.find((m) => m.id === videoModelId) ?? catalog.video[0];

  let stack: Awaited<ReturnType<typeof buildImageStack>>;
  try {
    stack = await buildImageStack(context, {
      noRealFaces: creation.kind === "video" && videoInfo?.rejectsRealFaces,
    });
  } catch (e) {
    return fail(
      `não consegui ler as referências do projeto (${e instanceof Error ? e.message : e}).`,
    );
  }

  // imagens anexadas junto com a mensagem: referência direta desta geração
  const attachments: InputImage[] = [];
  if (Array.isArray(body?.attachments)) {
    for (const raw of body.attachments.slice(0, 6)) {
      const buf = decodeDataUrl(raw?.dataUrl ?? raw);
      if (!buf) continue;
      try {
        attachments.push({
          data: await downscaleForApi(buf, 1536),
          mime: "image/png",
          role: "attachment",
          label: typeof raw?.name === "string" ? raw.name.slice(0, 60) : null,
        });
      } catch {
        // anexo ilegível não derruba a geração
      }
    }
  }

  // um quadro capturado no player tem prioridade sobre o vínculo salvo
  const capturedFrame = decodeDataUrl(body?.firstFramePng);
  if (capturedFrame) {
    stack.firstFrame = {
      data: await downscaleForApi(capturedFrame, 1536),
      mime: "image/png",
      role: "first_frame",
      label: "quadro capturado",
    };
  }

  const provider = getProvider();
  const number = nextVersionNumber(id);
  const dir = creationDir(creation.projectId, id);
  const started = Date.now();

  const touchProject = () => {
    db.update(projects)
      .set({ updatedAt: Date.now() })
      .where(eq(projects.id, creation.projectId))
      .run();
  };

  if (creation.kind === "image") {
    const modelId =
      requested.model && catalog.image.some((m) => m.id === requested.model)
        ? requested.model
        : DEFAULT_IMAGE_MODEL;
    const info = catalog.image.find((m) => m.id === modelId);

    const images: InputImage[] = [];
    const annotation = decodeDataUrl(body?.annotationPng);
    const current = creation.currentVersionId
      ? db.select().from(versions).where(eq(versions.id, creation.currentVersionId)).get()
      : null;

    if (annotation) {
      images.push({
        data: await downscaleForApi(annotation, 1536),
        mime: "image/png",
        role: "annotated",
      });
    } else if (current?.filePath && current.status === "completed") {
      try {
        images.push({
          data: await downscaleForApi(readDataFile(current.filePath), 1536),
          mime: "image/png",
          role: "current",
        });
      } catch {
        // versão sem arquivo em disco: gera do zero
      }
    }
    images.push(...stack.references);
    images.push(...attachments);
    if (stack.firstFrame) images.push(stack.firstFrame);

    const aspectRatio =
      requested.aspectRatio && info?.aspectRatios.includes(requested.aspectRatio)
        ? requested.aspectRatio
        : info?.aspectRatios.includes("16:9")
          ? "16:9"
          : info?.aspectRatios[0] ?? null;
    const resolution =
      requested.resolution && info?.resolutions.includes(requested.resolution)
        ? requested.resolution
        : info?.resolutions[0] ?? null;

    try {
      const result = await provider.generateImage(modelId, {
        prompt: composeImage({ userPrompt: prompt, images }),
        references: images,
        aspectRatio,
        resolution,
        timeoutMs: IMAGE_TIMEOUT_MS,
      });

      const png = await keepPng(result.image);
      const filePath = writeDataFile(`${dir}/v${number}.png`, png);
      const posterPath = writeDataFile(`${dir}/v${number}.poster.jpg`, await toPosterJpeg(png));

      const version = db
        .insert(versions)
        .values({
          creationId: id,
          number,
          kind: "image",
          filePath,
          posterPath,
          model: modelId,
          prompt,
          params: JSON.stringify({ model: modelId, aspectRatio, resolution }),
          status: "completed",
          costUsd: result.costUsd,
          durationMs: Date.now() - started,
          parentVersionId: current?.id ?? null,
          label: intentLabel(prompt, "image"),
          createdAt: Date.now(),
        })
        .returning()
        .get();

      let content = `Pronto, gerei v${number} com ${modelLabel(modelId)}.`;
      if (provider.isStub) {
        content = `Gerei v${number} em modo teste (sem OPENROUTER_API_KEY) — é a imagem de entrada com um carimbo.`;
      }
      content += " Clique para carregar no palco.";

      const aiMessage = db
        .insert(chatMessages)
        .values({ creationId: id, role: "ai", content, versionId: version.id, createdAt: Date.now() })
        .returning()
        .get();

      db.update(creations)
        .set({
          currentVersionId: version.id,
          settings: JSON.stringify({ ...requested, model: modelId, aspectRatio, resolution }),
          updatedAt: Date.now(),
        })
        .where(eq(creations.id, id))
        .run();
      touchProject();

      return NextResponse.json({ userMessage, aiMessage, version });
    } catch (e) {
      return fail(explainProviderError(e instanceof Error ? e.message : String(e)));
    }
  }

  // ── vídeo: assíncrono ────────────────────────────────────────────────────
  const info = videoInfo;
  if (!info) return fail("modelo de vídeo desconhecido.");
  const modelId = info.id;

  const clamped = clampVideoParams(info, {
    duration: requested.duration,
    resolution: requested.resolution,
    aspectRatio: requested.aspectRatio,
  });
  const generateAudio = 
    info.audio === "optional" ? requested.generateAudio !== false : info.audio === "always";
  const seed = info.seed && Number.isInteger(requested.seed) ? Number(requested.seed) : null;

  const frameMode = requested.frameMode === "reference" ? "reference" : "exact";
  const inputs = planVideoInputs(info, {
    references: [...stack.references, ...attachments],
    firstFrame: stack.firstFrame,
    lastFrame: stack.lastFrame,
    frameMode,
  });

  const videoParams: CreationSettings = {
    model: modelId,
    duration: clamped.duration,
    resolution: clamped.resolution,
    aspectRatio: clamped.aspectRatio,
    generateAudio,
    seed,
    frameMode,
  };

  try {
    const job = await provider.submitVideo(modelId, {
      prompt: composeVideo({
        userPrompt: prompt,
        references: inputs.references,
        hasFirstFrame: Boolean(inputs.firstFrame),
        hasLastFrame: Boolean(inputs.lastFrame),
        namesInFrame: inputs.namesInFrame,
        duration: clamped.duration,
        generateAudio,
        continuation: body?.continuation === true,
      }),
      references: inputs.references,
      firstFrame: inputs.firstFrame,
      lastFrame: inputs.lastFrame,
      duration: clamped.duration,
      resolution: clamped.resolution,
      aspectRatio: clamped.aspectRatio,
      generateAudio: info.audio === "optional" ? generateAudio : null,
      seed,
      timeoutMs: SUBMIT_TIMEOUT_MS,
    });

    const current = creation.currentVersionId ?? null;
    const version = db
      .insert(versions)
      .values({
        creationId: id,
        number,
        kind: "video",
        model: modelId,
        prompt,
        params: JSON.stringify(videoParams),
        status: job.status === "completed" ? "running" : job.status,
        jobId: job.jobId,
        parentVersionId: current,
        label: intentLabel(prompt, "video"),
        createdAt: Date.now(),
      })
      .returning()
      .get();

    const usd = estimateVideoUsd(info, clamped.resolution, clamped.duration);
    const estimate = usd ? `; custo estimado ~US$ ${usd.toFixed(2)}` : "";
    const summary = provider.isStub
      ? `Enviei v${number} em modo teste (sem OPENROUTER_API_KEY) — o clipe fica pronto em alguns segundos.`
      : `Enviei v${number} para o ${info.label}: ${clamped.duration}s em ${clamped.resolution}. ` +
        `Costuma levar alguns minutos${estimate}.`;
    const content = [summary, ...inputs.notices].join(" ");

    const aiMessage = db
      .insert(chatMessages)
      .values({ creationId: id, role: "ai", content, versionId: version.id, createdAt: Date.now() })
      .returning()
      .get();

    db.update(creations)
      .set({ settings: JSON.stringify(videoParams), updatedAt: Date.now() })
      .where(eq(creations.id, id))
      .run();
    touchProject();

    return NextResponse.json({ userMessage, aiMessage, version }, { status: 202 });
  } catch (e) {
    return fail(explainProviderError(e instanceof Error ? e.message : String(e)));
  }
}
