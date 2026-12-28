/**
 * Timeline no formato XML do Final Cut Pro 7 (xmeml), que o Premiere e o DaVinci
 * Resolve importam sem plugin. Puro: recebe os clipes já medidos e devolve texto.
 */

export type TimelineClip = {
  name: string;
  /** Caminho dentro do pacote ("videos/01-chegada.mp4"). */
  path: string;
  width: number;
  height: number;
  fps: { num: number; den: number };
  /** Duração real do arquivo, em segundos. */
  duration: number;
  audio: { sampleRate: number; channels: number } | null;
  /** Corte, em segundos do clipe. */
  in: number;
  out: number;
  /** Vira marcador na sequência: título e falas da cena. */
  note: string;
};

export type Timeline = {
  name: string;
  clips: TimelineClip[];
  aspectRatio?: string;
  /** Pasta onde o pacote foi aberto; sem ela os caminhos saem relativos. */
  mediaRoot?: string | null;
};

type Rate = { timebase: number; ntsc: boolean };

export function escapeXml(text: string): string {
  return text
    // caracteres de controle são proibidos em XML 1.0 mesmo escapados
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function toRate(fps: { num: number; den: number }): Rate {
  const real = fps.num / fps.den;
  const timebase = Math.round(real);
  return { timebase, ntsc: Math.abs(real - timebase) > 0.005 };
}

function framesPerSecond(rate: Rate): number {
  return rate.ntsc ? (rate.timebase * 1000) / 1001 : rate.timebase;
}

function mostCommon<T>(items: T[], key: (item: T) => string): T {
  const counts = new Map<string, { item: T; n: number }>();
  for (const item of items) {
    const k = key(item);
    const entry = counts.get(k);
    if (entry) entry.n += 1;
    else counts.set(k, { item, n: 1 });
  }
  return [...counts.values()].sort((a, b) => b.n - a.n)[0].item;
}

function pathUrl(path: string, root: string | null | undefined): string {
  const encode = (p: string) => p.split("/").map(encodeURIComponent).join("/");
  if (!root?.trim()) return encode(path);
  const clean = root.trim().replace(/\\/g, "/").replace(/\/+$/, "");
  const absolute = `${clean}/${path}`.replace(/^\/+/, "");
  // a letra do drive no Windows (C:) precisa continuar legível
  return `file://localhost/${encode(absolute).replace(/^([A-Za-z])%3A\//, "$1:/")}`;
}

/** Resumo do que a timeline terá; a exportação mostra e o SRT usa os mesmos tempos. */
export function layoutTimeline(clips: TimelineClip[], aspectRatio?: string) {
  const rate = clips.length
    ? toRate(mostCommon(clips, (c) => JSON.stringify(toRate(c.fps))).fps)
    : { timebase: 24, ntsc: false };
  const fps = framesPerSecond(rate);
  // com clipes misturados, manda o formato do episódio e não o do clipe intruso
  const [w, h] = (aspectRatio ?? "").split(":").map(Number);
  const inShape = clips.filter((c) => h > 0 && Math.abs(c.width / c.height - w / h) < 0.03);
  const size = clips.length
    ? mostCommon(inShape.length ? inShape : clips, (c) => `${c.width}x${c.height}`)
    : { width: 1080, height: 1920 };

  let cursor = 0;
  const placed = clips.map((clip) => {
    const total = Math.max(1, Math.floor(clip.duration * fps + 0.01));
    const inFrame = Math.min(Math.max(0, Math.round(clip.in * fps)), total - 1);
    const outFrame = Math.min(Math.max(inFrame + 1, Math.round(clip.out * fps)), total);
    const start = cursor;
    cursor += outFrame - inFrame;
    return { clip, total, inFrame, outFrame, start, end: cursor };
  });
  return { rate, fps, width: size.width, height: size.height, total: cursor, placed };
}

export function buildXmeml(timeline: Timeline): string {
  const { rate, width, height, total, placed } = layoutTimeline(timeline.clips, timeline.aspectRatio);
  const rateXml = (r: Rate) =>
    `<rate><timebase>${r.timebase}</timebase><ntsc>${r.ntsc ? "TRUE" : "FALSE"}</ntsc></rate>`;
  const seqRate = rateXml(rate);
  const audioTracks = Math.max(0, ...placed.map((p) => Math.min(2, p.clip.audio?.channels ?? 0)));

  const linksFor = (n: number, channels: number) => {
    const link = (ref: string, type: string, track: number) =>
      `<link><linkclipref>${ref}</linkclipref><mediatype>${type}</mediatype><trackindex>${track}</trackindex><clipindex>${n}</clipindex></link>`;
    return [
      link(`video-${n}`, "video", 1),
      ...Array.from({ length: channels }, (_, c) => link(`audio-${n}-${c + 1}`, "audio", c + 1)),
    ].join("");
  };

  const common = (p: (typeof placed)[number], n: number) =>
    `<masterclipid>master-${n}</masterclipid><name>${escapeXml(p.clip.name)}</name><enabled>TRUE</enabled>` +
    `<duration>${p.total}</duration>${seqRate}<start>${p.start}</start><end>${p.end}</end>` +
    `<in>${p.inFrame}</in><out>${p.outFrame}</out>`;

  const fileXml = (p: (typeof placed)[number], n: number) => {
    const { clip } = p;
    const own = toRate(clip.fps);
    const ownTotal = Math.max(1, Math.floor(clip.duration * framesPerSecond(own) + 0.01));
    const audio = clip.audio
      ? `<audio><samplecharacteristics><depth>16</depth><samplerate>${clip.audio.sampleRate}</samplerate></samplecharacteristics><channelcount>${clip.audio.channels}</channelcount></audio>`
      : "";
    return (
      `<file id="file-${n}"><name>${escapeXml(clip.path.split("/").pop() ?? clip.path)}</name>` +
      `<pathurl>${escapeXml(pathUrl(clip.path, timeline.mediaRoot))}</pathurl>${rateXml(own)}<duration>${ownTotal}</duration>` +
      `<media><video><samplecharacteristics>${rateXml(own)}<width>${clip.width}</width><height>${clip.height}</height>` +
      `<anamorphic>FALSE</anamorphic><pixelaspectratio>square</pixelaspectratio><fielddominance>none</fielddominance></samplecharacteristics></video>${audio}</media></file>`
    );
  };

  // clipe de tamanho diferente da sequência: escala para preencher sem distorcer
  const scaleXml = (clip: TimelineClip) => {
    const scale = Math.max(width / clip.width, height / clip.height) * 100;
    if (Math.abs(scale - 100) < 0.5) return "";
    return (
      `<filter><effect><name>Basic Motion</name><effectid>basic</effectid><effectcategory>motion</effectcategory>` +
      `<effecttype>motion</effecttype><mediatype>video</mediatype><parameter><parameterid>scale</parameterid><name>Scale</name>` +
      `<valuemin>0</valuemin><valuemax>1000</valuemax><value>${scale.toFixed(2)}</value></parameter></effect></filter>`
    );
  };

  const videoItems = placed
    .map((p, i) => {
      const n = i + 1;
      const channels = Math.min(2, p.clip.audio?.channels ?? 0);
      return (
        `<clipitem id="video-${n}">${common(p, n)}${fileXml(p, n)}${scaleXml(p.clip)}` +
        `<sourcetrack><mediatype>video</mediatype><trackindex>1</trackindex></sourcetrack>` +
        `${linksFor(n, channels)}</clipitem>`
      );
    })
    .join("\n");

  const audioXml = Array.from({ length: audioTracks }, (_, c) => {
    const items = placed
      .map((p, i) => {
        const channels = Math.min(2, p.clip.audio?.channels ?? 0);
        if (c >= channels) return "";
        const n = i + 1;
        return (
          `<clipitem id="audio-${n}-${c + 1}">${common(p, n)}<file id="file-${n}"/>` +
          `<sourcetrack><mediatype>audio</mediatype><trackindex>${c + 1}</trackindex></sourcetrack>` +
          `${linksFor(n, channels)}</clipitem>`
        );
      })
      .filter(Boolean)
      .join("\n");
    return `<track>${items}<outputchannelindex>${c + 1}</outputchannelindex></track>`;
  }).join("\n");

  const markers = placed
    .map(
      (p) =>
        `<marker><name>${escapeXml(p.clip.name)}</name><comment>${escapeXml(p.clip.note)}</comment><in>${p.start}</in><out>-1</out></marker>`,
    )
    .join("\n");

  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE xmeml>
<xmeml version="5">
<sequence id="sequence-1">
<name>${escapeXml(timeline.name)}</name>
<duration>${total}</duration>
${seqRate}
<timecode>${seqRate}<string>00:00:00:00</string><frame>0</frame><displayformat>NDF</displayformat></timecode>
<media>
<video>
<format><samplecharacteristics>${seqRate}<width>${width}</width><height>${height}</height><anamorphic>FALSE</anamorphic><pixelaspectratio>square</pixelaspectratio><fielddominance>none</fielddominance></samplecharacteristics></format>
<track>
${videoItems}
</track>
</video>
<audio>
<numOutputChannels>2</numOutputChannels>
<format><samplecharacteristics><depth>16</depth><samplerate>48000</samplerate></samplecharacteristics></format>
${audioXml}
</audio>
</media>
${markers}
</sequence>
</xmeml>
`;
}

export type Caption = { from: number; to: number; text: string };

function srtTime(s: number): string {
  const ms = Math.max(0, Math.round(s * 1000));
  const p = (n: number, w = 2) => String(n).padStart(w, "0");
  return `${p(Math.floor(ms / 3_600_000))}:${p(Math.floor(ms / 60_000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`;
}

export function buildSrt(captions: Caption[]): string {
  return captions
    .filter((c) => c.to - c.from > 0.1)
    .map((c, i) => `${i + 1}\n${srtTime(c.from)} --> ${srtTime(c.to)}\n${c.text}\n`)
    .join("\n");
}
