import { eq } from "drizzle-orm";
import { getDb } from "./db/client";
import { settings, versions } from "./db/schema";
import { DEFAULT_IMAGE_MODEL, DEFAULT_VIDEO_MODEL } from "./models";

const KEY = "defaults";

export type Defaults = { imageModel: string; videoModel: string };

export function readDefaults(): Defaults {
  const row = getDb().select().from(settings).where(eq(settings.key, KEY)).get();
  const fallback = { imageModel: DEFAULT_IMAGE_MODEL, videoModel: DEFAULT_VIDEO_MODEL };
  if (!row) return fallback;
  try {
    return { ...fallback, ...(JSON.parse(row.value) as Partial<Defaults>) };
  } catch {
    return fallback;
  }
}

export function writeDefaults(incoming: Partial<Defaults>) {
  const value = JSON.stringify({ ...readDefaults(), ...incoming });
  const db = getDb();
  const existing = db.select().from(settings).where(eq(settings.key, KEY)).get();
  if (existing) {
    db.update(settings).set({ value }).where(eq(settings.key, KEY)).run();
  } else {
    db.insert(settings).values({ key: KEY, value }).run();
  }
}

/** Gasto acumulado em todas as gerações — vale o lembrete: Veo 3.1 custa caro. */
export function totalCostUsd(): number {
  return getDb()
    .select()
    .from(versions)
    .all()
    .reduce((sum, v) => sum + (v.costUsd ?? 0), 0);
}

/** Nome de arquivo seguro a partir do nome dado pelo usuário. */
export function slug(s: string, fallback = "arquivo"): string {
  return (
    s
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || fallback
  );
}
