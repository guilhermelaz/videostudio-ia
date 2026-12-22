import type { InputImage } from "./providers/types";

/** Descrição de uma imagem da pilha, do jeito que ela aparece na legenda numerada. */
function describe(img: InputImage): string {
  const named = img.label?.trim();
  switch (img.role) {
    case "character_sheet":
      return `Personagem "${named ?? "sem nome"}" — folha de referência canônica (identidade oficial)`;
    case "character_ref":
      return `Personagem "${named ?? "sem nome"}" — foto/arte de referência enviada`;
    case "scenario":
      return `Cenário "${named ?? "sem nome"}" — arte-chave do lugar`;
    case "ref":
      return named ? `Imagem de apoio: ${named}` : "Imagem de apoio enviada pelo usuário";
    case "attachment":
      return named
        ? `Imagem anexada agora pelo usuário: ${named}`
        : "Imagem anexada agora pelo usuário, junto com esta instrução";
    case "current":
      return "Versão atual — a BASE a ser editada, estado canônico da criação";
    case "annotated":
      return "Versão atual COM marcações — a BASE a ser editada, estado canônico da criação";
    case "first_frame":
      return "Primeiro quadro do vídeo — a cena começa exatamente assim";
    case "last_frame":
      return "Último quadro do vídeo — a cena precisa terminar assim";
  }
}

/**
 * Legenda numerada das imagens, na mesma ordem em que são anexadas. É o que
 * permite instruções como "o personagem da imagem 1 golpeia o da imagem 3" e o
 * que sustenta a consistência de personagem entre um clipe e outro.
 */
export function imageLegend(images: InputImage[]): string {
  return images.map((img, i) => `${i + 1}) ${describe(img)}`).join("\n");
}

function block(title: string, rules: string[]): string {
  return `${title}:\n${rules.map((r) => `- ${r}`).join("\n")}`;
}

/** Rótulo curto da versão, inferido do que o usuário pediu. */
export function intentLabel(prompt: string, kind: "image" | "video"): string {
  const l = prompt.toLowerCase();
  if (/\bcâmera\b|\bcamera\b|\bplano\b|\bzoom\b|\btravelling\b/.test(l)) return "câmera";
  if (/\bgolpe\b|\bsoco\b|\bchute\b|\bluta\b|\bataca\b|\bcorre\b|\bpula\b/.test(l)) return "ação";
  if (/\bcenário\b|\bcenario\b|\bfundo\b|\bpalco\b/.test(l)) return "cenário";
  if (/\bcor\b|\bcores\b|\bpaleta\b|\bilumina/.test(l)) return "cores";
  if (/\btexto\b|\btítulo\b|\btitulo\b|\blegenda\b/.test(l)) return "texto";
  if (/\bsom\b|\báudio\b|\baudio\b|\bmúsica\b|\bmusica\b|\bvoz\b/.test(l)) return "áudio";
  return kind === "video" ? "cena" : "edição";
}

/**
 * Folha de personagem: a partir das referências que o usuário subiu, produz uma
 * imagem canônica que passa a ser a identidade oficial daquele personagem em
 * todas as gerações seguintes.
 */
export function composeCharacterSheet(opts: {
  name: string;
  userPrompt: string;
  images: InputImage[];
}): string {
  const rules = [
    `Produza a folha de referência canônica do personagem "${opts.name}": corpo inteiro, pose neutra de frente, olhando para a câmera.`,
    "Fundo liso e neutro (cinza claro uniforme), iluminação difusa e sem sombras dramáticas — é uma ficha de referência, não uma cena.",
    "Mantenha os traços das imagens enviadas com fidelidade absoluta: rosto, proporções, cabelo, cores, roupa e acessórios.",
    "NÃO invente elementos que não aparecem nas referências (barba, óculos, tatuagem, acessórios, estampas).",
    "Se as referências divergirem entre si, siga a maioria e priorize a imagem mais nítida e frontal.",
    "Nenhum texto, marca d'água, moldura, colagem ou grade de poses na imagem final.",
  ];

  const parts = [
    "Você é um diretor de arte montando a ficha de referência de um personagem.",
    opts.images.length > 0 ? `Imagens anexadas, nesta ordem:\n${imageLegend(opts.images)}` : null,
    block("Regras", rules),
    opts.userPrompt.trim()
      ? `Descrição do personagem dada pelo usuário:\n${opts.userPrompt.trim()}`
      : `Nome do personagem: ${opts.name}`,
  ];
  return parts.filter(Boolean).join("\n\n");
}

