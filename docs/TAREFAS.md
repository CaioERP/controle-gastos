# Quadro de Tarefas

> **Fonte única de status.** Editado **somente na branch `main`** — ver `AGENTS.md` §2.
> Especificação detalhada de cada tarefa nos arquivos da coluna **Spec**.
> **Última atualização:** 2026-12-30 (Fase 8: valores corretos e fluxo de trabalho).
>
> **Situação atual:** o app está instalado no PC do usuário desde 2026-12-29, com PostgreSQL ([`LOCAL.md`](./LOCAL.md)). O acesso pelo Tailscale Serve (HTTPS) também está ativo. Fases 0 a 6.2 concluídas. O que já existe está em [`FUNCIONALIDADES.md`](./FUNCIONALIDADES.md). Falta testar o PWA e o push no celular de verdade.

**Legenda:** ⬜ livre · 🟡 em andamento (quem) · 🔴 bloqueada (motivo em Pendências) · ✅ concluída · ⏸️ fora do escopo por enquanto

**Para começar uma tarefa:** status ⬜ e todas as dependências ✅. Tarefas `H-*` são do usuário. A coluna "Agente" e os prefixos `A`/`B` dos IDs são da divisão antiga e não limitam quem faz.

---

## Tarefas do usuário

| ID | Tarefa | Necessária para | Status |
|---|---|---|---|
| H-01 | Criar conta no Meu Pluggy e conectar Nubank, Itaú e Mercado Pago | F0-07 | ⬜ |
| H-02 | Criar aplicação no dashboard da Pluggy; colocar `PLUGGY_CLIENT_ID`/`PLUGGY_CLIENT_SECRET` no `.env.local` | F0-07 | ✅ (chaves em uso no app instalado) |
| H-03 | Criar chave da Claude API; colocar `ANTHROPIC_API_KEY` no `.env.local` | — | ⏸️ adiada: IA fora do escopo por enquanto (decisão do usuário, 2026-10-20) |
| H-04 | Exportar 1 fatura e 1 extrato de cada banco (PDF/CSV/OFX) para `.data/samples/` | Fase 2 | ⬜ |
| H-05 | Conectar Inter/PagBank no Meu Pluggy quando abrir as contas | — | ⬜ |
| H-06 | Informar a senha do PostgreSQL e a senha nova do app, confirmar o aviso de administrador do Windows e instalar o Tailscale no celular (passo a passo em `docs/LOCAL.md`) | PR #107 | ✅ 2026-12-29 |
| H-07 | Revisar a fila de categorização nas primeiras semanas | Após M1 | ⬜ |

---

## Fase 6 — Mobile e início · specs: [`tarefas/fase-6-dados.md`](./tarefas/fase-6-dados.md) e [`tarefas/fase-6-interface.md`](./tarefas/fase-6-interface.md)

> Decidida com o usuário em 2026-10-21 (resumo em `fase-6-interface.md`, seção "Decisões"): Início com abas Conta | Cartões | Visão geral, "Precisa de você", "Livre para gastar", card de metas, roscas com toggle, barra de navegação inferior, PWA e push.

```
            Agente A (Dados)                          Agente B (Interface)
Onda 1   A6-01 metas + "precisa de você"          │  B6-02 rosca/barras · B6-06 barra inferior · B6-07 PWA
         A6-02 ritmo + livre para gastar          │
Onda 2   A6-03 dados da aba Conta                 │  B6-01 estrutura do Início (precisa A6-01)
         A6-04 push (dados; commit contract:)     │  B6-04 aba Cartões
Onda 3                                            │  B6-05 Visão geral · B6-03 aba Conta (vira a padrão)
Onda 4                                            │  B6-08 push (interface)
```

