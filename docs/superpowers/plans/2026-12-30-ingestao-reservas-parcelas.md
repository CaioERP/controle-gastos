# Ingestão: reservas, pagamento de fatura no cartão, parcelas e categoria do banco

**Objetivo:** parar de contar movimento interno como gasto/receita, parar de prever parcela que não existe e aproveitar a categoria que o banco manda.
Correção de causa em `src/server/ingestion/` e `src/server/categorization/`. Branch: `fix/ingestao-reservas-parcelas`.

## Causas encontradas

| Sintoma na tela | Causa |
|---|---|
| Reserva do Mercado Pago aparece como gasto; retirada, como receita | `classifySingleKind` não conhece "Dinheiro Reservado/Retirado"; cai no padrão pelo sinal |
| Pagamento da fatura aparece como estorno no cartão | `INVOICE_PAYMENT_CARD_REGEX` não cobre "Pagamento Debito Automatico" nem "Pagamento Com Saldo" |
| Parcelas previstas repetidas | O Itaú cola `NN/NN` no nome ("LOJAX02/08"): cada parcela tem base diferente e abre grupo próprio. A 1ª parcela leva os centavos do arredondamento e não casa com as outras (tolerância de 1 centavo). Na anuidade, a data de compra muda todo mês. Estorno parcelado gera previsão |
| Compra no débito vira "2/7" com previstas | `parseInstallment` lê a data `02/07` do nome em qualquer conta |
| Categoria do banco ignorada | `PLUGGY_CATEGORY_SEED` vazio |

## Tarefas

1. **Natureza** (`classify-kind.ts`): "dinheiro reservado/retirado" fora do cartão → `transfer`, sem par e fora do pareamento (R7). Cofrinho segue `investment`. Os dois textos de pagamento no cartão → `invoice_payment`.
2. **Parcelas** (`installments.ts`, `pluggy/normalize.ts`, `file/*`):
   - parcela lida do texto só em conta-cartão;
   - marcador colado sai da descrição e do estabelecimento;
   - grupo exige mesmo sinal, não aceita número repetido e tolera menos de 1 centavo por parcela quando uma das duas é a 1ª;
   - tarifa parcelada (`account_fee`) casa pelo mês da cobrança;
   - crédito parcelado não gera previstas.
3. **Categoria do banco** (`pluggy-category-seed.ts` + migration de dados): só categorias vistas nos dados e sem ambiguidade. Continuam como sugestão na Revisão. A migration preenche bancos já existentes; banco novo recebe pelo `db:seed`.
4. **Dados do app instalado:** feito fora do repositório, com backup, simulação e transação única, sem tocar em `user_edited_fields`.

## Critérios de aceite

- [x] Reservas e pagamentos de fatura ficam fora de gastos, receitas e Revisão
- [x] Compra em N vezes do Itaú gera um grupo só, sem previstas de parcelas que já chegaram
- [x] Compra no débito com data no nome não gera parcelas
- [x] Transação nova sem regra recebe a categoria do banco como sugestão
- [x] `npm run check` verde