/** Arte-chave de um cenário: mesma lógica da folha de personagem, para o lugar. */
export function composeScenarioSheet(opts: {
  name: string;
  userPrompt: string;
  images: InputImage[];
}): string {
  const rules = [
    `Produza a arte-chave do cenário "${opts.name}": plano aberto, sem personagens, mostrando o lugar inteiro.`,
    "Iluminação e clima devem ficar claros — é essa imagem que vai definir a atmosfera das cenas geradas depois.",
    "Se houver imagens de referência, preserve arquitetura, cores e elementos característicos do lugar.",
    "Nenhum texto, marca d'água ou moldura na imagem final.",
  ];

  const parts = [
    "Você é um diretor de arte criando a arte-chave de um cenário.",
    opts.images.length > 0 ? `Imagens anexadas, nesta ordem:\n${imageLegend(opts.images)}` : null,
    block("Regras", rules),
    opts.userPrompt.trim()
      ? `Descrição do cenário dada pelo usuário:\n${opts.userPrompt.trim()}`
      : `Nome do cenário: ${opts.name}`,
  ];
  return parts.filter(Boolean).join("\n\n");
}

/** Geração/edição de uma imagem do projeto. */
export function composeImage(opts: { userPrompt: string; images: InputImage[] }): string {
  const has = (role: InputImage["role"]) => opts.images.some((i) => i.role === role);
  const characters = opts.images.filter((i) => i.role === "character_sheet");
  const scenarios = opts.images.filter((i) => i.role === "scenario");

  const rules: string[] = [
    "Produza uma única imagem, sem texto sobreposto que não tenha sido pedido.",
    "Quando a instrução citar uma imagem pelo número ou pelo nome, use exatamente a imagem correspondente da lista acima.",
  ];

  if (has("current") || has("annotated")) {
    rules.unshift(
      "A versão atual é a base canônica: aplique SOMENTE a alteração pedida e preserve todo o resto exatamente como está.",
    );
  }
  if (has("annotated")) {
    rules.push(
      "As marcações desenhadas (caixas, círculos, rabiscos, textos) indicam ONDE aplicar as mudanças: use-as só como guia de posição e NÃO as reproduza no resultado final.",
    );
  }
  if (characters.length > 0) {
    const names = characters.map((c) => `"${c.label ?? "sem nome"}"`).join(", ");
    rules.push(
      `Os personagens ${names} devem aparecer idênticos às suas folhas de referência: mesmo rosto, mesmas proporções, mesma roupa e mesmas cores. Adapte apenas pose, ângulo e expressão.`,
    );
    rules.push("Não inclua nenhum personagem que não esteja na lista de imagens anexadas.");
  }
  if (scenarios.length > 0) {
    rules.push(
      `Ambiente a cena no cenário "${scenarios[0].label ?? "anexado"}", respeitando arquitetura, cores e iluminação da arte-chave.`,
    );
  }
  if (has("ref")) {
    rules.push(
      "As imagens de apoio entram na composição onde a instrução indicar, mantendo o conteúdo delas fiel e adaptando apenas escala, recorte e perspectiva.",
    );
  }
  if (has("attachment")) {
    rules.push(
      "As imagens anexadas agora acompanham ESTA instrução: são a referência direta do que o usuário está pedindo neste momento e têm prioridade sobre as referências fixas do projeto.",
    );
  }

  return [
    "Você é um diretor de arte gerando imagens para um vídeo.",
    opts.images.length > 0 ? `Imagens anexadas, nesta ordem:\n${imageLegend(opts.images)}` : null,
    block("Regras", rules),
    `Instrução do usuário:\n${opts.userPrompt}`,
  ]
    .filter(Boolean)
    .join("\n\n");
}

