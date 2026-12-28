import { shotsDuration, type Shot } from "./novela/script";
import type { InputImage } from "./providers/types";

/** Descrição de uma imagem da pilha, do jeito que ela aparece na legenda numerada. */
function describe(img: InputImage): string {
  const named = img.label?.trim();
  switch (img.role) {
    case "character_sheet":
      return `Personagem "${named ?? "sem nome"}" — folha de referência canônica (identidade oficial)`;
    case "character_turnaround":
      return `Personagem "${named ?? "sem nome"}" — prancha com ângulos e expressões (mesma identidade da folha)`;
    case "previous_scene":
      return "Fim da cena anterior — só para continuidade de roupa, luz e posição; NÃO repita esta composição";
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
    "Se a descrição trouxer uma atitude ou expressão própria, ela aparece no rosto: evite o sorriso simétrico de banco de imagens.",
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

/**
 * Prancha de ângulos, gerada a partir da folha aprovada. Dá ao modelo o perfil, as
 * costas e as expressões que a folha frontal não mostra. Só vai como referência:
 * usada como quadro inicial, viraria uma cena com quatro cópias do personagem.
 */
export function composeTurnaround(opts: {
  name: string;
  userPrompt: string;
  images: InputImage[];
}): string {
  return [
    "Você é um diretor de arte montando a prancha de ângulos de um personagem já aprovado.",
    `Imagens anexadas, nesta ordem:\n${imageLegend(opts.images)}`,
    block("Regras", [
      `Na linha de cima, quatro vistas de corpo inteiro do personagem "${opts.name}", na mesma escala e altura: frente, três quartos, perfil e costas.`,
      "Na linha de baixo, uma fileira de seis rostos do mesmo personagem: neutro, rindo, triste, surpreso, com raiva e falando.",
      "A folha de referência é a verdade: mesmo rosto, cabelo, proporções, roupa, cores e acessórios em todas as vistas.",
      "O que o personagem sempre usa (óculos, chapéu, bolsa, brinco) aparece nas quatro vistas, inclusive no perfil e nas costas.",
      "Fundo cinza claro uniforme, luz difusa, mãos vazias. Sem texto, setas, números, molduras ou linhas divisórias.",
    ]),
    opts.userPrompt.trim() ? `Descrição do personagem:\n${opts.userPrompt.trim()}` : null,
  ]
    .filter(Boolean)
    .join("\n\n");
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

export type ScenePerson = { id: number; name: string; prompt: string | null; voice: string | null };

export type ScenePrompt = {
  style: string | null;
  language: string;
  aspectRatio: string;
  title: string;
  summary: string | null;
  mood: string | null;
  continuity: string | null;
  scenario: { name: string; prompt: string | null } | null;
  people: ScenePerson[];
  shots: Shot[];
  /** Pedido extra de quem está gerando ("mais perto do rosto"). */
  extra: string | null;
};

/** Aspas são só para falas: o gerador fala tudo o que parecer uma fala. */
function unquote(text: string): string {
  return text.replace(/["“”«»]/g, "").trim();
}

function peopleBlock(people: ScenePerson[]): string | null {
  if (people.length === 0) return null;
  return `Quem está na cena:\n${people
    .map((p) => `- ${p.name}${p.prompt?.trim() ? `: ${unquote(p.prompt)}` : ""}`)
    .join("\n")}`;
}

/** Quadro inicial de uma cena: o instante zero do primeiro plano. */
export function composeSceneFrame(scene: ScenePrompt, images: InputImage[]): string {
  const first = scene.shots[0];
  const visible = scene.people.filter((p) => first?.characterIds.includes(p.id));
  const editing = images.some((i) => i.role === "current" || i.role === "annotated");

  const rules = [
    "Uma única imagem de cinema, um instante só. Nada de colagem, painéis ou várias vistas da mesma pessoa.",
    "As folhas e pranchas servem só para a identidade: copie rosto, cabelo, proporções, roupa e cores, nunca a pose nem o fundo cinza delas.",
    visible.length > 0
      ? `Aparecem exatamente ${visible.length} personagem(ns), uma vez cada: ${visible.map((p) => p.name).join(", ")}. Ninguém mais em destaque.`
      : "Nenhum personagem aparece neste quadro.",
    "É o começo da ação: corpo e rosto já com a emoção da cena, boca fechada.",
    "Rosto no terço superior do quadro e um respiro nas bordas, para a edição poder aproximar.",
    "Nenhum texto, legenda, logo ou marca d'água. Telas e papéis saem acesos e sem nada legível.",
  ];
  if (editing)
    rules.unshift("A versão atual é a base: aplique SOMENTE a alteração pedida e preserve todo o resto.");

  return [
    `Você é um diretor de fotografia criando o quadro inicial de uma cena, formato ${scene.aspectRatio}.`,
    images.length > 0 ? `Imagens anexadas, nesta ordem:\n${imageLegend(images)}` : null,
    scene.style?.trim() ? `Estilo, igual em todo o episódio:\n${unquote(scene.style)}` : null,
    peopleBlock(visible),
    scene.scenario
      ? `Lugar: ${scene.scenario.name}${scene.scenario.prompt?.trim() ? `. ${unquote(scene.scenario.prompt)}` : ""}`
      : null,
    first ? `Quadro: ${unquote(first.framing) || "enquadramento livre"}. ${unquote(first.action)}` : null,
    scene.mood?.trim() ? `Luz e clima: ${unquote(scene.mood)}` : null,
    scene.continuity?.trim() ? `Continuidade: ${unquote(scene.continuity)}` : null,
    block("Regras", rules),
    scene.extra?.trim() ? `Alteração pedida:\n${scene.extra.trim()}` : null,
  ]
    .filter(Boolean)
    .join("\n\n");
}

function seconds(n: number): string {
  return `${Number.isInteger(n) ? n : n.toFixed(1)}s`;
}

/**
 * Clipe de uma cena com planos e falas. Diferente do `composeVideo` do editor
 * avulso, aqui os cortes entre planos e o diálogo fazem parte do pedido.
 */
export function composeSceneVideo(
  scene: ScenePrompt,
  opts: { references: InputImage[]; hasFirstFrame: boolean; generateAudio: boolean },
): string {
  const byId = new Map(scene.people.map((p) => [p.id, p]));
  const speakers = scene.people.filter((p) => scene.shots.some((s) => s.speakerId === p.id));
  const total = shotsDuration(scene.shots);

  let clock = 0;
  const shots = scene.shots.map((shot, i) => {
    const from = clock;
    clock += shot.seconds;
    const rows = [
      `Plano ${i + 1} (${seconds(from)} a ${seconds(clock)}): ${unquote(shot.framing) || "enquadramento livre"}. ${unquote(shot.action)}`,
    ];
    const speaker = shot.speakerId ? byId.get(shot.speakerId) : undefined;
    if (shot.line && speaker) {
      const how = shot.delivery ? `, ${unquote(shot.delivery)}` : "";
      const where = shot.offscreen ? " (só a voz, não aparece no plano)" : "";
      rows.push(`  ${speaker.name}${where} diz em ${scene.language}${how}: "${unquote(shot.line)}"`);
      if (shot.offscreen) rows.push("  Todos os que aparecem ficam de boca fechada.");
    } else {
      rows.push("  Ninguém fala neste plano: bocas fechadas, só expressão e gesto.");
    }
    return rows.join("\n");
  });

  const rules = [
    scene.shots.length > 1
      ? `São ${scene.shots.length} planos com corte seco entre eles, exatamente nos segundos indicados.`
      : "É um plano só, sem cortes.",
    "Rosto, cabelo, roupa e proporções de cada personagem não mudam do primeiro ao último segundo.",
    "Cada personagem aparece uma vez só e fica do mesmo lado do quadro em todos os planos.",
    "Todo mundo se mexe: quem fala gesticula, quem ouve reage um instante depois da palavra.",
    "Depois da última fala, o rosto continua vivo até o fim do clipe.",
  ];
  if (opts.hasFirstFrame)
    rules.unshift("O clipe começa exatamente do quadro fornecido: mesmas pessoas, roupas, luz e lugar.");
  if (opts.references.some((i) => i.role === "first_frame"))
    rules.unshift("O primeiro quadro define o visual da cena: abra com a mesma composição, luz e posição. As folhas de personagem definem só a identidade e nunca aparecem na tela.");

  return [
    `${scene.title}. Cena de mini novela em ${scene.aspectRatio}, ${seconds(total)}.`,
    scene.style?.trim() ? `Estilo, igual em todo o episódio: ${unquote(scene.style)}` : null,
    opts.references.length > 0
      ? `Imagens de referência, nesta ordem:\n${imageLegend(opts.references)}`
      : null,
    peopleBlock(scene.people),
    scene.scenario
      ? `Lugar: ${scene.scenario.name}${scene.scenario.prompt?.trim() ? `. ${unquote(scene.scenario.prompt)}` : ""}`
      : null,
    opts.generateAudio && speakers.length > 0
      ? `Vozes, iguais em todas as cenas:\n${speakers
          .map((p) => `- ${p.name}: ${p.voice?.trim() ? unquote(p.voice) : "natural, com entonação viva"}`)
          .join("\n")}`
      : null,
    `O que acontece:\n${shots.join("\n")}`,
    scene.mood?.trim() ? `Luz e clima: ${unquote(scene.mood)}` : null,
    scene.continuity?.trim() ? `Continuidade: ${unquote(scene.continuity)}` : null,
    block("Regras", rules),
    opts.generateAudio
      ? "Som: só as falas entre aspas, sons do lugar e dos gestos. Sem música e sem narração."
      : "Sem áudio.",
    "Sem texto, legenda, logo ou marca d'água na imagem.",
    scene.extra?.trim() ? `Correção pedida para esta versão:\n${scene.extra.trim()}` : null,
  ]
    .filter(Boolean)
    .join("\n\n");
}

const SHOT_SIZE: [RegExp, string][] = [
  [/detalhe/i, "EXTREME CLOSE-UP"],
  [/close/i, "CLOSE-UP"],
  [/cintura/i, "MEDIUM SHOT"],
  [/ombro/i, "OVER-THE-SHOULDER SHOT"],
  [/corpo inteiro/i, "FULL SHOT"],
  [/lugar inteiro/i, "WIDE SHOT"],
];
const CAMERA_MOVE = /câmera|camera|zoom|travelling|dolly|push-in/i;

/**
 * Mesma cena, no formato que fez o Mischief 2 variar a câmera: cada plano com segundos,
 * tamanho do quadro, movimento e corte seco. A ação segue como está no roteiro.
 */
export function composeDirectedSceneVideo(scene: ScenePrompt, opts: { generateAudio: boolean }): string {
  const byId = new Map(scene.people.map((p) => [p.id, p]));
  const talks = opts.generateAudio && scene.shots.some((s) => s.line && s.speakerId);

  let clock = 0;
  const shots = scene.shots.map((shot, i) => {
    const from = clock;
    clock += shot.seconds;
    const framing = unquote(shot.framing);
    const action = unquote(shot.action);
    const size = SHOT_SIZE.find(([pattern]) => pattern.test(framing))?.[1] ?? "MEDIUM SHOT";
    // sem movimento escrito ele deixa a câmera parada
    const move = CAMERA_MOVE.test(`${framing} ${action}`) ? "" : i === 0 ? ", slow dolly-in" : ", slow push-in";
    const speaker = shot.speakerId ? byId.get(shot.speakerId) : undefined;
    let speech = " Nobody speaks, mouths closed.";
    if (talks && shot.line && speaker) {
      const voice = [speaker.voice, shot.delivery].filter(Boolean).map((t) => unquote(t!)).join(" ");
      speech = ` ${speaker.name}${shot.offscreen ? " (off-screen voice, never seen)" : ""} says${voice ? ` (voice: ${voice})` : ""}: "${unquote(shot.line)}"`;
    }
    return `${i > 0 ? "HARD CUT. " : ""}SHOT ${i + 1} (${seconds(from)}-${seconds(clock)}), ${size}${move}: ${framing ? `${framing}. ` : ""}${action}.${speech}`;
  });

  return [
    `${scene.style?.trim() ? `Style: ${unquote(scene.style)}\n` : ""}Format ${scene.aspectRatio}. ${
      scene.shots.length > 1 ? "Edited like a movie with hard cuts between different camera angles." : "One continuous shot, no cuts."
    } Characters keep exactly the same design, clothes and proportions in every shot. The clip starts exactly from the given first frame.`,
    talks
      ? `Dialogue is spoken in ${scene.language} with a natural accent and accurate lip sync. Each line is said only once, nobody else speaks.`
      : null,
    scene.people.length > 0
      ? `Characters:\n${scene.people.map((p) => `- ${p.name}${p.prompt?.trim() ? `: ${unquote(p.prompt)}` : ""}`).join("\n")}`
      : null,
    shots.join("\n"),
    scene.mood?.trim() ? `Light: ${unquote(scene.mood)}` : null,
    scene.continuity?.trim() ? `Continuity: ${unquote(scene.continuity)}` : null,
    opts.generateAudio ? "Sound: ambience and action sounds only, no music." : "No audio.",
    "No subtitles, no text, letters or numbers on screen.",
    scene.extra?.trim() ? `Correction for this version: ${scene.extra.trim()}` : null,
  ]
    .filter(Boolean)
    .join("\n\n");
}
