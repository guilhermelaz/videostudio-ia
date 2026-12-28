import { notFound } from "next/navigation";
import { getDb } from "@/lib/db/client";
import { projects } from "@/lib/db/schema";
import { loadEpisodeDetail } from "@/lib/episodes";
import { getCatalog } from "@/lib/models";
import { readDefaults } from "@/lib/settings";
import { EpisodeView } from "@/components/episode/EpisodeView";

export const dynamic = "force-dynamic";

export const metadata = { title: "Episódio · VideoStudio IA" };

export default async function EpisodioPage({ params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  const detail = Number.isInteger(id) && id > 0 ? loadEpisodeDetail(id) : null;
  if (!detail) notFound();

  return (
    <EpisodeView
      initial={detail}
      catalog={await getCatalog()}
      defaults={readDefaults()}
      projectCount={getDb().select({ id: projects.id }).from(projects).all().length}
    />
  );
}
