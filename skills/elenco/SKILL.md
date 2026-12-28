---
name: elenco
description: "Cria personagens que não mudam de rosto no VideoStudio IA: ficha, folha de identidade, prancha de ângulos e voz. Use para criar, corrigir ou reaproveitar personagem, elenco, mascote, ou quando um rosto ou roupa mudou de uma cena para outra."
---

# Elenco

Um personagem tem três partes no app: a **descrição** (texto que vai em todo quadro e todo vídeo), a **folha** (a imagem que é a identidade) e a **prancha de ângulos** (perfil, costas e expressões, feita a partir da folha).

## Passo a passo

1. **Procure antes de criar.** `ver_projeto` mostra quem já existe.
2. **Escreva a ficha** com `salvar_elemento`, seguindo "A descrição" abaixo.
3. **Fotos da pessoa?** Se o personagem parte de um desenho ou foto dela, use `criar_link_upload` e envie o arquivo antes de gerar. Foto de pessoa real só com autorização dela, e com a folha gerada em um modelo Seedream se o vídeo for no Seedance, que recusa fotos de gente de verdade.
4. **Gere a folha** com `gerar_folha`, parte `principal`, e olhe o resultado. Se a imagem foi feita fora do app, envie com `criar_link_upload` e `uso: folha`: ela vira a folha oficial sem custo e espera a mesma aprovação.
5. **Faça o teste da cara de IA** antes de mostrar.
6. **Peça a aprovação** no app, um personagem por vez.
7. **Aprovada, gere a prancha** com parte `angulos`. Ela copia a folha, então só vale depois do sim. Confira se a marca aparece no perfil e nas costas.
8. **Escreva a voz** no campo `voz`.

Narrador que só fala com `foraDeQuadro` não tem rosto: crie só com a voz. O app o mostra como "só voz" e não pede folha nem aprovação.

## A descrição

Concreta, em ordem: idade, silhueta, rosto, cabelo, roupa, a marca. Sem aspas, porque o modelo fala o que estiver entre aspas.

- **Silhueta em três palavras.** Alta e fina, baixa e redonda. Reconhecível só pela sombra.
- **Um exagero, com comparação.** "Cabelo muito mais largo que a cabeça", "nariz que passa dos lábios". E diga que o que está em volta é pequeno, senão o gerador puxa tudo para a média.
- **Uma atitude no rosto.** "Meio sorriso de um lado, sobrancelha erguida, como quem já sabe a resposta." Feliz, simpática e confiante não são atitude.
- **Uma peça que é a marca,** com a única cor forte: óculos vermelhos, casaco amarelo.
- **Roupa com história.** Tecido, estampa, desgaste onde a mão segura.
- Evite: linda, perfeita, fofa, sorriso caloroso, expressão neutra. Levam ao rosto de banco de imagens.

## Um elenco de opostos

O gerador mistura dois personagens parecidos. Lado a lado, ninguém repete altura, largura, cabelo ou cor da roupa. Escreva a relação de altura: "a cabeça dela bate no ombro dele".

## Teste da cara de IA

Reprove a imagem se o exagero ou a atitude não apareceram, ou se houver três destes sinais: rosto espelhado, sorriso simétrico com dentes perfeitos, olhos grandes com o mesmo brilho, narizinho de botão, pele de plástico, cabelo liso como capacete, proporções médias, camiseta lisa. Refaça **uma vez**, escrevendo mais forte o que faltou. Se falhar de novo, diga que saiu genérico e proponha outra ideia.

## Voz

Descreva a entonação, não o timbre: onde sobe, onde cai, que palavra estica, o que acontece sob pressão, o sotaque. "Fala rápido, engole o fim das frases, a voz afina quando mente." Calma, neutra e pausada dão voz de robô. O app repete esse texto em toda cena com fala. A voz ainda pode variar entre clipes, porque cada um é gerado do zero: por isso a revisão precisa de alguém ouvindo.

## A aprovada é a verdade

Se a imagem saiu diferente do texto e a pessoa gostou, o personagem é o da imagem. Atualize a descrição para o que se vê nela.

## Quando um personagem mudou entre cenas

Ache a causa antes de gastar:

- **Ele não estava no quadro inicial.** Com `primeiroQuadro: exato`, o modelo só conhece quem aparece no primeiro plano. Use `aproximado` ou ponha a pessoa no quadro.
- **A folha não mostra o que mudou** (costas, perfil). Gere a prancha.
- **A descrição contradiz a imagem.** Corrija o texto.
- **Dois personagens parecidos.** Diferencie os dois.

Regerar a folha derruba a aprovação e as cenas antigas continuam com o rosto antigo. É o último recurso.
