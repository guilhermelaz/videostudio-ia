/**
 * Formato do roteiro e as checagens que dá para fazer sem IA. Este arquivo é puro
 * (sem banco nem disco) porque a interface e o servidor usam a mesma régua.
 */

import type { FrameMode } from "../models";

export type Shot = {
  /** Duração do plano, em segundos. */
  seconds: number;
  /** Enquadramento em palavras simples: "close no rosto", "da cintura para cima". */
  framing: string;
  /** O que se vê: corpo, gesto, objeto. */
  action: string;
  /** Quem está visível neste plano. */
  characterIds: number[];
  speakerId: number | null;
  /** A fala exata, no idioma em que será ouvida. */
  line: string | null;
  /** Como a fala é dita (sobe, cai, estica, sussurra). */
  delivery: string | null;
  /** Voz de quem não aparece no plano (telefone, narrador). */
  offscreen: boolean;
};

export const FRAMINGS = [
  "close no rosto",
  "da cintura para cima",
  "corpo inteiro",
  "lugar inteiro",
  "por cima do ombro",
  "detalhe do objeto",
] as const;

function str(raw: unknown): string {
  return typeof raw === "string" ? raw.trim() : "";
}

function id(raw: unknown): number | null {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : null;
}

export function normalizeShots(raw: unknown): Shot[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((s): s is Record<string, unknown> => Boolean(s) && typeof s === "object")
    .map((s) => {
      const line = str(s.line) || null;
      const speakerId = line ? id(s.speakerId) : null;
      const offscreen = Boolean(line && s.offscreen);
      const seconds = Math.round(Number(s.seconds) * 2) / 2;
      const visible = Array.isArray(s.characterIds)
        ? s.characterIds.map(id).filter((n): n is number => n !== null)
        : [];
      // quem fala em cena está, por definição, visível
      if (speakerId && !offscreen && !visible.includes(speakerId)) visible.push(speakerId);
      return {
        seconds: Number.isFinite(seconds) && seconds > 0 ? Math.min(seconds, 30) : 3,
        framing: str(s.framing),
        action: str(s.action),
        characterIds: [...new Set(visible)],
        speakerId,
        line,
        delivery: line ? str(s.delivery) || null : null,
        offscreen,
      };
    });
}

export function parseShots(raw: string | null | undefined): Shot[] {
  if (!raw) return [];
  try {
    return normalizeShots(JSON.parse(raw));
  } catch {
    return [];
  }
}

export function shotsDuration(shots: Shot[]): number {
  return shots.reduce((sum, s) => sum + s.seconds, 0);
}

/** Quem aparece na cena, na ordem em que entra. */
export function visibleCharacterIds(shots: Shot[]): number[] {
  return [...new Set(shots.flatMap((s) => s.characterIds))];
}

export function countWords(text: string | null): number {
  return text ? text.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length : 0;
}

/**
 * No image-to-video só o quadro inicial chega ao modelo: quem não está nele seria
 * inventado. Então o quadro só serve de partida se todo mundo já aparece no plano 1.
 */
export function suggestedFrameMode(shots: Shot[]): FrameMode {
  const first = new Set(shots[0]?.characterIds ?? []);
  return visibleCharacterIds(shots).every((c) => first.has(c)) ? "exact" : "reference";
}

export type LintIssue = {
  level: "erro" | "aviso";
  sceneId: number | null;
  /** 1-based, como aparece na tela. */
  shot: number | null;
  message: string;
};

export type LintScene = {
  id: number;
  title: string;
  scenarioId: number | null;
  shots: Shot[];
};

export type LintInput = {
  logline: string | null;
  style: string | null;
  cliffhanger: string | null;
  targetSeconds: number;
  scenes: LintScene[];
  characters: { id: number; name: string; voice: string | null }[];
  scenarios: { id: number }[];
};

const FAST = 3;
const TOO_FAST = 3.6;
const MAX_FRAMING = 6;
/** Limites do conjunto de modelos; a duração exata de cada um é conferida ao gerar. */
const SCENE_MIN = 2;
const SCENE_MAX = 45;
/** Acima disto só os modelos de cena longa servem. */
const SCENE_LONG = 15;

