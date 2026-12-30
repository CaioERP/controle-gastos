# App instalado neste PC

O app fica sempre no ar em <http://localhost:4310>, sobe sozinho quando o PC liga (mesmo sem login no Windows) e abre no celular pelo Tailscale. Ele é separado do código: programar, trocar de branch ou rodar `npm run dev` não afeta o app em uso.

| | App instalado | Desenvolvimento (`npm run dev`) |
|---|---|---|
| Endereço | `localhost:4310` e `https://<pc>.<rede>.ts.net` | `localhost:3000` |
| Banco | PostgreSQL 16, banco `controle_gastos` | PGlite em `.data/pglite` |
| Login | sempre exigido | desligado |
| Onde fica | `%LOCALAPPDATA%\controle-gastos` | esta pasta |

## Atualizar o app

```bash
git switch main && git pull --ff-only && npm ci
npm run local:deploy
```

O comando compila, faz backup, aplica as migrations, troca a versão e confere se ela abriu. Se não abrir em 60 s, volta sozinho para a versão anterior. **As migrations não voltam**: se a versão antiga não funcionar com o banco novo, restaure o backup feito logo antes. Não precisa de administrador.

O deploy recusa código fora da `main` ou com alterações não commitadas, para trabalho em andamento não chegar ao app com seus dados. Numa emergência: `npm run local:deploy -- --forcar`.

## Onde olhar quando algo der errado

Tudo em `%LOCALAPPDATA%\controle-gastos`:

| Arquivo | O que é |
|---|---|
| `app.env` | Configuração e segredos. Nunca copie para o repositório. Depois de mudar, reinicie o app |
| `logs/app.log` | Saída do app e do supervisor (quedas e reinícios) |
| `logs/backup.log` | Resultado de cada backup |
| `backups/` | Últimos 30 backups |
| `releases/`, `current.txt` | Versões instaladas e qual está no ar |

- **Reiniciar:** no Agendador de Tarefas, encerre e execute "Controle de Gastos"; ou regrave `current.txt` com o mesmo conteúdo.
- **Voltar de versão:** escreva em `current.txt` o nome de outra pasta de `releases/`. A troca leva cerca de 2 s.
- **O PC precisa estar ligado e acordado.** Suspenso, o app não responde e as tarefas agendadas esperam.

## Backup

Todo dia às 12:30 (ou quando o PC ligar, se estava desligado), e antes de cada atualização. Para fazer na hora: `npm run local:backup`.

Os backups ficam no mesmo disco do banco: se o disco morrer, os dois se perdem. Preencha `BACKUP_COPY_DIR` no `app.env` com uma pasta em outro disco ou sincronizada com a nuvem para gravar uma segunda cópia.

Restaurar, com o app parado (encerre a tarefa "Controle de Gastos"). O comando pede a senha do banco, que está em `DATABASE_URL` no `app.env`:

```powershell
& "C:\Program Files\PostgreSQL\16\bin\pg_restore.exe" --clean --if-exists --no-owner --single-transaction `
  -h 127.0.0.1 -U controle_gastos -d controle_gastos "$env:LOCALAPPDATA\controle-gastos\backups\<arquivo>.dump"
```

## Acesso pelo celular (Tailscale)

`tailscale serve --bg 4310` publica o app com HTTPS **só para os seus aparelhos** na rede Tailscale. Nunca use `tailscale funnel`, que abre para a internet inteira. O HTTPS é obrigatório: o cookie de login só funciona com ele.

- Ver o endereço: `tailscale serve status`. Desligar: `tailscale serve reset`.
- No celular: instale o Tailscale, entre com a mesma conta e abra o endereço. "Adicionar à tela inicial" instala o app.
- O webhook da Pluggy não alcança o PC. A sincronização a cada 6 h cobre isso.

## Instalar do zero (outro PC ou reinstalação)

1. Instale Node 24, PostgreSQL 16 e Tailscale. Rode `npm ci` nesta pasta e preencha as chaves da Pluggy no `.env.local`.
2. Grave a senha do usuário `postgres` e a senha do app (12 caracteres ou mais) em dois arquivos temporários e rode `npm run local:setup -- <arquivo-postgres> <arquivo-app>`. Apague os arquivos.
3. Dados: restaure um backup (acima), **ou** copie um PGlite com `DATABASE_URL=<do app.env> npx tsx scripts/local/copy-pglite.ts .data/pglite`, **ou** comece vazio: aplique `npm run db:migrate` e `npm run db:seed` com a mesma `DATABASE_URL`.
4. `npm run local:deploy -- --no-wait`
5. Num PowerShell **como administrador**: `powershell -ExecutionPolicy Bypass -File scripts\local\install-tasks.ps1`
6. `tailscale up`, `tailscale set --unattended=true` e `tailscale serve --bg 4310`.

Para desinstalar: `Unregister-ScheduledTask 'Controle de Gastos*'` como administrador, `tailscale serve reset` e apague a pasta. O banco continua no PostgreSQL.

## Testes no PostgreSQL

Os testes usam PGlite em memória. Para rodar a mesma suíte num PostgreSQL **descartável** (cada teste cria um banco `cg_test_*` e não apaga): `TEST_DATABASE_URL=postgres://postgres:<senha>@127.0.0.1:<porta>/postgres npm test`.
