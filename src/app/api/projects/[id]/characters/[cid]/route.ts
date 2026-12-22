import { itemHandlers } from "@/lib/api/entity-handlers";

// a geração da folha é síncrona e pode levar bem mais que o padrão
export const maxDuration = 300;

export const { PATCH, DELETE } = itemHandlers("character");
