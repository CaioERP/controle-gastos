# Melhorias de código (M1) — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** corrigir 5 bugs e concentrar em um só lugar as regras que hoje estão repetidas (o que acontece quando um lançamento muda, avisos, soma de gastos, painel de gastos e formulários).

**Architecture:** cada tarefa cria um módulo pequeno por fora e completo por dentro, e troca os chamadores para ele. Não há mudança de schema, de migration nem de dependência. Cada tarefa vira um PR.

**Tech Stack:** Next.js App Router, React 19, TypeScript strict, Drizzle, PGlite nos testes, Vitest, Playwright.

**Spec:** este arquivo (seção "Problemas") + `docs/PLANO.md` (R1–R12) + `docs/CONTRATOS.md`. O relatório que originou o plano é um HTML local; o que importa dele está copiado aqui.

## Problemas

1. Compra manual em cartão não entra em nenhuma fatura.
2. Editar ou excluir um gasto manual, recategorizar ou dividir não reavalia as metas (só o job de 12 h).
3. Início → Conta: "Gastos" exclui os pendentes, mas a rosca logo abaixo inclui. Os dois números não batem.
4. O aviso de fatura só sai quando o vencimento é **exatamente** hoje+3. Se o PC ficou desligado nesse dia, o aviso nunca sai.
5. O tipo de aviso `sync_error` existe na tela e no banco, mas ninguém o gera.
6. Repetição: 7 `insert(notifications)`, junção com faturas copiada em 10 arquivos, dois cálculos do gasto de uma meta, painel de gastos montado em 4 telas, 4 formulários de ~400 linhas com as mesmas peças.

## Global Constraints

- Leia `AGENTS.md` §5, §6 e §9. Dinheiro em centavos inteiros. Funções de servidor recebem `db` como primeiro parâmetro. `src/app/` não importa schema nem drizzle. Actions chamam commands.
- R9: nenhuma automação sobrescreve campo listado em `user_edited_fields`.
- Não editar `eslint.config.mjs`, `drizzle/**`, `src/server/db/schema.ts` nem `docs/TAREFAS.md`. Não adicionar dependências.
- Não editar os arquivos que o PR #105 apaga: `institution-section`, `crosstab-mobile`, `category-donut`, `kpi-card`, `home/account/free-to-spend`, `states/loading-skeleton`, `queries/split-filter`.
- Textos da interface em pt-BR; valores `R$ 1.234,56`; datas `dd/mm/aaaa`. Comentários em português e só quando o porquê não for óbvio.
- Não rodar `prettier --write` em arquivos inteiros.
- Testes: só os listados em cada tarefa. `npm run check` precisa passar no fim de cada tarefa.
- Commits: `feat(M1-0N): ...` / `fix(M1-0N): ...` / `refactor(M1-0N): ...`.
- PGlite aceita um processo por vez por pasta de dados: não rode `db:*` com o `dev` ligado.

## Ordem

`M1-01 → M1-02 → M1-03` são empilhadas (cada branch nasce da anterior). `M1-04` e `M1-05` nascem da `main` e são independentes.

| ID | Branch | Base |
|---|---|---|
| M1-01 | `m1/01-lancamentos-mudaram` | `main` |
| M1-02 | `m1/02-avisos` | `m1/01-lancamentos-mudaram` |
| M1-03 | `m1/03-razao` | `m1/02-avisos` |
| M1-04 | `m1/04-painel-gastos` | `main` |
| M1-05 | `m1/05-formularios` | `main` |

## Review Focus

- Editar a data de uma compra manual para depois do fechamento: ela precisa sair da fatura antiga e as duas faturas precisam ter o total recalculado (M1-01).
- Excluir a única compra de uma fatura: o total da fatura volta a 0, não fica com o valor antigo (M1-01).
- Falha ao reavaliar metas depois de salvar: o lançamento continua salvo e a tela responde sucesso (M1-01).
- Conexão que falha várias vezes seguidas: um aviso só, não um por tentativa (M1-02).
- Meta de categoria-mãe com gastos em subcategorias: aviso e tela mostram o mesmo valor (M1-03).

---

### M1-01: um módulo para "lançamentos mudaram" (bugs 1 e 2)

**Files:**
- Create: `src/server/ingestion/transactions-changed.ts`
- Modify: `src/server/ingestion/pipeline.ts` (só o necessário para escolher passos), `src/server/ingestion/sync.ts`, `src/server/commands/{imports,manual,accounts,transactions,split}.ts`, `src/server/categorization/apply-rule.ts` se ele chamar a avaliação de metas direto
- Test: `src/server/ingestion/transactions-changed.test.ts`

