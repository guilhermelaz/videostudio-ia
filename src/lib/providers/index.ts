import { openrouterProvider } from "./openrouter";
import { stubProvider } from "./stub";
import type { Provider } from "./types";

/** Um provider só: a OpenRouter cobre imagem e vídeo com a mesma chave. */
export function getProvider(): Provider {
  return process.env.OPENROUTER_API_KEY ? openrouterProvider : stubProvider;
}

export function hasApiKey(): boolean {
  return Boolean(process.env.OPENROUTER_API_KEY);
}

export type {
  ImageGenerateInput,
  ImageGenerateResult,
  ImageRole,
  InputImage,
  JobStatus,
  Provider,
  VideoJob,
  VideoPoll,
  VideoSubmitInput,
} from "./types";