export function lintEpisode(input: LintInput): LintIssue[] {
  const issues: LintIssue[] = [];
  const add = (
    level: LintIssue["level"],
    message: string,
    sceneId: number | null = null,
    shot: number | null = null,
  ) => issues.push({ level, sceneId, shot, message });

  const names = new Map(input.characters.map((c) => [c.id, c.name]));
  const scenarioIds = new Set(input.scenarios.map((s) => s.id));

  if (!input.logline?.trim())
    add("aviso", "Falta a frase do conflito: quem quer o quê, o que impede e o que se perde.");
  if (!input.style?.trim())
    add("aviso", "Falta o estilo visual do episódio. Sem ele, cada cena pode sair com uma cara.");
  if (!input.cliffhanger?.trim())
    add("aviso", "Falta o gancho final, o ponto de tensão que puxa o próximo episódio.");
  if (input.scenes.length === 0) {
    add("erro", "O roteiro ainda não tem cenas.");
    return issues;
  }

  const speakers = new Set<number>();
  let previous: { framing: string; scenarioId: number | null; hadLine: boolean } | null = null;

  for (const scene of input.scenes) {
    if (scene.shots.length === 0) {
      add("erro", "A cena não tem planos.", scene.id);
      previous = null;
      continue;
    }

    const total = shotsDuration(scene.shots);
    if (!Number.isInteger(total))
      add("erro", `A cena soma ${total}s. O modelo só aceita segundos inteiros.`, scene.id);
    if (total < SCENE_MIN || total > SCENE_MAX)
      add("erro", `A cena soma ${total}s. Os modelos geram de ${SCENE_MIN} a ${SCENE_MAX}s por vez.`, scene.id);
    else if (total > SCENE_LONG)
      add("aviso", `A cena soma ${total}s. Acima de ${SCENE_LONG}s o rosto varia mais e poucos modelos aceitam. Vale dividir.`, scene.id);
    if (!scene.scenarioId) add("aviso", "A cena não tem cenário definido.", scene.id);
    else if (!scenarioIds.has(scene.scenarioId))
      add("erro", "O cenário da cena não existe neste projeto.", scene.id);

    scene.shots.forEach((shot, i) => {
      const n = i + 1;
      if (!shot.action) add("erro", "O plano não diz o que se vê.", scene.id, n);
      if (!shot.framing) add("aviso", "O plano não diz o enquadramento.", scene.id, n);
      for (const c of shot.characterIds) {
        if (!names.has(c)) add("erro", `O personagem ${c} não existe neste projeto.`, scene.id, n);
      }
      if (shot.seconds > MAX_FRAMING)
        add("aviso", `${shot.seconds}s no mesmo enquadramento. Acima de ${MAX_FRAMING}s a imagem parece parada.`, scene.id, n);

      if (shot.line) {
        if (!shot.speakerId) add("erro", "A fala não diz quem fala.", scene.id, n);
        else speakers.add(shot.speakerId);
        const words = countWords(shot.line);
        const pace = words / shot.seconds;
        if (pace > TOO_FAST)
          add("erro", `${words} palavras em ${shot.seconds}s não cabem. Corte a fala ou use ${Math.ceil(words / FAST)}s.`, scene.id, n);
        else if (pace > FAST)
          add("aviso", `${words} palavras em ${shot.seconds}s fica corrido. O natural é de 2 a 3 por segundo.`, scene.id, n);
        if (i === scene.shots.length - 1 && shot.seconds - words / FAST < 1)
          add("aviso", "A cena termina em cima da fala. Deixe de 1 a 2s de rosto vivo depois da última palavra.", scene.id, n);
        if (/\.\.\.|…/.test(shot.line))
          add("aviso", "Reticências fazem a voz gerada travar. Use ponto ou vírgula.", scene.id, n);
      }

      const framing = shot.framing.toLowerCase();
      if (
        previous?.hadLine &&
        shot.line &&
        framing &&
        previous.framing === framing &&
        previous.scenarioId === scene.scenarioId
      )
        add("aviso", "Duas falas seguidas no mesmo enquadramento. Troque a distância, o lado ou mostre quem ouve.", scene.id, n);
      previous = { framing, scenarioId: scene.scenarioId, hadLine: Boolean(shot.line) };
    });
  }

  for (const speaker of speakers) {
    const character = input.characters.find((c) => c.id === speaker);
    if (character && !character.voice?.trim())
      add("aviso", `${character.name} fala, mas não tem a voz descrita. Ela pode mudar de cena para cena.`);
  }

  const total = input.scenes.reduce((sum, s) => sum + shotsDuration(s.shots), 0);
  if (Math.abs(total - input.targetSeconds) > input.targetSeconds * 0.2)
    add("aviso", `O episódio soma ${total}s e a meta é ${input.targetSeconds}s.`);

  return issues;
}
