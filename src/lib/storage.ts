import path from "node:path";
import fs from "node:fs";

export const DATA_DIR = path.resolve(process.cwd(), process.env.DATA_DIR || "./data");

const SUBDIRS = [
  "uploads/characters",
  "uploads/scenarios",
  "uploads/refs",
  "generated",
  "tmp",
];

export function ensureDataDirs() {
  for (const dir of SUBDIRS) fs.mkdirSync(path.join(DATA_DIR, dir), { recursive: true });
}

/** Resolve um caminho relativo dentro de DATA_DIR, rejeitando escapes (../). */
export function resolveDataPath(rel: string): string {
  const abs = path.resolve(DATA_DIR, rel);
  if (abs !== DATA_DIR && !abs.startsWith(DATA_DIR + path.sep)) {
    throw new Error("Caminho fora do diretório de dados");
  }
  return abs;
}

export function writeDataFile(rel: string, data: Buffer) {
  const abs = resolveDataPath(rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, data);
  return rel;
}

export function readDataFile(rel: string): Buffer {
  return fs.readFileSync(resolveDataPath(rel));
}

export function dataFileExists(rel: string): boolean {
  try {
    return fs.existsSync(resolveDataPath(rel));
  } catch {
    return false;
  }
}

export function dataFileSize(rel: string): number {
  try {
    return fs.statSync(resolveDataPath(rel)).size;
  } catch {
    return 0;
  }
}

export function deleteDataFile(rel: string) {
  try {
    fs.rmSync(resolveDataPath(rel), { force: true });
  } catch {
    // arquivo pode já não existir
  }
}

export function deleteDataDir(rel: string) {
  try {
    fs.rmSync(resolveDataPath(rel), { recursive: true, force: true });
  } catch {
    // idem
  }
}

/** Caminho absoluto num diretório temporário dentro de DATA_DIR (para o ffmpeg). */
export function tmpPath(name: string): string {
  const abs = resolveDataPath(path.join("tmp", name));
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  return abs;
}
