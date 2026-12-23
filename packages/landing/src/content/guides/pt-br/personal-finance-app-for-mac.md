---
title: Como usar um app de finanças pessoais no seu Mac
description: Use o MoneyMatter no Mac sem baixar nada, adicione-o ao Dock como um app próprio, traga seu histórico de outro app e mantenha o iPhone sincronizado.
published: 2026-11-25
updated: 2026-12-23
related:
  - /features/dashboard
  - /features/import-transactions
  - /features/export-and-backup
docs:
  - label: Início rápido
    href: https://docs.moneymatter.app/getting-started/quick-start/
  - label: Outras fontes de importação
    href: https://docs.moneymatter.app/import/other-import-sources/
  - label: Automações de pagamento no iPhone
    href: https://docs.moneymatter.app/iphone/payment-automations/
---

Software de finanças pessoais para Mac costumava significar um download, uma licença e um arquivo de dados que você tinha de copiar por conta própria. O MoneyMatter funciona de outro jeito. Ele roda no navegador, então não há nada para instalar, e seus dados ficam na sua conta, então seu Mac, seu iPhone e qualquer outro computador mostram os mesmos números.

## Em quais navegadores do Mac o MoneyMatter funciona?

Cadastre-se em moneymatter.app no Safari, no Chrome, no Firefox ou no Edge. Funciona igual em Macs com Intel e com Apple silicon, e não há atualizações para instalar: você sempre usa a versão atual.

O MoneyMatter precisa de conexão com a internet. Não há modo offline.

![O painel do MoneyMatter com a barra lateral, a lista de saldos das contas e os widgets Tendência do saldo, Últimas transações, Fluxo de caixa, Estrutura de despesas e Lista de acompanhamento de categorias](/img/landing/screenshots/features/getting-started/app-overview@2x.webp)

## O MoneyMatter pode funcionar como um app próprio no Dock?

Você pode dar ao MoneyMatter uma janela e um ícone próprios no Dock, para que ele fique ao lado dos seus outros apps em vez de se esconder entre as abas do navegador.

- **Safari** (macOS Sonoma ou posterior): abra o MoneyMatter e escolha **Arquivo** → **Adicionar ao Dock**.
- **Chrome**: abra o MoneyMatter, clique no menu ⋮ e depois em **Transmitir, salvar e compartilhar** → **Instalar página como app**.

Abra-o pelo Dock, pelo Launchpad ou pelo Spotlight, como qualquer outro app. Ele abre sem a barra de endereço e sem as abas do navegador.

## Como receber lembretes de pagamento no Mac?

Abra **Configurações** → **Notifications**, ative **Browser notifications on this device** e clique em **Permitir**. A partir daí, o MoneyMatter pode lembrar você de um pagamento próximo, de um alerta de preço de uma lista de acompanhamento, de um alerta de perda não realizada ou de um convite, mesmo com a janela dele fechada.

Se você encerrar o navegador, o que acontece depois depende de qual deles você usa:

| Navegador               | Quando o navegador é encerrado                                                     |
| ----------------------- | ---------------------------------------------------------------------------------- |
| Safari                  | As notificações continuam chegando                                                 |
| Chrome, Edge ou Firefox | As notificações esperam até 24 horas e chegam quando você abre o navegador de novo |

Se você abrir o Chrome depois de um fim de semana prolongado, os pop-ups mais antigos já terão sumido, mas todas as notificações continuam listadas no sino do MoneyMatter. As notificações são ativadas separadamente em cada navegador. Clique em **Send test notification** na mesma página para conferir se elas chegam ao seu Mac.

## Registre transações pelo teclado

Estes atalhos funcionam enquanto o formulário de transação está aberto:

| Atalho            | O que faz                                                             |
| ----------------- | --------------------------------------------------------------------- |
| ⌘ + Enter         | Salva a transação                                                     |
| ⌘ + Shift + Enter | Cria a transação e mantém o formulário aberto para a próxima          |
| ⌘ + D             | Duplica a transação que você está editando                            |
| ⌥ Option + T      | Abre seus modelos quando você está adicionando uma despesa ou receita |

Digamos que você tenha cinco recibos de compras em dinheiro de sábado. Clique em **Adicionar transação** no topo do app, registre o primeiro e pressione ⌘ + Shift + Enter. O formulário é limpo, mas mantém a conta, a data e a forma de pagamento, então nos outros quatro você só informa o valor, a categoria e o favorecido.

## Dá para trazer seu histórico de outro app?

Se você está migrando de outro app de finanças, não precisa começar do zero:

- **Arquivos CSV, OFX ou QFX**, que os bancos e muitos apps de finanças conseguem exportar. Você mapeia as colunas de um arquivo CSV, e o MoneyMatter sinaliza prováveis duplicatas antes de salvar qualquer coisa.
- **YNAB, Wallet by BudgetBakers e Microsoft Money** têm importadores próprios.
- **Extratos em PDF, capturas de tela do app do banco e fotos de extratos em papel** passam pela IA, que lista as transações para você conferir antes de salvar qualquer coisa.

Cada importação tem um limite de tamanho. Se um arquivo CSV for maior, divida-o e importe as partes uma depois da outra:

| Arquivo                                 | Limite                      |
| --------------------------------------- | --------------------------- |
| CSV de um banco ou de outro app         | 10 MB e 50.000 transações   |
| OFX ou QFX                              | 10 MB e 100.000 transações  |
| Microsoft Money (.mny)                  | 50 MB e 100.000 transações  |
| Extrato em PDF, captura de tela ou foto | Cerca de 7,5 MB por arquivo |

Três casos que vale a pena conhecer:

- **Seu histórico está em uma planilha do Numbers.** Primeiro exporte-a do Numbers como CSV, porque o MoneyMatter não consegue ler o próprio arquivo do Numbers.
- **Seu banco só mostra as transações no site.** Pressione Control + Shift + ⌘ + 4 e selecione a lista para copiar uma captura de tela dela. Depois abra **Importar de qualquer texto** no MoneyMatter e pressione ⌘ + V.
- **Seu arquivo OFX ou QFX vem de uma corretora.** Ali só funcionam extratos de conta bancária e de cartão de crédito, não extratos de investimentos.

Se uma importação der errado, exclua-a em **Histórico de importações**. Isso remove as transações que ela adicionou, e você pode corrigir o arquivo e tentar de novo.

No plano Plus, você também pode conectar seu banco, e as novas transações chegam sozinhas duas vezes por dia.

## Use a mesma conta no iPhone

O app do MoneyMatter para iPhone está em beta público no TestFlight. Entre com a mesma conta, e tudo o que você registra no Mac aparece lá, e vice-versa.

No Plus, o app para iPhone também adiciona ações ao app Atalhos da Apple. Configure uma automação uma vez, e seu iPhone registra um pagamento toda vez que você aproxima o cartão em uma loja ou quando seu banco envia uma mensagem de texto sobre um pagamento.

## Mantenha sua própria cópia dos seus dados

Seus dados não ficam presos a um arquivo em um único Mac, nem presos ao MoneyMatter. Em **Configurações**, você pode:

- **Exportar** transações, orçamentos, assinaturas e investimentos em CSV, Excel ou JSON.
- **Baixar um backup**, um único arquivo zip com quase todos os seus dados que consegue restaurar sua conta como estava.

Os arquivos CSV abrem no Numbers, e uma exportação comporta até 250.000 linhas.

O MoneyMatter também salva um backup sozinho toda noite depois de um dia em que você usou o app e mantém os 7 mais recentes. Um backup deixa de fora as conexões bancárias, suas próprias chaves de IA e os arquivos anexados às transações, então você precisa reconectar os bancos depois de restaurar um. Você pode baixar backups durante o teste grátis, mas para restaurar é preciso um plano pago.

Nada é excluído quando um teste ou uma assinatura termina. Sua conta passa a ser somente leitura, e você ainda pode entrar, ver tudo e baixar uma exportação.

## Quando um app de desktop é melhor para você?

O MoneyMatter não é a escolha certa para todo usuário de Mac. Procure um app que se instala no computador se:

- **Você trabalha offline**, por exemplo em voos ou em um lugar com conexão ruim. Sem internet, o MoneyMatter não carrega seus dados.
- **Você quer que a única cópia dos seus dados fique no seu próprio disco.** Na versão em nuvem, seus dados são armazenados nos servidores do MoneyMatter.

Para o segundo caso, também existe um meio-termo. O MoneyMatter tem código aberto, e você mesmo pode executá-lo com o Docker em qualquer computador com pelo menos 2 GB de memória, inclusive Macs com Intel ou Apple silicon. É grátis, e seus dados ficam no seu próprio banco de dados. Em troca, você cuida das atualizações e dos backups, e as conexões bancárias e os recursos de IA exigem suas próprias chaves. Se você executá-lo no seu Mac, seus outros dispositivos só conseguem acessá-lo enquanto o Mac estiver ativo.
