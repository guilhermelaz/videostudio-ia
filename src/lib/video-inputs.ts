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

/** Corta o excedente começando pelo que menos faz falta: as fotos cruas. */
function limitReferences(images: InputImage[], max: number): InputImage[] {
  const priority = (i: InputImage) =>
    i.role === "character_ref" ? 2 : i.role === "ref" ? 1 : 0;
  const keep = new Set(
    images
      .map((image, index) => ({ image, index }))
      .sort((a, b) => priority(a.image) - priority(b.image) || a.index - b.index)
      .slice(0, max)
      .map((x) => x.image),
  );
  return images.filter((i) => keep.has(i));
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
    if (!supported || (input.frameMode === "reference" && references.length > 0)) {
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
          .filter((r) => r.role === "character_sheet" || r.role === "character_ref")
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
    references = limitReferences(references, model.maxReferences);
  }

  return { references, firstFrame, lastFrame, namesInFrame, notices };
}