**Interfaces:**
- Consumes: `runPipeline(ctx, steps)`, `PIPELINE_STEPS`, `PipelineStats` de `pipeline.ts`.
- Produces:

```ts
export type TransactionsChangeReason =
  | 'synced' | 'imported'            // todos os passos
  | 'created'                        // faturas, categorização, metas
  | 'edited' | 'removed'             // faturas, metas
  | 'recategorized'                  // metas
  | 'cycle';                         // faturas, metas

export interface TransactionsChange {
  reason: TransactionsChangeReason;
  accountIds: string[];
  transactionIds?: string[];         // padrão []
  connectionId?: string | null;
  stats?: PipelineStats;
  today?: string;                    // use o tipo já usado em PipelineContext
}

export async function transactionsChanged(db: Db, change: TransactionsChange): Promise<PipelineStats>;
```

Regras do módulo:
- A tabela razão → passos fica só aqui. Os nomes dos passos são os que já existem em `PIPELINE_STEPS` (`invoices`, `installments`, `kind`, `categorize`, `limits`), na mesma ordem.
- `kind` e `installments` **não** rodam em `created`/`edited`: o tipo foi escolhido pelo usuário (R9).
- `created` só categoriza se o lançamento veio sem categoria e `categoryKindFor(kind) !== null`, como hoje.
- O passo de faturas precisa recalcular também a fatura que **perdeu** o lançamento. Confira se `assignInvoices` já reatribui lançamentos que têm `invoiceId`; se não, faça isso no passo de faturas para as contas recebidas.
- Uma falha em qualquer passo é registrada em `stats['error:<passo>']` e no log, e não derruba quem chamou (é o comportamento atual de `runPipeline`).
- Rode **depois** da transação do banco que gravou a mudança, nunca dentro.
- Em `updateManualTransaction`, se a conta mudar, passe a conta antiga e a nova.

- [ ] **Step 1: testes que falham.** Use `createTestDb()` de `tests/helpers/db.ts` e os commands reais (não chame o módulo direto; o teste é pelo comando).

```ts
it('compra manual em cartão entra na fatura do ciclo e soma no total')
  // cartão closingDay 10, dueDay 17; compra de R$ 50,00 em 05 do mês
  // tx.invoiceId não é nulo; invoice.totalCents === 5000
it('mudar a data para depois do fechamento troca a fatura e recalcula as duas')
  // fatura antiga: totalCents === 0; nova: totalCents === 5000
it('excluir a compra zera o total da fatura')
it('editar um gasto manual até passar da meta gera o aviso da meta')
  // meta mensal de R$ 100,00, gasto de R$ 10,00 editado para R$ 150,00
  // existe notification com fingerprint `limit:<id>:<período>:t:100`
it('recategorizar para a categoria da meta gera o aviso')
it('falha na avaliação de metas não desfaz o lançamento')
```

- [ ] **Step 2:** `npx vitest run src/server/ingestion/transactions-changed.test.ts` → FAIL (os cinco primeiros).
- [ ] **Step 3:** implementar o módulo e trocar os chamadores. Ao final, fora de `transactions-changed.ts`, `pipeline.ts`, `jobs/registry.ts` e testes, ninguém chama `assignInvoices`, `recalculateInvoices` ou `evaluateSpendingLimitsSafely` diretamente (confira com grep). `commands/limits.ts` continua avaliando a própria meta ao criar/editar meta.
- [ ] **Step 4:** o mesmo teste → PASS; `npm run check` → 0 erros.
- [ ] **Step 5:** atualizar `docs/FUNCIONALIDADES.md` (onde fala de lançamentos manuais/pipeline) e commitar.

---

### M1-02: um módulo para emitir avisos (bugs 4 e 5)

**Files:**
- Create: `src/server/notifications/emit.ts`, `src/server/notifications/invoice-due.ts`, `src/server/notifications/consent-expiring.ts`, `src/server/notifications/unusual-expense.ts`, `src/server/notifications/sync-error.ts`, `src/server/notifications/system-alerts.ts`
- Modify: `src/server/limits/engine.ts` (fica só com metas), `src/server/recurrences/detector.ts` (dois inserts), `src/server/ingestion/sync.ts`, `src/server/jobs/registry.ts`, `src/server/commands/limits.ts`, `src/server/queries/notifications.ts` (só textos, se preciso)
- Test: `src/server/notifications/notifications.test.ts`; mover os testes de avisos de sistema que hoje estão em `limits/engine.test.ts`

