# AGENTS.md

Sistema pessoal de controle de gastos, com um usuário só (Next.js + TypeScript + Drizzle; PGlite no desenvolvimento, PostgreSQL no app instalado). Responda ao usuário em português, curto, explicando o que muda para ele na tela.

## 1. O que ler

- **Sempre:** `docs/FUNCIONALIDADES.md` — o que já existe, onde fica no código, regras de camada e pegadinhas.
- **Ao executar uma tarefa:** o plano dela em `docs/superpowers/plans/`.
- **Ao mexer em valores, faturas, categorias ou totais:** regras de negócio R1–R12 em `docs/PLANO.md` §4.
- **Ao mexer em schema, enums, comandos ou migrations:** `docs/CONTRATOS.md` (protocolo no §6).
- **Ao escolher ou fechar trabalho:** `docs/TAREFAS.md` — quadro de status e pendências.
- **Ao revisar um PR:** `docs/REVISAO.md`.
- **Ao instalar, atualizar ou consertar o app do usuário:** `docs/LOCAL.md`.

`docs/tarefas/` guarda as especificações das Fases 0 a 6; consulte a seção da tarefa quando ela ainda estiver aberta no quadro. Esses arquivos falam em Agente A e Agente B, divisão que não existe mais: onde divergirem deste arquivo, vale este.

## 2. Como trabalhamos

Papéis por tarefa, não por pasta: qualquer agente mexe em qualquer parte do código.

| Papel | Faz |
|---|---|
| **Usuário** | Decide o produto; autoriza cada merge e cada atualização do app instalado |
| **Orquestrador** | Conversa com o usuário, escreve o plano, delega, confere o resultado, abre o PR e faz o merge autorizado |
| **Implementador** (subagente) | Executa uma tarefa do plano, numa branch própria, e devolve o relatório (§6) |
| **Revisor** (subagente) | Lê o diff e aponta bugs. É de uma família de modelos diferente da de quem implementou |

O ciclo:

1. **Planejar.** Mudança com mais de uma tarefa ganha plano em `docs/superpowers/plans/AAAA-MM-DD-<nome>.md`, commitado e enviado antes de delegar, e linhas no quadro. Correção pequena vai direto ao passo 2, feita pelo próprio orquestrador.
2. **Implementar** numa branch criada da `main` atualizada: `<plano>/<nn>-<nome>` (ex.: `m2/04-limites`) ou `<tipo>/<nome>` (ex.: `fix/login`). Commits no formato `feat(M2-04): ...`.
3. **Validar** pela definição de pronto (§5).
4. **Revisar** uma vez, com `docs/REVISAO.md`. 🔴 e 🟠 são corrigidos na mesma branch; 🟢 vira linha em *Pendências* do quadro e não segura o merge.
5. **PR** para a `main`, com o relatório (§6) no corpo. O GitHub roda o CI (`.github/workflows/ci.yml`): `check` precisa ficar verde para o merge; `e2e` é informativo, mas uma falha nova é investigada.
6. **Merge** com autorização explícita do usuário para aquele PR, sempre com merge commit. Depois: quadro atualizado, worktree e branch da tarefa removidos.

`docs/TAREFAS.md` é editado direto na `main` (`pull` antes, `push` depois), fora das branches de tarefa, para o status ficar visível na hora. Todo o resto entra por PR.

Ideia fora do escopo vai para `docs/MELHORIAS.md`, no modelo do arquivo. Dúvida que o código e os documentos não respondem vai para o orquestrador, e dele para o usuário: pare e pergunte em vez de improvisar.

## 3. Ambiente

