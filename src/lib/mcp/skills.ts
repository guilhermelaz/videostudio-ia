import fs from "node:fs";
import path from "node:path";
import type { SkillCatalog } from "@modelcontextprotocol/server/ext/skills";
import { loadSkills } from "@modelcontextprotocol/server/ext/skills/node";
import { buildZip, type ZipEntry } from "../zip";

/** As skills moram em `skills/` na raiz: servem ao MCP e podem ser instaladas no agente. */
const ROOT = path.join(process.cwd(), "skills");

let catalog: Promise<SkillCatalog> | null = null;

export function skillCatalog(): Promise<SkillCatalog> {
  // em desenvolvimento relê a cada pedido, para editar o texto sem reiniciar
  if (!catalog || process.env.NODE_ENV !== "production") {
    catalog = loadSkills(ROOT);
    catalog.catch(() => (catalog = null));
  }
  return catalog;
}

export type SkillInfo = { name: string; description: string };

function frontmatter(text: string, key: string): string {
  const head = /^---\n([\s\S]*?)\n---/.exec(text)?.[1] ?? "";
  const value = new RegExp(`^${key}:\\s*(.+)$`, "m").exec(head)?.[1]?.trim() ?? "";
  return value.replace(/^"([\s\S]*)"$/, "$1");
}

export function listSkills(): SkillInfo[] {
  return fs
    .readdirSync(ROOT, { withFileTypes: true })
    .filter((d) => d.isDirectory() && fs.existsSync(path.join(ROOT, d.name, "SKILL.md")))
    .map((d) => {
      const text = fs.readFileSync(path.join(ROOT, d.name, "SKILL.md"), "utf8");
      return { name: d.name, description: frontmatter(text, "description") };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function readSkill(name: string): string | null {
  if (!listSkills().some((s) => s.name === name)) return null;
  return fs.readFileSync(path.join(ROOT, name, "SKILL.md"), "utf8");
}

export function skillsZip(): Buffer {
  const entries: ZipEntry[] = listSkills().map((s) => ({
    name: `${s.name}/SKILL.md`,
    data: fs.readFileSync(path.join(ROOT, s.name, "SKILL.md")),
  }));
  return buildZip(entries);
}
