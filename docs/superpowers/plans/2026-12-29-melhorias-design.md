# Melhorias de design (M2) — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** fazer cada cor ter um significado só e deixar Início, Transações, Contas e Limites mais diretas, principalmente no celular.

**Architecture:** primeiro os tokens (cores e cantos) em `globals.css` e a troca das classes soltas; depois uma tela por PR, usando só os tokens. Sem mudança de schema nem de regra de negócio.

**Tech Stack:** Next.js App Router, React 19, Tailwind v4, shadcn/ui, Recharts, Playwright.

**Spec:** este arquivo. Os números medidos vieram da revisão feita com os dados fictícios de 29/12/2026.

## Global Constraints

- Valem as Global Constraints de `2026-12-29-melhorias-codigo.md`.
- Não remover a tabela categoria × forma (`CrosstabTable`) da Análise.
- Manter todos os `data-testid`, parâmetros de URL e textos usados em `tests/e2e/*`; se um texto precisar mudar, atualize o e2e no mesmo commit.
- `<Money>` continua sensível (modo privacidade) nos totais. As regras `data-sensitive` e `data-sensitive-axis` não mudam.
- Estado nunca só por cor: sempre com texto ou ícone.
- Conferir cada tela em 390 px e 1440 px, nos temas claro e escuro. No celular, área de toque de pelo menos 44 × 44 px (pode ser maior que o desenho visível).
- Frases em caixa normal; sem rótulo em maiúsculas espaçadas.
- Nenhum e2e novo além do indicado.

## Ordem

Empilhadas: `M2-01` nasce de `m1/04-painel-gastos`; cada uma das seguintes nasce da anterior.

| ID | Branch | Base |
|---|---|---|
| M2-01 | `m2/01-cores-cantos` | `m1/04-painel-gastos` |
| M2-02 | `m2/02-inicio-analise` | `m2/01-cores-cantos` |
| M2-03 | `m2/03-transacoes-celular` | `m2/02-inicio-analise` |
| M2-04 | `m2/04-limites` | `m2/03-transacoes-celular` |

## Review Focus

- Nome de estabelecimento muito longo no celular: quebra em até 2 linhas, não empurra o valor para fora da tela (M2-03).
- Toque no botão de categoria de um lançamento sem categoria: abre a categoria, não o detalhe por trás (M2-03).
- Nenhuma conta vence logo depois da virada do mês: a frase não aparece, em vez de "R$ 0,00 vencem até…" (M2-02).
- Meta estourada mas soma geral abaixo de 80%: a barra do Início mostra o estado da pior meta (M2-04).
- Tema escuro: texto sobre o botão principal continua legível (M2-01).

---

### M2-01: quatro cores com nome, uma cor de marca, dois cantos

**Files:**
- Modify: `src/app/globals.css`, `src/components/charts/palette.ts`, e os ~48 arquivos `.tsx` com classes `*-red-*`, `*-rose-*`, `*-amber-*`, `*-orange-*`, `*-emerald-*`, `*-blue-*`
- Exceto os formulários da tarefa M1-05 (`spending-limit-dialog`, `recurrence-dialog`, `manual-holding-dialog`, `manual-transaction-dialog`, `manual-account-dialog`, `investment-tx-dialog`) e os arquivos que o PR #105 apaga: outro PR mexe neles.

**Interfaces:**
- Produces: utilitários `text-positive`, `bg-positive/10`, `text-negative`, `text-warning` etc. (via `@theme inline`), usados pelas tarefas seguintes.

Valores (contraste de texto já medido: ≥ 5,4:1 no claro sobre branco e ≥ 6,7:1 no escuro sobre o cartão):

| Token | Claro | Escuro | Significa só |
|---|---|---|---|
| `--primary` | `oklch(0.43 0.07 215)` | `oklch(0.8 0.085 210)` | ação principal e item ativo |
| `--primary-foreground` | `oklch(0.985 0 0)` | `oklch(0.205 0 0)` | texto sobre a marca |
| `--positive` | `oklch(0.5 0.11 155)` | `oklch(0.78 0.13 155)` | dinheiro que entrou, tudo certo |
| `--negative` | `oklch(0.52 0.2 25)` | `oklch(0.72 0.17 25)` | passou do limite, falhou, venceu |
| `--warning` | `oklch(0.53 0.115 70)` | `oklch(0.82 0.13 80)` | precisa de atenção |