**Interfaces:**
- Produces:

```ts
// emit.ts — único arquivo do projeto com insert(notifications)
export interface Notice {
  type: NotificationType;           // use o tipo do enum já existente
  title: string;
  message: string;
  actionUrl: string | null;
  entityType: string | null;        // mesmos tipos das colunas
  entityId: string | null;
  fingerprint: string;
}
/** Respeita as preferências, ignora repetidos e devolve quantos avisos novos foram gravados. */
export async function emitNotices(db: Db, notices: Notice[]): Promise<number>;

// cada detector só lê e devolve
export async function invoiceDueNotices(db: Db, today: string): Promise<Notice[]>;
export async function consentExpiringNotices(db: Db, today: string): Promise<Notice[]>;
export async function unusualExpenseNotices(db: Db, today: string, transactionIds?: string[]): Promise<Notice[]>;
export function syncErrorNotice(connection: { id: string; name: string }, today: string): Notice;

// system-alerts.ts
export async function evaluateSystemAlerts(db: Db, opts?: { transactionIds?: string[]; today?: string }): Promise<number>;
```

Fingerprints — **não mude nenhum** (senão o usuário recebe tudo de novo): `limit:{id}:{period}:t:{t}`, `limit:{id}:{period}:pace`, `invoice:{id}:due-soon:{dueDate}`, `conn:{id}:expiring:{today}`, `tx:{id}:unusual`, `recurrence:{id}:hike:{lastDate}`, `recurrence:{id}:missing:{YYYY-MM}`. Novo: `conn:{id}:sync-error:{today}`.

Comportamento:
- Fatura: `dueDate` entre hoje e hoje+3, inclusive, total > 0, status `open`/`closed`. Uma vez por fatura (o fingerprint já garante). Texto: `vence hoje`, `vence amanhã` ou `vence em N dias`, seguido da data como hoje. O total mostrado é o mesmo de hoje.
- Consentimento: a regra "no máximo uma vez a cada 7 dias" conta a partir de `today`, não de `Date.now()`.
- `sync_error`: emitido no `catch` de `syncConnection`, só quando a conexão **não** estava em `status: 'error'` antes. Título `Falha ao atualizar {nome}`; mensagem `Não foi possível buscar os lançamentos. Abra Conexões para ver o motivo.`; link `/conexoes`; entidade a própria conexão. Nunca inclua a mensagem de erro no aviso.
- Emitir o aviso não pode esconder o erro original da sincronização: se `emitNotices` falhar ali, registre no log e siga.
- `runJob`: chame `sendPendingPush(db)` também quando o job falha, sem trocar o erro original.
- Metas: a linha em `spendingLimitDispatches` continua sendo gravada mesmo com o tipo desativado (reativar não deve disparar avisos antigos).

- [ ] **Step 1: testes que falham.**

```ts
it.each([[0, 'vence hoje'], [1, 'vence amanhã'], [2, 'vence em 2 dias'], [3, 'vence em 3 dias']])(...)
it('não avisa fatura que vence em 4 dias nem a que venceu ontem')
it('avisar em dias seguidos gera um aviso só por fatura')
it('consentimento: respeita 7 dias contados a partir de today')   // today fixo no passado
it('sincronização que falha gera um sync_error; a segunda falha seguida não gera outro')
it('depois de voltar a funcionar, uma nova falha em outro dia gera outro aviso')
it('o aviso de sync_error não contém o texto do erro')
it('tipo desativado nas preferências não gera aviso')
```

- [ ] **Step 2:** `npx vitest run src/server/notifications` → FAIL.
- [ ] **Step 3:** implementar. `grep -rn "insert(notifications)" src --include=*.ts` só pode achar `emit.ts` e testes. `limits/engine.ts` deve ficar com menos de ~350 linhas.
- [ ] **Step 4:** testes PASS; `npm run check` → 0 erros.
- [ ] **Step 5:** `docs/FUNCIONALIDADES.md`: regra nova da fatura (0 a 3 dias) e o aviso de falha de conexão. Trocar "nos próximos 3 dias" onde ficar impreciso. Commit.

---

### M1-03: a razão é dona da junção, do regime e da soma (bug 3)

