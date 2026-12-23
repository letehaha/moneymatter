---
title: Como usar uma calculadora FIRE com inflação
description: Veja o que a inflação faz com seu número e data FIRE, com exemplos, e ajuste rentabilidade, inflação e gastos no planejador do MoneyMatter.
published: 2026-12-23
related:
  - /features/fire-planner
  - /features/net-worth-tracker
  - /features/investment-tracking
docs:
  - label: Planejador FIRE
    href: https://docs.moneymatter.app/stats/fire-planner/
  - label: Como as estatísticas são calculadas
    href: https://docs.moneymatter.app/stats/how-stats-are-calculated/
---

Você gasta 60.000 por ano e planeja retirar 4% das suas economias a cada ano depois que parar de trabalhar. Seu número FIRE é 60.000 ÷ 0,04 = 1.500.000. Mas você não vai se aposentar este ano, e daqui a 20 anos 60.000 não vão comprar o que compram hoje.

Este guia mostra o quanto isso muda a sua data e depois como definir a inflação no planejador FIRE do MoneyMatter. O planejador faz parte do plano Plus.

## Uma meta, duas formas de escrevê-la

Com inflação de 3% ao ano, o mesmo padrão de vida custa mais a cada década, então a meta cresce junto:

| Aposentadoria em | Gasto anual na época | Número FIRE na época | Em dinheiro de hoje |
| ---------------- | -------------------- | -------------------- | ------------------- |
| Hoje             | 60.000               | 1.500.000            | 1.500.000           |
| 10 anos          | 80.635               | 2.015.875            | 1.500.000           |
| 20 anos          | 108.367              | 2.709.167            | 1.500.000           |
| 30 anos          | 145.636              | 3.640.894            | 1.500.000           |

As duas colunas de número FIRE descrevem a mesma vida. O MoneyMatter usa a última. Quando o planejador diz 1,5 M, quer dizer 1,5 M em poder de compra de hoje, que você pode comparar com o seu aluguel e as suas compras de mercado.

## O erro que tira anos da sua data

Uma meta em dinheiro de hoje precisa de uma rentabilidade também em dinheiro de hoje. Essa é a rentabilidade real, ou seja, o crescimento depois da inflação:

**Rentabilidade real = (1 + rentabilidade) ÷ (1 + inflação) − 1**

Com rentabilidade de 8% e inflação de 3%, fica 1,08 ÷ 1,03 − 1 = 4,85%.

Digamos que você tenha 200.000 guardados e acrescente 2.000 por mês rumo aos 1.500.000:

- **Crescendo a 8%, ignorando a inflação:** 16 anos e 6 meses.
- **Crescendo a 4,85%, depois da inflação:** 22 anos e 1 mês.

O primeiro plano se adianta em mais de 5 anos. Nessa data, sua conta mostraria 1.500.000, mas esse valor compraria o que cerca de 921.000 compram hoje. Com uma taxa de retirada de 4%, isso sustenta cerca de 36.800 por ano em dinheiro de hoje, bem abaixo dos 60.000 com que você contava.

Se você usar outra calculadora, veja se ela pede a rentabilidade antes ou depois da inflação. Digitar 8% em um campo que espera uma rentabilidade real dá o primeiro resultado.

## Defina a inflação no planejador

1. Na barra lateral, abra **Análises** e depois **FIRE**, em **Investimentos**.
2. Encontre **Rentabilidade anual (%)** no painel **Premissas**. Em uma tela estreita, clique em **Ajustar premissas** para abri-lo.
3. Escolha de onde vem a sua rentabilidade.

Sua escolha decide quem define a taxa de inflação:

- **Uma referência de mercado**, como **S&P 500** ou **Ações globais**. Ela já traz a inflação dos EUA, de 3%, e você não pode alterá-la. A opção mostra os dois valores, por exemplo “≈4.9% real (8% nominal, inflação dos EUA de 3%)”.
- **Uma das suas carteiras**, com a rentabilidade anual que ela teve até agora. Você define a **Inflação** com um controle deslizante de 0% a 10%.
- **Uma rentabilidade personalizada**, de -10% a 30%, com o mesmo controle deslizante.

Informe a rentabilidade antes da inflação. O planejador desconta a inflação para você, então subtraí-la antes faria com que ela contasse duas vezes.

