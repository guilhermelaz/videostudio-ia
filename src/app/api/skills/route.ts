import { NextResponse } from "next/server";
import { skillsZip } from "@/lib/mcp/skills";

/** Skills em ZIP, para instalar direto no agente (ex.: ~/.claude/skills). */
export async function GET() {
  return new NextResponse(new Uint8Array(skillsZip()), {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": 'attachment; filename="videostudio-skills.zip"',
    },
  });
}
