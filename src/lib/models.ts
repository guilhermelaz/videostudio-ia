/**
 * Catálogo de modelos. Os limites e preços variam muito de um modelo para o
 * outro, então são buscados ao vivo na OpenRouter (endpoint público, não precisa
 * de chave); o snapshot abaixo é só o fallback para quando não há rede. O que a
 * API não informa (limite de referências, rostos reais) fica na lista curada.
 */

export type VideoModelInfo = {
  id: string;
  label: string;
  hint: string;
  /** Preço estimado por segundo de vídeo, em USD, para cada resolução. */
  usdPerSecond: Record<string, number>;
  durations: number[];
  resolutions: string[];
  aspectRatios: string[];
  /** Vazio = o modelo não aceita quadro exato; ele vai como imagem de referência. */
  frameImages: ("first_frame" | "last_frame")[];
  /** "always" = o áudio vem sempre e a API recusa o pedido de vídeo mudo. */
  audio: "optional" | "always" | "none";
  seed: boolean;
  /** Máximo de imagens de referência; 0 = só aceita quadros; null quando a OpenRouter não documenta. */
  maxReferences: number | null;
  /** O provedor recusa fotos de pessoas reais (família Seedance). */
  rejectsRealFaces: boolean;
  /** Só varia câmera e cortes se o pedido dirigir cada plano (Mischief 2). */
  needsDirection?: boolean;
};

export type ImageModelInfo = {
  id: string;
  label: string;
  hint: string;
  aspectRatios: string[];
  resolutions: string[];
  maxReferences: number;
};

type Curated = Pick<
  VideoModelInfo,
  "id" | "label" | "hint" | "maxReferences" | "rejectsRealFaces" | "needsDirection"
>;

/** Ordem do seletor: do mais barato ao mais caro, que é a ordem em que se experimenta. */
const CURATED_VIDEO: Curated[] = [
  {
    id: "tbc/mischief-2",
    label: "Mischief 2",
    hint: "o mais barato com fala · 5, 10 ou 15s · só a partir do quadro",
    maxReferences: 0,
    rejectsRealFaces: false,
    needsDirection: true,
  },
  {
    id: "bytedance/seedance-2.0-mini",
    label: "Seedance 2.0 Mini",
    hint: "barato para testar · 4–15s · até 720p",
    maxReferences: 9,
    rejectsRealFaces: true,
  },
  {
    id: "google/gemini-omni-1.2-flash",
    label: "Gemini Omni 1.2 Flash",
    hint: "rascunho em 360p até 4K · 3–15s · sempre com áudio",
    maxReferences: null,
    rejectsRealFaces: false,
  },
  {
    id: "meta/muse-video-2",
    label: "Muse Video 2",
    hint: "até 20 referências · 4–30s · sempre com áudio",
    maxReferences: 20,
    rejectsRealFaces: false,
  },
  {
    id: "alibaba/happywan",
    label: "HappyWan",
    hint: "cenas longas, até 45s · até 50 referências",
    maxReferences: 50,
    rejectsRealFaces: false,
  },
  {
    id: "alibaba/happywan-prime",
    label: "HappyWan Prime",
    hint: "HappyWan mais rápido · até 45s e 4K",
    maxReferences: 50,
    rejectsRealFaces: false,
  },
  {
    id: "bytedance/seedance-2.5-flash",
    label: "Seedance 2.5 Flash",
    hint: "2.5 mais rápido · 4–30s · até 720p",
    maxReferences: null,
    rejectsRealFaces: true,
  },
  {
    id: "bytedance/seedance-2.5",
    label: "Seedance 2.5",
    hint: "narrativa longa · 4–30s · até 1080p",
    maxReferences: 50,
    rejectsRealFaces: true,
  },
  {
    id: "bytedance/seedance-2.6",
    label: "Seedance 2.6",
    hint: "o mais novo · 4–30s · até 4K",
    maxReferences: null,
    rejectsRealFaces: true,
  },
];

