import path from "node:path";
import Database from "better-sqlite3";
import { drizzle, BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import * as schema from "./schema";
import { DATA_DIR, ensureDataDirs } from "../storage";

const MIGRATION = `
CREATE TABLE IF NOT EXISTS projects (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS characters (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  prompt TEXT,
  sheet_path TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS character_refs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  character_id INTEGER NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
  path TEXT NOT NULL,
  label TEXT,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS scenarios (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  prompt TEXT,
  sheet_path TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS scenario_refs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  scenario_id INTEGER NOT NULL REFERENCES scenarios(id) ON DELETE CASCADE,
  path TEXT NOT NULL,
  label TEXT,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS project_refs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  path TEXT NOT NULL,
  label TEXT,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS creations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('image','video')),
  name TEXT NOT NULL,
  current_version_id INTEGER,
  settings TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS creation_links (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  creation_id INTEGER NOT NULL REFERENCES creations(id) ON DELETE CASCADE,
  target_type TEXT NOT NULL CHECK (target_type IN ('character','scenario','ref','version')),
  target_id INTEGER NOT NULL,
  role TEXT NOT NULL DEFAULT 'reference' CHECK (role IN ('reference','first_frame','last_frame')),
  position INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS versions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  creation_id INTEGER NOT NULL REFERENCES creations(id) ON DELETE CASCADE,
  number INTEGER NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('image','video')),
  file_path TEXT,
  poster_path TEXT,
  model TEXT,
  prompt TEXT,
  params TEXT,
  status TEXT NOT NULL DEFAULT 'completed' CHECK (status IN ('pending','running','completed','failed')),
  job_id TEXT,
  error TEXT,
  cost_usd REAL,
  duration_ms INTEGER,
  parent_version_id INTEGER,
  label TEXT,
  created_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS versions_creation_number ON versions(creation_id, number);
CREATE TABLE IF NOT EXISTS chat_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  creation_id INTEGER NOT NULL REFERENCES creations(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('user','ai')),
  content TEXT NOT NULL,
  version_id INTEGER,
  error TEXT,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS episodes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  number INTEGER NOT NULL,
  title TEXT NOT NULL,
  logline TEXT,
  synopsis TEXT,
  style TEXT,
  cliffhanger TEXT,
  language TEXT NOT NULL DEFAULT 'português do Brasil',
  aspect_ratio TEXT NOT NULL DEFAULT '9:16',
  target_seconds INTEGER NOT NULL DEFAULT 45,
  gate_mode TEXT NOT NULL DEFAULT 'review' CHECK (gate_mode IN ('review','auto')),
  script_approved_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS scenes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  episode_id INTEGER NOT NULL REFERENCES episodes(id) ON DELETE CASCADE,
  position INTEGER NOT NULL DEFAULT 0,
  title TEXT NOT NULL,
  summary TEXT,
  scenario_id INTEGER,
  mood TEXT,
  continuity TEXT,
  on_screen_text TEXT,
  shots TEXT NOT NULL DEFAULT '[]',
  image_creation_id INTEGER,
  video_creation_id INTEGER,
  approved_image_version_id INTEGER,
  approved_video_version_id INTEGER,
  trim_start REAL NOT NULL DEFAULT 0,
  trim_end REAL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS scenes_episode ON scenes(episode_id, position);
CREATE TABLE IF NOT EXISTS review_notes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  episode_id INTEGER REFERENCES episodes(id) ON DELETE CASCADE,
  target_type TEXT NOT NULL CHECK (target_type IN ('script','scene','character','scenario')),
  target_id INTEGER NOT NULL,
  version_id INTEGER,
  timecode REAL,
  severity TEXT NOT NULL DEFAULT 'medium' CHECK (severity IN ('blocker','medium','small')),
  author TEXT NOT NULL CHECK (author IN ('user','agent')),
  content TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','fixed','closed')),
  resolution TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS agent_spend (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  episode_id INTEGER,
  version_id INTEGER,
  label TEXT NOT NULL,
  estimated_usd REAL NOT NULL,
  actual_usd REAL,
  status TEXT NOT NULL DEFAULT 'reserved' CHECK (status IN ('reserved','done','failed')),
  created_at INTEGER NOT NULL
);
`;

/** Colunas acrescentadas depois da primeira versão do schema (só adições, nunca remoções). */
const ADDED_COLUMNS: [table: string, column: string, definition: string][] = [
  ["projects", "agent_budget_usd", "REAL NOT NULL DEFAULT 5"],
  ["characters", "voice", "TEXT"],
  ["characters", "turnaround_path", "TEXT"],
  ["characters", "approved_at", "INTEGER"],
  ["scenarios", "approved_at", "INTEGER"],
];

function addMissingColumns(sqlite: Database.Database) {
  for (const [table, column, definition] of ADDED_COLUMNS) {
    const cols = sqlite.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
    if (cols.some((c) => c.name === column)) continue;
    try {
      sqlite.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
    } catch (e) {
      // dois processos (dev e build) podem migrar ao mesmo tempo
      if (!(e instanceof Error && /duplicate column/i.test(e.message))) throw e;
    }
  }
}

/**
 * Muda a cada alteração de schema. O `next dev` guarda a conexão entre recargas;
 * com a chave versionada ele reabre o banco e migra sem precisar reiniciar.
 */
const SCHEMA_VERSION = 2;

type DB = BetterSQLite3Database<typeof schema>;

const globalForDb = globalThis as unknown as { __videoDb?: { version: number; db: DB } };

function createDb(): DB {
  ensureDataDirs();
  const file = path.join(DATA_DIR, "db.sqlite");
  const sqlite = new Database(file);
  sqlite.pragma("journal_mode = WAL");
  sqlite.pragma("foreign_keys = ON");
  sqlite.pragma("busy_timeout = 5000");
  sqlite.exec(MIGRATION);
  addMissingColumns(sqlite);
  return drizzle(sqlite, { schema });
}

export function getDb(): DB {
  if (globalForDb.__videoDb?.version !== SCHEMA_VERSION) {
    globalForDb.__videoDb = { version: SCHEMA_VERSION, db: createDb() };
  }
  return globalForDb.__videoDb.db;
}

export { schema };
