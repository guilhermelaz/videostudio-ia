import { sqliteTable, integer, real, text, uniqueIndex } from "drizzle-orm/sqlite-core";

/** Um projeto é o workspace: guarda personagens, cenários e as criações (imagens e vídeos). */
export const projects = sqliteTable("projects", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
});

/**
 * Personagem do projeto. As imagens que o usuário sobe ficam em `character_refs`;
 * `sheetPath` é a folha canônica gerada a partir delas — é ela que vai como
 * referência principal em toda geração que cite o personagem.
 */
export const characters = sqliteTable("characters", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  projectId: integer("project_id")
    .notNull()
    .references(() => projects.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  prompt: text("prompt"),
  sheetPath: text("sheet_path"),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
});

export const characterRefs = sqliteTable("character_refs", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  characterId: integer("character_id")
    .notNull()
    .references(() => characters.id, { onDelete: "cascade" }),
  path: text("path").notNull(),
  label: text("label"),
  createdAt: integer("created_at").notNull(),
});

/** Cenário: mesma mecânica do personagem, mas descreve o lugar/arte-chave da cena. */
export const scenarios = sqliteTable("scenarios", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  projectId: integer("project_id")
    .notNull()
    .references(() => projects.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  prompt: text("prompt"),
  sheetPath: text("sheet_path"),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
});

export const scenarioRefs = sqliteTable("scenario_refs", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  scenarioId: integer("scenario_id")
    .notNull()
    .references(() => scenarios.id, { onDelete: "cascade" }),
  path: text("path").notNull(),
  label: text("label"),
  createdAt: integer("created_at").notNull(),
});

/** Imagens de apoio soltas do projeto (um produto, uma logo, uma pose específica). */
export const projectRefs = sqliteTable("project_refs", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  projectId: integer("project_id")
    .notNull()
    .references(() => projects.id, { onDelete: "cascade" }),
  path: text("path").notNull(),
  label: text("label"),
  createdAt: integer("created_at").notNull(),
});

/**
 * Uma criação é uma imagem ou um vídeo em construção: tem cadeia de versões e
 * chat próprios.
 * `settings` guarda o último ajuste usado (modelo, duração, resolução…) em JSON.
 */
export const creations = sqliteTable("creations", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  projectId: integer("project_id")
    .notNull()
    .references(() => projects.id, { onDelete: "cascade" }),
  kind: text("kind", { enum: ["image", "video"] }).notNull(),
  name: text("name").notNull(),
  currentVersionId: integer("current_version_id"),
  settings: text("settings"),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
});

/**
 * Vínculos da criação com personagens, cenários, refs de apoio e versões usadas
 * como primeiro/último quadro. `position` mantém a ordem da legenda numerada.
 */
export const creationLinks = sqliteTable("creation_links", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  creationId: integer("creation_id")
    .notNull()
    .references(() => creations.id, { onDelete: "cascade" }),
  targetType: text("target_type", {
    enum: ["character", "scenario", "ref", "version"],
  }).notNull(),
  targetId: integer("target_id").notNull(),
  role: text("role", { enum: ["reference", "first_frame", "last_frame"] })
    .notNull()
    .default("reference"),
  position: integer("position").notNull().default(0),
});

/**
 * Cada geração vira uma versão. Vídeo é assíncrono: nasce `running` com o `jobId`
 * da OpenRouter e só ganha `filePath` quando o poll baixa o mp4.
 */
export const versions = sqliteTable(
  "versions",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    creationId: integer("creation_id")
      .notNull()
      .references(() => creations.id, { onDelete: "cascade" }),
    number: integer("number").notNull(),
    kind: text("kind", { enum: ["image", "video"] }).notNull(),
    filePath: text("file_path"),
    posterPath: text("poster_path"),
    model: text("model"),
    prompt: text("prompt"),
    params: text("params"),
    status: text("status", { enum: ["pending", "running", "completed", "failed"] })
      .notNull()
      .default("completed"),
    jobId: text("job_id"),
    error: text("error"),
    costUsd: real("cost_usd"),
    durationMs: integer("duration_ms"),
    parentVersionId: integer("parent_version_id"),
    label: text("label"),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [uniqueIndex("versions_creation_number").on(t.creationId, t.number)],
);

export const chatMessages = sqliteTable("chat_messages", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  creationId: integer("creation_id")
    .notNull()
    .references(() => creations.id, { onDelete: "cascade" }),
  role: text("role", { enum: ["user", "ai"] }).notNull(),
  content: text("content").notNull(),
  versionId: integer("version_id"),
  error: text("error"),
  createdAt: integer("created_at").notNull(),
});

export const settings = sqliteTable("settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
});

export type Project = typeof projects.$inferSelect;
export type Character = typeof characters.$inferSelect;
export type CharacterRef = typeof characterRefs.$inferSelect;
export type Scenario = typeof scenarios.$inferSelect;
export type ScenarioRef = typeof scenarioRefs.$inferSelect;
export type ProjectRef = typeof projectRefs.$inferSelect;
export type Creation = typeof creations.$inferSelect;
export type CreationLink = typeof creationLinks.$inferSelect;
export type Version = typeof versions.$inferSelect;
export type ChatMessage = typeof chatMessages.$inferSelect;
