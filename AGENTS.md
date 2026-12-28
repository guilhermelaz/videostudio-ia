# VideoStudio IA — instruções para agentes

App Next.js que roda no computador da pessoa e gera imagens e vídeos com IA pela OpenRouter, usando a chave dela.

## Se pediram para instalar

A pessoa pode não ser programadora: faça você os passos, fale em português simples e só pare quando precisar dela.

1. **Baixe o projeto**, se ainda não estiver nesta pasta:
   `git clone https://github.com/guilhermelaz/videostudio-ia.git && cd videostudio-ia`
   (sem git, baixe o ZIP pelo botão "Code" do GitHub).
2. **Confira o Node.js 20 ou mais novo** com `node -v`. Se faltar, peça autorização e instale a versão LTS:
   - macOS: `brew install node`, ou o instalador de https://nodejs.org
   - Windows: `winget install OpenJS.NodeJS.LTS` (abra um terminal novo depois)
   - Linux: https://nodejs.org/en/download
3. **Confira o ffmpeg** com `ffmpeg -version`. É recomendado, não obrigatório: sem ele não há capa dos vídeos, "continuar cena" nem exportação de timeline.
   - macOS: `brew install ffmpeg`
   - Windows: `winget install Gyan.FFmpeg`
   - Debian/Ubuntu: `sudo apt install ffmpeg`
4. **Instale e configure:**
   ```
   npm ci
   npm run setup
   ```
   O `setup` cria o `.env` com senha aleatória e mostra o login. Repasse o e-mail e a senha à pessoa.
5. **Chave da OpenRouter:** peça para a pessoa criar a chave em https://openrouter.ai/keys e colocar créditos em https://openrouter.ai/credits. Abra o `.env` para ela colar o valor em `OPENROUTER_API_KEY=` e salvar.
   - Não peça para colar a chave no chat, não a exiba e não a coloque em nenhum outro arquivo.
   - Se ela quiser deixar para depois, siga em frente: o app abre em modo teste, sem custo.
6. **Compile e ligue** (deixe o `start` rodando em segundo plano):
   ```
   npm run build
   npm start
   ```
7. **Confirme** que http://localhost:3000/login responde e abra no navegador da pessoa. Em Configurações deve aparecer "Chave configurada".
8. **Explique como usar de novo:** abrir esta pasta e rodar `npm start` (ou pedir para você ligar). `Ctrl+C` desliga.

**Não gere imagem ou vídeo para testar com a chave configurada sem a pessoa autorizar: cada geração é cobrada na conta dela.**

### Problemas comuns

| Sintoma | O que fazer |
| --- | --- |
| Porta 3000 ocupada | `npm start -- -p 3001` e abra http://localhost:3001 |
| Continua em "modo teste" | Salve o `.env` e reinicie o `npm start` |
| Erro 401 ao gerar | Chave errada ou revogada |
| Erro 402 ao gerar | Conta da OpenRouter sem créditos |
| "may contain real person" | O Seedance recusa fotos de pessoas reais: gere a folha do personagem com o Seedream 5.5 ou troque de modelo |
| "Storage is off for this project" no Gemini Omni | Recusa do Google por configuração do projeto usado na chamada, vista em 21/12/2026. Use outro modelo ou, se houver chave própria do Google na OpenRouter, confira o armazenamento dela |
| Esqueceu a senha | Está em `ADMIN_PASSWORD`, no `.env` |
| `better-sqlite3` falha ao instalar | Use a versão LTS do Node, apague `node_modules` e rode `npm ci` de novo |

### Atualizar

`git pull && npm ci && npm run build`, depois reinicie o `npm start`. O `.env` e a pasta `data/` são preservados. Nunca apague `data/`: ali estão os projetos, imagens e vídeos da pessoa.

## Se pediram para mudar o código

- `src/app`: páginas e rotas da API. `src/components`: interface.
- `src/lib/models.ts`: modelos que aparecem nos seletores. Confira os IDs em https://openrouter.ai/api/v1/videos/models e https://openrouter.ai/api/v1/images/models.
- `src/lib/video-inputs.ts`: concilia primeiro quadro e referências. HappyWan recusa os dois no mesmo pedido e Seedance ignora as referências; não envie ambos.
- `src/lib/generate.ts` e `src/lib/jobs.ts`: única porta para gerar e para baixar o que ficou pronto. Editor, episódios e agentes passam por elas.
- `src/lib/episodes.ts`: episódios, cenas, aprovações e regras dos agentes. `src/lib/novela/script.ts`: formato do roteiro e checagens.
- `src/lib/timeline.ts` e `src/lib/episode-export.ts`: XML (xmeml 5), legendas e ZIP.
- `src/lib/mcp`: servidor MCP, token e links temporários. `skills/`: instruções que os agentes recebem; ao mudar uma ferramenta, atualize a skill que a cita.
- `src/lib/cost.ts`: teto de gasto dos agentes. Aprovar, mudar o teto e excluir projeto são só da interface, nunca do MCP.
- `src/lib/provider-errors.ts`: explicações em português para erros da OpenRouter.
- `src/lib/providers`: integração com a OpenRouter e o modo teste (`stub.ts`).
- `src/lib/prompt.ts`: montagem dos prompts. Modelo com `needsDirection` (Mischief 2) usa `composeDirectedSceneVideo`, que escreve câmera e corte em cada plano.
- `src/lib/db`: SQLite, com as tabelas criadas na primeira execução. Coluna nova entra em `ADDED_COLUMNS`, para atualizar bancos existentes, e pede um `SCHEMA_VERSION` maior.
- Textos da interface em português do Brasil. Nunca versione `.env` nem `data/`.
- Antes de concluir, rode `npm run typecheck` e `npm run build`. Para testar sem custo, deixe `OPENROUTER_API_KEY` vazia e use outro `DATA_DIR`.
