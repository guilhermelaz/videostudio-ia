import { eq } from "drizzle-orm";
import {
  buildImageStack,
  creationDir,
  loadCreationContext,
  nextVersionNumber,
  parseSettings,
  type CreationSettings,
} from "./creation";
import { getDb } from "./db/client";
import {
  chatMessages,
  creations,
  projects,
  versions,
  type ChatMessage,
  type Version,
} from "./db/schema";
import { downscaleForApi, keepPng, originalForApi, toPosterJpeg } from "./image";
import {
  clampVideoParams,
  DEFAULT_IMAGE_MODEL,
  DEFAULT_VIDEO_MODEL,
  estimateVideoUsd,
  getCatalog,
  modelLabel,
} from "./models";
import { composeImage, composeVideo, intentLabel } from "./prompt";
import { explainProviderError } from "./provider-errors";
import { getProvider } from "./providers";
import type { ImageRole, InputImage } from "./providers/types";
import { readDataFile, writeDataFile } from "./storage";
import { fitReferences, planVideoInputs } from "./video-inputs";

const IMAGE_TIMEOUT_MS = 180_000;
const SUBMIT_TIMEOUT_MS = 120_000;
/** Marca, no lugar do modelo, as imagens que a pessoa ou o agente trouxe prontas. */
const IMPORTED_MODEL = "enviada";

export type GenerateInput = {
  /** O que aparece no chat e fica registrado na versão. */
  prompt: string;
  settings?: Partial<CreationSettings>;
  attachments?: { buffer: Buffer; label: string | null; role?: ImageRole }[];
  annotation?: Buffer | null;
  /** undefined usa o quadro vinculado; null força gerar sem quadro. */
  firstFrame?: Buffer | null;
  /** O quadro é um arquivo gerado, não uma captura: o Seedance exige os bytes intactos. */
  firstFrameIsOriginal?: boolean;
  continuation?: boolean;
  /** Imagem: ignora a versão atual e gera do zero em vez de editar. */
  fresh?: boolean;
  /** Montagem própria do prompt (cenas de episódio), no lugar da padrão do editor. */
  composeImage?: (images: InputImage[]) => string;
  composeVideo?: (args: {
    references: InputImage[];
    hasFirstFrame: boolean;
    generateAudio: boolean;
  }) => string;
};

export type GenerateResult = {
  userMessage: ChatMessage;
  aiMessage: ChatMessage;
  version: Version | null;
  error: string | null;
};

/**
 * Gera uma nova versão da criação. Usado pelo editor, pelas cenas dos episódios e
 * pelos agentes. Devolve null se a criação não existe; falha do provedor não lança,
 * vira mensagem no chat e volta em `error`. Vídeo volta `running` (ver `jobs.ts`).
 */
