// Cria o .env com senha e segredo aleatórios. Nunca sobrescreve um .env existente.
import { randomBytes } from "node:crypto";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const envPath = path.join(root, ".env");

if (fs.existsSync(envPath)) {
  console.log("✓ .env já existe — mantido como está.");
} else {
  const password = randomBytes(9).toString("base64url");
  const env = fs
    .readFileSync(path.join(root, ".env.example"), "utf8")
    .replace(/^ADMIN_PASSWORD=.*$/m, `ADMIN_PASSWORD=${password}`)
    .replace(/^SESSION_SECRET=.*$/m, `SESSION_SECRET=${randomBytes(32).toString("hex")}`);
  fs.writeFileSync(envPath, env, { mode: 0o600 });
  console.log("✓ .env criado. Login do app (fica salvo no .env, pode trocar):");
  console.log(`    e-mail: ${/^ADMIN_EMAIL=(.*)$/m.exec(env)?.[1]}`);
  console.log(`    senha:  ${password}`);
}

const env = fs.readFileSync(envPath, "utf8");
const read = (name) => new RegExp(`^${name}=[ \\t]*(\\S+)`, "m").exec(env)?.[1];

console.log(
  read("OPENROUTER_API_KEY")
    ? "✓ OPENROUTER_API_KEY preenchida."
    : "! Falta a OPENROUTER_API_KEY no .env (sem ela o app abre em modo teste).\n" +
        "    Crie a sua em https://openrouter.ai/keys",
);

const works = (bin) => spawnSync(bin, ["-version"], { stdio: "ignore" }).status === 0;
console.log(
  works(read("FFMPEG_PATH") ?? "ffmpeg") && works(read("FFPROBE_PATH") ?? "ffprobe")
    ? "✓ ffmpeg encontrado."
    : "! ffmpeg não encontrado (recomendado). Sem ele não há capa dos vídeos nem \"continuar cena\".",
);
