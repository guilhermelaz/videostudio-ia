import sharp from "sharp";
import { makeStubVideo } from "@/lib/video";
import type {
  ImageGenerateInput,
  ImageGenerateResult,
  Provider,
  VideoJob,
  VideoPoll,
  VideoSubmitInput,
} from "./types";

/**
 * Provider de teste usado quando não há OPENROUTER_API_KEY. Exercita o fluxo
 * inteiro — inclusive o assíncrono do vídeo, com job, poll e download — sem
 * gastar nada. Imagens saem carimbadas; vídeos viram um clipe curto com zoom.
 */

const STUB_JOB_MS = 6_000;

type StubJob = {
  createdAt: number;
  seconds: number;
  caption: string;
  poster: Buffer | null;
};

const globalForStub = globalThis as unknown as { __stubJobs?: Map<string, StubJob> };
const jobs = (globalForStub.__stubJobs ??= new Map<string, StubJob>());

let counter = 0;

async function stamp(base: Buffer, caption: string): Promise<Buffer> {
  const meta = await sharp(base).metadata();
  const w = meta.width ?? 1280;
  const h = meta.height ?? 720;
  const barH = Math.max(48, Math.round(h * 0.11));
  const fontSize = Math.round(barH * 0.42);
  const safe = caption.replace(/[<>&]/g, " ").slice(0, 90);
  const badge = Buffer.from(
    `<svg width="${w}" height="${h}" xmlns="http://www.w3.org/2000/svg">
      <rect x="0" y="${h - barH}" width="${w}" height="${barH}" fill="rgba(0,0,0,0.65)"/>
      <text x="${Math.round(barH * 0.4)}" y="${h - Math.round(barH * 0.32)}" font-family="Menlo, monospace" font-size="${fontSize}" fill="#c9b8ff">${safe}</text>
    </svg>`,
  );
  return sharp(base).modulate({ hue: 40 }).composite([{ input: badge }]).png().toBuffer();
}

async function generateImage(
  model: string,
  input: ImageGenerateInput,
): Promise<ImageGenerateResult> {
  const base =
    input.references.find((i) => i.role === "annotated") ??
    input.references.find((i) => i.role === "current") ??
    input.references.find((i) => i.role === "character_sheet") ??
    input.references[0];

  await new Promise((r) => setTimeout(r, 1_200));

  const caption = `MODO TESTE · sem OPENROUTER_API_KEY · ${model}`;
  if (base) return { image: await stamp(base.data, caption), costUsd: 0 };

  // sem nenhuma referência (texto puro): devolve uma placa lisa
  const placeholder = await sharp({
    create: { width: 1280, height: 720, channels: 3, background: "#1b1430" },
  })
    .png()
    .toBuffer();
  return { image: await stamp(placeholder, caption), costUsd: 0 };
}

async function submitVideo(model: string, input: VideoSubmitInput): Promise<VideoJob> {
  counter += 1;
  const jobId = `stub-${Date.now()}-${counter}`;
  jobs.set(jobId, {
    createdAt: Date.now(),
    seconds: Math.min(input.duration, 8),
    caption: `MODO TESTE · ${model} · ${input.duration}s`,
    poster:
      input.firstFrame?.data ??
      input.references.find((r) => r.role === "scenario")?.data ??
      input.references[0]?.data ??
      null,
  });
  return { jobId, status: "running" };
}

async function pollVideo(jobId: string): Promise<VideoPoll> {
  const job = jobs.get(jobId);
  if (!job) {
    return { status: "failed", urls: [], costUsd: null, error: "Job de teste expirado (servidor reiniciou)." };
  }
  if (Date.now() - job.createdAt < STUB_JOB_MS) {
    return { status: "running", urls: [], costUsd: null };
  }
  return { status: "completed", urls: [`stub:${jobId}`], costUsd: 0 };
}

async function downloadVideo(url: string): Promise<Buffer> {
  const jobId = url.replace(/^stub:/, "");
  const job = jobs.get(jobId);
  if (!job) throw new Error("Job de teste expirado (servidor reiniciou).");
  const mp4 = await makeStubVideo({
    poster: job.poster,
    seconds: job.seconds,
    caption: job.caption,
  });
  jobs.delete(jobId);
  return mp4;
}

export const stubProvider: Provider = {
  isStub: true,
  generateImage,
  submitVideo,
  pollVideo,
  downloadVideo,
};
