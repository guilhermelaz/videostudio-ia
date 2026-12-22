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