| ID | Tarefa | Agente | Depende de | Status |
|---|---|---|---|---|
| A6-01 | Resumo das metas mensais (card de metas) e itens de "Precisa de você" (`src/server/home/`) | A | — | ✅ (#77) |
| A6-02 | Ritmo de gastos do mês e "Livre para gastar" | A | — | ✅ (#80) |
| A6-03 | Dados da aba Conta: saldo diário reconstruído (90 dias), previsão até o fim do mês, entradas e saídas | A | A6-02 | ✅ (#81) |
| A6-04 | Notificações push, dados: `push_subscriptions`, chaves VAPID, envio com `web-push` depois dos jobs | A | — | ✅ (#83) |
| B6-01 | Estrutura do Início: abas na URL, faixa "Precisa de você", filtros enxutos, título "Início" | B | A6-01 | ✅ (#84) |
| B6-02 | Rosca e barras com toggle Categoria / Forma de pagamento; detalhe de "Outras"; legenda curta no celular | B | — | ✅ (#78) |
| B6-03 | Aba Conta (passa a ser a aba padrão) | B | A6-02, A6-03, B6-01, B6-02 | ✅ (#87) |
| B6-04 | Aba Cartões | B | B6-01, B6-02 | ✅ (#85) |
| B6-05 | Aba Visão geral: gráfico de ritmo, card de metas, versão do celular, metas nas fixtures | B | A6-01, A6-02, B6-01, B6-02 | ✅ (#86) |
| B6-06 | Barra de navegação inferior no celular (substitui o ☰) | B | — | ✅ (#79) |
| B6-07 | PWA: manifest, ícones, service worker só com a tela "Sem conexão" | B | — | ✅ (#82) |
| B6-08 | Notificações push, interface: ativar por aparelho, coluna Push nas preferências, eventos no service worker | B | A6-04, B6-07 | ✅ (#88) |

## Fase 6.1 — Ajustes de uso · spec: [`tarefas/fase-6-ajustes.md`](./tarefas/fase-6-ajustes.md)

> Pedidos do usuário em 2026-10-23 (resumo em `fase-6-ajustes.md`, seção "Decisões"): horário das transações, parcelas por cartão, Contas no centro da barra inferior com a Revisão no menu, matriz da Análise legível no celular e ranking de lojas com "Mostrar mais".

```
            Agente A (Dados)                          Agente B (Interface)
Onda 1   A6-05 horário das transações             │  B6-10 parcelas por cartão · B6-11 barra inferior
         (commit contract: antes)                 │  B6-12 Análise no celular
Onda 2                                            │  B6-09 data e horário na tela (precisa A6-05)
```

| ID | Tarefa | Agente | Depende de | Status |
|---|---|---|---|---|
| A6-05 | Horário das transações: coluna `transactions.occurred_at` (contract:), Pluggy e OFX, backfill | A | — | ✅ (#89) |
| B6-09 | Data e horário na lista, no detalhe e nas últimas transações da aba Conta | B | A6-05 | ✅ (#89) |
| B6-10 | Parcelas futuras por cartão: seletor na aba Cartões; nome do cartão no toggle da tela Faturas | B | — | ✅ (#89) |
| B6-11 | Barra inferior: Contas no centro, Revisão no menu "Mais" (badge no Mais) | B | — | ✅ (#89) |
| B6-12 | Análise no celular: matriz categoria × forma em lista; ranking de lojas com 5 e "Mostrar mais" | B | — | ✅ (#89) |

## Fase 6.2 — Refinamento visual + backend · specs: [`tarefas/fase-6-2-visual.md`](./tarefas/fase-6-2-visual.md) e [`tarefas/fase-6-2-backend.md`](./tarefas/fase-6-2-backend.md)

> Aprovada pelo usuário em 2026-10-24 a partir do canvas de design (maquetes em `docs/design/fase-6-2/`). Direção "livro-caixa calmo": vermelho só para alerta, menos molduras (faixa de números no lugar de 4 cartões), linha de transação compacta, Início com "Livre para gastar" em destaque, Contas por tipo, Análise por seções. No desktop, a tabela categoria × forma de pagamento continua visível na Análise. Em paralelo, o Agente A fortalece o backend (avaliação de arquitetura de 2026-10-24): regra única de transações, mesclagem única da R9, resumo de contas em cache, actions sem acesso direto ao banco e falhas de job visíveis. Desempenho (medido em 2026-10-24): o app fica de 5 a 60 vezes mais lento em `npm run dev`; para o dia a dia use `npm run build && npm start` (README). A6-11 e B6-21 cuidam do que pesa mesmo em produção.

```
            Agente A (Dados)                          Agente B (Interface)
Onda 1   A6-06 resumo de contas em cache          │  B6-13 fundação (Money tone, StatStrip, Section, cabeçalhos, barra inferior)
         A6-07 livro-razão (regra única)          │
Onda 2   A6-08 mesclagem única (R9)               │  B6-19 rosca · B6-14 Transações · B6-16 Contas · B6-17 Análise · B6-18 demais
         A6-09 comandos de alternar               │
Onda 3   A6-10 falhas visíveis · A6-11 desempenho │  B6-15 Início (precisa B6-14, B6-19 e A6-06) · B6-20 estabelecimentos · B6-21 resposta imediata
```

| ID | Tarefa | Agente | Depende de | Status |
|---|---|---|---|---|
| B6-13 | Fundação: `<Money tone="flow">`, `StatStrip`, `Section`, `SectionCard` leve, `PageHeader` novo, título da tela na barra do celular, privacidade/tema no Mais, barra inferior alinhada | B | — | ✅ (PR #91) |
| B6-14 | Linha de transação compacta (avatar da categoria, "Total do dia") e página Transações (busca + filtros numa linha, ⋯ Exportar, resumo; filtros em Sheet no celular) | B | B6-13 | ✅ (PR #96) |
| B6-15 | Início: abas + período numa linha, "Precisa de você" em chips, herói "Livre para gastar", saldo sem eixo Y, fluxo em linha, desktop em 2 colunas; Cartões e Visão geral no estilo novo | B | B6-13, B6-14, B6-19, A6-06 | ✅ (PR #102) |
| B6-16 | Contas e cartões: faixa de 4 números, listas por tipo, cartão em linha com barra de limite, desktop em 2 colunas | B | B6-13 | ✅ (PR #98) |
| B6-17 | Análise por seções (`secao`): Categorias com lista + barra por forma, total e "o que mais mudou"; tabela categoria × forma mantida no desktop | B | B6-13 | ✅ (PR #99) |
| B6-18 | Demais páginas: Faturas, Revisão, Limites, Assinaturas, Projeção, Investimentos, Patrimônio, Categorias, Conexões, Importar, Notificações | B | B6-13 | ✅ (PR #100) |
| B6-19 | Rosca com interface profunda: `toDonutSlices` puro e `BreakdownDonut` recebendo itens brutos (fim das 13 cópias nas abas) | B | B6-13 | ✅ (PR #94) |
| B6-20 | Histórico por estabelecimento: páginas `/estabelecimentos` e `/estabelecimentos/[id]` (12 meses, por mês, formas de pagamento, histórico), filtro `estab` (contract: `merchantIds`) e links em todo lugar onde aparece um estabelecimento | B | B6-13, B6-14 | ✅ (PR #103) |
| B6-21 | Resposta imediata: toggle da rosca sem ida ao servidor, sinal de carregando em filtros e abas (`useTransition`/`useLinkStatus`), streaming com `Suspense` e esqueletos, gráficos abaixo da dobra com `next/dynamic` | B | B6-13 | ✅ (PR #104) |
| A6-06 | Resumo de contas uma vez por requisição (`getRequestAccountsOverview` com `cache`); funções do Início aceitam `overview` | A | — | ✅ (PR #90) |
| A6-07 | Livro-razão `src/server/ledger/`: recortes nomeados (`txLive`, `txPosted`…) usados por toda consulta; corrige busca, contagem da revisão e itens de fatura com mães divididas | A | — | ✅ (PR #92) |
| A6-08 | Mesclagem única (R9): `mergeIncoming` puro usado por `persist` e `dedupe` | A | — | ✅ (PR #93) |
| A6-09 | Comandos `setSpendingLimitActive` e `setRecurrenceStatus` (contract:); actions sem acesso direto ao banco | A | — | ✅ (PR #95) |
| A6-10 | Falhas visíveis: `logServerError` com redação de segredos; job com falha recente no "Precisa de você" | A | — | ✅ (PR #97) |
| A6-11 | Leituras mais rápidas: sugestões de orçamento só na página de Limites, gasto das metas em lote (fim do N+1), duas consultas mais caras da Visão geral; metas de tempo no build de produção | A | A6-06 | ✅ (PR #101) |

---

## Fase 0 — Fundação · spec: [`tarefas/fase-0.md`](./tarefas/fase-0.md)

| ID | Tarefa | Agente | Depende de | Status |
|---|---|---|---|---|
| F0-01 | Criar projeto, ferramentas, Git e worktrees | A | — | ✅ |
| F0-02 | Banco de dados: Drizzle + PGlite, migrate, helper de testes | A | F0-01 | ✅ |
| F0-03 | Contratos: schema, enums, domínio, seed, stubs de comandos | A | F0-02 | ✅ |
| F0-04 | Gerador de dados fictícios realistas | B | F0-03 | ✅ |
| F0-05 | Layout base: navegação, tema, componentes, formatadores | B | F0-01 | ✅ |
| F0-06 | Autenticação por senha única | B | F0-05 | ✅ |
| F0-07 | Teste do Meu Pluggy e fixtures anonimizadas | A | F0-01, H-01, H-02 | ⬜ |

## Fase 1 — MVP · Trilha Dados · spec: [`tarefas/fase-1-dados.md`](./tarefas/fase-1-dados.md)

| ID | Tarefa | Agente | Depende de | Status |
|---|---|---|---|---|
| A1-01 | Cliente Pluggy, rota de connect token e comando `registerConnection` | A | F0-03, F0-07 | ✅ (PR #33) |
| A1-02 | Normalizador de transações Pluggy | A | F0-03, F0-07 | ✅ (PR #34) |
| A1-03 | Motor de sincronização | A | A1-01, A1-02 | ✅ (PR #35) |
| A1-04 | Faturas e parcelas futuras | A | A1-03 | ✅ (PR #36) |
| A1-05 | Natureza: transferências internas e pagamento de fatura | A | A1-03 | ✅ (PR #37) |
| A1-06 | Categorização determinística (regras, memória, mapa da fonte) | A | F0-03 | ✅ |
| A1-07 | Categorização por IA (Claude) | A | A1-06, H-03 | ⏸️ retirada pela A1-10 (PR #56); para restaurar, ver MELHORIAS #16 |
| A1-08 | Comandos completos (recategorizar com aprendizado etc.) | A | A1-06 | ✅ (PRs #20, #38) |
| A1-09 | Jobs e agendamento | A | A1-03, A1-07 | ✅ (PR #39) |
| A1-10 | Retirar a integração com a Claude API (categorização por IA e PDF via IA) | A | — | ✅ (PR #56) |

## Fase 1 — MVP · Trilha Interface · spec: [`tarefas/fase-1-interface.md`](./tarefas/fase-1-interface.md)

| ID | Tarefa | Agente | Depende de | Status |
|---|---|---|---|---|
| B1-01 | Consultas de agregação | B | F0-04 | ✅ |
| B1-02 | Consultas de listagem | B | F0-04 | ✅ |
| B1-03 | Filtros na URL, barra de filtros e seletor de visão | B | F0-05, B1-02 | ✅ |
| B1-04 | Dashboard | B | B1-01, B1-03 | ✅ |
| B1-05 | Tela de transações | B | B1-02, B1-03 | ✅ |
| B1-06 | Telas de contas, cartões e conexões | B | B1-02 (widget Pluggy real: A1-01) | ✅ |
| B1-07 | Tela de faturas | B | B1-02 | ✅ |
| B1-08 | Tela de análise (tipo × categoria) | B | B1-01, B1-03 | ✅ |
| B1-09 | Tela de categorias e regras | B | B1-02 | ✅ |
| B1-10 | Fila de revisão | B | B1-05 | ✅ |
| B1-11 | Links de detalhamento com contas fora dos totais | B | B1-04, B1-08 | ✅ |

## Fase 1 — Integração

| ID | Tarefa | Agente | Depende de | Status |
|---|---|---|---|---|
| I1-01 | Integração ponta a ponta com dados reais + e2e → **Marco M1** | A + B | todas as A1 e B1 | ⬜ |

---

## Fase 2 — Robustez · specs: [`tarefas/fase-2-dados.md`](./tarefas/fase-2-dados.md) e [`tarefas/fase-2-interface.md`](./tarefas/fase-2-interface.md)

## Fase 3 — Patrimônio · specs: [`tarefas/fase-3-dados.md`](./tarefas/fase-3-dados.md) e [`tarefas/fase-3-interface.md`](./tarefas/fase-3-interface.md)

## Fase 4 — Inteligência · specs: [`tarefas/fase-4-dados.md`](./tarefas/fase-4-dados.md) e [`tarefas/fase-4-interface.md`](./tarefas/fase-4-interface.md)

## Fase 5 — Deploy · spec resumida: [`tarefas/fases-2-a-5.md`](./tarefas/fases-2-a-5.md)

> Antes de iniciar cada fase, a tarefa `Px-00` detalha as tarefas no mesmo formato das Fases 0 e 1.
> **`Px-00` deve ser feita por um modelo forte** (ex.: Claude Opus), com base no que foi aprendido nas fases anteriores.

| ID | Tarefa | Agente | Depende de | Status |
|---|---|---|---|---|
| P2-00 | Detalhar a Fase 2 | forte | M1 (antecipada) | ✅ |
| A2-01 | Importação de OFX e CSV | A | P2-00, A1-03, A1-04 | ✅ (PR #40) |
| P2-01 | Refazer a spec da A2-02 sem IA (leitura de PDF por parser de cada banco) | forte | H-04 | ⬜ |
| A2-02 | Importação de fatura em PDF por parser de cada banco (sem IA) | A | A2-01, P2-01, H-04 | ⬜ |
| A2-03 | Deduplicação entre fontes | A | A2-01 | ✅ (PR #42) |
| A2-04 | Conferência de faturas (total oficial da fatura do Pluggy × lançamentos; itens do PDF quando a A2-02 existir) | A | A1-04, A2-03 (validação real: F0-07) | ⬜ |
| A2-05 | Ciclo de vida das conexões (expiração, reconexão, erros) | A | P2-00, A1-01, A1-03, A1-09 | ✅ (PR #43) |
| B2-01 | Tela de importação (arrastar, pré-visualizar, confirmar) | B | P2-00, A2-01 | ✅ (PR #44) |
| B2-02 | Tela de saúde das conexões e histórico de sincronização | B | P2-00, B1-06, A2-05 | ✅ (PR #41) |
| B2-03a | Lançamento manual (contas e transações manuais) | B | B1-05, B1-06 (**antecipada**, spec em [`tarefas/fase-2-interface.md`](./tarefas/fase-2-interface.md)) | ✅ |
| B2-03b | Divisão de transação (`parent_transaction_id`) | B | B1-05, B2-03a (**antecipada**, spec em [`tarefas/fase-2-interface.md`](./tarefas/fase-2-interface.md)) | ✅ (PRs #31, #32) |
| B2-04 | Exportar CSV e busca global | B | B1-05 (**antecipada**, spec em [`tarefas/fase-2-interface.md`](./tarefas/fase-2-interface.md)) | ✅ (PRs #29, #30) |
| P3-00 | Detalhar a Fase 3 | forte | Fase 2 | ✅ |
| A3-01 | Schema de investimentos, aritmética de cotas e sincronização Pluggy | A | P3-00, A1-01, A1-03 (validação real: F0-07) | ✅ (PR #58) |
| A3-02 | Cotações e índices (brapi, Tesouro, BCB, CoinGecko) + job `prices-daily` | A | P3-00, A3-01 | ✅ (PR #58) |
| A3-03 | Rentabilidade (TWR mensal) e snapshots de patrimônio | A | P3-00, A3-01, A3-02 | ✅ (PR #58) |
| A3-04 | Posições manuais e proventos (backend + fixtures) | A | P3-00, A3-01 | ✅ (PR #58) |
| B3-01 | Tela de investimentos (`/investimentos`) | B | P3-00, A3-01 (curva TWR completa: A3-03) | ✅ (PR #58) |
| B3-02 | Tela de patrimônio líquido (`/patrimonio`) | B | P3-00, A3-01, A3-03 | ✅ (PR #58) |
| B3-03 | Telas de posições manuais e proventos | B | P3-00, B3-01, A3-04 | ✅ (PR #58) |
| P4-00 | Detalhar a Fase 4 | forte | Fase 3 | ✅ |
| A4-02 | Limites de gasto por categoria e/ou forma de pagamento, orçamentos sugeridos e motor de alertas | A | P4-00 (iniciar primeiro; gera migration 0004) | ✅ (PR #57) |
| A4-01 | Detecção de recorrências e assinaturas | A | P4-00, A4-02 | ✅ (#62, via #68) |
| A4-03 | Projeção de fluxo de caixa | A | P4-00, A4-01 | ✅ (#64, via #68) |
| A4-04 | Perguntas em linguagem natural (Claude) | A | — | ⏸️ fora do escopo por enquanto (IA desligada); ver MELHORIAS |
| B4-01 | Tela de limites e orçamentos (`/limites`) | B | P4-00, A4-02 | ✅ (#63, via #68) |
| B4-05 | Central de notificações e preferências de alerta | B | P4-00, A4-02 | ✅ (#65, via #68) |
| B4-02 | Tela de assinaturas (`/assinaturas`) | B | P4-00, A4-01 | ✅ (#66, via #68) |
| B4-03 | Tela de projeção (`/projecao`) | B | P4-00, A4-03 | ✅ (#67, via #68) |
| B4-04 | Tela de perguntas / chat (`/perguntas`) | B | — | ⏸️ fora do escopo por enquanto (IA desligada); ver MELHORIAS |
| P5-00 | Detalhar a Fase 5 — decidido: **app no PC do usuário + PostgreSQL + Tailscale** (usuário, 2026-12-29), no lugar de Vercel + Supabase + Cloudflare | forte | Fase 4 (ou antes, se o usuário quiser deploy cedo) | ✅ PR #107 |
| A5-01 | Banco PostgreSQL local e migrations no `local:deploy` | A | P5-00, H-06 | ✅ PR #107; instalado em 2026-12-29 |
| A5-02 | App sempre no ar (tarefa do Windows), jobs no agendador interno, segredos no `app.env`. Sem webhook da Pluggy: ele não alcança o PC | A | A5-01 | ✅ PR #107; instalado em 2026-12-29 |
| B5-01 | Endurecimento da autenticação e PWA | B | P5-00 | ✅ autenticação no PR #75 (2FA, limite de tentativas, cabeçalhos); o PWA passou para a B6-07 |
| B5-02 | CI no GitHub Actions (check + e2e) | B | P5-00, H-06 | ✅ feita na M3-02 (PR #121) |
| A5-03 | Copiar dados do PGlite local para o PostgreSQL (cópia única) | A | A5-01, H-06 | ✅ PR #107; instalado em 2026-12-29 |
| A5-04 | Backup diário (`pg_dump`). O limite de tentativas de login segue em memória: basta com um servidor só | A | A5-01 | ✅ PR #107; instalado em 2026-12-29 |

---

## Fase 7 — Melhorias de código e design · planos: [`2026-12-29-melhorias-codigo.md`](./superpowers/plans/2026-12-29-melhorias-codigo.md) (M1) e [`2026-12-29-melhorias-design.md`](./superpowers/plans/2026-12-29-melhorias-design.md) (M2)

Pedido do usuário em 2026-12-29 ("faça as melhorias necessárias, pode fazer tudo"), a partir da revisão de arquitetura e design. Executado por subagentes, sem trilha A/B. Os PRs ficam prontos e só entram na `main` com autorização do usuário.

| ID | Tarefa | Depende de | Status |
|---|---|---|---|
| M1-00 | Next.js 16.5.3 e `npm audit fix` | — | ✅ PR #108 |
| M1-01 | Módulo "lançamentos mudaram": compra manual entra na fatura; editar reavalia metas | — | ✅ PR #110 |
| M1-02 | Módulo de avisos: fatura de 0 a 3 dias e falha de conexão | M1-01 | ✅ PR #111 |
| M1-03 | Razão dona de junção, regime e soma; pendentes no "Gastos" da conta | M1-02 | ✅ PR #114 |
| M1-04 | Painel de gastos que busca os próprios dados | — | ✅ PR #109 |
| M1-05 | Peças comuns dos formulários | — | ✅ PR #113 |
| M2-01 | Quatro cores com nome, uma cor de marca, dois cantos | M1-04 | ✅ PR #115 |
| M2-02 | Início, Contas e Análise: o que vence após a virada, rótulos, eixo cortado | M2-01 | ✅ PR #116 |
| M2-03 | Transações no celular | M2-02 | ✅ PR #117 |
| M2-04 | Limites e metas: uma linha por meta | M2-03 | ✅ PR #118 |

## Fase 8 — Valores corretos e fluxo de trabalho (M3)

Pedido do usuário em 2026-12-30 ("pode fazer os planos e executar"), a partir da auditoria de bugs e de fluxo. Três PRs independentes, cada um com o plano na própria branch, em `docs/superpowers/plans/2026-12-30-*.md`. Cada merge espera autorização do usuário.

| ID | Tarefa | Depende de | Status |
|---|---|---|---|
| M3-01 | Sincronização: dados do arquivo, ciclo do cartão, pendentes em dobro, parcelas de compra que sumiu | — | ✅ PR #122 |
| M3-02 | Verificação automática no GitHub e trava no deploy | — | ✅ PR #121 |
| M3-03 | Avisos de meta, categoria arquivada, projeção sem conta oculta, natureza × categoria; lançamento manual; documentação | — | ✅ PR #123 |

---

## Pendências

> Formato: `- [ID] pergunta ou pedido objetivo — AAAA-MM-DD`. Quem resolver, risca (`~~...~~`) e anota a decisão.

- ~~[A1-06] PLUGGY_CATEGORY_SEED vazio até a F0-07 rodar (precisa de H-01/H-02) — Agente A, 2026-10-18. Ao preencher: rodar o seed de novo NÃO troca uma categoria ativa por outra ativa no provider_category_map; corrigir entrada já gravada exige migração de dados (ver provider-map.ts)~~ — resolvido no PR #125 (seed e migration 0009), 2026-12-30
- ~~[A1-06 → A1-03] registrar categorizeTransactions no pipeline.ts quando a A1-03 criar o arquivo — Agente A, 2026-10-18~~ — feito no PR #35 (com `{ llm: categorizeWithLlm }`), 2026-10-20
- ~~[B1-03] FilterBar descartava parâmetros da página (dim, cartao, fatura, aba); datas da URL dependiam do fuso~~ — resolvido no PR #19, 2026-10-19
- ~~[B1-09] Prévia de regra ("casaria com N transações dos últimos 90 dias"): viável agora que a A1-06 está na main — Coordenador, 2026-10-19~~ — feito no PR #22, 2026-10-19
- [B1-04/B1-08] Regra no-restricted-imports no ESLint para garantir que queries/stats.ts e queries/analysis.ts (usados no cliente) nunca importem o banco — Coordenador, 2026-10-19 · 🔴 bloqueada: o hook local config-protection impede agentes de editar eslint.config.mjs. A regra está pronta e validada; o usuário precisa aplicá-la à mão ou liberar o hook
- ~~[B1-03] e2e filters.spec.ts falhou 1 vez em 4 execuções seguidas (passou isolado logo depois): provável instabilidade de tempo — Coordenador, 2026-10-19~~ — PR #24 (espera de hidratação), 2026-10-19
- ~~[A1-08] archiveCategory não redireciona categorization_rules.set_category_id nem merchants.default_category_id da categoria arquivada (o motor já ignora categorias arquivadas) — Coordenador, 2026-10-19~~ — resolvido no PR #20 (regras, memória e mapa da fonte redirecionados; sem destino, regras desabilitadas), 2026-10-19
- ~~[B1-03/B1-04/B1-08] 🟠 Links de detalhamento do dashboard e da análise para /transacoes não levam `natureza`, e a lista agora mostra todas as naturezas por padrão: o total da lista deixa de bater com o gráfico (ex.: forma=pix inclui transferências). Mesma causa: marcar exatamente despesa+receita+estorno na FilterBar tira `natureza` da URL. Gravar `natureza` sempre que houver seleção ou mandá-la nos links — Revisor, 2026-10-19~~ — resolvido no PR #23; sobrou o caso das contas fora dos totais, que virou a B1-11, 2026-10-19
- ~~[B1-05] e2e de naturezas usa mes=2026-10 fixo (dados fictícios são gerados a partir da data real; quebra por volta de 04/2027) e a checagem de valor positivo não lê linhas fora da tela — Revisor, 2026-10-19~~ — resolvido no PR #23, 2026-10-19
- ~~[B1-10] Confirmação em lote fica presa em "Confirmando X de N..." após falha de rede, com atalhos desligados: envolver o laço em try/finally — Revisor, 2026-10-19~~ — resolvido no PR #23, 2026-10-19
- [A1-08] recategorize com escopo similar grava origem merchant (camada 2). Se uma dessas transações casar com uma regra (camada 1), o próximo reprocessamento devolve a categoria da regra. Decidir se "aplicar a todas as parecidas" deve ser durável (criar ou ajustar regra, ou proteger as transações) ou se fica como a spec define. — Revisor, 2026-10-19
- [A1-08] applyRuleToExisting lê todas as transações não excluídas e filtra em JS (~70 ms para 274 transações). Acrescentar pré-filtro SQL (ILIKE) para contains/starts_with/equals quando o volume justificar. — Revisor, 2026-10-19
- ~~[A1-06/A1-08] Regra do usuário e regra aprendida com o mesmo critério empatam pelo UUID (desempatar por updatedAt desc); starts_with aprendido pode ficar genérico ("Compra parcelada PARC 02/05"); db:seed de novo desfaz o redirecionamento do provider_category_map feito pelo archiveCategory — Revisor, 2026-10-19~~ — resolvido no PR #21 (desempate por updatedAt, que só muda por decisão do usuário ou aprendizado; GENERIC_WORDS; seed não sobrescreve categoria ativa), 2026-10-19
- [e2e] revisao.spec.ts e transacoes.spec.ts esvaziam a fila de revisão e só passam depois de db:reset. Aceito por ora (prioridade: construir o app) — Coordenador, 2026-10-19
- ~~[B2-04] Busca global encontra transações de contas ocultas e previstas, mas /transacoes as esconde (abre vazia); busca da lista em base.ts não escapa % e _; CSV usa account.name em vez de displayName~~ — resolvido no PR #30, 2026-10-19
- ~~[B2-03b] Contrato aditivo aplicado na main: coluna transactions.parent_transaction_id, índice e comandos splitTransaction/unsplitTransaction documentados. Rodar npm run db:migrate após rebase — Agente B, 2026-10-19~~ — integrado nos PRs #31 e #32, 2026-10-20
- [A2-01] Validar parsers de OFX e CSV contra amostras reais em `.data/samples/` quando H-04 for concluída — Agente A, 2026-10-20
- ~~[B2-03b] 🟢 Consultas secundárias `getInvoices`/`getInvoiceItems` (`queries/invoices.ts`), `getReviewCount` (`queries/transactions.ts`) e `globalSearch` (`queries/search.ts`) ainda não filtram transações-mãe divididas (`not exists child com parent_transaction_id`), já filtradas em `baseWhere` (`queries/base.ts`) e `recalculateInvoices` (`ingestion/invoices.ts`) — Revisor, 2026-10-20~~ — resolvido no PR #92 (`txLive`), conferido em 2026-12-30
- [Revisão pós-merge #30–#44] 🟠 corrigidos nos PRs #45–#48. 🟢 restantes (detalhes nos corpos dos PRs): datas do Pluggy em T00:00Z podem cair um dia antes (conferir na F0-07); item em LOGIN_ERROR/OUTDATED marca conexão como active; erro de fetchBills derruba a conexão; parcelas idênticas no mesmo grupo; dedupe automático com candidata única a ±2 dias; CSV genérico data,descricao,valor tratado como cartão; jobs sem backoff e trava só no processo; webhook sem await e segredo na query (F5); partes de divisão ficam pending quando a mãe é lançada; falta "ver a mãe" na divisão; histórico de sync com textos em inglês e dia em UTC; pré-visualização de CSV enorme lenta — Coordenador, 2026-10-20
- [A3-01/F0-07] Normalizador de investimentos da A3-01 foi especificado sobre os tipos de `pluggy-sdk`; validar os subtipos e campos retornados pelas corretoras reais do usuário quando F0-07 rodar — Planejador (P3-00), 2026-10-20
- [A3-02] `brapi.dev` sem `BRAPI_TOKEN` permite apenas `PETR4`, `VALE3`, `MGLU3` e `ITUB4` (plano gratuito com token dá 15.000 req/mês, 1 ativo por requisição). Configurar `BRAPI_TOKEN` (e opcionalmente `COINGECKO_API_KEY`) no `.env.local` para cotar demais tickers da B3 — Planejador (P3-00), 2026-10-20
- [A3-04] Ajustado queries/accounts.ts para ignorar contas do tipo 'investment' no cálculo de totals.balanceCents (saldo em contas/caixa de getAccountsOverview e getDashboardKpis), preservando a compatibilidade com o oráculo do dashboard e separando saldo de caixa de ativos de custódia — Agente A, 2026-10-20

- [A4-02/B4-01/B4-05] Nova feature pedida pelo usuário: limites e metas de gasto por categoria e/ou forma de pagamento, com avisos (80%/100%, ritmo) e notificações. Incluída no roadmap da Fase 4 (fases-2-a-5.md). Não depende do Pluggy: pode ser antecipada se o usuário decidir — Coordenador, 2026-10-20
- [IA] Decisão do usuário: por enquanto o sistema não usa a Claude API. A categorização fica só em código (regras → memória → categoria da fonte → fila de revisão); a A1-10 retira a integração; A2-02 vira parser de PDF por banco (spec a refazer na P2-01); A2-04 usa o total da fatura do Pluggy; A4-04/B4-04 saem do escopo (ver MELHORIAS) — Coordenador, 2026-10-20
- [Revisão Fase 3 #58] 🔴/🟠 corrigidos nos PRs #59 (cotações), #60 (telas), #61 (dados) e no commit 66ba635 (TWR). 🟢 restantes (detalhes nos PRs): Ibovespa sem fonte (SGS 7 encerrada; avaliar ^BVSP na brapi); cripto < R$ 1 perde precisão (contrato em centavos); reavaliação pelo Tesouro pode regredir a data de posições do Pluggy; falha parcial da brapi só em console.warn; CoinGecko Pro não suportado; datas de investimento cortadas em UTC; todas as posições do Meu Pluggy numa conta Investimentos; edição de posição manual altera ativo compartilhado; /investimentos ignora fora-dos-totais que /patrimonio respeita; filtro por instituição no TWR compara com totais globais — Coordenador, 2026-10-20
- [A4-02 #57] 🟢 restantes: link da notificação de limite não leva natureza (lista pode mostrar receitas e contas fora dos totais); Math.round faz 79,5% disparar o aviso de 80%; tipo de aviso desligado registra o disparo e não avisa se religado no mesmo período; ~~fatura vencendo só confere hoje+3 exato~~ (resolvido); consentimento usa Date.now() em vez de today; link de gasto fora do padrão sem período; ~~editar/recategorizar só reavalia no job de 12 h~~ (resolvido) — Coordenador, 2026-10-21
- [Fase 4 — revisão] 🟢 recorrências (#71): excluir recorrência auto-detectada faz a detecção recriá-la (falta marca de supressão, exige schema); UI não oferece status "cancelada"; renomear recorrência sem estabelecimento pode duplicar; `isSubscriptionHeuristic` casa por substring; alerta `cancelled_subscription` repete todo mês; `expectedDay` incoerente perto da virada do mês; aumento de preço só visto se CV ≤ 10%; "Dia N" também para semanal — Coordenador, 2026-10-21
- [Fase 4 — revisão] 🟢 projeção (#70): com < 3 meses de histórico a média divide por 3; exclusão da média por `merchantId` remove todo o gasto no estabelecimento; faturas antigas com status desatualizado caem no 1º mês; recorrência sem categoria tratada como despesa — Coordenador, 2026-10-21
- [Fase 4 — revisão] 🟢 limites/notificações (#69): limiar despachado mesmo com o tipo desativado; tipos ~~`sync_error`~~ (resolvido)/`price_hike`/`cancelled_subscription` com preferência mas sem gerador, e `inApp`/`telegram` ainda ignorados (só `enabled` vale); ~~`getLimitsOverview` calcula sugestões também no dashboard~~ (resolvido); aceitar sugestão de categoria com limite pausado cria um segundo; botão "marcar como lida" aninhado em link; central limitada a 100 itens — Coordenador, 2026-10-21
- [Segurança #75 → Fase 5] 🟢 limite de tentativas de login fica em memória (basta num servidor só; na Vercel guardar as falhas no banco); segredo do webhook do Pluggy vai na query (conferir na doc oficial se o Pluggy aceita cabeçalho próprio); CSP sem `script-src` para não quebrar o widget do Pluggy (apertar depois de mapear os domínios); cookie `__Host-` em produção; webhook com `void triggerSync` precisa de `await`/fila em serverless — Coordenador, 2026-10-21
- [Fase 6 — revisão #77–#88] 🟠 corrigidos nas branches antes do merge: troca de categoria nas últimas transações da aba Conta não salvava; metas fictícias com `<mês>-31` quebravam o `db:reset` em meses de 30 dias; variação do ritmo exibida como fração crua; links das roscas de Conta e Cartões sem o filtro de contas; card de push travado sem SW registrado. 🟢 restantes: cada rosca desenha as versões de desktop e celular (aviso do Recharts "width(0) and height(0)"); toggle "Este cartão | Todos" sem efeito nas parcelas da aba Cartões; rótulos do eixo Y do gráfico de saldo cortados; `getFreeToSpend` consultado duas vezes na aba Conta; `savePushSubscription` aceita endpoint não https; chave Push pode ser ligada com "No app" desligado (não envia); resultado de `unsubscribePush` não conferido — Coordenador, 2026-10-22
- [Revisão F6.2 #90–#97, #91/#94/#96] 🟢 restantes: StatStrip com células translúcidas e célula vazia quando o número de itens é ímpar (B6-13); no celular a linha "+ ⋯" da página Transações ocupa uma linha só e a primeira transação fica em ~290 px, o alvo era ~260 (B6-14) — Coordenador, 2026-10-24
- [Revisão F6.2 #98–#102] 🟢 restantes (`InstitutionSection` e `CrosstabMobile` foram removidos no PR #105): `InstitutionSection` sem uso e aviso "configure o ciclo" virou só texto; espaço grande entre Contas e Cartões no celular (B6-16); `<aside>` vazio da variante escondida do "Precisa de você" ocupa um `space-y`; percentual dos KPIs divide por 1 quando o mês anterior é zero (B6-15); `CrosstabMobile` virou só um repasse (B6-17); rótulos em Title Case nas faixas de números e "Variação no Semestre" fixo (B6-18) — Coordenador, 2026-10-24
- [Revisão F6.2 #104] 🟡 B6-21: o streaming do Início não acontece — os `<Suspense>` envolvem componentes que já recebem os dados prontos; para o herói aparecer antes, cada seção precisa virar Server Component assíncrono com a própria consulta. 🟢 o `opacity-60` dos filtros vale só para os chips — Coordenador, 2026-10-24
- [P5-00] Cloudflare Workers para o app inteiro descartado: 3,98 MiB comprimido (limite grátis 3 MiB) e scrypt acima de 10 ms de CPU. Se um dia quiser voltar: trocar os ícones `next/og` por PNG fixo (~760 KiB) e gráficos só no navegador (~380 KiB) — Coordenador, 2026-11-19
- ~~[Segurança] 🟠 Next.js 16.4.2 tem avisos moderados no `npm audit`, corrigidos na 16.5.3; `es-toolkit` (alto) e `semver` (moderado) têm correção por `npm audit fix`. Fazer num PR próprio — Coordenador, 2026-12-29~~ — feito no PR #108 (M1-00)
- [M1-01] 🟢 `commands/accounts.ts`: se recalcular as faturas falhar ao trocar o ciclo do cartão, o erro só vai para o log e a tela mostra sucesso — Coordenador, 2026-12-29
- [M1-01] 🟢 Compra manual com data antiga cria uma fatura passada já como atrasada — Coordenador, 2026-12-29
- [M1-02] 🟢 O aviso de consentimento diz "expira em 1 dias" (texto anterior à tarefa) — Coordenador, 2026-12-29
- [M1-05] 🟢 `selectClass` ainda existe em `import-dropzone.tsx`, `import-preview-card.tsx` e `transaction-sheet.tsx` (fora do escopo); trocar por `SelectField` quando mexer neles — Coordenador, 2026-12-29
- [M1-05] 🟢 Com `noValidate`, uma data opcional digitada pela metade (vencimento da posição) é salva como vazia, sem aviso — Coordenador, 2026-12-29
- [M1-05] 🟢 Campos de valor em investimentos mostram "R$" no rótulo e dentro do campo — Coordenador, 2026-12-29
- [M2-01] e2e accounts-connections.spec.ts:59 falhou 1 vez na suíte completa (tempo esgotado no clique em "Renomear") e passou isolado logo depois; causa não investigada — Coordenador, 2026-12-29
- [M2-02] 🟢 rótulos em caixa alta (`uppercase tracking-wider`) continuam em conexões, estabelecimento, projeção, importação, patrimônio, notificações, revisão, menu lateral e detalhe da transação — Coordenador, 2026-12-29
- [M2-02] 🟢 Contas sem nenhuma conta nem investimento: no desktop, os cartões ficam só na coluna da esquerda — Coordenador, 2026-12-29
- [M2-02] e2e revisao.spec.ts:131 falhou 1 vez na suíte completa (fila com 7 itens, esperado até 6) e passou isolado 2 vezes; causa não investigada — Coordenador, 2026-12-29
- [M2-04] 🟢 meta exatamente em 100%: o cartão do Início diz "passou" e `/limites` diz "no limite" — Coordenador, 2026-12-29
- [M2-04] 🟢 "Total orçado no mês" em `/limites` soma também metas anuais e semanais (já era assim antes da M2-04) — Coordenador, 2026-12-29
- [M2-04] 🟢 abas de `/limites` sem `aria-controls` nem navegação por setas — Coordenador, 2026-12-29
- [M3-01] Data de transação da Pluggy em `T00:00:00.000Z` é convertida para São Paulo e pode cair no dia anterior (ex.: `2021-04-12T00:00:00.000Z` vira 11/04). A M3-01 corrigiu só o ciclo do cartão; conferir `tx.date` e `purchaseDate` com dado real (F0-07) — Orquestrador, 2026-12-30
- [M3-02] 🟢 e2e usa o mesmo banco do desenvolvimento e os testes interferem entre si; dar um banco próprio ao e2e — Orquestrador, 2026-12-30
- [M3-02] 🟢 `deploy.mjs` confere o `ENV_FILE` só depois da trava; a trava compara o nome da branch local, não se ela está igual à `origin/main`; actions do CI fixadas por tag, não por SHA — Revisor, 2026-12-30
- [M3-01] 🟢 dia de fechamento/vencimento ajustado à mão antes da migration 0008 não está marcado como escolha do usuário, e salvar um dia igual ao atual não o fixa; `removeOrphanProjections` descarta a categoria corrigida à mão numa parcela prevista quando a pendente some e volta; pendente muito antiga alarga a busca até 365 dias; alguns testes novos passariam também sem a correção — Revisor, 2026-12-30
- [M3-03] 🟢 desligar e religar o aviso de ritmo no mesmo período não avisa de novo; editar a meta só reavalia na próxima mudança de lançamento ou no job de 12 h; meta movida ao arquivar a categoria mantém o nome antigo; faltam testes do rearme com `notifyPace` desligado e com limiares editados — Revisor, 2026-12-30
- [M3-03] 🟢 no celular, o detalhe da conexão corta "Expira em 90 dias" e "Operando normalmente" com reticências — Orquestrador, 2026-12-30
- ~~[faturas] Fatura paga continuava como vencida — Orquestrador, 2026-12-30~~ — resolvido no PR #124, 2026-12-30
- [faturas] 🟢 aviso do Início escolhe a próxima fatura (`pickOpenInvoice`) e esconde uma vencida de verdade quando a seguinte já existe — Orquestrador, 2026-12-30
- [faturas] 🟢 mudar a natureza de um pagamento de fatura, ou apagar um pagamento manual, não desfaz a quitação da fatura — Revisor, 2026-12-30
- [ingestão] 🟢 previstas criadas a partir da 1ª parcela repetem os centavos do arredondamento; se a 1ª, ainda pendente, sumir antes da 2ª chegar, a 2ª abre outro grupo. `stripInstallmentMarker` só reconhece o marcador colado com zero à esquerda (`02/08`) — Revisor, 2026-12-30
- [ingestão] 🟢 pareamento de transferências casa só por valor e data: um Pix enviado a uma pessoa pode ser pareado com um Pix recebido de outra, e os dois somem dos totais — Orquestrador, 2026-12-30
- [caixinhas] 🟢 PR #126: em 390 px a dica "+ R$ X em caixinhas" de `/contas` é cortada no fim; a moeda da caixinha é ignorada (tudo vira real); o detalhe da conexão mostra só o saldo livre — Revisor, 2026-12-30