/**
 * Geração de um clipe. O prompt descreve uma CENA (quem, onde, ação, câmera,
 * ritmo, som) porque é assim que os modelos de vídeo respondem melhor.
 */
export function composeVideo(opts: {
  userPrompt: string;
  /** Só as `input_references`: os quadros vão em campo próprio da API e não entram na numeração. */
  references: InputImage[];
  hasFirstFrame: boolean;
  hasLastFrame: boolean;
  duration: number;
  generateAudio: boolean;
  continuation?: boolean;
  /** Personagens que só aparecem no primeiro quadro (as folhas não foram enviadas). */
  namesInFrame?: string[];
}): string {
  const characters = opts.references.filter((i) => i.role === "character_sheet");
  const scenarios = opts.references.filter((i) => i.role === "scenario");
  const hasFirst = opts.hasFirstFrame;
  const hasLast = opts.hasLastFrame;

  const rules: string[] = [
    opts.duration > 15
      ? `O clipe tem ${opts.duration} segundos: distribua a ação em etapas que preencham esse tempo com ritmo, em um plano contínuo.`
      : `O clipe tem ${opts.duration} segundos: descreva uma ação que caiba nesse tempo, sem cortes de cena e sem tentar contar história demais.`,
    "Movimento de câmera contínuo e estável; nada de piscadas, cortes bruscos ou mudanças de estilo no meio do clipe.",
  ];

  if (characters.length > 0) {
    const names = characters.map((c) => `"${c.label ?? "sem nome"}"`).join(", ");
    rules.push(
      `Os personagens ${names} precisam manter a identidade das folhas de referência do começo ao fim: mesmo rosto, mesma roupa, mesmas cores, mesmas proporções.`,
    );
    rules.push("Não introduza nenhum personagem que não esteja nas imagens anexadas.");
  }
  if (scenarios.length > 0) {
    rules.push(
      `A cena acontece no cenário "${scenarios[0].label ?? "anexado"}"; mantenha arquitetura, iluminação e paleta da arte-chave.`,
    );
  }
  if (opts.references.some((i) => i.role === "attachment")) {
    rules.push(
      "As imagens anexadas agora acompanham ESTA instrução: use-as como referência direta do que o usuário está pedindo neste momento.",
    );
  }
  const frameRef = opts.references.findIndex((i) => i.role === "first_frame");
  if (frameRef >= 0) {
    rules.push(
      `A imagem ${frameRef + 1} é o ponto de partida${opts.continuation ? " (último quadro do clipe anterior)" : ""}: abra a cena com a mesma composição, luz e posição dos elementos.`,
    );
  }
  if (opts.namesInFrame?.length) {
    rules.push(
      `Personagens da cena: ${opts.namesInFrame.map((n) => `"${n}"`).join(", ")}. Mantenha a aparência que eles têm no primeiro quadro.`,
    );
  }
  if (hasFirst) {
    rules.push(
      opts.continuation
        ? "O primeiro quadro fornecido é o último quadro do clipe anterior: comece exatamente dali, com continuidade perfeita de posição, luz e enquadramento."
        : "Comece exatamente do primeiro quadro fornecido, preservando composição, luz e posição dos elementos.",
    );
  }
  if (hasLast) {
    rules.push("Termine no último quadro fornecido, chegando nele de forma natural.");
  }
  rules.push(
    opts.generateAudio
      ? "Gere áudio coerente com a ação (impactos, ambiente, respiração). Sem narração e sem música cantada, a não ser que o usuário peça."
      : "Sem áudio.",
  );
  rules.push("Nenhum texto, legenda, logo ou marca d'água sobre a imagem, a não ser que o usuário peça.");

  return [
    "Você é um diretor de cinema descrevendo um plano único para um modelo de geração de vídeo.",
    opts.references.length > 0
      ? `Imagens de referência, nesta ordem:\n${imageLegend(opts.references)}`
      : null,
    block("Regras", rules),
    `Cena pedida pelo usuário:\n${opts.userPrompt}`,
  ]
    .filter(Boolean)
    .join("\n\n");
}
