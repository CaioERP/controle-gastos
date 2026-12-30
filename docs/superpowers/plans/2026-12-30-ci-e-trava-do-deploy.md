# M3-02 — CI no GitHub e trava no deploy: plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** o GitHub confere cada PR sozinho, e o app instalado só recebe código que está na `main`.

**Architecture:** um workflow com dois jobs: `check` (obrigatório para o merge) e `e2e` (informativo). A trava do deploy é uma função pura em `scripts/local/deploy-guard.mjs`, chamada no começo do `deploy.mjs`. A proteção da `main` é configurada no GitHub depois do merge.

**Tech Stack:** GitHub Actions, Node 24, Playwright, Vitest.

**Spec:** B5-02 em `docs/tarefas/fases-2-a-5.md`; decisão do usuário em 2026-12-30.

## Global Constraints

- Branch `m3/02-ci`, criada da `main`.
- O repositório é público: nenhum segredo no workflow, só valores vazios ou fictícios; `permissions: contents: read`.
- Nada de `local:deploy` de verdade durante a tarefa.
- `docs/TAREFAS.md` continua sendo editado direto na `main` pelo dono do repositório.

## Review Focus

- PR só de documentação: o `check` precisa rodar mesmo assim, senão o merge fica preso esperando.
- Deploy fora da `main`, com alteração não commitada ou com HEAD solto (sem branch): recusado, com a mensagem dizendo como seguir.
- Falha intermitente de e2e: não trava o merge.
- Dois pushes seguidos no mesmo PR: a execução antiga é cancelada; na `main`, não.

---

### Tarefa 1: trava no deploy

**Files:**
- Create: `scripts/local/deploy-guard.mjs`, `tests/deploy-guard.test.ts`
- Modify: `scripts/local/deploy.mjs` (`main`), `docs/LOCAL.md`, `README.md` (`npm install` → `npm ci`)

**Interfaces:**
- Produces: `deployBlocker({ branch: string, dirty: boolean, force: boolean }): string | null`, com o motivo da recusa ou `null`.

- [ ] **Passo 1:** teste em `tests/deploy-guard.test.ts`: `main` limpa → `null`; `m3/02-ci` limpa → texto com `m3/02-ci`; `''` → texto com "sem branch"; `main` com alteração → texto com "não commitadas"; qualquer caso com `force: true` → `null`.
- [ ] **Passo 2:** implementar e chamar em `main()` antes do build, lançando `Error` com o motivo. Opção de linha de comando: `--forcar`. O sufixo `-alterado` continua para esse caso.
- [ ] **Passo 3:** `docs/LOCAL.md` explica a recusa e a opção, e usa `npm ci`.

### Tarefa 2: workflow

**Files:**
- Create: `.github/workflows/ci.yml`
- Modify: `AGENTS.md` (§2 e §5), `docs/FUNCIONALIDADES.md` (linha 24 e seção de testes)

- [ ] **Passo 1:** `on: pull_request` e `push` na `main` (este ignora `docs/TAREFAS.md`). Job `check`: Node 24 com cache do npm, `npm ci`, `npm run check`. Job `e2e`: `npm ci`, Chromium, `npm run db:reset`, `npm run test:e2e -- --retries=1`; relatório como artefato quando falhar.
- [ ] **Passo 2:** enviar a branch, abrir o PR e conferir os dois jobs no GitHub. O `check` precisa ficar verde; falha do `e2e` é investigada e, se for só do ambiente, vira pendência com a causa.

### Tarefa 3: proteção da `main` (depois do merge autorizado)

- [ ] **Passo 1:** exigir o check `check`, sem force push nem exclusão da branch, com `enforce_admins: false` para o quadro continuar sendo editado direto.
- [ ] **Passo 2:** conferir lendo a proteção de volta e fazendo o próximo push do quadro.
