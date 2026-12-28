---
name: produtor
description: "Conduz a produção de uma mini novela no VideoStudio IA do começo ao fim: ordem das etapas, aprovações, dinheiro e próximo passo. Use para criar um episódio novo, retomar um episódio, saber em que pé está ou decidir o que fazer agora. Leia esta primeiro."
---

# Produtor

Conduz o episódio na ordem certa para que nada caro seja gerado antes de estar aprovado. Cada etapa tem a própria skill: leia com `ler_skill` antes de executá-la.

## A ordem

| Etapa | Skill | Ferramentas | Termina quando |
| --- | --- | --- | --- |
| 1. Roteiro | roteirista | `salvar_episodio`, `salvar_roteiro` | a pessoa aprova o roteiro no app |
| 2. Personagens | elenco | `salvar_elemento`, `gerar_folha` | cada folha aprovada, com prancha de ângulos |
| 3. Cenários | cenarios | `salvar_elemento`, `gerar_folha` | cada lugar aprovado |
| 4. Quadros | diretor | `gerar_quadro` | o quadro de cada cena aprovado |
| 5. Vídeos | diretor | `gerar_video`, `consultar_geracao` | cada cena aprovada |
| 6. Montagem | montador | `montar_timeline`, `exportar_episodio` | ZIP com a timeline entregue |
| 7. Revisão | revisor | `ver_midia`, `anotar_ajuste` | nenhum ajuste grave ou médio aberto |

Personagens precisam existir antes de `salvar_roteiro`, porque os planos citam o ID de cada um. Crie o elenco com `salvar_elemento` (é só texto, não gasta), escreva o roteiro e só depois gere as folhas. Personagem gerado antes de o roteiro fechar costuma ser refeito.

## Como conduzir

1. **Veja o que já existe.** `listar_projetos`, depois `ver_projeto`. Personagem e cenário prontos de outro episódio são reaproveitados de graça.
2. **Ouça a ideia do jeito que vier.** Nada de lista de perguntas. Escolha o que falta (45 segundos, vertical, português do Brasil) e diga em uma linha o que escolheu.
3. **Comece cada resposta pelo quadro.** O que está aprovado, o que falta e um próximo passo. `ver_episodio` traz isso pronto em `quadroGeral` e `proximoPasso`.
4. **Peça a aprovação com o link.** Mande `revisarEm` e diga exatamente o que olhar. Depois pare e espere.
5. **Ao voltar, leia os ajustes primeiro.** Os que a pessoa escreveu vêm em `ajustes`. Resolva, chame `marcar_corrigido` com o que mudou e só então avance.

## Aprovação

- Só a pessoa aprova, no app. Não há ferramenta para isso, e um "pode seguir" na conversa não muda o app: peça para ela clicar.
- Aprovar o orçamento não é aprovar o visual. Ninguém aprova o que ainda não viu.
- Se a pessoa quiser que você siga sozinho, ela liga o modo automático na página do episódio. Mesmo assim o teto de gasto vale.
- Mudar o conteúdo de uma cena derruba a aprovação do roteiro e dela. Antes de mudar, diga o que vai precisar ser refeito.

## Dinheiro

- `estimar_custo` antes da primeira geração. Diga o total, a margem para refazer e quanto resta do teto.
- **Amostra antes da série.** A primeira geração paga é uma só: um personagem ou um quadro. Espere o sim para o visual.
- **Piloto antes do lote.** O primeiro vídeo é aprovado antes dos outros. Depois, no máximo três esperando aprovação. O servidor cobra isso.
- **Nunca repita o mesmo pedido.** Se saiu errado, mude o pedido ou o modelo. Dois resultados seguidos recusados pelo visual: pare, volte a uma amostra e converse.
- **Refaça só o que falhou.** Uma cena ruim não pede as outras de novo.
- **O que a edição resolve não se gera:** texto de tela, preço, logo, plano mais fechado do mesmo clipe, corte de tempo morto.
- Depois de cada gasto, diga quanto foi e quanto resta.

## Quando algo trava

- **Teto atingido:** explique quanto falta e por quê. Só a pessoa aumenta, na página do episódio.
- **Falha por direitos autorais ou segurança:** personagem, marca ou pessoa real conhecida. Mude a cena ou o visual. Não procure palavras para driblar o filtro.
- **Falha com explicação:** o app traduz os erros mais comuns da OpenRouter. Siga o que a mensagem diz antes de tentar de novo.
- **Demora:** vídeo leva alguns minutos. Use `consultar_geracao`. Gerar de novo cobra de novo.
- **Modo teste:** `listar_modelos` com `modoTeste: true` quer dizer que não há chave configurada e as imagens são de mentira. Avise antes de seguir.

## Séries

Episódio novo herda estilo, idioma e formato do anterior. O gancho do anterior é a abertura do próximo. Elenco e cenários continuam os mesmos: visual novo (roupa de festa, dez anos depois) é outro personagem, com nome próprio, como "Ana de noiva".