- `--ring`, `--sidebar-primary` e `--sidebar-ring` seguem a marca nos dois temas (hoje o escuro tem um azul próprio em `--sidebar-primary`).
- `--destructive` continua existindo só para ação de apagar e erro de campo.
- Neutro é `foreground`/`muted-foreground`. Azul "informativo" vira neutro: `bg-muted text-foreground` (ex.: selo "aberta" de fatura, "sincronizando").
- Mapa: `emerald → positive`, `red|rose → negative`, `amber|orange → warning`, `blue → neutro`. Fundo suave: `/10`; borda: `/30`. Remova o par `dark:` que sobrar. Antes de trocar, pergunte o que a cor quer dizer ali: gasto comum **não** é `negative`, é neutro.
- `bg-primary` usado como preenchimento de barra ou gráfico, e não como ação/item ativo: use `bg-foreground/80` ou a cor de estado. A linha do mês atual no gráfico de ritmo pode continuar com a marca.
- Cores de categoria, instituição e as classes de investimento não mudam.
- Cantos: `--radius-sm`, `--radius-md`, `--radius-lg` = `0.5rem` (botões, campos, selos retangulares) e `--radius-xl`…`--radius-4xl` = `0.75rem` (blocos). Bloco (`Card`, seção com borda) usa `rounded-xl`; controle usa `rounded-md`; `rounded-full` só em avatar, etiqueta redonda e barra de progresso. Troque `rounded-2xl`, `rounded-4xl` e `rounded` solto por um desses.
- Formas de pagamento (`PAYMENT_METHOD_COLORS`) viram tons de uma cor só; a cor viva fica para categoria. Sequência já validada nos dois temas: cartão à vista `#005766`, parcelado `#29889c`, Pix `#4ca0b3`, débito `#0e6f81`, boleto `#76b7c6`; TED, dinheiro, débito automático, tarifa e outros = `NEUTRAL_COLOR`. Onde duas formas aparecem juntas precisa haver nome escrito ao lado (já há legenda e rótulos; confira a rosca e as barras) e 2 px de separação entre fatias.

- [ ] **Step 1:** capturas "antes" das telas `/`, `/transacoes`, `/analise`, `/contas`, `/faturas`, `/limites`, `/conexoes`, `/notificacoes` em 390 e 1440, claro e escuro.
- [ ] **Step 2:** tokens em `globals.css`; `npm run build` compila as classes novas; commit.
- [ ] **Step 3:** trocar as classes, em commits por pasta. Fora das exceções, `grep -rnE "(text|bg|border|ring|fill|stroke)-(red|rose|amber|orange|emerald|blue)-[0-9]" src --include=*.tsx` não acha nada.
- [ ] **Step 4:** paleta das formas de pagamento; atualizar o comentário do arquivo; commit.
- [ ] **Step 5:** capturas "depois" e comparação: nenhum texto ilegível, nenhum selo sem fundo. `npm run check` → 0 erros.

---

### M2-02: Início, Contas e Análise

**Files:**
- Modify: `src/server/home/free-to-spend.ts`, `src/components/home/account/balance-hero.tsx`, `src/components/home/tabs/overview-tab.tsx`, `src/components/home/overview/pace-chart.tsx`, `src/app/(app)/contas/page.tsx`, `src/components/accounts/card-account-row.tsx`, `src/app/(app)/analise/page.tsx`
- Test: `src/server/home/free-to-spend.test.ts`

**Interfaces:**
- Produces: `FreeToSpend` ganha `dueAfter: { totalCents: number; untilDate: string } | null`.

