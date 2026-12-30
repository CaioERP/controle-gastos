# M3-03 — Metas, projeção, natureza e documentação: plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** a meta alterada volta a avisar, categoria arquivada não deixa meta morta, a projeção ignora conta oculta, e trocar a natureza não deixa categoria errada; a documentação passa a descrever o app de hoje.

**Architecture:** cada correção fica no comando ou na consulta que causa o problema (`commands/limits.ts`, `commands/categories.ts`, `cashflow/projection.ts`, `commands/transactions.ts`). O rearme dos avisos ganha um arquivo próprio, `src/server/limits/rearm.ts`. Não há mudança de schema.

**Tech Stack:** TypeScript strict, Drizzle, PGlite nos testes, Vitest, Playwright.

**Spec:** auditoria de 2026-12-30, resumida em "Problema" em cada tarefa; regras R2, R9 e R11 em `docs/PLANO.md` §4.

## Global Constraints

- Branch `m3/03-metas-docs`, criada da `main`. Commits `fix(M3-03): ...` e `docs(M3-03): ...`.
- Dinheiro em centavos inteiros; negativo = saída (R1). Comandos recebem `db` como primeiro parâmetro.
- Totais usam `accountInTotals`, de `@/server/ledger` (R11).
- `eslint.config.mjs` não é editado. Sem dependência nova, sem `@ts-ignore`, sem teste desligado. Nenhum arquivo de `docs/`, `drizzle/` ou `.data/` é apagado.
- Testes só com dados fictícios. Uma suíte por vez neste PC. Não rodar `npm run local:deploy` nem tocar no app da porta 4310.
- Textos em pt-BR; valores em `R$ 1.234,56`.
- `docs/TAREFAS.md` e a linha da Fase 5 em `FUNCIONALIDADES.md` ficam fora desta branch (a linha é do PR da M3-02).

## Review Focus

- Salvar a meta sem mudar nada, ou só o nome: nenhum aviso repetido — teste na Tarefa 1.
- Aumentar a meta e continuar acima de 80%: o aviso de 80% não se repete — teste na Tarefa 1.
- Pai e filha arquivados juntos, ambos com meta igual: só uma fica ativa no destino — teste na Tarefa 2.
- Recorrência sem conta (`accountId` nulo): continua na projeção — teste na Tarefa 3.
- Trocar despesa por estorno: as duas naturezas usam categoria de despesa, então a categoria fica — teste na Tarefa 4.

---

### Tarefa 1: meta alterada volta a avisar

**Problema:** a meta de R$ 500 avisa aos 80% e aos 100%. O usuário aumenta para R$ 1.000 e estoura de novo no mesmo mês: nenhum aviso, porque os disparos do mês já estão em `spending_limit_dispatches` e o `fingerprint` da notificação já existe.

**Files:**
- Create: `src/server/limits/rearm.ts`, `src/server/limits/rearm.test.ts`
- Modify: `src/server/commands/limits.ts` (`upsertSpendingLimit`, ramo de edição), `docs/CONTRATOS.md` se a assinatura estiver documentada

**Interfaces:**
- Consumes: `getLimitPeriodRange`, `getSpentRows`, `spentForLimit`, `limitPace`, já usados em `limits/engine.ts`.
- Produces: `rearmLimit(db: Db, limitId: string, opts?: { today?: string }): Promise<number>`, com a quantidade de disparos liberados. `upsertSpendingLimit(db, input, opts?: { today?: string })`.

- [ ] **Passo 1: testes que falham** (criar meta, transações e chamar `evaluateLimitsEngine` com `today` fixo):
  - `'aumentar a meta e estourar de novo avisa de novo'`: gasto 500 em meta de 500 → 2 avisos; meta vira 1000 (50%); gasto chega a 1000 → mais 2 avisos novos na tabela `notifications`, e os 2 antigos continuam lá.
  - `'aumentar a meta e continuar acima de 80% não repete o aviso de 80%'`: gasto 500 → meta 600 (83%) → só o limiar 100 é liberado; reavaliar cria 0 avisos.
  - `'mudar só o nome não libera avisos'`: reavaliar cria 0 avisos.
  - `'trocar a categoria da meta avalia com o gasto da nova categoria'`: categoria nova com gasto 0 → os limiares são liberados.
