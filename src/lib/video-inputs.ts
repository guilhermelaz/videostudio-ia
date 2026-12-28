import type { FrameMode, VideoModelInfo } from "./models";
import type { InputImage } from "./providers/types";

export type VideoInputs = {
  references: InputImage[];
  firstFrame: InputImage | null;
  lastFrame: InputImage | null;
  /** Personagens cujas folhas ficaram de fora por causa do quadro exato. */
  namesInFrame: string[];
  /** O que mudou em relação ao que a pessoa vinculou, para contar no chat. */
  notices: string[];
};

/** Do mais dispensável ao menos: é nesta ordem que as imagens saem quando passam do limite. */
const DROP_ORDER: InputImage["role"][] = [
  "character_ref",
  "ref",
  "character_turnaround",
  "previous_scene",
  "scenario",
];

/** Respeita o máximo de referências do modelo sem nunca cortar a folha do personagem primeiro. */
export function fitReferences(images: InputImage[], limit: number): InputImage[] {
  const kept = [...images];
  for (const role of DROP_ORDER) {
    while (kept.length > limit) {
      const index = kept.map((i) => i.role).lastIndexOf(role);
      if (index === -1) break;
      kept.splice(index, 1);
    }
  }
  return kept.slice(0, limit);
}

/** Adapta quadros e referências ao que o modelo aceita receber no mesmo pedido. */
export function planVideoInputs(
  model: VideoModelInfo,
  input: {
    references: InputImage[];
    firstFrame: InputImage | null;
    lastFrame: InputImage | null;
    frameMode?: FrameMode;
  },
): VideoInputs {
  const notices: string[] = [];
  let references = input.references;
  let { firstFrame, lastFrame } = input;

  // o quadro vai antes das demais para nunca cair no corte por limite
  if (firstFrame) {
    const supported = model.frameImages.includes("first_frame");
    // sem vaga para referência, mandar o quadro como uma delas seria perdê-lo
    const asReference = input.frameMode === "reference" && references.length > 0 && model.maxReferences !== 0;
    if (!supported || asReference) {
      references = [firstFrame, ...references];
      firstFrame = null;
      notices.push("O primeiro quadro foi enviado como referência.");
    }
  }
  if (lastFrame && (!firstFrame || !model.frameImages.includes("last_frame"))) {
    if (references.length > 0 || !model.frameImages.includes("last_frame")) {
      references = [...references, lastFrame];
      lastFrame = null;
    }
  }

  let namesInFrame: string[] = [];
  if ((firstFrame || lastFrame) && references.length > 0) {
    namesInFrame = [
      ...new Set(
        references
          .filter((r) => r.role === "character_sheet" || r.role === "character_turnaround" || r.role === "character_ref")
          .map((r) => r.label?.trim())
          .filter((n): n is string => Boolean(n)),
      ),
    ];
    references = [];
    notices.push("Usei só o primeiro quadro exato; as outras imagens não foram enviadas.");
  }

  if (model.maxReferences !== null && references.length > model.maxReferences) {
    notices.push(
      `O ${model.label} aceita até ${model.maxReferences} referências; ${references.length - model.maxReferences} ficaram de fora.`,
    );
    references = fitReferences(references, model.maxReferences);
  }

  return { references, firstFrame, lastFrame, namesInFrame, notices };
}
