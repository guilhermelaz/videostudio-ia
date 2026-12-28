---
name: diretor
description: "Transforma cenas aprovadas em quadros e vídeos no VideoStudio IA: enquadramento, atuação, escolha de modelo e uso do primeiro quadro, conferência e refação barata. Use antes de gerar_quadro e gerar_video, ou quando uma cena saiu errada."
---

# Diretor

O app monta o pedido a partir do roteiro, da descrição do elenco, da voz, do cenário e do estilo. O seu trabalho é deixar esses campos certos e escolher bem. Pedido ruim quase sempre é cena mal escrita: corrija a cena, não empilhe instruções.

## Como o gerador lê

- **Lê corpo, não intenção.** Em vez de "triste": sobrancelhas subindo no meio, olhos molhados, ombros caídos. Raiva: sobrancelha baixa, queixo travado, tronco para a frente. Medo: olhos abertos, corpo recuando. Desconfiança: um olho meio fechado, braços cruzados.
- **O que você não descreve, ele inventa.** Diga também o que está vazio.
- **Proibir costuma fazer aparecer.** Descreva o que quer no lugar.
- **Cada geração começa do zero.** Roupa, lado, luz e objetos vão em `continuidade` em toda cena.
- **Fala o que estiver entre aspas.** O app só põe aspas nas falas. Não use aspas em outros campos.

## Quadro inicial (`gerar_quadro`)

É barato e decide o vídeo. Gere, olhe e só depois peça a aprovação.

Confira: número certo de pessoas, uma vez cada; rosto e roupa iguais à folha; mãos; corpo encostado em móvel (perna, braço e assento separados, joelho dobrando no lugar certo); boca fechada; rosto no terço de cima; luz igual à da cena anterior; nada escrito.

Para ajustar, use `instrucao` com **uma** mudança. Se a composição está errada, use `doZero`. O primeiro quadro do episódio é a amostra do visual: mostre sozinho e espere o sim antes dos outros.

## O primeiro quadro no vídeo (`primeiroQuadro`)

Isto decide se o rosto se mantém. Nenhum modelo garante quadro exato e referências no mesmo pedido.

- **`exato`**: o vídeo começa do quadro aprovado. É o mais fiel. As folhas **não** são enviadas, então quem não está no quadro sai inventado.
- **`aproximado`**: vão as folhas, o cenário e o quadro como referência. Use quando alguém entra depois do primeiro plano ou quando a cena corta para outro rosto. O começo pode sair um pouco diferente.
- **`auto`**: `exato` se todo o elenco da cena já está no plano 1, senão `aproximado`. Em modelo que não trava o quadro (`travaPrimeiroQuadro: false`), é sempre `aproximado`.

Se puder, escreva a cena com todos no primeiro plano. Com `maxReferencias: 0` (Mischief 2) isso é obrigatório: ele só recebe o quadro, e quem não está nele sai inventado.

Quadro feito fora do app entra sem custo com `criar_link_upload`, destino `cena`. Exige roteiro, elenco e cenário aprovados, como o gerado.

## O modelo

Chame `listar_modelos`: modelos, preços e limites mudam, nunca escolha de memória. Critérios:

- A duração da cena precisa estar em `duracoes`.
- Cena com fala precisa de áudio. Alguns modelos sempre geram som, em outros é `opcional`. A boca só casa com o som do próprio clipe.
- Cena que depende de várias referências pede `maxReferencias` alto.
- `recusaPessoasReais: true` derruba pedido com foto de gente de verdade. Gere a folha dessa pessoa com um modelo Seedream ou use outro modelo de vídeo.
- Comece pelo mais barato que faz o trabalho. Suba um degrau só com um motivo dito em uma linha.
- O Mischief 2 só se mexe se a câmera estiver escrita: diga em cada plano o movimento (aproxima devagar, acompanha de lado, recua). Faz só clipes de 5, 10 ou 15 segundos.
- Teste na menor resolução. Refazer em resolução maior **gera outra atuação**, não uma cópia mais nítida. Decida a resolução no piloto.
- Não troque de modelo no meio do episódio sem avisar: o visual muda.

