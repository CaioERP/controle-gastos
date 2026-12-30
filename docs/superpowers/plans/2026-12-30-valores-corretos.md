# M3-01 — Valores corretos na sincronização: plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** corrigir quatro bugs em que a sincronização altera, duplica ou inventa valores do usuário.

**Architecture:** as correções ficam na camada de ingestão (`src/server/ingestion/`), nas funções que já decidem cada coisa: `mergeIncoming`, `normalizeAccount`, `upsertAccount`, `syncConnection` e `runInstallmentsPipelineStep`. A única mudança de contrato é uma coluna aditiva em `accounts`, para o ciclo escolhido pelo usuário seguir a regra R9.

**Tech Stack:** TypeScript strict, Drizzle, PGlite nos testes, Vitest.

**Spec:** auditoria de 2026-12-30, resumida na seção "Problema" de cada tarefa; regras R1, R9 e R10 em `docs/PLANO.md` §4.

## Global Constraints

- Branch `m3/01-valores`, criada da `main`. Commits `fix(M3-01): ...`; a mudança de schema vai sozinha num commit `contract(M3-01): ...`.
- Dinheiro em centavos inteiros; negativo = saída (R1).
- Automação nunca sobrescreve campo listado em `user_edited_fields` (R9).
- Migration já commitada (0000 a 0007) não muda; a nova sai de `npm run db:generate`.
- `eslint.config.mjs` não é editado. Sem dependência nova, sem `@ts-ignore`, sem teste desligado.
- Testes só com dados fictícios. Uma suíte por vez neste PC. Não rodar `npm run local:deploy` nem tocar no app da porta 4310.
- Comentários em português, só quando o porquê não for óbvio.

## Review Focus

- Compra em que o usuário corrigiu o cartão, e a Pluggy chega sem cartão: a correção fica (R9) — teste na Tarefa 1.
- Usuário limpa o dia de vencimento (`null`): o campo volta a seguir o banco — teste na Tarefa 2.
- Data da Pluggy com fuso (`T03:00:00.000Z`): continua no dia certo de São Paulo — teste na Tarefa 2.
- Pendente com mais de 365 dias: a busca não passa de 365 dias para trás — teste na Tarefa 3.
- Compra parcelada com uma parcela lançada e outra pendente que some: as projetadas ficam — teste na Tarefa 4.

---

### Tarefa 1: fonte sem o dado não apaga o que já existe

**Problema:** compra importada por arquivo com parcela 2/10, cartão e categoria. A Pluggy vincula e, na sincronização seguinte, `upsertTransaction` (`persist.ts:214`) chama `mergeIncoming(..., 'replace')`, que grava `null` em parcela, categoria do banco e cartão.

**Files:**
- Modify: `src/server/ingestion/merge.ts`
- Modify: `src/server/ingestion/dedupe.ts` (`linkSourceToTransaction`)
- Test: `src/server/ingestion/merge.test.ts`, `src/server/ingestion/sync.test.ts`

**Interfaces:**
- Produces: `mergeIncoming` com a mesma assinatura. Na política `replace`, `installmentNumber`/`installmentTotal` só são candidatos se `incoming.installment` existir; `providerCategoryId`, `merchantId` e `cardId`, só se não forem `null` nem `undefined`.

- [ ] **Passo 1: testes que falham** em `merge.test.ts`, usando os construtores que o arquivo já tem:
  - `'replace: fonte sem parcela, cartão, estabelecimento e categoria não apaga os existentes'`: existente com `installmentNumber: 2, installmentTotal: 10, cardId, merchantId, providerCategoryId` preenchidos; entrada sem parcela e com os outros `null`; `expect(patch)` sem nenhuma dessas cinco chaves.
  - `'replace: compra parcelada continua credit_card_installment quando a fonte diz credit_card_single sem parcela'`: `expect(patch).not.toHaveProperty('paymentMethod')`.
  - `'replace: cardId corrigido pelo usuário não muda'`: `userEditedFields: ['cardId']` e entrada com outro cartão; `expect(patch).not.toHaveProperty('cardId')`.
  - `'replace: fonte com parcela nova atualiza a parcela'`: 2/10 → 3/10.