const CURATED_IMAGE: { id: string; label: string; hint: string }[] = [
  {
    id: "google/gemini-3.1-flash-image",
    label: "Nano Banana 2",
    hint: "equilíbrio · até 14 referências",
  },
  {
    id: "google/gemini-3-pro-image",
    label: "Nano Banana Pro",
    hint: "máxima qualidade e controle",
  },
  {
    id: "bytedance-seed/seedream-5-5",
    label: "Seedream 5.5",
    hint: "use para pessoas que vão ao Seedance",
  },
  {
    id: "bytedance-seed/seedream-5-0-pro",
    label: "Seedream 5.0 Pro",
    hint: "ótimo para personagens e ilustração",
  },
  {
    id: "google/gemini-3.1-flash-lite-image",
    label: "Nano Banana 2 Lite",
    hint: "mais rápido e barato",
  },
  { id: "openai/gpt-image-2", label: "GPT Image 2", hint: "OpenAI" },
];

const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => from + i);

/** Snapshot verificado em 21/12/2026 — usado só quando a OpenRouter não responde. */
const FALLBACK_VIDEO: Record<string, Omit<VideoModelInfo, keyof Curated>> = {
  "tbc/mischief-2": {
    durations: [5, 10, 15],
    resolutions: ["768p"],
    usdPerSecond: { "768p": 0.02 },
    aspectRatios: ["16:9", "9:16"],
    frameImages: ["first_frame", "last_frame"],
    audio: "optional",
    seed: false,
  },
  "bytedance/seedance-2.0-mini": {
    durations: range(4, 15),
    resolutions: ["480p", "720p"],
    usdPerSecond: { "480p": 0.0336, "720p": 0.0756 },
    aspectRatios: ["16:9", "9:16", "1:1", "4:3", "3:4", "21:9", "9:21"],
    frameImages: ["first_frame", "last_frame"],
    audio: "optional",
    seed: true,
  },
  "google/gemini-omni-1.2-flash": {
    durations: range(3, 15),
    resolutions: ["360p", "720p", "1080p", "4K"],
    usdPerSecond: { "360p": 0.0232, "720p": 0.0695, "1080p": 0.1043, "4K": 0.2085 },
    aspectRatios: ["16:9", "9:16"],
    frameImages: ["first_frame", "last_frame"],
    audio: "always",
    seed: true,
  },
  "meta/muse-video-2": {
    durations: range(4, 30),
    resolutions: ["720p"],
    usdPerSecond: { "720p": 0.08 },
    aspectRatios: ["16:9", "4:3", "1:1", "3:4", "9:16", "21:9"],
    frameImages: [],
    audio: "always",
    seed: false,
  },
  "alibaba/happywan": {
    durations: range(2, 45),
    resolutions: ["480p", "720p", "1080p"],
    usdPerSecond: { "480p": 0.05, "720p": 0.1, "1080p": 0.2 },
    aspectRatios: ["16:9", "4:3", "1:1", "3:4", "9:16", "21:9"],
    frameImages: ["first_frame", "last_frame"],
    audio: "optional",
    seed: true,
  },
  "alibaba/happywan-prime": {
    durations: range(2, 45),
    resolutions: ["480p", "720p", "1080p", "4K"],
    usdPerSecond: { "480p": 0.068, "720p": 0.14, "1080p": 0.28, "4K": 0.51 },
    aspectRatios: ["16:9", "4:3", "1:1", "3:4", "9:16", "21:9"],
    frameImages: ["first_frame", "last_frame"],
    audio: "optional",
    seed: true,
  },
  "bytedance/seedance-2.5-flash": {
    durations: range(4, 30),
    resolutions: ["480p", "720p"],
    usdPerSecond: { "480p": 0.0673, "720p": 0.1512 },
    aspectRatios: ["16:9", "4:3", "1:1", "3:4", "9:16", "21:9"],
    frameImages: ["first_frame", "last_frame"],
    audio: "optional",
    seed: true,
  },
  "bytedance/seedance-2.5": {
    durations: range(4, 30),
    resolutions: ["480p", "720p", "1080p"],
    usdPerSecond: { "480p": 0.1028, "720p": 0.2311, "1080p": 0.5686 },
    aspectRatios: ["16:9", "4:3", "1:1", "3:4", "9:16", "21:9"],
    frameImages: ["first_frame", "last_frame"],
    audio: "optional",
    seed: true,
  },
  "bytedance/seedance-2.6": {
    durations: range(4, 30),
    resolutions: ["720p", "1080p", "4K"],
    usdPerSecond: { "720p": 0.2527, "1080p": 0.6221, "4K": 1.0109 },
    aspectRatios: ["16:9", "4:3", "1:1", "3:4", "9:16", "21:9"],
    frameImages: ["first_frame", "last_frame"],
    audio: "optional",
    seed: true,
  },
};

