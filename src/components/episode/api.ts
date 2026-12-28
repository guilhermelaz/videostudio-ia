import type { EpisodeDetail } from "@/lib/episodes";

/** Toda ação da página devolve o episódio inteiro; erro vira a frase que a tela mostra. */
export async function send(method: string, url: string, body?: unknown): Promise<unknown> {
  const res = await fetch(url, {
    method,
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  }).catch(() => null);
  if (!res) throw new Error("Falha de conexão. Tente novamente.");
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.error ?? "Não consegui concluir. Tente novamente.");
  return data;
}

export function isDetail(data: unknown): data is EpisodeDetail {
  return Boolean(data && typeof data === "object" && "scenes" in data && "board" in data);
}

export function seconds(value: number): string {
  return `${Number(value.toFixed(1)).toString().replace(".", ",")}s`;
}

export function usd(value: number): string {
  return `US$ ${value.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export const fileUrl = (path: string) => `/api/files/${path}`;
