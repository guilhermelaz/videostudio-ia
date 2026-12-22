# VideoStudio IA

Estúdio de vídeos com IA que roda no seu computador. Você cria personagens e cenários uma vez e reaproveita em todas as cenas do projeto, para manter a consistência entre os clipes.

- **Personagens e cenários** a partir de fotos ou de uma descrição
- **Vídeos e imagens** pedidos por chat, com cada tentativa guardada como versão
- **Continuar cena** a partir do último quadro do clipe anterior
- **Vários modelos** com uma chave só: Seedance, Veo, MiniMax, Nano Banana, Seedream e GPT Image
- **Custo real** de cada geração e o total gasto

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

> **Atenção ao custo.** Cada geração é cobrada na sua conta da OpenRouter, e vídeo custa bem mais que imagem. A estimativa que aparece antes de gerar é aproximada: resolução alta e áudio podem custar bem mais. Comece pelo Seedance 2.0 Mini, com clipes curtos em 480p. Não compartilhe sua chave nem o arquivo `.env`.

## Instalar manualmente

Você precisa do [Node.js](https://nodejs.org) 20 ou mais novo e, de preferência, do [ffmpeg](https://ffmpeg.org/download.html), usado nas capas dos vídeos e no "continuar cena".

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