const FALLBACK_IMAGE: Record<string, Omit<ImageModelInfo, "id" | "label" | "hint">> = {
  "google/gemini-3.1-flash-image": {
    aspectRatios: ["1:1", "2:3", "3:2", "3:4", "4:3", "4:5", "5:4", "9:16", "16:9", "21:9"],
    resolutions: ["1K", "2K", "4K"],
    maxReferences: 14,
  },
  "google/gemini-3-pro-image": {
    aspectRatios: ["1:1", "2:3", "3:2", "3:4", "4:3", "4:5", "5:4", "9:16", "16:9", "21:9"],
    resolutions: ["1K", "2K", "4K"],
    maxReferences: 14,
  },
  "bytedance-seed/seedream-5-5": {
    aspectRatios: ["1:1", "2:3", "3:2", "3:4", "4:3", "4:5", "5:4", "9:16", "16:9", "21:9"],
    resolutions: ["1K", "1.5K", "2K"],
    maxReferences: 10,
  },
  "bytedance-seed/seedream-5-0-pro": {
    aspectRatios: ["1:1", "2:3", "3:2", "3:4", "4:3", "4:5", "5:4", "9:16", "16:9", "21:9"],
    resolutions: ["1K", "2K"],
    maxReferences: 14,
  },
  "google/gemini-3.1-flash-lite-image": {
    aspectRatios: ["1:1", "2:3", "3:2", "3:4", "4:3", "4:5", "5:4", "9:16", "16:9", "21:9"],
    resolutions: ["1K"],
    maxReferences: 14,
  },
  "openai/gpt-image-2": {
    aspectRatios: ["1:1", "3:2", "2:3", "4:3", "3:4", "16:9", "9:16", "21:9"],
    resolutions: [],
    maxReferences: 16,
  },
};

export const DEFAULT_VIDEO_MODEL = "bytedance/seedance-2.0-mini";
export const DEFAULT_IMAGE_MODEL = "google/gemini-3.1-flash-image";
export const DEFAULT_ASPECT_RATIO = "16:9";

export type Catalog = { video: VideoModelInfo[]; image: ImageModelInfo[] };

const BASE = "https://openrouter.ai/api/v1";
const TTL_MS = 60 * 60 * 1000;

let cache: { at: number; catalog: Catalog } | null = null;

function fallbackCatalog(): Catalog {
  return {
    video: CURATED_VIDEO.map((c) => ({ ...c, ...FALLBACK_VIDEO[c.id] })),
    image: CURATED_IMAGE.map((c) => ({ ...c, ...FALLBACK_IMAGE[c.id] })),
  };
}

type RemoteVideo = {
  id: string;
  supported_durations?: number[] | null;
  supported_resolutions?: string[] | null;
  supported_aspect_ratios?: string[] | null;
  supported_frame_images?: string[] | null;
  generate_audio?: boolean | null;
  seed?: boolean | null;
  pricing_skus?: Record<string, string> | null;
  output_modalities?: { type: string; supported_parameters?: Record<string, unknown> }[] | null;
};

type RemoteImage = {
  id: string;
  supported_parameters?: {
    aspect_ratio?: { values?: string[] };
    resolution?: { values?: string[] };
    input_references?: { max?: number };
  };
};

async function fetchJson<T>(path: string): Promise<T[] | null> {
  try {
    const res = await fetch(`${BASE}${path}`, { signal: AbortSignal.timeout(10_000) });
    if (!res.ok) return null;
    const json = (await res.json()) as { data?: T[] };
    return Array.isArray(json.data) ? json.data : null;
  } catch {
    return null;
  }
}

/** Altura aproximada em pixels, para ordenar e comparar resoluções. */
function resolutionRank(resolution: string): number {
  const n = parseFloat(resolution);
  return /k$/i.test(resolution) ? n * 540 : n;
}

