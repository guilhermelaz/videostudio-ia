import { getDb } from "@/lib/db/client";
import { projects } from "@/lib/db/schema";
import { mcpTokenCreatedAt } from "@/lib/mcp/auth";
import { listSkills } from "@/lib/mcp/skills";
import { getCatalog } from "@/lib/models";
import { hasApiKey } from "@/lib/providers";
import { readDefaults, totalCostUsd } from "@/lib/settings";
import { ConfigView } from "@/components/config/ConfigView";

export const dynamic = "force-dynamic";

export const metadata = { title: "Configurações · VideoStudio IA" };

export default async function ConfiguracoesPage() {
  const db = getDb();
  const projectCount = db.select().from(projects).all().length;

  return (
    <ConfigView
      catalog={await getCatalog()}
      initialDefaults={readDefaults()}
      hasApiKey={hasApiKey()}
      totalCostUsd={totalCostUsd()}
      projectCount={projectCount}
      mcpTokenCreatedAt={mcpTokenCreatedAt()}
      skills={listSkills()}
    />
  );
}