**Files:**
- Create: `src/server/ledger/select.ts`, `src/server/ledger/spent.ts`
- Modify: `src/server/ledger/index.ts`, `src/server/queries/base.ts`, `src/server/queries/{breakdown,crosstab,installments,merchant-history,monthly,summary,transaction-row,transactions,limits}.ts`, `src/server/home/{pace,cash-accounts}.ts`, `src/server/limits/engine.ts`
- Test: `src/server/ledger/spent.test.ts`, um caso novo no teste de `cash-accounts` (crie `src/server/home/cash-accounts.test.ts` se não existir)

**Interfaces:**
- Consumes: `effectiveDate`, `spendValue`, `incomeValue`, `parentCategories` (hoje em `queries/base.ts`), escopos de `ledger/scopes.ts`, `SpentRow`/`LimitCriteria`/`spentForLimit` de `limits/spent.ts`.
- Produces:

```ts
// ledger/select.ts — effectiveDate, spendValue, incomeValue e parentCategories passam a morar aqui
export type LedgerJoin = 'category' | 'parentCategory' | 'institution' | 'merchant';
/** Junta conta e fatura sempre; o resto só quando pedido. Ninguém mais escreve esses joins à mão. */
export function joinLedger<T extends PgSelect>(query: T, joins?: readonly LedgerJoin[]): T;

// ledger/spent.ts
export async function getSpentRows(db: Db, range: { from: string; to: string }): Promise<SpentRow[]>;
```

Regras:
- `getSpentRows` sai de `limits/engine.ts` e vai para `ledger/spent.ts`. `getLimitSpent` (o segundo cálculo, em SQL) é **apagado**: o aviso passa a usar `getSpentRows` + `spentForLimit`, o mesmo caminho da tela. Busque as linhas uma vez por período distinto, não uma vez por meta.
- A fórmula do ritmo (projeção e dia do estouro), hoje copiada em `limits/engine.ts` e `queries/limits.ts`, vira uma função pura `limitPace(...)` em `limits/spent.ts`, usada pelos dois.
- Não mude nenhum número além do bug 3. Os testes existentes de `queries/*` e `limits/*` são a rede de segurança: não altere as expectativas deles.
- Se a tipagem genérica do Drizzle não aceitar `joinLedger` numa consulta específica, prefira um ajuste local de tipo a `any`; explique no PR.
- Bug 3: em `home/cash-accounts.ts`, só o **fluxo do período** troca `txPosted` por `txNotProjected`. O histórico de saldo continua com `txPosted`.
- `getSpendingPace` hoje faz duas consultas iguais (mês atual e anterior): faça uma, com o intervalo dos dois meses, e separe em memória.

- [ ] **Step 1: testes que falham.**

```ts
// cash-accounts.test.ts
it('Gastos da conta inclui pendentes e bate com getBreakdown do mesmo período')
  // 1 gasto lançado de R$ 100,00 + 1 pendente de R$ 80,00 → 18000 nos dois
it('o saldo do dia não muda por causa do pendente')

// ledger/spent.test.ts
it('aviso e tela usam o mesmo gasto: categoria-mãe com subcategoria, estorno e lançamento dividido')
  // compara spentCents de getLimitsOverview com o valor na mensagem da notification
```

- [ ] **Step 2:** rodar os dois arquivos → o de `cash-accounts` FAIL. O segundo pode já passar: ele trava o comportamento antes da troca.
- [ ] **Step 3:** implementar. `grep -rn "leftJoin(invoices" src --include=*.ts` só pode achar `ledger/select.ts` e consultas que **partem** da fatura (não do lançamento); liste as que sobrarem no PR.
- [ ] **Step 4:** `npm run check` → 0 erros, sem mudar expectativas antigas.
- [ ] **Step 5:** `docs/CONTRATOS.md`: se ele cita `queries/base.ts` como dono dessas funções, atualize e registre no log. Commit.

---

### M1-04: painel de gastos que busca os próprios dados

**Files:**
- Create: `src/components/spending/spending-panel.tsx`
- Modify: `src/components/home/tabs/{account-tab,cards-tab,overview-tab}.tsx`, `src/app/(app)/analise/page.tsx` (só onde monta a rosca)
- Test: nenhum teste novo; os e2e existentes de `dashboard` e `analise` são a rede de segurança

**Interfaces:**
- Produces:

