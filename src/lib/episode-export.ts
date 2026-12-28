import { chosenVideo, loadEpisodeDetail, type EpisodeDetail, type SceneDetail } from "./episodes";
import { modelLabel } from "./models";
import { slug } from "./settings";
import { readDataFile, resolveDataPath } from "./storage";
import { buildSrt, buildXmeml, layoutTimeline, type Caption, type TimelineClip } from "./timeline";
import { probeMedia } from "./video";
import { buildZip, type ZipEntry } from "./zip";

export type ExportOptions = {
  /** Pasta onde o ZIP será aberto: grava caminhos absolutos no XML. */
  mediaRoot?: string | null;
  onlyApproved?: boolean;
};

type Item = { scene: SceneDetail; clip: TimelineClip; source: string };

export type ExportPlan = {
  detail: EpisodeDetail;
  folder: string;
  items: Item[];
  skipped: { number: number; title: string; reason: string }[];
  warnings: string[];
  seconds: number;
  width: number;
  height: number;
  fps: number;
};

function sceneFile(scene: SceneDetail): string {
  return `${String(scene.number).padStart(2, "0")}-${slug(scene.title, "cena")}`;
}

function dialogue(detail: EpisodeDetail, scene: SceneDetail): string[] {
  const names = new Map(detail.characters.map((c) => [c.id, c.name]));
  return scene.shots
    .filter((s) => s.line)
    .map((s) => `${names.get(s.speakerId ?? 0) ?? "?"}: ${s.line}`);
}

/** Decide o que entra na timeline, medindo cada arquivo de verdade. */
export async function planExport(episodeId: number, opts: ExportOptions = {}): Promise<ExportPlan | null> {
  const detail = loadEpisodeDetail(episodeId);
  if (!detail) return null;

  const items: Item[] = [];
  const skipped: ExportPlan["skipped"] = [];
  const warnings: string[] = [];

  for (const scene of detail.scenes) {
    const skip = (reason: string) => skipped.push({ number: scene.number, title: scene.title, reason });
    const version = opts.onlyApproved ? scene.video.approved : chosenVideo(scene);
    if (!version?.filePath) {
      skip(scene.video.pending ? "vídeo ainda em geração" : opts.onlyApproved ? "sem vídeo aprovado" : "sem vídeo");
      continue;
    }
    const info = await probeMedia(resolveDataPath(version.filePath));
    if (!info || info.duration <= 0) {
      skip("não consegui ler o arquivo do vídeo (o ffmpeg está instalado?)");
      continue;
    }
    if (!scene.video.approved) warnings.push(`A cena ${scene.number} entrou com um vídeo que ainda não foi aprovado.`);
    items.push({
      scene,
      source: version.filePath,
      clip: {
        name: `Cena ${scene.number}: ${scene.title}`,
        path: `videos/${sceneFile(scene)}.mp4`,
        width: info.width,
        height: info.height,
        fps: info.fps,
        duration: info.duration,
        audio: info.audio,
        in: scene.trimStart < info.duration ? scene.trimStart : 0,
        out: scene.trimEnd ? Math.min(scene.trimEnd, info.duration) : info.duration,
        note: dialogue(detail, scene).join(" / "),
      },
    });
  }

  const layout = layoutTimeline(items.map((i) => i.clip), detail.episode.aspectRatio);
  if (new Set(items.map((i) => `${i.clip.fps.num}/${i.clip.fps.den}`)).size > 1) {
    warnings.push("Há clipes com taxas de quadros diferentes. A sequência usa a mais comum.");
  }
  if (new Set(items.map((i) => `${i.clip.width}x${i.clip.height}`)).size > 1) {
    warnings.push("Há clipes de tamanhos diferentes. Os menores entram com escala para preencher o quadro.");
  }
  return {
    detail,
    folder: `ep${String(detail.episode.number).padStart(2, "0")}-${slug(detail.episode.title, "episodio")}`,
    items,
    skipped,
    warnings,
    seconds: layout.total / layout.fps,
    width: layout.width,
    height: layout.height,
    fps: layout.fps,
  };
}

/** Falas nos tempos planejados do roteiro, já descontando os cortes. */
function captionsFor(plan: ExportPlan): Caption[] {
  const { placed, fps } = layoutTimeline(plan.items.map((i) => i.clip), plan.detail.episode.aspectRatio);
  const captions: Caption[] = [];
  plan.items.forEach(({ scene }, i) => {
    const { start, inFrame, outFrame } = placed[i];
    const offset = start / fps - inFrame / fps;
    let clock = 0;
    for (const shot of scene.shots) {
      const from = clock;
      clock += shot.seconds;
      if (!shot.line) continue;
      captions.push({
        from: Math.max(from, inFrame / fps) + offset,
        to: Math.min(clock, outFrame / fps) + offset,
        text: shot.line,
      });
    }
  });
  return captions;
}

