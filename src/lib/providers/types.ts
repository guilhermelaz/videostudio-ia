export type ImageRole =
  | "character_sheet"
  | "character_turnaround"
  | "character_ref"
  | "scenario"
  | "ref"
  | "attachment"
  | "previous_scene"
  | "current"
  | "annotated"
  | "first_frame"
  | "last_frame";

export type InputImage = {
  data: Buffer;
  mime: string;
  role: ImageRole;
  /** Nome exibido na legenda numerada ("Kirby", "Final Destination"). */
  label?: string | null;
};

export type ImageGenerateInput = {
  /** Instrução completa já composta (pt-BR). */
  prompt: string;
  references: InputImage[];
  aspectRatio?: string | null;
  resolution?: string | null;
  timeoutMs: number;
};

export type ImageGenerateResult = {
  image: Buffer;
  costUsd: number | null;
};

export type VideoSubmitInput = {
  prompt: string;
  /** Personagens, cenário e apoios — entram como `input_references`. */
  references: InputImage[];
  firstFrame?: InputImage | null;
  lastFrame?: InputImage | null;
  duration: number;
  resolution: string;
  aspectRatio: string;
  /** null = o modelo não tem essa opção; o campo não pode ir no pedido. */
  generateAudio: boolean | null;
  seed?: number | null;
  timeoutMs: number;
};

export type JobStatus = "pending" | "running" | "completed" | "failed";

export type VideoJob = {
  jobId: string;
  status: JobStatus;
};

export type VideoPoll = {
  status: JobStatus;
  urls: string[];
  costUsd: number | null;
  error?: string | null;
};

export type Provider = {
  /** true quando é o provider de teste (sem chave de API). */
  isStub: boolean;
  generateImage(model: string, input: ImageGenerateInput): Promise<ImageGenerateResult>;
  submitVideo(model: string, input: VideoSubmitInput): Promise<VideoJob>;
  pollVideo(jobId: string): Promise<VideoPoll>;
  downloadVideo(url: string): Promise<Buffer>;
};
