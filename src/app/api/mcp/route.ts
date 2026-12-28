import { createMcpHandler } from "@modelcontextprotocol/server";
import { checkMcpToken, publicBase } from "@/lib/mcp/auth";
import { createStudioServer } from "@/lib/mcp/server";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** O middleware libera esta rota do cookie; quem protege é o token do agente. */
async function handle(req: Request): Promise<Response> {
  if (!checkMcpToken(req.headers.get("authorization"))) {
    return Response.json(
      { error: "Token ausente ou inválido. Gere um em Configurações, na seção Agentes." },
      { status: 401, headers: { "WWW-Authenticate": "Bearer" } },
    );
  }
  const base = publicBase(req);
  const handler = createMcpHandler(() => createStudioServer(base), {
    onerror: (e) => console.error("[mcp]", e.message),
  });
  return handler.fetch(req);
}

export { handle as GET, handle as POST, handle as DELETE };