/** Pixels do quadro 16:9; as outras proporções têm praticamente a mesma área. */
const PIXELS: Record<string, number> = {
  "480p": 854 * 480,
  "720p": 1280 * 720,
  "1080p": 1920 * 1080,
  "4K": 3840 * 2160,
};

/**
 * Preço por segundo a partir dos SKUs, que cada provedor nomeia de um jeito.
 * O Seedance cobra por token: largura × altura × 24 quadros / 1024 por segundo.
 */
function pricePerSecond(skus: Record<string, string>, resolution: string): number | null {
  const suffix = resolution.toLowerCase();
  const pick = (...keys: string[]) => {
    const value = Number(skus[keys.find((k) => skus[k] !== undefined) ?? ""]);
    return Number.isFinite(value) && value > 0 ? value : null;
  };
  const token = pick(`video_tokens_${suffix}`, "video_tokens");
  if (token) return PIXELS[resolution] ? (PIXELS[resolution] * 24 * token) / 1024 : null;
  const cents = pick(`cents_per_video_output_second_${suffix}`);
  if (cents) return cents / 100;
  return pick(
    `duration_seconds_${suffix}`,
    `duration_seconds_with_audio_${suffix}`,
    `video_output_seconds_${suffix}`,
    "duration_seconds_with_audio",
    "duration_seconds",
  );
}

function audioMode(r: RemoteVideo, fallback: VideoModelInfo["audio"]): VideoModelInfo["audio"] {
  const params = r.output_modalities?.find((m) => m.type === "video")?.supported_parameters;
  if (!params) return fallback;
  if ("generate_audio" in params) return "optional";
  return r.generate_audio ? "always" : "none";
}

/**
 * Esconde modelos que saíram da OpenRouter, para ninguém escolher um que dá erro.
 * Se a lista não veio (ou nenhum bateu), mantém todos: é melhor que um seletor vazio.
 */
function available<T extends { id: string }>(curated: T[], remote: Map<string, unknown>): T[] {
  const found = curated.filter((c) => remote.has(c.id));
  return found.length ? found : curated;
}

/** Catálogo pronto para a UI: só os modelos curados, com os limites reais de cada um. */
export async function getCatalog(): Promise<Catalog> {
  if (cache && Date.now() - cache.at < TTL_MS) return cache.catalog;

  const [videoRows, imageRows] = await Promise.all([
    fetchJson<RemoteVideo>("/videos/models"),
    fetchJson<RemoteImage>("/images/models"),
  ]);

  if (!videoRows && !imageRows) {
    const catalog = fallbackCatalog();
    // sem rede não vale cachear por uma hora: tenta de novo no próximo acesso
    return catalog;
  }

  const videoById = new Map((videoRows ?? []).map((m) => [m.id, m]));
  const imageById = new Map((imageRows ?? []).map((m) => [m.id, m]));

  const catalog: Catalog = {
    video: available(CURATED_VIDEO, videoById).map((c) => {
      const fb = FALLBACK_VIDEO[c.id];
      const r = videoById.get(c.id);
      if (!r) return { ...c, ...fb };
      // a OpenRouter usa -1 para "duração automática", que não faz sentido no seletor
      const durations = (r.supported_durations ?? []).filter((d) => d > 0).sort((a, b) => a - b);
      const frames = (r.supported_frame_images ?? fb.frameImages).filter(
        (f): f is "first_frame" | "last_frame" =>
          f === "first_frame" || f === "last_frame",
      );
      const resolutions = (r.supported_resolutions?.length ? [...r.supported_resolutions] : fb.resolutions)
        .sort((a, b) => resolutionRank(a) - resolutionRank(b));
      const usdPerSecond: Record<string, number> = {};
      for (const res of resolutions) {
        const price = pricePerSecond(r.pricing_skus ?? {}, res) ?? fb.usdPerSecond[res];
        if (price) usdPerSecond[res] = price;
      }
      return {
        ...c,
        usdPerSecond,
        durations: durations.length ? durations : fb.durations,
        resolutions,
        aspectRatios: r.supported_aspect_ratios?.length ? r.supported_aspect_ratios : fb.aspectRatios,
        frameImages: frames,
        audio: audioMode(r, fb.audio),
        seed: r.seed ?? fb.seed,
      };
    }),
    image: available(CURATED_IMAGE, imageById).map((c) => {
      const fb = FALLBACK_IMAGE[c.id];
      const p = imageById.get(c.id)?.supported_parameters;
      return {
        ...c,
        aspectRatios: p?.aspect_ratio?.values?.filter((v) => v !== "auto") ?? fb.aspectRatios,
        resolutions: p?.resolution?.values ?? fb.resolutions,
        maxReferences: p?.input_references?.max ?? fb.maxReferences,
      };
    }),
  };

  cache = { at: Date.now(), catalog };
  return catalog;
}