Comportamento:
- `dueAfter`: soma das faturas não pagas e das despesas fixas que vencem nos **7 dias depois** de `untilDate`; `untilDate` é a data do último vencimento encontrado. `null` se não houver nenhuma. Receitas não entram. **Não** muda `freeCents` nem `events` (o gráfico de previsão usa `events`).
- Na tela, logo abaixo do valor livre: `R$ 941,16 vencem até 05/01`. Texto neutro, sem cor de alerta. Se a soma for maior que o valor livre, use `text-warning` e acrescente ` e passam do que está livre`.
- Rótulo "Faturas abertas" → "Faturas a pagar" (Início e Contas).
- Visão geral: a mesma comparação com o mês passado aparece no quadro "Gastos" e no gráfico de ritmo. Deixe só no gráfico; no quadro, a dica passa a ser a média por dia (`R$ 123,45 por dia`), calculada com os dias já passados do período. Se o período for futuro ou de zero dias, sem dica.
- Gráfico de ritmo: `YAxis width={72}` e margem esquerda `0`, como em `charts/monthly-chart.tsx:66`. Hoje o rótulo sai cortado. Linha do mês anterior com `var(--muted-foreground)` em vez de `#9CA3AF`.
- Mesmo corte de rótulo em mais três gráficos: `YAxis width={72}` em `src/components/merchants/monthly-spend-bars.tsx`, `src/components/cashflow/cashflow-projection-chart.tsx` (o corte esconde o sinal de menos) e `src/components/net-worth/net-worth-evolution-chart.tsx`, com a margem esquerda em `0`.
- Contas, celular: a linha do cartão mostra `Fecha dia 10, vence 17/01` inteira. O nome do banco sai do subtítulo (já aparece no logo; mantenha-o no `aria-label`).
- Contas: o espaço entre "Contas" e "Cartões" no celular cai de 64 px para 24 px. A causa é a primeira coluna vazia da grade mais `space-y-8`: não desenhe a coluna quando ela não tem conteúdo.
- Análise: a cor viva fica só para categoria. Barras de variação e de evolução usam os tokens de estado apenas quando significam melhor/pior.

- [ ] **Step 1: teste que falha.**

```ts
it('dueAfter soma só o que vence nos 7 dias depois do fim do mês')
  // hoje 2026-12-29: fatura de 94116 em 2027-01-05, fatura de 50000 em 2027-01-08,
  // despesa fixa de 10000 em 2027-01-02, salário em 2027-01-05
  // dueAfter → { totalCents: 104116, untilDate: '2027-01-05' }; freeCents igual ao de antes
it('dueAfter é null sem vencimentos na janela')
```

- [ ] **Step 2:** `npx vitest run src/server/home/free-to-spend.test.ts` → FAIL.
- [ ] **Step 3:** implementar e rodar de novo → PASS; commit.
- [ ] **Step 4:** ajustes das telas, um commit por tela, com captura em 390 e 1440.
- [ ] **Step 5:** `npm run check` → 0 erros; e2e `dashboard`, `accounts-connections`, `analise` → PASS.

---

### M2-03: Transações no celular

**Files:**
- Modify: `src/app/(app)/transacoes/page.tsx`, `src/components/transactions/{transaction-row,transaction-list,day-group,category-cell,transactions-summary,transactions-filter-bar,export-button}.tsx`, `src/components/manual/manual-transaction-dialog.tsx` (só o botão que abre)

```
Antes: 1º lançamento a 294 px do topo      Depois: até ~210 px
┌──────────────────────────┐               ┌──────────────────────────┐
│ Transações               │               │ Transações       [⭳] [+] │
│ [+] [Exportar]           │               │ [buscar…      ] [Filtros]│
│ [buscar…      ] [Filtros]│               │ 128 lançamentos −R$ 3.210│
│ resumo                   │               │ Hoje            −R$ 86,40│
│ Hoje  Total do dia: …    │               │ Padaria Pão Quente       │
│ Padaria Pão Qu…          │               │ Alimentação     −R$ 18,90│
└──────────────────────────┘               └──────────────────────────┘
```

Comportamento (abaixo de `md`; no desktop a tabela não muda, salvo onde dito):
- Ações na linha do título. O "+" tem `aria-label="Nova transação"` e o de exportar `aria-label="Exportar"`, com 44 × 44 px de toque.
- Nome completo, em até 2 linhas (`line-clamp-2`), sem reticências na primeira linha. O valor fica alinhado à direita e não quebra.
- A linha inteira é o alvo. Lançamento **sem categoria**: tocar na linha abre o seletor de categoria. Com categoria: abre o detalhe, como hoje. No lançamento sem categoria, o detalhe fica acessível por um botão "Detalhes" de 44 px na própria linha.
- Cabeçalho do dia: só a data e o total, sem "Total do dia:" (mantenha para leitor de tela com `sr-only`). Vale também no desktop.
- "Clique para ver" some no celular; no desktop pode ficar.
- Botão "Filtros" e etiquetas de filtro com 44 px de toque.
- Teclado: linha focável, Enter faz o mesmo que o toque, foco visível.
- `day-group.tsx` reserva 480 px fixos por dia fora da tela (`contain-intrinsic-size`), e um dia com 1 lançamento ocupa cerca de 90 px. Estimar pelo número de lançamentos do dia (cabeçalho + n × altura média da linha), mantendo `auto` e `content-visibility`, para a rolagem não saltar.

