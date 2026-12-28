import fs from "node:fs";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { tmpPath } from "./storage";

const run = promisify(execFile);

const FFMPEG = process.env.FFMPEG_PATH || "ffmpeg";
const FFPROBE = process.env.FFPROBE_PATH || "ffprobe";

let available: boolean | null = null;

/** ffmpeg é opcional: sem ele o app funciona, só perde poster e captura de quadro. */
export async function ffmpegAvailable(): Promise<boolean> {
  if (available !== null) return available;
  try {
    await run(FFMPEG, ["-version"], { timeout: 5_000 });
    available = true;
  } catch {
    available = false;
    console.warn("[video] ffmpeg não encontrado: posters e captura de quadro desativados.");
  }
  return available;
}

let seq = 0;
function scratch(ext: string): string {
  seq += 1;
  return tmpPath(`ff-${process.pid}-${seq}${ext}`);
}

async function withTempVideo<T>(mp4: Buffer, fn: (file: string) => Promise<T>): Promise<T> {
  const file = scratch(".mp4");
  fs.writeFileSync(file, mp4);
  try {
    return await fn(file);
  } finally {
    fs.rmSync(file, { force: true });
  }
}

/** Primeiro quadro representativo do clipe, em JPEG. Null se o ffmpeg falhar. */
export async function extractPoster(mp4: Buffer): Promise<Buffer | null> {
  if (!(await ffmpegAvailable())) return null;
  const out = scratch(".jpg");
  try {
    return await withTempVideo(mp4, async (file) => {
      await run(
        FFMPEG,
        ["-y", "-ss", "0.5", "-i", file, "-frames:v", "1", "-q:v", "3", out],
        { timeout: 30_000 },
      );
      return fs.readFileSync(out);
    });
  } catch {
    return null;
  } finally {
    fs.rmSync(out, { force: true });
  }
}

/** Último quadro do clipe, em PNG — vira o `first_frame` de "continuar cena". */
export async function extractLastFrame(mp4: Buffer): Promise<Buffer | null> {
  if (!(await ffmpegAvailable())) return null;
  const out = scratch(".png");
  try {
    return await withTempVideo(mp4, async (file) => {
      await run(
        FFMPEG,
        ["-y", "-sseof", "-0.5", "-i", file, "-update", "1", "-frames:v", "1", out],
        { timeout: 30_000 },
      );
      return fs.readFileSync(out);
    });
  } catch {
    return null;
  } finally {
    fs.rmSync(out, { force: true });
  }
}

/** Duração do clipe em segundos, ou null. */
export async function probeDuration(mp4: Buffer): Promise<number | null> {
  if (!(await ffmpegAvailable())) return null;
  try {
    return await withTempVideo(mp4, async (file) => {
      const { stdout } = await run(
        FFPROBE,
        ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file],
        { timeout: 15_000 },
      );
      const n = Number(String(stdout).trim());
      return Number.isFinite(n) ? n : null;
    });
  } catch {
    return null;
  }
}

/**
 * Clipe sintético para o modo teste (sem chave de API): a imagem de partida com
 * um leve zoom e um carimbo, para exercitar o fluxo assíncrono inteiro de graça.
 */
