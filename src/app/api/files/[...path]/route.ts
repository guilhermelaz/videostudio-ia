import { NextRequest, NextResponse } from "next/server";
import fs from "node:fs";
import path from "node:path";
import { resolveDataPath } from "@/lib/storage";

const MIME: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
};

/** `bytes=0-` / `bytes=1000-2000`; ignora ranges múltiplos, que players não usam. */
function parseRange(header: string | null, size: number): { start: number; end: number } | null {
  if (!header) return null;
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!match) return null;

  const [, rawStart, rawEnd] = match;
  if (rawStart === "" && rawEnd === "") return null;

  let start: number;
  let end: number;
  if (rawStart === "") {
    const suffix = Number(rawEnd);
    if (!Number.isFinite(suffix) || suffix <= 0) return null;
    start = Math.max(0, size - suffix);
    end = size - 1;
  } else {
    start = Number(rawStart);
    end = rawEnd === "" ? size - 1 : Number(rawEnd);
  }

  if (!Number.isFinite(start) || !Number.isFinite(end)) return null;
  if (start > end || start >= size) return null;
  return { start, end: Math.min(end, size - 1) };
}

function readSlice(abs: string, start: number, length: number): Buffer {
  const fd = fs.openSync(abs, "r");
  try {
    const buffer = Buffer.allocUnsafe(length);
    fs.readSync(fd, buffer, 0, length, start);
    return buffer;
  } finally {
    fs.closeSync(fd);
  }
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ path: string[] }> }) {
  const { path: segments } = await params;
  let abs: string;
  try {
    abs = resolveDataPath(segments.join("/"));
  } catch {
    return NextResponse.json({ error: "Caminho inválido" }, { status: 400 });
  }
  if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) {
    return NextResponse.json({ error: "Arquivo não encontrado" }, { status: 404 });
  }
  const mime = MIME[path.extname(abs).toLowerCase()];
  if (!mime) return NextResponse.json({ error: "Tipo não suportado" }, { status: 415 });

  const size = fs.statSync(abs).size;
  const range = parseRange(req.headers.get("range"), size);

  // sem Range o player não consegue arrastar a linha do tempo do mp4
  if (range) {
    const length = range.end - range.start + 1;
    return new NextResponse(new Uint8Array(readSlice(abs, range.start, length)), {
      status: 206,
      headers: {
        "Content-Type": mime,
        "Content-Length": String(length),
        "Content-Range": `bytes ${range.start}-${range.end}/${size}`,
        "Accept-Ranges": "bytes",
        "Cache-Control": "private, max-age=31536000, immutable",
      },
    });
  }

  return new NextResponse(new Uint8Array(fs.readFileSync(abs)), {
    headers: {
      "Content-Type": mime,
      "Content-Length": String(size),
      "Accept-Ranges": "bytes",
      "Cache-Control": "private, max-age=31536000, immutable",
    },
  });
}