export function scriptMarkdown(detail: EpisodeDetail): string {
  const names = new Map(detail.characters.map((c) => [c.id, c.name]));
  const places = new Map(detail.scenarios.map((s) => [s.id, s.name]));
  const { episode } = detail;
  const out = [`# Episódio ${episode.number}: ${episode.title}`, ""];
  if (episode.logline) out.push(`**Conflito:** ${episode.logline}`, "");
  if (episode.synopsis) out.push(episode.synopsis, "");
  if (episode.style) out.push(`**Estilo:** ${episode.style}`, "");
  for (const scene of detail.scenes) {
    out.push(`## Cena ${scene.number}: ${scene.title} (${scene.duration}s)`, "");
    const facts = [
      scene.scenarioId ? `Lugar: ${places.get(scene.scenarioId) ?? "?"}` : null,
      scene.mood ? `Luz e clima: ${scene.mood}` : null,
      scene.onScreenText ? `Texto de tela (entra na edição): ${scene.onScreenText}` : null,
    ].filter(Boolean);
    if (scene.summary) out.push(scene.summary, "");
    if (facts.length) out.push(...facts.map((f) => `- ${f}`), "");
    out.push("| Tempo | O que se vê | Fala |", "| --- | --- | --- |");
    let clock = 0;
    const cell = (t: string) => t.replace(/\|/g, "\\|").replace(/\s*\n\s*/g, " ");
    for (const shot of scene.shots) {
      const from = clock;
      clock += shot.seconds;
      const line = shot.line
        ? `**${names.get(shot.speakerId ?? 0) ?? "?"}**${shot.delivery ? ` (${shot.delivery})` : ""}: ${shot.line}`
        : "";
      out.push(`| ${from}s a ${clock}s | ${cell(`${shot.framing}. ${shot.action}`)} | ${cell(line)} |`);
    }
    out.push("");
  }
  if (episode.cliffhanger) out.push(`**Gancho para o próximo:** ${episode.cliffhanger}`, "");
  return out.join("\n");
}

function readme(plan: ExportPlan, opts: ExportOptions): string {
  const out = [
    `${plan.detail.project.name}`,
    `Episódio ${plan.detail.episode.number}: ${plan.detail.episode.title}`,
    "",
    `Timeline de ${plan.seconds.toFixed(1)}s, ${plan.width}x${plan.height}, ${plan.fps.toFixed(3).replace(/\.?0+$/, "")} qps, ${plan.items.length} cenas.`,
    "",
    "COMO ABRIR",
    "DaVinci Resolve: File > Import > Timeline e escolha timeline.xml.",
    "Premiere Pro: File > Import e escolha timeline.xml.",
    opts.mediaRoot
      ? `Os caminhos apontam para ${opts.mediaRoot}. Se a pasta estiver em outro lugar, o editor vai pedir para localizar os vídeos.`
      : "Se o editor pedir para localizar os arquivos, aponte para a pasta videos deste pacote.",
    "",
    "O QUE VEM NO PACOTE",
    "timeline.xml: cenas em ordem, já cortadas, com um marcador por cena trazendo as falas.",
    "videos/: os clipes inteiros, então dá para reabrir qualquer corte.",
    "quadros/: o quadro inicial de cada cena.",
    "personagens/ e cenarios/: as folhas de referência.",
    "legendas.srt: falas nos tempos PLANEJADOS do roteiro. Confira com o áudio antes de publicar.",
    "roteiro.md: o roteiro completo.",
  ];
  if (plan.skipped.length) {
    out.push("", "FICARAM DE FORA", ...plan.skipped.map((s) => `Cena ${s.number} (${s.title}): ${s.reason}.`));
  }
  if (plan.warnings.length) out.push("", "ATENÇÃO", ...plan.warnings);
  out.push(
    "",
    "MODELOS USADOS",
    ...plan.items.map(({ scene }) => {
      const v = chosenVideo(scene);
      return `Cena ${scene.number}: ${modelLabel(v?.model)}, v${v?.number}${scene.video.approved ? "" : " (não aprovada)"}`;
    }),
    "",
  );
  return out.join("\n");
}

export async function buildEpisodeZip(plan: ExportPlan, opts: ExportOptions = {}): Promise<Buffer> {
  const { detail, folder } = plan;
  // o XML fica dentro da pasta do pacote, então a raiz da mídia inclui o nome dela
  const root = opts.mediaRoot?.trim() ? `${opts.mediaRoot.trim().replace(/[\\/]+$/, "")}/${folder}` : null;
  const xml = buildXmeml({
    aspectRatio: plan.detail.episode.aspectRatio,
    name: `${detail.project.name} · Ep ${detail.episode.number} · ${detail.episode.title}`,
    clips: plan.items.map((i) => i.clip),
    mediaRoot: root,
  });

  const entries: ZipEntry[] = [];
  const text = (name: string, content: string) =>
    entries.push({ name: `${folder}/${name}`, data: Buffer.from(content, "utf8") });
  const file = (name: string, path: string | null | undefined) => {
    if (!path) return;
    try {
      entries.push({ name: `${folder}/${name}`, data: readDataFile(path) });
    } catch {
      // imagem de apoio que sumiu do disco não impede a entrega dos vídeos
    }
  };

  text("timeline.xml", xml);
  text("LEIA-ME.txt", readme(plan, opts));
  text("roteiro.md", scriptMarkdown(detail));
  text("legendas.srt", buildSrt(captionsFor(plan)));
  for (const { clip, source } of plan.items) {
    entries.push({ name: `${folder}/${clip.path}`, data: readDataFile(source) });
  }
  for (const scene of detail.scenes) {
    file(`quadros/${sceneFile(scene)}.png`, (scene.image.approved ?? scene.image.current)?.filePath);
  }
  const cast = new Set(detail.scenes.flatMap((s) => s.characterIds));
  for (const c of detail.characters.filter((c) => cast.has(c.id))) {
    file(`personagens/${slug(c.name)}-${c.id}.png`, c.sheetPath);
    file(`personagens/${slug(c.name)}-${c.id}-angulos.png`, c.turnaroundPath);
  }
  const sets = new Set(detail.scenes.map((s) => s.scenarioId));
  for (const s of detail.scenarios.filter((s) => sets.has(s.id))) {
    file(`cenarios/${slug(s.name)}-${s.id}.png`, s.sheetPath);
  }
  return buildZip(entries);
}
