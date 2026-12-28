import { NextResponse } from "next/server";
import { BudgetError } from "../cost";
import { StudioError } from "../episodes";

export function parseId(raw: string | undefined): number | null {
  const id = Number(raw);
  return Number.isInteger(id) && id > 0 ? id : null;
}

export function badRequest(message: string) {
  return NextResponse.json({ error: message }, { status: 400 });
}

export function notFound(message = "Não encontrado") {
  return NextResponse.json({ error: message }, { status: 404 });
}

export function serverError(e: unknown, prefix: string) {
  const reason = e instanceof Error ? e.message : String(e);
  return NextResponse.json({ error: `${prefix}: ${reason}` }, { status: 500 });
}

/** Lê os arquivos de um `FormData` já normalizados, ignorando entradas vazias. */
export function formFiles(form: FormData, field: string): File[] {
  return form.getAll(field).filter((f): f is File => f instanceof File && f.size > 0);
}

export function formLabels(form: FormData, field: string): string[] {
  return form.getAll(field).map((l) => String(l).trim());
}

export function fileLabel(file: File, provided: string | undefined): string | null {
  const label = (provided ?? "").trim() || file.name.replace(/\.[^.]+$/, "");
  return label || null;
}

/** Regra do estúdio vira 400 com o motivo; o resto é erro nosso. */
export async function studioRoute(fn: () => Promise<Response> | Response): Promise<Response> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof StudioError || e instanceof BudgetError) return badRequest(e.message);
    console.error(e);
    return serverError(e, "Algo deu errado");
  }
}