- [ ] **Passo 2: teste de ponta a ponta** em `sync.test.ts`, `'compra do arquivo mantém parcela, cartão e categoria depois de duas sincronizações'`: transação de fonte `file` com 2/10, cartão e `providerCategoryId`, vinculada a uma transação da Pluggy sem esses dados; duas chamadas a `syncConnection`; os três dados e `paymentMethod: 'credit_card_installment'` iguais aos do início.
- [ ] **Passo 3:** `npx vitest run src/server/ingestion/merge.test.ts src/server/ingestion/sync.test.ts`. Esperado: os testes novos de preservação falham.
- [ ] **Passo 4: implementar** em `merge.ts`. A forma de pagamento mantém `credit_card_installment` só quando a entrada não traz parcela, o existente tem `installmentTotal > 1` e a entrada diz `credit_card_single`. Se um teste antigo exigia apagar para `null`, ajuste-o e diga qual foi no relatório.
- [ ] **Passo 5: simplificar** `linkSourceToTransaction`: sai o trecho que recompõe `installment`, categoria e cartão a partir do existente (agora é papel do `mergeIncoming`), junto com o import e o `void cards` que sobram.
- [ ] **Passo 6:** `npx vitest run src/server/ingestion`. Esperado: tudo passa. Commit `fix(M3-01): fonte sem o dado não apaga parcela, cartão e categoria`.

### Tarefa 2: dia de fechamento e vencimento do cartão

**Problema:** a Pluggy manda `balanceDueDate: '2026-10-10'`. `client.ts` transforma em `2026-10-10T00:00:00.000Z` e `normalize.ts` converte para São Paulo: vira dia 9. Além disso, `upsertAccount` (`persist.ts:65`) grava por cima do dia que o usuário escolheu na tela.

**Files:**
- Modify: `src/server/ingestion/pluggy/normalize.ts` (só `balanceCloseDate` e `balanceDueDate`)
- Modify: `src/server/db/schema.ts` (tabela `accounts`), migration nova em `drizzle/`
- Modify: `src/server/ingestion/persist.ts` (`upsertAccount`), `src/server/commands/accounts.ts`
- Modify: `docs/CONTRATOS.md` (coluna e linha no log §7)
- Test: `src/server/ingestion/pluggy/normalize.test.ts`, `src/server/ingestion/persist.test.ts`, `src/server/commands/commands.test.ts`

**Interfaces:**
- Produces: `accounts.userEditedFields: string[]`, coluna `user_edited_fields text[] not null default '{}'`, igual à de `transactions`. Valores usados: `'closingDay'` e `'dueDay'`.

- [ ] **Passo 1: testes de data que falham** em `normalize.test.ts`: `'2026-10-10T00:00:00.000Z'` → `dueDay` 10; `'2026-10-10'` → 10; `'2026-10-10T03:00:00.000Z'` → 10; o mesmo para `closingDay`.
- [ ] **Passo 2: implementar:** se o texto tiver só a data ou a hora for `T00:00:00.000Z`, o dia vem de `slice(0, 10)`; nos outros casos vale a conversão atual para São Paulo. **Não** mude `tx.date` nem `purchaseDate`: essa dúvida vai para o quadro. Rode `npx vitest run src/server/ingestion/pluggy` e faça o commit `fix(M3-01): vencimento do cartão no dia certo`.
- [ ] **Passo 3: contrato.** Coluna no `schema.ts`, `npm run db:generate`, `docs/CONTRATOS.md`. O SQL gerado deve ter apenas um `ALTER TABLE "accounts" ADD COLUMN`. Commit `contract(M3-01): accounts.user_edited_fields`.
- [ ] **Passo 4: testes que falham:**
  - `commands.test.ts`: mudar `dueDay` de 7 para 15 grava `userEditedFields` com `'dueDay'` e sem `'closingDay'`; salvar o mesmo valor não marca nada; mudar para `null` tira `'dueDay'` da lista; mudar só `displayName` não altera a lista.
  - `persist.test.ts`: com `userEditedFields: ['dueDay']` e `dueDay: 15`, `upsertAccount` recebendo `dueDay: 7, closingDay: 30` deixa 15 e grava 30.
- [ ] **Passo 5: implementar** nos dois arquivos, rodar os três testes e fazer o commit `fix(M3-01): sincronização respeita o ciclo escolhido pelo usuário`.

### Tarefa 3: compra pendente antiga contada em dobro

**Problema:** a sincronização incremental olha 7 dias para trás. Pendente de 01/10 cujo lançado chega em 09/10 com outro id: a pendente fica fora da janela, nunca é apagada, e o gasto aparece duas vezes.

