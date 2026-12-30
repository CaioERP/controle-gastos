// Publica a versão atual do repositório no app instalado: npm run local:deploy
// build → cópia para releases/ → backup → migrations → troca de versão → confere se subiu (senão, volta).
import { execFileSync } from 'node:child_process';
import { copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { cp } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { loadEnvFile } from 'node:process';
import { deployBlocker } from './deploy-guard.mjs';
import { ENV_FILE, HOME, PORT } from './home.mjs';

const ROOT = resolve(import.meta.dirname, '../..');
const KEEP_RELEASES = 3;
const START_TIMEOUT_MS = 60_000;
const port = process.env.APP_PORT || PORT;
const currentFile = join(HOME, 'current.txt');

const git = (...args) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' }).trim();
const node = (args, env = {}) =>
  execFileSync(process.execPath, args, { cwd: ROOT, stdio: 'inherit', env: { ...process.env, ...env } });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Troca atômica: o supervisor nunca lê o arquivo pela metade. */
function setCurrent(release) {
  writeFileSync(`${currentFile}.tmp`, release);
  renameSync(`${currentFile}.tmp`, currentFile);
}

async function build(release) {
  // O banco em memória impede o build de abrir o PGlite de desenvolvimento, que aceita um processo só.
  node(['node_modules/next/dist/bin/next', 'build'], { LOCAL_RELEASE: 'true', DATABASE_URL: 'pglite://memory' });
  const target = join(HOME, 'releases', release);
  // O Next cria links em .next/node_modules. Só o `cp` assíncrono os troca por cópias: o `cpSync` ignora
  // `dereference` nos links internos, e a versão instalada ficaria presa à pasta de build do repositório.
  await cp(join(ROOT, '.next/standalone'), target, { recursive: true, dereference: true });
  cpSync(join(ROOT, '.next/static'), join(target, '.next/static'), { recursive: true });
  cpSync(join(ROOT, 'public'), join(target, 'public'), { recursive: true });
  // A configuração vem só do app.env. Os .env do repositório são de desenvolvimento.
  for (const f of readdirSync(target)) if (f.startsWith('.env') || f === '.data') rmSync(join(target, f), { recursive: true });
}

async function isUp(release) {
  const deadline = Date.now() + START_TIMEOUT_MS;
  while (Date.now() < deadline) {
    await sleep(1_000);
    try {
      if (JSON.parse(readFileSync(join(HOME, 'running.json'), 'utf8')).release !== release) continue;
      const res = await fetch(`http://127.0.0.1:${port}/login`, { signal: AbortSignal.timeout(5_000) });
      if (res.ok) return true;
    } catch {
      // ainda subindo
    }
  }
  return false;
}

async function main() {
  if (!existsSync(ENV_FILE)) throw new Error(`${ENV_FILE} não existe. Rode antes: npm run local:setup (docs/LOCAL.md)`);

  const branch = git('branch', '--show-current');
  const dirty = git('status', '--porcelain') !== '';
  const blocker = deployBlocker({ branch, dirty, force: process.argv.includes('--forcar') });
  if (blocker) throw new Error(blocker);

  const stamp = new Date().toISOString().replace(/\D/g, '').slice(0, 14);
  const release = `${stamp}-${git('rev-parse', '--short', 'HEAD')}${dirty ? '-alterado' : ''}`;
  const previous = existsSync(currentFile) ? readFileSync(currentFile, 'utf8').trim() : '';
  console.log(`Publicando ${release} (branch ${branch || 'nenhuma'})`);

  mkdirSync(join(HOME, 'releases'), { recursive: true });
  await build(release);

  loadEnvFile(ENV_FILE);
  node([join(import.meta.dirname, 'backup.mjs')], { APP_HOME: HOME });
  node(['node_modules/tsx/dist/cli.mjs', 'scripts/migrate.ts']);

  for (const f of ['supervisor.mjs', 'backup.mjs']) copyFileSync(join(import.meta.dirname, f), join(HOME, f));
  setCurrent(release);

  if (process.argv.includes('--no-wait')) {
    console.log('Versão pronta. Ela sobe quando a tarefa do Windows iniciar.');
    return;
  }
  if (!(await isUp(release))) {
    if (previous) setCurrent(previous);
    throw new Error(
      `a versão nova não respondeu em ${START_TIMEOUT_MS / 1000} s` +
        (previous ? `; voltei para ${previous}` : '') +
        `. Veja ${join(HOME, 'logs', 'app.log')}`,
    );
  }

  const old = readdirSync(join(HOME, 'releases')).filter((r) => r !== release && r !== previous).sort();
  for (const r of old.slice(0, Math.max(0, old.length - (KEEP_RELEASES - 2)))) {
    rmSync(join(HOME, 'releases', r), { recursive: true });
  }
  console.log(`No ar: http://localhost:${port}`);
}

main().catch((err) => {
  console.error(`Deploy falhou: ${err.message}`);
  process.exit(1);
});
