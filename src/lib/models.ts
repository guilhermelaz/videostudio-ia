/**
 * Catálogo de modelos. Os limites (durações, resoluções, proporções) variam muito
 * de um modelo para o outro — o Veo 3.1 só aceita 4/6/8s em 16:9 ou 9:16, o
 * Seedance 2.5 vai até 30s — então o catálogo é buscado ao vivo na OpenRouter
 * (endpoint público, não precisa de chave) e o snapshot abaixo é só o fallback
 * para quando não há rede.
 */

export type VideoModelInfo = {
  id: string;
  label: string;
  hint: string;
  /** Estimativa de custo por segundo em USD, para orientar a escolha. */
  approxUsdPerSecond: number;
  durations: number[];
  resolutions: string[];
  aspectRatios: string[];
  frameImages: ("first_frame" | "last_frame")[];
  audio: boolean;
  seed: boolean;
};

export type ImageModelInfo = {
  id: string;
  label: string;
  hint: string;
  aspectRatios: string[];
  resolutions: string[];
  maxReferences: number;
};

type Curated = { id: string; label: string; hint: string; approxUsdPerSecond: number };

/** Ordem do seletor: do mais barato ao mais caro, que é a ordem em que se experimenta. */
const CURATED_VIDEO: Curated[] = [
  {
    id: "bytedance/seedance-2.0-mini",
    label: "Seedance 2.0 Mini",
    hint: "mais barato · 4–15s · ideal para testar a cena",
    approxUsdPerSecond: 0.0135,
  },
  {
    id: "bytedance/seedance-2.0",
    label: "Seedance 2.0",
    hint: "equilíbrio · até 4K · 4–15s",
    approxUsdPerSecond: 0.067,
  },
  {
    id: "bytedance/seedance-2.5",
    label: "Seedance 2.5",
    hint: "cenas longas · até 30s",
    approxUsdPerSecond: 0.103,
  },
  {
    id: "minimax/hailuo-3",
    label: "MiniMax H3",
    hint: "2K · bom com texto e marcas",
    approxUsdPerSecond: 0.13,
  },
  {
    id: "google/veo-3.1",
    label: "Veo 3.1",
    hint: "máxima qualidade · só 4, 6 ou 8s · caro",
    approxUsdPerSecond: 0.4,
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

/** Snapshot verificado em 17/08/2026 — usado só quando a OpenRouter não responde. */
const FALLBACK_VIDEO: Record<
  string,
  Omit<VideoModelInfo, "id" | "label" | "hint" | "approxUsdPerSecond">
> = {
  "bytedance/seedance-2.0-mini": {
    durations: [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
    resolutions: ["480p", "720p"],
    aspectRatios: ["1:1", "3:4", "9:16", "4:3", "16:9", "21:9", "9:21"],
    frameImages: ["first_frame", "last_frame"],
    audio: true,
    seed: true,
  },
  "bytedance/seedance-2.0": {
    durations: [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
    resolutions: ["480p", "720p", "1080p", "4K"],
    aspectRatios: ["1:1", "3:4", "9:16", "4:3", "16:9", "21:9", "9:21"],
    frameImages: ["first_frame", "last_frame"],
    audio: true,
    seed: true,
  },
  "bytedance/seedance-2.5": {
    durations: Array.from({ length: 27 }, (_, i) => i + 4),
    resolutions: ["480p", "720p"],
    aspectRatios: ["16:9", "4:3", "1:1", "3:4", "9:16", "21:9"],
    frameImages: ["first_frame", "last_frame"],
    audio: true,
    seed: true,
  },
  "minimax/hailuo-3": {
    durations: [5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
    resolutions: ["2K"],
    aspectRatios: ["21:9", "16:9", "4:3", "1:1", "3:4", "9:16"],
    frameImages: ["first_frame", "last_frame"],
    audio: true,
    seed: false,
  },
  "google/veo-3.1": {
    durations: [4, 6, 8],
    resolutions: ["720p", "1080p", "4K"],
    aspectRatios: ["16:9", "9:16"],
    frameImages: ["first_frame", "last_frame"],
    audio: true,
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
      return {
        ...c,
        durations: durations.length ? durations : fb.durations,
        resolutions: r.supported_resolutions?.length ? r.supported_resolutions : fb.resolutions,
        aspectRatios: r.supported_aspect_ratios?.length ? r.supported_aspect_ratios : fb.aspectRatios,
        frameImages: frames,
        audio: r.generate_audio ?? fb.audio,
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

  const resolution =
    params.resolution && model.resolutions.includes(params.resolution)
      ? params.resolution
      : model.resolutions[0] ?? "720p";

  const aspectRatio =
    params.aspectRatio && model.aspectRatios.includes(params.aspectRatio)
      ? params.aspectRatio
      : model.aspectRatios.includes(DEFAULT_ASPECT_RATIO)
        ? DEFAULT_ASPECT_RATIO
        : model.aspectRatios[0] ?? DEFAULT_ASPECT_RATIO;

  return { duration, resolution, aspectRatio };
}