![O planejador FIRE em uma tela larga, com o tempo até o FIRE, a barra de progresso, os cartões de tipos de FIRE, o gráfico de patrimônio líquido e o painel “Assumptions” à direita](/img/landing/screenshots/features/stats/fire-planner-overview@2x.webp)

## E se você não mora nos EUA?

Se os preços aí sobem em um ritmo diferente do dos EUA, escolha uma rentabilidade personalizada e ajuste o controle deslizante para a taxa do seu país. As referências combinam rentabilidades dos EUA e globais com a inflação dos EUA. O plano abrange décadas, então uma média de longo prazo serve melhor do que o número do ano passado.

Um ponto pesa mais do que parece. Este é o mesmo exemplo, com 200.000 guardados, 2.000 por mês e rentabilidade de 8%:

| Inflação | Rentabilidade real | Tempo até 1.500.000 em dinheiro de hoje |
| -------- | ------------------ | --------------------------------------- |
| 2%       | 5,88%              | 19 anos e 10 meses                      |
| 3%       | 4,85%              | 22 anos e 1 mês                         |
| 4%       | 3,85%              | 24 anos e 11 meses                      |
| 5%       | 2,86%              | 28 anos e 7 meses                       |

Ninguém sabe qual linha vai ser a sua. Teste um ponto para cada lado da sua taxa e veja se você conseguiria viver com a data mais distante.

## Seu aporte mensal sobe com a inflação?

Sim, o planejador parte desse princípio: ele trata o **Aporte mensal** como dinheiro de hoje. 2.000 por mês significa que você guarda 2.000 agora e aumenta esse valor com a inflação a cada ano, o que acontece naturalmente se o seu salário acompanhar e você guardar a mesma fatia dele.

Se você programar uma transferência automática de 2.000 e nunca mexer nela, o exemplo acima leva 24 anos e 9 meses em vez de 22 anos e 1 mês. O planejador não tem uma opção para aporte fixo, então informe um valor menor se o seu não for crescer.

## Confira os gastos por trás da meta

A inflação age sobre o gasto anual do qual você parte. No modo **Automático**, o planejador usa sua média de despesas mensais × 12, com base em até os seus últimos 12 meses completos. Ele precisa de pelo menos 3.

Essa média inclui parcelas de empréstimos e de financiamento imobiliário. Se o seu financiamento estiver quitado antes de você se aposentar, o plano banca uma conta que você não vai ter, e ainda a aumenta com a inflação. Adicione a categoria dele em **Não conta como gasto**, junto com qualquer outra coisa que vá acabar, como creche ou deslocamento para o trabalho. Você também pode digitar o seu próprio valor, a preços de hoje.

## Por que seu patrimônio líquido antigo aparece maior no gráfico?

O gráfico converte os saldos passados para dinheiro de hoje, para que se alinhem com a projeção. Com inflação de 3%, os 100.000 que você tinha há 10 anos aparecem como cerca de 134.000. Suas contas continuam com os valores originais.

![O gráfico FIRE com uma linha contínua do patrimônio líquido até hoje, uma projeção tracejada com uma faixa sombreada e a linha da meta FIRE](/img/landing/screenshots/features/stats/fire-planner-chart@2x.webp)

## E se a sua rentabilidade não superar a inflação?

Defina uma rentabilidade de 3% com inflação de 4% e o planejador avisa que o seu saldo encolhe em dinheiro de hoje. Você ainda pode alcançar uma meta poupando, mas o crescimento já não ajuda, e o planejador não consegue calcular o Coast FIRE, que depende só do crescimento.

Você pode ver isso se mantiver a maior parte das economias em dinheiro.

## O que o planejador deixa de fora?

- **Inflação que muda.** Ele usa uma única taxa para o plano inteiro. Alguns anos de inflação alta logo antes ou depois da aposentadoria causariam mais estrago do que a média sugere.
- **Rentabilidades que mudam.** Ele também usa uma única rentabilidade para todos os anos. A faixa abaixo de **Tempo até FIRE** mostra a sua data com rentabilidades 2 pontos acima ou abaixo.
- **Impostos, taxas e aposentadoria pública.** Se uma aposentadoria do governo for cobrir parte dos seus gastos, o plano não sabe.

Trate a data como uma estimativa, não como aconselhamento financeiro. Confira de novo quando seus gastos, suas economias ou a inflação do seu país mudarem.