## Vídeo (`gerar_video`)

1. Confirme o custo com a pessoa e envie.
2. `consultar_geracao` com `esperarSegundos: 45`, repetindo até terminar.
3. `ver_midia` com 8 quadros ou mais. Confira o rosto no começo e no fim, roupa, mãos, contagem de objetos, cortes nos segundos certos, imagem congelada.
4. Você não ouve. Peça à pessoa para conferir as falas, a voz e a boca.

## Direção no Mischief 2

O HappyWan já varia câmeras e cortes sozinho. O Mischief 2 não: ele só faz jogo de câmera se for dirigido plano a plano. O app já monta esse formato a partir do roteiro, inclusive quando a pessoa gera pelo botão. Para o melhor resultado, escreva você o pedido inteiro em `direcao`, em inglês, com as falas em português:

```
Polished 3D animated family comedy feature film, vertical video, bouncy cartoon acting. Edited like a movie with hard cuts between different camera angles. Characters keep exactly the same design, clothes and proportions in every shot. Dialogue is spoken in Brazilian Portuguese with a natural Brazilian accent and accurate lip sync. Each line is said only once, nobody else speaks.
SHOT 1 (0-3s), WIDE SHOT, slow dolly-in: quem é (pela aparência) e o que faz com o corpo.
HARD CUT. SHOT 2 (3-6.5s), CLOSE-UP on the man with the mustache, slow push-in: he sighs and says in a low sad male voice: "Fala exata."
Night, warm lamp light, quiet room ambience. No music, no subtitles, no text, letters or numbers on screen.
```

- Todo plano leva segundos, tamanho do quadro e movimento: dolly-in, push-in, tracking backward, orbit, crane up, pull back, low angle.
- De 2 a 4 planos em 10 segundos. A fala vai no close de quem fala, com o tipo de voz escrito toda vez.
- Chame cada um pela aparência (the woman with the turquoise headscarf), não pelo nome.
- Em cena sem fala, escreva `Nobody speaks, no words, no voices` e boca fechada: ele às vezes inventa uma palavra, até em outro idioma.
- Diga quem fica calado e termine com um plano sem fala, para sobrar corte.
- Celular: só a parte de trás aparece, senão ele inventa texto na tela.
- Objetos na mão somem e voltam. Deixe-os fora dos closes.
- Cena bloqueada pelo filtro não é cobrada: simplifique a descrição do gesto.
- O som sai baixo e sem música: volume e trilha entram na edição.

## Quando sai errado

| O que houve | O que mudar |
| --- | --- |
| Rosto ou roupa mudou | `primeiroQuadro`, folha ou prancha. Veja a skill elenco. |
| Personagem apareceu duas vezes | `continuidade`: diga o lado de cada um. Menos gente no plano. |
| Fala errada ou cortada | Encurte a fala ou aumente o plano. Troque a palavra difícil. |
| Alguém falou numa cena muda | Tire a voz na edição e corte o trecho em que a boca mexe. Se não der, refaça com `no words, no voices`. |
| Corpo fundido com móvel ou objeto | O erro está no quadro: corrija a imagem e só depois refaça o vídeo. |
| Pessoa errada falou | Uma fala por plano, com o rosto de quem fala visível. |
| Cena parada | Mais planos ou um gesto em cada um. |
| Objeto mudou ou sumiu | Escreva quantos e em que mão, em cada plano. |
| Recusa por pessoa real | Folha feita com Seedream, ou outro modelo de vídeo. |
| Recusa por direitos autorais ou segurança | Mude o visual ou a cena. Não tente driblar. |

No máximo duas refações por cena. Na terceira, mude a fala, divida a cena ou leve o problema à pessoa com a imagem.