- [ ] **Step 1:** medir o "antes" em 390 px: posição do primeiro lançamento e altura dos alvos de toque.
- [ ] **Step 2:** cabeçalho e filtros; commit.
- [ ] **Step 3:** linha e cabeçalho do dia; commit.
- [ ] **Step 4:** medir o "depois": primeiro lançamento ≤ 220 px sem filtros ativos; nenhum alvo de toque < 44 px na lista e na barra. Testar com um nome de 60 caracteres.
- [ ] **Step 5:** `npm run check` → 0 erros; e2e `transacoes`, `transacoes-split`, `transacoes-detalhamento`, `manual`, `filters` → PASS.

---

### M2-04: Limites e metas, uma linha por meta

**Files:**
- Create: `src/components/limits/limit-row.tsx`
- Modify: `src/components/limits/limits-view.tsx`, `src/components/home/overview/limits-summary-card.tsx`, `src/server/home/limits-summary.ts`
- Delete: `src/components/limits/limit-card.tsx` (substituído pela linha)
- Test: `src/server/home/limits-summary.test.ts`

**Interfaces:**
- Consumes: `SpendingLimitRow`, `limitStatus`, `getLimitsOverview` (já ordena ativas primeiro e por percentual decrescente).
- Produces: `MonthlyLimitsSummary` ganha `worstStatus`, do mesmo tipo que `limitStatus` devolve.

```
Metas de dezembro (01/12 a 31/12)
Restaurantes            passou R$ 84,20   ⋮
██████████████████████  R$ 484,20 de R$ 400,00
Mercado                 restam R$ 112,00  ⋮
███████████████░░░░░░░  R$ 688,00 de R$ 800,00   No ritmo atual, passa dia 27
```

Comportamento:
- Lista única em um bloco com divisórias, mais crítica primeiro. Nada de grade de cartões.
- Cada linha: nome, `passou R$ X` ou `restam R$ X` (o texto mais forte da linha), barra, `gasto de limite`, aviso de ritmo quando existir. O percentual vai no `aria-valuenow` da barra, não como mais um número na tela.
- Período uma vez só, no título do grupo. Metas com períodos diferentes (mensal, semanal, anual) formam grupos, cada um com seu título; o grupo da meta mais crítica vem primeiro.
- Barra e texto do estado: `negative` quando passou, `warning` a partir do aviso configurado, neutro no resto. A barra para em 100%.
- Menu Editar/Pausar/Excluir e "Ver transações" continuam, dentro do menu; a linha inteira leva às transações. `data-testid="limit-card-{id}"` fica na linha.
- Os 4 quadros do topo continuam (os e2e dependem dos `data-testid`), em uma faixa compacta de no máximo 2 linhas no celular.
- Metas pausadas: na aba própria, sem barra colorida.
- Início: a cor da barra geral e o texto seguem `worstStatus`, não o percentual somado. Com alguma meta estourada, o texto diz quantas: `1 meta passou do limite`.

- [ ] **Step 1: teste que falha.**

```ts
it('worstStatus segue a pior meta, não a soma')
  // meta A 120% de R$ 100,00; meta B 10% de R$ 1.000,00 → soma 20%; worstStatus = o estado de "passou"
```

- [ ] **Step 2:** `npx vitest run src/server/home/limits-summary.test.ts` → FAIL.
- [ ] **Step 3:** implementar no resumo e no cartão do Início → PASS; commit.
- [ ] **Step 4:** `limit-row.tsx` e a lista agrupada; apagar `limit-card.tsx`; commit.
- [ ] **Step 5:** `npm run check` → 0 erros; e2e `limites` e `dashboard` → PASS; capturas em 390 e 1440; `docs/FUNCIONALIDADES.md` atualizado para as quatro tarefas M2.