- [ ] **Passo 2: implementar.** `upsertSpendingLimit` chama `rearmLimit` só na edição e só quando muda `amountCents`, `categoryId`, `paymentMethod`, `accountId` ou `period`, na mesma transação de banco da gravação. `rearmLimit` calcula o gasto do período atual com os critérios já gravados e a mesma conta de `spentPercent` do motor (se for preciso, extraia-a para `spent.ts`). Libera os limiares do período com `t > spentPercent`, e o `-1` (ritmo) quando `limitPace` com `notifyPace: true` não estiver `accelerated`. Liberar é apagar a linha de `spending_limit_dispatches` **e** acrescentar `:rearmado:<id da notificação>` ao `fingerprint` da notificação correspondente (`limit:<id>:<periodKey>:t:<t>` ou `:pace`), para o motor poder inserir a nova sem apagar a antiga do histórico.
- [ ] **Passo 3:** `npx vitest run src/server/limits src/server/commands/limits.test.ts`. Commit `fix(M3-03): meta alterada volta a avisar`.

### Tarefa 2: arquivar categoria leva a meta junto

**Problema:** ao arquivar uma categoria movendo os gastos para outra, a meta continua ativa na categoria arquivada e fica em 0% para sempre.

**Files:**
- Modify: `src/server/commands/categories.ts` (`archiveCategory` e o comentário dela), `src/server/commands/limits.ts` (`setSpendingLimitActive`)
- Test: `src/server/commands/archive-category.test.ts`, `src/server/commands/limits.test.ts`

- [ ] **Passo 1: testes que falham:**
  - com destino: a meta passa a ter `categoryId` igual ao destino e continua ativa;
  - com destino que já tem meta ativa de mesmo `period`, `paymentMethod` e `accountId`: a meta antiga passa para o destino com `isActive: false`, e a do destino não muda;
  - pai e filha com metas equivalentes: depois de arquivar, só uma ativa no destino;
  - sem destino: a meta fica com `isActive: false`;
  - `setSpendingLimitActive` com `isActive: true` em meta de categoria arquivada → `CommandError` `VALIDATION`, "Categoria está arquivada".
- [ ] **Passo 2: implementar** dentro da transação existente. Comparação de `paymentMethod` e `accountId` trata nulo como igual a nulo. Entre metas equivalentes que chegam juntas, fica ativa a mais antiga (`createdAt`, depois `id`).
- [ ] **Passo 3:** rodar os dois testes. Commit `fix(M3-03): arquivar categoria leva a meta para o destino`.

### Tarefa 3: projeção sem contas ocultas

**Problema:** o saldo inicial da projeção ignora contas ocultas ou fora dos totais, mas as faturas, as parcelas e as recorrências dessas contas são descontadas.

**Files:**
- Modify: `src/server/cashflow/projection.ts` (`activeRecurrences`, `unpaidInvoices`, `projectedTxs`)
- Test: `src/server/cashflow/projection.test.ts`

- [ ] **Passo 1: testes que falham:** cartão com `isHidden: true` e fatura de 50000 → `cardInstallmentsCents` 0 em todos os pontos; o mesmo com `includeInTotals: false`; parcela projetada sem fatura em cartão oculto → 0; recorrência de conta oculta → não entra em `fixedExpensesCents`; recorrência com `accountId` nulo → entra.
- [ ] **Passo 2: implementar** com `innerJoin` em `accounts` e `accountInTotals` nas faturas e projetadas, e `leftJoin` com "sem conta **ou** `accountInTotals`" nas recorrências.
- [ ] **Passo 3:** `npx vitest run src/server/cashflow`. Commit `fix(M3-03): projeção ignora contas fora dos totais`.

### Tarefa 4: trocar a natureza tira a categoria incompatível

**Problema:** transação de despesa em "Mercado" que o usuário muda para receita continua em "Mercado", uma categoria de despesa.

**Files:**
- Modify: `src/server/commands/transactions.ts` (`updateTransaction`), `src/components/transactions/transaction-sheet.tsx` (`handleSubmit`), `docs/CONTRATOS.md` (retorno)
- Test: `src/server/commands/transactions.test.ts`