- **Uma pasta só:** `controle-gastos/`, que volta para a `main` ao fim de cada tarefa. Tarefas em paralelo usam worktree temporário, com `npm ci`, `.env.local` próprio (copiado do `.env.example`) e outra porta.
- **O app instalado é produção:** roda fora desta pasta, na porta **4310**, com o banco PostgreSQL `controle_gastos` e dados reais. Desenvolva na porta 3000 com o PGlite. `npm run local:deploy` só quando o usuário pedir, a partir da `main` limpa (o comando recusa o resto).
- **O PGlite aceita um processo por vez:** pare o `npm run dev` antes de rodar `db:*`.
- **Uma suíte de testes por vez** neste PC: vitest e e2e juntos, ou dois agentes testando ao mesmo tempo, dão falhas falsas.
- **Python não está instalado.** Scripts em Node.
- **`eslint.config.mjs` é protegido** e fica como está; corrija o código.
- Erros estranhos de `tsc` ao trocar de branch costumam vir de `.next/types` velho: apague a pasta `.next`.

Comandos em `package.json`. Os principais: `npm run check` (typecheck, lint e testes), `npm run test:e2e`, `npm run db:reset` (recria o banco local com dados fictícios) e `npm run db:generate` (gera migration a partir do `schema.ts`).

## 4. Regras invioláveis

1. **Dinheiro em centavos inteiros.** Texto vira valor só por `toCents()`, de `src/server/domain/money.ts`.
2. **Sinal do valor (R1):** negativo = saída. Consultas para a UI devolvem gastos como números **positivos**.
3. **Funções de servidor recebem `db` como primeiro parâmetro.** Só páginas, rotas e Server Actions chamam `getDb()`.
4. **Correção do usuário é soberana (R9):** automação nunca sobrescreve campo listado em `user_edited_fields`.
5. **Migration já commitada não muda.** Gere uma nova.
6. **Segredos** ficam fora do Git, dos logs e da conversa: `.env*` (exceto `.env.example`, sem valores), tokens, chaves e senhas.
7. **Dados financeiros reais** ficam em `.data/` ou no banco do app instalado; nunca no Git, em testes ou em capturas de tela commitadas. Testes usam dados fictícios.
8. **Formato de API externa** (Pluggy, brapi etc.) vem da documentação oficial ou dos dumps em `.data/spikes/`. Sem fonte, registre a dúvida e pare.
9. **Dependência nova** só se o plano pedir ou com o motivo no commit.
10. **`.data/`, `drizzle/` e `docs/`** só perdem arquivos por ordem explícita do usuário.
11. **Na `main`, o histórico não se reescreve:** nada de `push --force`, `reset --hard` ou `--no-verify`. Na própria branch, `--force-with-lease` só depois de um `rebase`.
12. **Problema se resolve na causa:** sem dados falsos em produção, teste desligado ou `@ts-ignore`.

## 5. Definição de pronto

- [ ] Critérios de aceite do plano atendidos
- [ ] `npm run check` sem erros nem warnings novos, com a `main` atual já na branch
- [ ] Mudou tela: conferida em 390 px e 1440 px, sem rolagem horizontal, e e2e passando
- [ ] Textos em pt-BR; valores em `R$ 1.234,56`; datas em `dd/mm/aaaa`
- [ ] Sem `console.log` de depuração, `any` sem justificativa ou `TODO` sem tarefa
- [ ] Feature nova ou alterada descrita em `docs/FUNCIONALIDADES.md`; contrato alterado, em `docs/CONTRATOS.md` com linha no log

**Quanto testar:**
- Teste unitário só para lógica pura e cálculo de dinheiro e datas (parsers, formatação, R1–R12).
- Consulta nova: um teste do caso principal, com os dados fictícios.
- Tela nova: no máximo um e2e, que abre a tela e faz a ação principal. Ajuste visual e correção pequena não precisam de e2e novo.

## 6. Relatório da tarefa (corpo do PR)

```markdown
## <ID> — <título>
**Status:** concluída | parcial | bloqueada

### O que foi feito
### Validação
(comandos rodados e resultado real, inclusive o que falhou ou não foi rodado)
### Critérios de aceite
- [x] ...
### Desvios do plano
### Dúvidas e pendências
```

## 7. Estilo de código

- TypeScript `strict`; prefira tipos inferidos de Drizzle/Zod aos escritos à mão.
- Lógica de domínio em funções puras. Server Components por padrão; `'use client'` só com interatividade.
- Um arquivo por responsabilidade; acima de ~300 linhas, divida.
- Comentários em português, só quando o *porquê* não for óbvio.
