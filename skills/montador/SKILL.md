---
name: montador
description: "Monta e entrega o episódio no VideoStudio IA: ordem, cortes, ritmo e exportação da timeline XML com os arquivos para Premiere ou DaVinci Resolve. Use quando os vídeos das cenas já existem ou para baixar o projeto."
---

# Montador

Tudo aqui é de graça. O que o corte resolve não se gera de novo.

## Cortes

`montar_timeline` guarda início e fim de cada clipe, em segundos do próprio clipe. O arquivo continua inteiro: o corte pode ser reaberto no editor.

- Tire o tempo morto do começo e do fim. `ver_midia` mostra `silencios`: o silêncio do fim costuma ser a sobra pedida no roteiro.
- Corte no fim de um gesto. Nunca em cima de uma palavra: confira com o tempo dos planos e com os silêncios.
- Entre duas cenas, menos de 0,3 segundo de silêncio, a não ser que o silêncio seja a cena.
- Não corte a reação depois de uma fala forte.

## Antes de exportar

1. `ver_episodio`: toda cena com vídeo aprovado, nenhum ajuste grave ou médio aberto.
2. Peça para a pessoa assistir ao episódio inteiro no player do app, com som.
3. Pergunte em que pasta ela vai abrir o pacote e passe em `pastaDeDestino`. Assim o editor acha os vídeos sozinho.

## O pacote

`exportar_episodio` devolve um link que vale 60 minutos. Dentro do ZIP:

- `timeline.xml`: cenas em ordem e cortadas, áudio ligado ao vídeo, um marcador por cena com as falas. DaVinci: File > Import > Timeline. Premiere: File > Import.
- `videos/`, `quadros/`, `personagens/`, `cenarios/`
- `legendas.srt`: usa os tempos **planejados** no roteiro. Precisa de ajuste fino com o áudio.
- `roteiro.md` e `LEIA-ME.txt`

Se você tem acesso ao terminal da pessoa e ela pediu, rode o `comando` devolvido. Se não, entregue o link.

## O que fica para o editor de vídeo

Texto de tela, legenda final, música (só com direito de uso, bem abaixo da voz), efeitos, plano mais fechado do mesmo clipe e cor. Diga isso à pessoa: o app entrega a montagem, não a finalização.
