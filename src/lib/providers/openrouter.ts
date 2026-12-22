import { toDataUrl } from "@/lib/image";
import type {
  ImageGenerateInput,
  ImageGenerateResult,
  InputImage,
  JobStatus,
  Provider,
  VideoJob,
  VideoPoll,
  VideoSubmitInput,
} from "./types";

const BASE = "https://openrouter.ai/api/v1";

function headers(): Record<string, string> {
  const key = process.env.OPENROUTER_API_KEY;
  if (!key) throw new Error("OPENROUTER_API_KEY não configurada.");
  return {
    Authorization: `Bearer ${key}`,
    "Content-Type": "application/json",
    "HTTP-Referer": process.env.OPENROUTER_APP_URL || "http://localhost:3000",
    "X-Title": process.env.OPENROUTER_APP_TITLE || "VideoStudio IA",
  };
}

/**
 * As referências vão como data URL. As docs da OpenRouter confirmam base64 para
 * `/images`; para `/videos` isso é o que permite rodar em localhost, sem expor
 * os arquivos publicamente.
 */
function imagePart(img: InputImage) {
  return { type: "image_url" as const, image_url: { url: toDataUrl(img.data, img.mime) } };
}

async function readError(res: Response): Promise<string> {
  const text = (await res.text().catch(() => "")).slice(0, 600);
  try {
    const json = JSON.parse(text) as { error?: { message?: string } | string };
    const message = typeof json.error === "string" ? json.error : json.error?.message;
    if (message) return message;
  } catch {
    // resposta não-JSON: usa o texto cru
  }
  return text || res.statusText;
}

async function generateImage(
  model: string,
  input: ImageGenerateInput,
): Promise<ImageGenerateResult> {
  const body: Record<string, unknown> = {
    model,
    prompt: input.prompt,
    n: 1,
  };
  if (input.references.length > 0) body.input_references = input.references.map(imagePart);
  if (input.aspectRatio) body.aspect_ratio = input.aspectRatio;
  if (input.resolution) body.resolution = input.resolution;
  // PNG permite guardar o arquivo do Seedream intacto, exigência do Seedance para rostos
  if (model.startsWith("bytedance-seed/seedream")) body.output_format = "png";

  const res = await fetch(`${BASE}/images`, {
    method: "POST",
    headers: headers(),
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(input.timeoutMs),
  });

  if (!res.ok) throw new Error(`OpenRouter respondeu ${res.status}: ${await readError(res)}`);

  const json = (await res.json()) as {
    data?: { b64_json?: string }[];
    usage?: { cost?: number };
  };
  const b64 = json.data?.[0]?.b64_json;
  if (!b64) {
    if (process.env.DEBUG_PROVIDERS) {
      console.error("[openrouter] resposta sem imagem:", JSON.stringify(json).slice(0, 2000));
    }
    throw new Error("A resposta da OpenRouter não trouxe uma imagem.");
  }
  return { image: Buffer.from(b64, "base64"), costUsd: json.usage?.cost ?? null };
}

function normalizeStatus(raw: unknown): JobStatus {
  switch (raw) {
    case "completed":
    case "succeeded":
      return "completed";
    case "failed":
    case "canceled":
    case "cancelled":
    case "expired":
      return "failed";
    case "in_progress":
    case "processing":
    case "running":
      return "running";
    default:
      return "pending";
  }
}

async function submitVideo(model: string, input: VideoSubmitInput): Promise<VideoJob> {
  const frames: unknown[] = [];
  if (input.firstFrame) frames.push({ ...imagePart(input.firstFrame), frame_type: "first_frame" });
  if (input.lastFrame) frames.push({ ...imagePart(input.lastFrame), frame_type: "last_frame" });

  const body: Record<string, unknown> = {
    model,
    prompt: input.prompt,
    duration: input.duration,
    resolution: input.resolution,
    aspect_ratio: input.aspectRatio,
  };
  if (input.generateAudio !== null) body.generate_audio = input.generateAudio;
  if (frames.length > 0) body.frame_images = frames;
  if (input.references.length > 0) body.input_references = input.references.map(imagePart);
  if (typeof input.seed === "number") body.seed = input.seed;

  const res = await fetch(`${BASE}/videos`, {
    method: "POST",
    headers: headers(),
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(input.timeoutMs),
  });

  if (!res.ok) throw new Error(`OpenRouter respondeu ${res.status}: ${await readError(res)}`);

  const json = (await res.json()) as { id?: string; status?: string };
  if (!json.id) throw new Error("A OpenRouter não devolveu o id do job de vídeo.");
  return { jobId: json.id, status: normalizeStatus(json.status) };
}

async function pollVideo(jobId: string): Promise<VideoPoll> {
  const res = await fetch(`${BASE}/videos/${encodeURIComponent(jobId)}`, {
    headers: headers(),
    signal: AbortSignal.timeout(30_000),
  });

  // erro passageiro: o job continua rodando (e já foi cobrado), então quem chama tenta de novo
  if (res.status === 401 || res.status === 408 || res.status === 429 || res.status >= 500) {
    throw new Error(`Consulta do job falhou (${res.status}): ${await readError(res)}`);
  }
  if (!res.ok) {
    return {
      status: "failed",
      urls: [],
      costUsd: null,
      error: `Consulta do job falhou (${res.status}): ${await readError(res)}`,
    };
  }

  const json = (await res.json()) as {
    status?: string;
    unsigned_urls?: string[];
    usage?: { cost?: number };
    error?: { message?: string } | string;
  };

  const status = normalizeStatus(json.status);
  const error =
    typeof json.error === "string" ? json.error : json.error?.message ?? null;

  return {
    status,
    urls: json.unsigned_urls ?? [],
    costUsd: json.usage?.cost ?? null,
    error: status === "failed" ? error ?? "A geração falhou no provedor." : error,
  };
}

async function downloadVideo(url: string): Promise<Buffer> {
  // a chave só vai para a própria OpenRouter, nunca para um CDN de terceiros
  const { protocol, hostname } = new URL(url);
  const trusted =
    protocol === "https:" && (hostname === "openrouter.ai" || hostname.endsWith(".openrouter.ai"));
  const res = await fetch(url, {
    headers: trusted ? { Authorization: headers().Authorization } : {},
    signal: AbortSignal.timeout(180_000),
  });
  if (!res.ok) throw new Error(`Download do vídeo falhou (${res.status}).`);
  return Buffer.from(await res.arrayBuffer());
}

export const openrouterProvider: Provider = {
  isStub: false,
  generateImage,
  submitVideo,
  pollVideo,
  downloadVideo,
};