**Interfaces:**
- Consumes: `categoryKindFor(kind: TxKind): CategoryKind | null`, de `categorization/engine.ts`.
- Produces: `updateTransaction(...)` devolve `Promise<{ categoryCleared: boolean }>`.

- [ ] **Passo 1: testes que falham**, sempre com a natureza mudando:
  - despesa com categoria do usuário → receita: `categoryId: null`, `categorySource: 'default'`, `categoryConfidence: null`, `needsReview: true`, `userEditedFields` com `'kind'` e sem `'category'`, retorno `{ categoryCleared: true }`;
  - despesa → transferência: `categoryId: null`, `needsReview: false`;
  - despesa → estorno: categoria, origem e `needsReview` iguais, retorno `{ categoryCleared: false }`;
  - transferência sem categoria → despesa: `needsReview: true`;
  - `patch.kind` igual ao atual, ou só `description`: categoria e `needsReview` iguais.
- [ ] **Passo 2: implementar** na transação de banco existente, lendo a natureza atual e a da categoria antes do `UPDATE`.
- [ ] **Passo 3: tela.** Quando `categoryCleared` for `true`, `handleSubmit` inclui `category: null` em `changes` (as páginas carregadas com "ver mais" não são relidas do servidor) e o aviso vira "Transação atualizada. A categoria não combinava com a nova natureza e foi retirada."
- [ ] **Passo 4:** `npx vitest run src/server/commands`. Commit `fix(M3-03): trocar a natureza tira a categoria incompatível`.

### Tarefa 5: dia das conexões no fuso de São Paulo

**Problema:** o gráfico diário de sincronizações e a data de validade do consentimento usam o dia em UTC. Uma sincronização às 22h aparece no dia seguinte (e some do gráfico, se for hoje).

**Files:**
- Modify: `src/server/domain/dates.ts`, `src/server/queries/connections.ts` (`getConnectionHealthDetail`), `src/app/(app)/conexoes/[id]/page.tsx`, `src/components/connections/connection-card.tsx`
- Test: teste existente de `dates.ts` e de `queries/connections.ts`

**Interfaces:**
- Produces: `toISODateBR(d: Date | string): ISODate` em `dates.ts` (dia em `America/Sao_Paulo`).

- [ ] **Passo 1: testes que falham:** `toISODateBR('2026-10-21T01:32:05.000Z')` → `'2026-10-20'`; sincronização iniciada em `2026-10-21T01:32:05Z`, com `today` 2026-10-20, conta no dia 2026-10-20 do gráfico.
- [ ] **Passo 2: implementar** e trocar os três `toISOString().slice(0, 10)` dessas telas. Os de `ingestion/pluggy/client.ts` ficam como estão: ali a data vem pronta da API.
- [ ] **Passo 3:** rodar os testes. Commit `fix(M3-03): dia das conexões no fuso de São Paulo`.

### Tarefa 6: documentação

**Files:** os citados abaixo.

- [ ] `docs/PLANO.md`: linha "Linguagem / framework" perde "deploy nativo na Vercel".
- [ ] `.env.example`, linha 1: "App instalado: postgres://... (ver docs/LOCAL.md)" no lugar de Supabase.
- [ ] `src/instrumentation.ts`: sai a linha do `process.env.VERCEL`. `src/server/auth/rate-limit.ts`: o comentário fala só do servidor único no PC.
- [ ] `docs/MELHORIAS.md`: no modelo, "Sugerido por: quem sugeriu, durante a tarefa Y (data)". Itens 1 e 3: "Deploy público" vira "acesso de fora do PC", porque o app roda no PC com Tailscale. Item 4: TOTP já existe (`APP_TOTP_SECRET`); resta a passkey. Item 5: backup diário já existe (`docs/LOCAL.md`); resta criptografar a segunda cópia.
- [ ] `docs/FUNCIONALIDADES.md`: uma linha para cada comportamento das Tarefas 1 a 5, na seção que já trata do assunto.
- [ ] Commit `docs(M3-03): documentos descrevem o app instalado no PC`.

### Tarefa 7: validação

- [ ] `npm run check`, sem erros nem warnings novos.
- [ ] Com o banco local recriado (`npm run db:reset`), rodar `npx playwright test transacoes limites projecao categorias conexoes-saude`. Falha que também acontece na `main` é relatada, não escondida.
