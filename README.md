<p align="center">
  <img src="docs/images/banner.webp" alt="VideoStudio IA: personagens, cenários e vídeos com IA, direto do seu computador" width="100%">
</p>

<p align="center">
  <a href="#funcionalidades">Funcionalidades</a> ·
  <a href="#instalar-com-o-claude-code">Instalar</a> ·
  <a href="#chave-da-openrouter">Chave da OpenRouter</a> ·
  <a href="#qual-modelo-de-vídeo-usar">Modelos</a>
</p>

Estúdio de vídeos com IA que roda no seu computador. Você cria personagens e cenários uma vez e reaproveita em todas as cenas do projeto, para manter a consistência entre os clipes.

## Funcionalidades

### Criar character sheets

Envie fotos, escreva uma descrição ou use os dois. O app gera a folha do personagem: corpo inteiro, de frente e em fundo neutro.

<img src="docs/images/criar-personagem.webp" alt="Tela de novo personagem, com nome, descrição, imagem de referência e modelo" width="100%">

A folha vira a identidade oficial do personagem e serve de referência nas próximas gerações.

<img src="docs/images/personagens.webp" alt="Aba Personagens com as folhas de dois personagens" width="100%">

### Gerar vídeos com seus personagens

Vincule personagens e cenário, descreva a cena no chat e escolha modelo, duração, resolução e proporção. O custo estimado aparece antes de gerar.

<img src="docs/images/gerar-video.webp" alt="Editor de vídeo com o clipe à esquerda e o assistente com personagem e cenário vinculados à direita" width="100%">

#### Exemplos gerados no app

Os três clipes usam a mesma personagem e o mesmo prompt: *"Lia caminha por uma estufa em uma estação espacial e acena para a câmera."*

| Seedance 2.0 Mini | HappyWan | Muse Video 2 |
| :---: | :---: | :---: |
| <a href="docs/exemplos/seedance-2.0-mini.mp4"><img src="docs/images/exemplo-seedance-2.0-mini.gif" alt="Lia acena em uma estufa, clipe do Seedance 2.0 Mini" width="100%"></a> | <a href="docs/exemplos/happywan.mp4"><img src="docs/images/exemplo-happywan.gif" alt="Lia acena em uma estufa, clipe do HappyWan" width="100%"></a> | <a href="docs/exemplos/muse-video-2.mp4"><img src="docs/images/exemplo-muse-video-2.gif" alt="Lia acena em uma estufa, clipe do Muse Video 2" width="100%"></a> |
| 4s em 480p · US$ 0,14<br>[ver com som](docs/exemplos/seedance-2.0-mini.mp4) | 4s em 480p · US$ 0,20<br>[ver com som](docs/exemplos/happywan.mp4) | 4s em 720p · US$ 0,32<br>[ver com som](docs/exemplos/muse-video-2.mp4) |

### Criar cenários

Gere a arte-chave de um lugar e use o mesmo ambiente em várias cenas.

<img src="docs/images/cenarios.webp" alt="Aba Cenários com a arte-chave de uma estufa orbital" width="100%">

### Mini novelas com roteiro

Cada projeto tem uma aba **Episódios**. Você escreve o roteiro em cenas e planos, com as falas exatas, e o app acusa erros antes de gastar.

1. **Roteiro**, com o conflito, as cenas e o gancho final
2. **Personagens e cenários** aprovados, com prancha de ângulos e voz
3. **Quadro** de cada cena, barato, que decide o vídeo
4. **Vídeo** de cada cena, começando por uma cena piloto
5. **Montagem** na página do episódio, com cortes, ordem e player em sequência
6. **Exportar timeline**: ZIP com `timeline.xml` para DaVinci Resolve e Premiere, vídeos, quadros, folhas, roteiro e legendas

### Agentes criam, você aprova

O app tem um servidor MCP. Um agente, como o Claude Code, escreve o roteiro, cria o elenco e gera as cenas, e você revisa na tela.

Em **Configurações > Agentes (MCP)**, gere o token e copie o comando:

```bash
claude mcp add --transport http videostudio http://localhost:3000/api/mcp --header "Authorization: Bearer SEU_TOKEN"
```

- Só você aprova roteiro, personagens, quadros e vídeos. O agente não tem ferramenta para isso.
- Cada projeto tem um teto de gasto para agentes, de US$ 5 por padrão, que só você muda.
- O agente recebe as instruções da pasta `skills/`: produtor, roteirista, elenco, cenários, diretor, montador e revisor.
- Trocar ou desligar o token desconecta todos.

### E mais