export async function generateCreation(
  id: number,
  input: GenerateInput,
): Promise<GenerateResult | null> {
  const db = getDb();
  const creation = db.select().from(creations).where(eq(creations.id, id)).get();
  if (!creation) return null;
  const prompt = input.prompt.trim();

  const catalog = await getCatalog();
  const requested: Partial<CreationSettings> = {
    ...parseSettings(creation.settings),
    ...(input.settings ?? {}),
  };

  const context = loadCreationContext(id);
  if (!context) return null;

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
    return { userMessage, aiMessage, version: null, error: reason };
  };

  const videoModelId =
    requested.model && catalog.video.some((m) => m.id === requested.model)
      ? requested.model
      : DEFAULT_VIDEO_MODEL;
  const videoInfo = catalog.video.find((m) => m.id === videoModelId) ?? catalog.video[0];
  const noRealFaces = creation.kind === "video" && Boolean(videoInfo?.rejectsRealFaces);

  let stack: Awaited<ReturnType<typeof buildImageStack>>;
  try {
    stack = await buildImageStack(context, { noRealFaces });
  } catch (e) {
    return fail(
      `não consegui ler as referências do projeto (${e instanceof Error ? e.message : e}).`,
    );
  }

  // imagens anexadas junto com a mensagem: referência direta desta geração
  const attachments: InputImage[] = [];
  for (const file of input.attachments ?? []) {
    try {
      attachments.push({
        data: await downscaleForApi(file.buffer, 1536),
        mime: "image/png",
        role: file.role ?? "attachment",
        label: file.label,
      });
    } catch {
      // anexo ilegível não derruba a geração
    }
  }

  // um quadro capturado no player tem prioridade sobre o vínculo salvo
  if (input.firstFrame !== undefined) {
    const original =
      input.firstFrame && input.firstFrameIsOriginal && noRealFaces
        ? await originalForApi(input.firstFrame)
        : null;
    stack.firstFrame = input.firstFrame
      ? {
          ...(original ?? { data: await downscaleForApi(input.firstFrame, 1536), mime: "image/png" }),
          role: "first_frame",
          label: input.firstFrameIsOriginal ? "quadro da cena" : "quadro capturado",
        }
      : null;
  }

  const provider = getProvider();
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
    const annotation = input.annotation ?? null;
    const current = creation.currentVersionId
      ? db.select().from(versions).where(eq(versions.id, creation.currentVersionId)).get()
      : null;

    if (annotation) {
      images.push({
        data: await downscaleForApi(annotation, 1536),
        mime: "image/png",
        role: "annotated",
      });
    } else if (!input.fresh && current?.filePath && current.status === "completed") {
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
    const sent = fitReferences(images, info?.maxReferences ?? images.length);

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
        prompt: input.composeImage?.(sent) ?? composeImage({ userPrompt: prompt, images: sent }),
        references: sent,
        aspectRatio,
        resolution,
        timeoutMs: IMAGE_TIMEOUT_MS,
      });

      const png = await keepPng(result.image);
      const poster = await toPosterJpeg(png);
      // o número sai só agora, sem `await` até o insert: duas gerações juntas não colidem
      const number = nextVersionNumber(id);
      const filePath = writeDataFile(`${dir}/v${number}.png`, png);
      const posterPath = writeDataFile(`${dir}/v${number}.poster.jpg`, poster);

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

      return { userMessage, aiMessage, version, error: null };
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
      prompt:
        input.composeVideo?.({
          references: inputs.references,
          hasFirstFrame: Boolean(inputs.firstFrame),
          generateAudio,
        }) ??
        composeVideo({
          userPrompt: prompt,
          references: inputs.references,
          hasFirstFrame: Boolean(inputs.firstFrame),
          hasLastFrame: Boolean(inputs.lastFrame),
          namesInFrame: inputs.namesInFrame,
          duration: clamped.duration,
          generateAudio,
          continuation: input.continuation === true,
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

    const number = nextVersionNumber(id);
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

    return { userMessage, aiMessage, version, error: null };
  } catch (e) {
    return fail(explainProviderError(e instanceof Error ? e.message : String(e)));
  }
}

/** Registra uma imagem pronta, feita fora do app, como nova versão da criação. */
export async function importImageVersion(creationId: number, image: Buffer): Promise<Version> {
  const db = getDb();
  const creation = db.select().from(creations).where(eq(creations.id, creationId)).get();
  if (!creation || creation.kind !== "image") throw new Error("criação de imagem não encontrada");

  const png = await keepPng(image);
  const poster = await toPosterJpeg(png);
  const dir = creationDir(creation.projectId, creationId);
  const number = nextVersionNumber(creationId);
  const now = Date.now();
  const version = db
    .insert(versions)
    .values({
      creationId,
      number,
      kind: "image",
      filePath: writeDataFile(`${dir}/v${number}.png`, png),
      posterPath: writeDataFile(`${dir}/v${number}.poster.jpg`, poster),
      model: IMPORTED_MODEL,
      prompt: "Imagem enviada pronta",
      status: "completed",
      costUsd: 0,
      parentVersionId: creation.currentVersionId ?? null,
      label: "enviada",
      createdAt: now,
    })
    .returning()
    .get();
  db.insert(chatMessages)
    .values({ creationId, role: "ai", content: `Recebi v${number}, feita fora do app.`, versionId: version.id, createdAt: now })
    .run();
  db.update(creations).set({ currentVersionId: version.id, updatedAt: now }).where(eq(creations.id, creationId)).run();
  db.update(projects).set({ updatedAt: now }).where(eq(projects.id, creation.projectId)).run();
  return version;
}