export function videoModelLabel(catalog: Catalog, id: string | null | undefined): string {
  return catalog.video.find((m) => m.id === id)?.label ?? id ?? "IA";
}

export function modelLabel(id: string | null | undefined): string {
  if (!id) return "IA";
  return (
    CURATED_VIDEO.find((m) => m.id === id)?.label ??
    CURATED_IMAGE.find((m) => m.id === id)?.label ??
    id
  );
}

/** Ajusta os parâmetros pedidos aos limites reais do modelo, sem estourar em 400. */
export function clampVideoParams(
  model: VideoModelInfo,
  params: { duration?: number; resolution?: string; aspectRatio?: string },
): { duration: number; resolution: string; aspectRatio: string } {
  const durations = model.durations.length ? model.durations : [5];
  const duration = durations.includes(Number(params.duration))
    ? Number(params.duration)
    : durations.reduce((best, d) =>
        Math.abs(d - (params.duration ?? 5)) < Math.abs(best - (params.duration ?? 5)) ? d : best,
      );

  // sem a resolução pedida, sobe para a próxima disponível; no teto, fica na maior
  const wanted = resolutionRank(params.resolution || "480p");
  const resolution =
    model.resolutions.find((r) => resolutionRank(r) >= wanted) ??
    model.resolutions[model.resolutions.length - 1] ??
    "720p";

  const aspectRatio =
    params.aspectRatio && model.aspectRatios.includes(params.aspectRatio)
      ? params.aspectRatio
      : model.aspectRatios.includes(DEFAULT_ASPECT_RATIO)
        ? DEFAULT_ASPECT_RATIO
        : model.aspectRatios[0] ?? DEFAULT_ASPECT_RATIO;

  return { duration, resolution, aspectRatio };
}

/** Custo estimado do clipe em USD, ou null se o preço não é conhecido. */
export function estimateVideoUsd(
  model: VideoModelInfo,
  resolution: string,
  duration: number,
): number | null {
  const price = model.usdPerSecond[resolution];
  return price ? price * duration : null;
}

/** "exact" trava o primeiro quadro; "reference" o manda junto das outras imagens. */
export type FrameMode = "exact" | "reference";

/**
 * Nenhum destes modelos combina quadro exato com referências: o HappyWan recusa
 * o pedido e o Seedance ignora as referências. Quando há os dois, é preciso escolher.
 */
export function needsFrameChoice(model: VideoModelInfo, hasFrame: boolean, refs: number): boolean {
  return hasFrame && refs > 0 && model.maxReferences !== 0 && model.frameImages.includes("first_frame");
}

/** Avisos sobre as particularidades do modelo, mostrados antes de gerar. */
export function videoNotes(
  model: VideoModelInfo,
  opts: { hasFrame: boolean; refs: number; characters: number; frameMode?: FrameMode },
): string[] {
  const notes: string[] = [];
  if (opts.hasFrame && !model.frameImages.includes("first_frame")) {
    notes.push(`O ${model.label} não trava o primeiro quadro: ele vai como referência e o início pode variar.`);
  } else if (needsFrameChoice(model, opts.hasFrame, opts.refs) && opts.frameMode !== "reference") {
    notes.push("Com o primeiro quadro exato, personagens, cenário e anexos não são enviados: vale o que aparece no quadro.");
  }
  if (model.rejectsRealFaces && (opts.characters > 0 || opts.hasFrame)) {
    notes.push("O Seedance recusa fotos de pessoas reais. Se for uma pessoa, gere a folha do personagem com o Seedream 5.5.");
  }
  return notes;
}