export async function makeStubVideo(opts: {
  poster: Buffer | null;
  seconds: number;
  caption: string;
}): Promise<Buffer> {
  if (!(await ffmpegAvailable())) {
    throw new Error(
      "Modo teste de vídeo precisa do ffmpeg instalado (ou configure OPENROUTER_API_KEY).",
    );
  }
  const out = scratch(".mp4");
  const png = opts.poster ? scratch(".png") : null;
  if (png && opts.poster) fs.writeFileSync(png, opts.poster);

  const caption = opts.caption.replace(/[':\\]/g, " ");
  // nem todo build do ffmpeg tem drawtext (precisa de libfreetype); a faixa escura sozinha já marca o modo teste
  const stamp = (withText: boolean) =>
    `drawbox=y=ih-90:w=iw:h=90:color=black@0.65:t=fill` +
    (withText ? `,drawtext=text='${caption}':x=32:y=h-62:fontsize=34:fontcolor=0xc9b8ff` : "");

  const input = png
    ? ["-loop", "1", "-i", png]
    : ["-f", "lavfi", "-i", `color=c=0x1b1430:s=1280x720:r=24`];

  const args = (withText: boolean) => [
    "-y",
    ...input,
    "-t", String(opts.seconds),
    "-vf", `scale=1280:-2,crop=1280:720,zoompan=z='min(zoom+0.0012,1.15)':d=${opts.seconds * 24}:s=1280x720:fps=24,${stamp(withText)}`,
    "-c:v", "libx264",
    "-pix_fmt", "yuv420p",
    "-movflags", "+faststart",
    out,
  ];

  try {
    try {
      await run(FFMPEG, args(true), { timeout: 120_000 });
    } catch (e) {
      if (!(e instanceof Error && /drawtext/i.test(e.message))) throw e;
      await run(FFMPEG, args(false), { timeout: 120_000 });
    }
    return fs.readFileSync(out);
  } finally {
    fs.rmSync(out, { force: true });
    if (png) fs.rmSync(png, { force: true });
  }
}

export type MediaInfo = {
  duration: number;
  width: number;
  height: number;
  /** Quadros por segundo como fração exata (24/1, 24000/1001). */
  fps: { num: number; den: number };
  audio: { sampleRate: number; channels: number } | null;
};

/** Dados reais do arquivo, que é o que a timeline exportada precisa bater. */
export async function probeMedia(file: string): Promise<MediaInfo | null> {
  if (!(await ffmpegAvailable())) return null;
  try {
    const { stdout } = await run(
      FFPROBE,
      ["-v", "error", "-show_streams", "-show_format", "-of", "json", file],
      { timeout: 15_000, maxBuffer: 4_000_000 },
    );
    const json = JSON.parse(String(stdout)) as {
      streams?: Record<string, string | number>[];
      format?: { duration?: string };
    };
    const video = json.streams?.find((s) => s.codec_type === "video");
    const audio = json.streams?.find((s) => s.codec_type === "audio");
    if (!video) return null;
    const [num, den] = String(video.r_frame_rate).split("/").map(Number);
    return {
      // o vídeo pode ser mais curto que o contêiner quando o áudio sobra no fim
      duration: Number(video.duration ?? json.format?.duration) || Number(json.format?.duration) || 0,
      width: Number(video.width),
      height: Number(video.height),
      fps: num > 0 && den > 0 ? { num, den } : { num: 24, den: 1 },
      audio: audio
        ? { sampleRate: Number(audio.sample_rate) || 48000, channels: Number(audio.channels) || 2 }
        : null,
    };
  } catch {
    return null;
  }
}

/** Um quadro no instante pedido, em JPEG pequeno. */
async function grabFrame(file: string, at: number, height: number): Promise<Buffer | null> {
  const out = scratch(".jpg");
  try {
    await run(
      FFMPEG,
      ["-y", "-ss", at.toFixed(3), "-i", file, "-frames:v", "1", "-vf", `scale=-2:${height}`, "-q:v", "4", out],
      { timeout: 30_000 },
    );
    return fs.readFileSync(out);
  } catch {
    return null;
  } finally {
    fs.rmSync(out, { force: true });
  }
}

/** Quadros espaçados do clipe, para quem revisa sem poder assistir. */
export async function sampleFrames(
  file: string,
  count: number,
  height = 360,
): Promise<{ at: number; jpeg: Buffer }[]> {
  const info = await probeMedia(file);
  if (!info || info.duration <= 0) return [];
  const last = Math.max(0, info.duration - 0.1);
  const times = Array.from({ length: count }, (_, i) => (count === 1 ? 0 : (last * i) / (count - 1)));
  const frames: { at: number; jpeg: Buffer }[] = [];
  for (const at of times) {
    const jpeg = await grabFrame(file, at, height);
    if (jpeg) frames.push({ at, jpeg });
  }
  return frames;
}

export type MediaReport = {
  info: MediaInfo;
  black: { start: number; end: number }[];
  frozen: { start: number; end: number }[];
  silences: { start: number; end: number }[];
  cuts: number[];
  /** Volume médio e pico em dBFS; null sem áudio. */
  meanVolume: number | null;
  peakVolume: number | null;
};

/** Mede o que o olho perde: tela preta, imagem congelada, silêncio, cortes e volume. */
export async function measureMedia(file: string): Promise<MediaReport | null> {
  const info = await probeMedia(file);
  if (!info) return null;
  const args = [
    "-hide_banner", "-nostats", "-i", file,
    "-vf", "blackdetect=d=0.08:pix_th=0.10,freezedetect=n=0.001:d=1,select='gt(scene,0.35)',showinfo",
  ];
  if (info.audio) args.push("-af", "silencedetect=noise=-40dB:d=0.4,volumedetect");
  args.push("-f", "null", "-");
  let log: string;
  try {
    const { stderr } = await run(FFMPEG, args, { timeout: 120_000, maxBuffer: 20_000_000 });
    log = String(stderr);
  } catch {
    return null;
  }

  const pairs = (startKey: string, endKey: string) => {
    const starts = [...log.matchAll(new RegExp(`${startKey}\\s*[:=]\\s*(-?[\\d.]+)`, "g"))].map((m) => Number(m[1]));
    const ends = [...log.matchAll(new RegExp(`${endKey}\\s*[:=]\\s*(-?[\\d.]+)`, "g"))].map((m) => Number(m[1]));
    return starts.map((start, i) => ({ start: Math.max(0, start), end: ends[i] ?? info.duration }));
  };
  const volume = (key: string) => {
    const m = new RegExp(`${key}: (-?[\\d.]+) dB`).exec(log);
    return m ? Number(m[1]) : null;
  };
  return {
    info,
    black: pairs("black_start", "black_end"),
    frozen: pairs("freeze_start", "freeze_end"),
    silences: pairs("silence_start", "silence_end"),
    cuts: [...log.matchAll(/showinfo.*?pts_time:([\d.]+)/g)].map((m) => Number(m[1])),
    meanVolume: volume("mean_volume"),
    peakVolume: volume("max_volume"),
  };
}