**Files:**
- Modify: `src/server/ingestion/sync.ts`
- Test: `src/server/ingestion/sync.test.ts`

**Interfaces:**
- Produces: função interna `accountSyncWindow(db, connectionId, accountExternalId, provider): Promise<{ hasTransactions: boolean; oldestPending: string | null }>`, que substitui `accountHasTransactions`. `oldestPending` é a menor `date` entre as transações `pending` não apagadas daquela conta com fonte `provider`.

- [ ] **Passo 1: testes que falham:**
  - `'pendente fora dos 7 dias que virou lançada com outro id não fica em dobro'`: sincroniza em 2026-10-01 com a pendente de 01/10; sincroniza em 2026-10-09 (com `lastSyncedAt` recente) só com a lançada de outro id; resta uma transação viva, a lançada.
  - `'pendente antiga que ainda existe no banco continua viva'`: a busca seguinte ainda traz a pendente; ela segue sem `deletedAt`.
  - `'a busca não passa de 365 dias'`: com pendente de 400 dias atrás, o `since` recebido pelo adaptador é `today - 365`.
- [ ] **Passo 2: implementar.** Com transações, `since` é a menor data entre `incrementalSince` e `oldestPending`, nunca anterior a `fullSince`; sem transações, `fullSince`. O mesmo `since` vale para a busca e para o filtro das pendentes que sumiram.
- [ ] **Passo 3:** `npx vitest run src/server/ingestion/sync.test.ts`. Commit `fix(M3-01): pendente antiga não fica em dobro com a lançada`.

### Tarefa 4: parcelas futuras de uma compra que não existe mais

**Problema:** uma compra pendente 2/10 gera as projetadas 3/10 a 10/10. Se a pendente some e nenhuma lançada chega, as projetadas ficam nas faturas futuras.

**Files:**
- Modify: `src/server/ingestion/installments.ts`, `src/server/ingestion/sync.ts` (restauração)
- Test: `src/server/ingestion/installments.test.ts`, `src/server/ingestion/sync.test.ts`

**Interfaces:**
- Produces: `removeOrphanProjections(db: Db, accountIds: string[]): Promise<number>` em `installments.ts`: soft delete das `projected` dessas contas, e das partes de divisão delas, cujo `installmentGroupId` não tem nenhuma transação viva com status diferente de `projected`. Devolve quantas mães apagou; `accountIds` vazio devolve 0.

- [ ] **Passo 1: testes que falham:**
  - `installments.test.ts`: grupo só com projetadas → todas com `deletedAt`; grupo com uma lançada viva e projetadas → nada muda; grupo de outra conta → nada muda; parte de divisão de projetada órfã → também apagada.
  - `sync.test.ts`, `'pendente parcelada que some leva as parcelas futuras'`: depois da segunda sincronização, nenhuma projetada viva e as faturas futuras com total 0.
  - `sync.test.ts`, `'lançada com outro id reaproveita o grupo da pendente'`: 9 parcelas vivas (2/10 lançada e 8 projetadas), sem repetição de número.
  - `sync.test.ts`, `'pendente parcelada que volta recria as parcelas futuras'`: some numa busca e volta na seguinte; 8 projetadas vivas.
- [ ] **Passo 2: implementar.** `runInstallmentsPipelineStep` chama `removeOrphanProjections` **depois** de `linkInstallments` (a lançada que chega com outro id ainda precisa achar o grupo) e **antes** de `recalculateInvoices`; se apagar algo, soma em `ctx.stats.projectedRemoved`. Na restauração em `sync.ts`, as pendentes restauradas ficam com `installmentGroupId: null`, porque `linkInstallments` só processa quem está sem grupo.
- [ ] **Passo 3:** `npx vitest run src/server/ingestion`. Commit `fix(M3-01): compra que some leva as parcelas futuras`.

### Tarefa 5: documentação e validação

**Files:**
- Modify: `docs/FUNCIONALIDADES.md` (sincronização, parcelas e ciclo do cartão)

- [ ] **Passo 1:** descrever em uma linha cada comportamento novo, na seção que já trata do assunto.
- [ ] **Passo 2:** `npm run check`. Esperado: sem erros nem warnings novos.
- [ ] **Passo 3:** commit `docs(M3-01): sincronização, parcelas e ciclo do cartão`.
