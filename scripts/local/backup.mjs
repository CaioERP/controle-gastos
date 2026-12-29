// Backup do banco do app instalado (pg_dump no formato custom). O deploy copia este arquivo para a pasta
// da instalação, de onde a tarefa diária do Windows o executa; por isso não importa nada do repositório.
// Restaurar: ver docs/LOCAL.md.
import { execFileSync } from 'node:child_process';
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import { loadEnvFile } from 'node:process';

const installed = existsSync(join(import.meta.dirname, 'app.env'));
const HOME = installed
  ? import.meta.dirname
  : process.env.APP_HOME || join(process.env.LOCALAPPDATA ?? '.', 'controle-gastos');
const KEEP = 30;
const PATTERN = /^gastos-\d{8}-\d{6}\.dump$/;

function prune(dir) {
  const old = readdirSync(dir).filter((f) => PATTERN.test(f)).sort().slice(0, -KEEP);
  for (const f of old) rmSync(join(dir, f));
}

function run() {
  loadEnvFile(join(HOME, 'app.env'));
  const url = new URL(process.env.DATABASE_URL);
  const bin = process.env.PG_BIN || 'C:/Program Files/PostgreSQL/16/bin';
  // A senha vai por variável de ambiente para não aparecer na lista de processos.
  const env = {
    ...process.env,
    PGHOST: url.hostname,
    PGPORT: url.port || '5432',
    PGUSER: decodeURIComponent(url.username),
    PGPASSWORD: decodeURIComponent(url.password),
    PGDATABASE: url.pathname.slice(1),
  };

  const dir = join(HOME, 'backups');
  mkdirSync(dir, { recursive: true });
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  const stamp = `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
  const file = join(dir, `gastos-${stamp}.dump`);
  const partial = `${file}.parcial`;
  try {
    execFileSync(join(bin, 'pg_dump.exe'), ['--format=custom', '--no-owner', `--file=${partial}`], { env, windowsHide: true });
    // Lê o índice do arquivo: um dump truncado falha aqui, antes de contar como backup.
    execFileSync(join(bin, 'pg_restore.exe'), ['--list', partial], { env, stdio: 'ignore', windowsHide: true });
    renameSync(partial, file);
  } finally {
    rmSync(partial, { force: true });
  }
  prune(dir);

  // Cópia em outro disco ou pasta sincronizada. Opcional: BACKUP_COPY_DIR no app.env.
  const copyDir = process.env.BACKUP_COPY_DIR;
  if (copyDir) {
    mkdirSync(copyDir, { recursive: true });
    copyFileSync(file, join(copyDir, basename(file)));
    prune(copyDir);
  }
  return `${file} (${Math.round(statSync(file).size / 1024)} KiB)${copyDir ? ' + cópia' : ''}`;
}

mkdirSync(join(HOME, 'logs'), { recursive: true });
const record = (m) => appendFileSync(join(HOME, 'logs', 'backup.log'), `${new Date().toISOString()} ${m}\n`);
try {
  const result = run();
  record(`ok ${result}`);
  console.log(`Backup: ${result}`);
} catch (err) {
  record(`ERRO ${err.message}`);
  console.error(`Backup falhou: ${err.message}`);
  process.exit(1);
}
