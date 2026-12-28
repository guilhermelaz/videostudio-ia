import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // só a imagem Docker usa o pacote standalone; `npm start` roda o build normal
  output: process.env.BUILD_STANDALONE ? "standalone" : undefined,
  serverExternalPackages: ["better-sqlite3", "sharp"],
  // as skills são lidas do disco em tempo de execução; sem isto não iriam no Docker
  outputFileTracingIncludes: {
    "/api/mcp": ["./skills/**/*"],
    "/api/skills": ["./skills/**/*"],
    "/configuracoes": ["./skills/**/*"],
  },
};

export default nextConfig;