```tsx
export interface SpendingPanelProps {
  title: string;
  description?: string;
  filters: TransactionFilters;       // já com as contas da aba
  mode: 'categoria' | 'forma';       // valor de ?rosca=
  linkOptions?: LinkOptions;         // o tipo que a rosca já usa
}
/** Server Component: já traz o próprio Suspense e o esqueleto. */
export function SpendingPanel(props: SpendingPanelProps): JSX.Element;
```

Regras:
- `categoryDimensionFor`, as duas chamadas a `getBreakdown`, o total e o `next/dynamic` da rosca ficam dentro do painel. Quem usa passa só filtros e título.
- O total usado nas porcentagens precisa ser igual ao de hoje em cada tela.
- `overview-tab` monta a rosca duas vezes (celular e desktop). Monte uma vez só e resolva a posição com CSS grid, sem consulta duplicada. Se `PaymentMethodBars` usa os mesmos dados, ele entra no painel ou recebe os dados do mesmo lugar: nada de repetir `getBreakdown`.
- Tire os `Suspense` em volta de dados que já foram aguardados. A página não deve mais aguardar os dados da rosca antes de enviar o resto.
- Nada muda no visual nem nos links.

- [ ] **Step 1:** `npm run db:reset`, subir o app em porta livre e salvar capturas de `/`, `/?aba=...` (as três abas) e `/analise` em 390 px e 1440 px.
- [ ] **Step 2:** criar o painel e trocar os quatro usos.
- [ ] **Step 3:** comparar com as capturas: mesmos números, mesmas posições.
- [ ] **Step 4:** `npm run check` → 0 erros; `npx playwright test tests/e2e/dashboard.spec.ts tests/e2e/analise.spec.ts` → PASS.
- [ ] **Step 5:** commit.

---

### M1-05: peças comuns dos formulários

**Files:**
- Create: `src/components/forms/money-input.tsx`, `src/components/forms/select-field.tsx`, `src/components/forms/form-field.tsx`, `src/components/forms/use-form-action.ts`
- Modify: `src/components/limits/spending-limit-dialog.tsx`, `src/components/recurrences/recurrence-dialog.tsx`, `src/components/investments/manual-holding-dialog.tsx`, `src/components/manual/manual-transaction-dialog.tsx`; também `manual-account-dialog.tsx` e `investment-tx-dialog.tsx` onde a troca for direta
- Test: nenhum teste novo; e2e existentes de `limites`, `manual` e investimentos

**Interfaces:**
- Produces:

```tsx
export function MoneyInput(props: React.ComponentProps<typeof Input>): JSX.Element;
/** <select> nativo com o estilo que hoje está copiado em `selectClass`. */
export function SelectField(props: React.ComponentProps<'select'>): JSX.Element;
/** Rótulo + controle + erro, com htmlFor, aria-invalid e aria-describedby ligados. */
export function FormField(props: {
  id: string; label: string; error?: string; hint?: string; children: React.ReactElement;
}): JSX.Element;

export function useFormAction<T>(opts: {
  action: () => Promise<{ ok: true; data?: T } | { ok: false; error: string }>; // alinhe ao tipo de retorno que as actions já usam
  validate: () => Record<string, string>;   // vazio = válido
  successMessage: string;
  onSuccess?: (data?: T) => void;
}): { errors: Record<string, string>; clearError: (field: string) => void; pending: boolean; submit: () => void };
```

Regras:
- Os quatro formulários grandes ficam com menos de ~300 linhas. Se passar, extraia uma seção de campos, não um utilitário genérico.
- `manual-transaction-dialog` passa a mostrar erro de campo ao lado do campo (hoje só aparece um aviso flutuante). Mantém "Salvar e adicionar outro" (`keepOpen`).
- Foco no primeiro campo com erro ao tentar salvar.
- Não mude rótulos, `data-testid`, ordem dos campos nem o que é enviado às actions.
- `selectClass` não pode sobrar definido em nenhum dos arquivos.

- [ ] **Step 1:** criar as peças e trocar `spending-limit-dialog`; `npm run typecheck` → 0 erros; commit.
- [ ] **Step 2:** trocar `recurrence-dialog`; commit.
- [ ] **Step 3:** trocar `manual-holding-dialog` e `investment-tx-dialog`; commit.
- [ ] **Step 4:** trocar `manual-transaction-dialog` e `manual-account-dialog`; commit.
- [ ] **Step 5:** `npm run check` → 0 erros; e2e de limites, manual e investimentos → PASS.
