import sharp from "sharp";

/** Normaliza qualquer imagem para PNG, preservando proporção, limitada a `max` px. */
export async function toPng(input: Buffer, max = 2048): Promise<Buffer> {
  return sharp(input)
    .resize({ width: max, height: max, fit: "inside", withoutEnlargement: true })
    .png()
    .toBuffer();
}

/** Normaliza uma referência enviada pelo usuário (rosto, produto, cenário) para PNG 1024px. */
export async function toAssetPng(input: Buffer): Promise<Buffer> {
  return toPng(input, 1024);
}

/**
 * Prepara uma imagem para as APIs: reduz para caber em `max` px (payload menor)
 * e amplia quando o lado menor fica abaixo de 320px — a OpenRouter rejeita
 * referências menores que 300px.
 */
export async function downscaleForApi(input: Buffer, max = 1536): Promise<Buffer> {
  const MIN = 320;
  const png = await toPng(input, max);
  const meta = await sharp(png).metadata();
  const w = meta.width ?? 0;
  const h = meta.height ?? 0;
  if (!w || !h || Math.min(w, h) >= MIN) return png;
  const scale = MIN / Math.min(w, h);
  return sharp(png)
    .resize({ width: Math.round(w * scale), height: Math.round(h * scale) })
    .png()
    .toBuffer();
}

/** Miniatura JPEG usada como poster/capa nas grades. */
export async function toPosterJpeg(input: Buffer, max = 960): Promise<Buffer> {
  return sharp(input)
    .resize({ width: max, height: max, fit: "inside", withoutEnlargement: true })
    .jpeg({ quality: 82 })
    .toBuffer();
}

/** `data:` URL pronta para o campo `image_url.url` da OpenRouter. */
export function toDataUrl(png: Buffer, mime = "image/png"): string {
  return `data:${mime};base64,${png.toString("base64")}`;
}

/** Proporção mais próxima entre as suportadas por um modelo, a partir da imagem. */
export async function detectAspectRatio(
  input: Buffer,
  allowed: string[],
): Promise<string | null> {
  if (allowed.length === 0) return null;
  const meta = await sharp(input).metadata();
  if (!meta.width || !meta.height) return null;
  const target = meta.width / meta.height;
  let best = allowed[0];
  let bestDiff = Infinity;
  for (const ratio of allowed) {
    const [w, h] = ratio.split(":").map(Number);
    if (!w || !h) continue;
    const diff = Math.abs(w / h - target);
    if (diff < bestDiff) {
      bestDiff = diff;
      best = ratio;
    }
  }
  return best;
}