- **Continuar cena** a partir do último quadro do clipe anterior
- **Criar e editar imagens** por chat, com marcações em cima da imagem
- **Histórico de versões** de cada vídeo e imagem
- **Vários modelos com uma chave só:** Seedance, HappyWan, Muse Video, Gemini Omni, Nano Banana, Seedream e GPT Image
- **Controle de gastos** com o custo de cada geração e o total
- **Exportar o projeto** inteiro em um arquivo ZIP

<sub>As telas mostram um projeto de demonstração, com arte ilustrativa gerada por IA. Os três clipes de exemplo foram gerados de verdade pelo app.</sub>

## Instalar com o Claude Code

Abra o Claude Code e cole:

```
Instala esse programa para mim: https://github.com/guilhermelaz/videostudio-ia
Siga as instruções do arquivo AGENTS.md do repositório.
```

Ele instala o que faltar, cria seu login e abre o app. Você só precisa da chave da OpenRouter.

## Chave da OpenRouter

1. Crie uma conta em [openrouter.ai](https://openrouter.ai).
2. Adicione créditos em [openrouter.ai/credits](https://openrouter.ai/credits).
3. Crie a chave em [openrouter.ai/keys](https://openrouter.ai/keys). Vale definir um limite de gasto nela.
4. Abra o arquivo `.env`, na pasta do projeto, e cole depois de `OPENROUTER_API_KEY=`.
5. Reinicie o app.

Sem chave, o app abre em **modo teste**: dá para conhecer tudo sem pagar, com imagens e vídeos de mentira.

> **Atenção ao custo.** Cada geração é cobrada na sua conta da OpenRouter, e vídeo custa bem mais que imagem. A estimativa que aparece antes de gerar usa o preço atual da OpenRouter, mas é aproximada. Comece pelo Seedance 2.0 Mini, com clipes curtos em 480p. Não compartilhe sua chave nem o arquivo `.env`.

## Qual modelo de vídeo usar

| Modelo | Bom para | Duração | Resolução | Detalhes |
| --- | --- | --- | --- | --- |
| Mischief 2 | Cenas com fala pelo menor custo | 5, 10 ou 15s | 768p | Só 16:9 e 9:16, parte sempre de um quadro e não aceita referências. Nos episódios, o app dirige câmera e cortes plano a plano, porque ele não varia sozinho |
| Seedance 2.0 Mini | Testar barato | 4–15s | 480p–720p | |
| Gemini Omni 1.2 Flash | Rascunho em 360p | 3–15s | 360p–4K | Só 16:9 e 9:16, sempre com áudio. No nosso teste de 21/12/2026 o Google recusou os pedidos |
| Muse Video 2 | Manter personagens com várias referências | 4–30s | 720p | Sempre com áudio, não trava o primeiro quadro |
| HappyWan | Cenas longas | 2–45s | 480p–1080p | |
| HappyWan Prime | HappyWan com menos espera | 2–45s | 480p–4K | |
| Seedance 2.5 Flash | Seedance 2.5 mais rápido | 4–30s | 480p–720p | |
| Seedance 2.5 | Narrativa longa | 4–30s | 480p–1080p | |
| Seedance 2.6 | Versão mais nova do Seedance | 4–30s | 720p–4K | |

O app mostra só as opções que cada modelo aceita. Dois pontos importantes:

- **Primeiro quadro ou referências.** Ao continuar uma cena, escolha entre o quadro *exato* (sem personagens e cenário anexados) ou *aproximado* (junto com eles). Os modelos não garantem as duas coisas no mesmo pedido.
- **Pessoas reais.** O Seedance recusa fotos de gente de verdade. Gere a folha do personagem com o **Seedream 5.5**, que é o caminho indicado pela OpenRouter, ou use HappyWan, Muse ou Gemini Omni.

## Instalar manualmente

Você precisa do [Node.js](https://nodejs.org) 20 ou mais novo e, de preferência, do [ffmpeg](https://ffmpeg.org/download.html), usado nas capas dos vídeos, no "continuar cena" e na exportação da timeline.

```bash
git clone https://github.com/guilhermelaz/videostudio-ia.git
cd videostudio-ia
npm ci
npm run setup    # cria o .env e mostra seu e-mail e senha
npm run build
npm start
```

Abra http://localhost:3000. Nas próximas vezes, basta `npm start`.

### Com Docker

Crie o `.env` com `npm run setup`, ou copie o `.env.example` e troque a senha. Depois:

```bash
docker compose up -d --build
```

## Seus dados

Projetos, imagens e vídeos ficam na pasta `data/`, no seu computador (no Docker, no volume `videodata`). Para fazer backup, copie essa pasta com o app desligado. Ao gerar, o prompt e as imagens de referência são enviados à OpenRouter e ao modelo escolhido.
