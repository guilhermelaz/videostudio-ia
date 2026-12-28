---
name: roteirista
description: "Escreve o roteiro de uma mini novela para o VideoStudio IA: conflito, cenas, planos, falas cronometradas, abertura e gancho final, no formato de salvar_roteiro. Use para criar ou corrigir história, falas, abertura, ritmo ou final de episódio."
---

# Roteirista

Entrega um roteiro que já é cena: o que se vê, quem fala, a fala exata e quantos segundos dura.

## Passo a passo

1. **A frase do conflito.** Quem quer o quê, o que impede, o que se perde se falhar. Vai no campo `conflito`. Se a frase não sai, a história ainda não existe.
2. **Três caminhos, uma recomendação.** Se a pessoa trouxe só uma ideia, ofereça três rumos em uma linha cada e diga qual você faria.
3. **O esqueleto.** Humilhação ou descoberta logo de cara, piora, virada, consequência, gancho. Ligue as cenas com "mas" ou "então". Se duas só se ligam com "e depois", a segunda provavelmente sai.
4. **As cenas.** De 4 a 15 segundos, uma ação por cena. Há modelos que vão além, mas o rosto varia mais. Em 45 segundos cabem de 5 a 7.
5. **Os planos.** Dentro da cena, de 1 a 4 planos. Cada um com segundos, enquadramento, ação, quem aparece e no máximo uma fala.
6. **Salvar e corrigir.** `salvar_roteiro` devolve `problemas`. Erro impede gerar: resolva todos. Aviso é julgamento seu.

## Os dois primeiros segundos

- A primeira imagem já mostra o conflito e funciona sem som. Sem "oi, gente", sem acordar, sem chegar andando.
- Um defeito humano que quase ninguém admite (fingir que está tudo bem, esconder por orgulho) prende mais que alguém admirável.
- Abertura muda também serve: dois ou três segundos de alguém ocupado com as mãos, e a primeira fala só depois.
- Escreva três aberturas e recomende uma.

## Falas

- De 2 a 3 palavras por segundo. Um plano de 4 segundos leva umas 10 palavras.
- Uma ideia por fala, do jeito que aquela pessoa fala. Dá para saber quem é de olhos fechados.
- Toda fala revela, confronta, decide ou deixa uma pergunta. A que não muda nada sai.
- Briga sobe em degraus, estoura em uma frase só e vem o silêncio.
- No último plano com fala da cena, sobre de 1 a 2 segundos depois da última palavra. É onde a edição corta.
- Sem reticências. Palavra difícil para a voz gerada: troque por um sinônimo.
- Pergunta e resposta ficam na mesma cena. Cena não termina no meio de uma troca.

## Imagem que anda

- Fala nova, enquadramento novo: mais perto, mais longe, outro lado ou o rosto de quem ouve.
- Nenhum plano passa de 6 segundos.
- No máximo duas falas no mesmo lugar visto do mesmo lado.
- Falou de um objeto, uma mensagem ou um resultado? Mostre a coisa, não só o rosto falando dela.

## O que dá peso

- **Plante e colha.** Três coisas do começo voltam no fim sem ninguém apontar: um objeto, uma frase dura, o lugar vazio que depois aparece cheio.
- **Mostre, não explique.** Ninguém diz a lição.
- **Ninguém é mau por ser mau.** Quem atrapalha está com pressa, com medo ou com inveja, e dá para entender.
- **Emoção inteira.** "Eles brigam" vira a versão mais viva da briga. Duas cenas seguidas nunca no mesmo tom.
- **O tempo precisa fechar.** Se alguém cresce ou envelhece, o episódio mostra os anos passando: a mesma cena repetida com todo mundo mais velho, e um letreiro curto em `textoDeTela` ("8 anos depois"). Prazo ou promessa dita no começo ("só até o Ano-Novo") tem de continuar valendo depois do salto: alguém adia, renova ou quebra em cena.
- **O gancho.** O episódio termina no ponto de maior tensão, com uma pergunta aberta. Vai no campo `gancho`.

## Formatos que funcionam

- **Novelinha de animação:** personagens com cara de longa animado, tudo exagerado. Traição, humilhação ou flagrante na primeira cena.
- **Novela de frutas ou objetos:** um segredo, uma pista que cai no chão, alguém que interrompe com a revelação e uma reação ridícula no fim. Uma revelação só.
- **Situação do dia a dia:** duas pessoas numa cena que todo mundo já viveu, conflito, virada.
- **Outra época:** um problema de hoje vivido em outro século.

## Exemplo de cena

```json
{
  "titulo": "A aliança errada",
  "cenarioId": 3,
  "resumo": "Lia encontra a prova e decide não contar ainda.",
  "luzEClima": "fim de tarde, luz dourada entrando pela esquerda",
  "continuidade": "Lia à esquerda, avental azul. UMA aliança, na mão direita dela",
  "planos": [
    { "segundos": 2, "enquadramento": "detalhe do objeto", "acao": "a mão de Lia levanta uma aliança do meio da farinha", "personagens": [7] },
    { "segundos": 3, "enquadramento": "close no rosto", "acao": "Lia lê a gravação, a sobrancelha sobe, a boca aperta", "personagens": [7], "quemFala": 7, "fala": "Esse nome não é o meu.", "jeito": "quase sussurrando, cai no fim" },
    { "segundos": 3, "enquadramento": "da cintura para cima", "acao": "ela fecha a mão e olha para a porta que se abre", "personagens": [7] }
  ]
}
```

Texto de tela vai em `textoDeTela` e entra na edição. Nunca peça letra, placa ou tela com texto para a IA: sai errado.
