# App local com Tailscale: plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** o app roda sozinho no PC do usuário desde que o Windows liga, sempre na porta 4310, e abre no celular por HTTPS pelo Tailscale.

**Architecture:** cada versão é um build `standalone` copiado para fora do repositório, então trocar de branch não afeta o app no ar. Um supervisor em Node, iniciado pelo Agendador de Tarefas, mantém o servidor vivo e troca de versão quando `current.txt` muda. O banco é o PostgreSQL 16 já instalado no Windows; o PGlite fica só para desenvolvimento.

**Tech Stack:** Next 16 (`output: 'standalone'`), Node 24, PostgreSQL 16, Agendador de Tarefas, `tailscale serve`. Nenhuma dependência nova.

**Spec:** decisões do usuário em 2026-12-29 (este arquivo). Substitui a P5-00 do PR #106 (Vercel + Supabase + Cloudflare).

## Global Constraints

- Porta fixa **4310**, escutando só em `127.0.0.1`. Nada de `tailscale funnel` (app fora da internet pública).
- Pasta da instalação: `%LOCALAPPDATA%\controle-gastos` (`app.env`, `current.txt`, `releases/`, `logs/`, `backups/`).
- Segredos só em `app.env`, nunca no Git nem na saída dos scripts.
- A cópia dos dados nunca escreve no PGlite de origem e só confirma se todas as tabelas conferirem.

## Review Focus

- `sum`/`count` no PostgreSQL chegam como texto: conferido que os totais continuam numéricos (tarefa 1).
- Versão nova que não sobe: volta sozinha para a anterior (tarefa 3).
- Servidor cai ou o PostgreSQL ainda não subiu no boot: o app se recupera sem intervenção (tarefa 3).
- Redirecionamento do login atrás do Tailscale: não pode mandar o celular para `127.0.0.1` (tarefa 3).
- Banco de destino já com dados: a cópia recusa (tarefa 2).

## Tarefas

- [x] **1. App correto no PostgreSQL.** `TEST_DATABASE_URL` em `tests/helpers/db.ts` roda a suíte num PostgreSQL descartável. Resultado: 643/643, igual ao PGlite. As consultas já convertem `sum`/`count` com `Number()`, então `client.ts` não mudou.
- [x] **2. Cópia dos dados.** `scripts/local/copy-pglite.ts <pasta-pglite>`: migra uma cópia temporária da origem, insere numa transação só e compara contagem e md5 por tabela antes do commit.
- [x] **3. Execução.** `next.config.ts` (`LOCAL_RELEASE=true` → standalone), `scripts/local/supervisor.mjs`, `scripts/local/deploy.mjs` (`npm run local:deploy`), `scripts/local/backup.mjs` (`npm run local:backup`).
- [ ] **4. Instalação.** `scripts/local/setup.mjs` (papel, banco e `app.env`), `scripts/local/install-tasks.ps1` (tarefas do Windows, uma confirmação de administrador), `tailscale serve`.
- [ ] **5. Documentação.** `docs/LOCAL.md`; pasta única em `AGENTS.md`, `COORDENACAO.md` e `PROMPTS.md`; decisão registrada em `PLANO.md`, `FUNCIONALIDADES.md`, `fases-2-a-5.md` e no quadro; PR #106 fechado.
