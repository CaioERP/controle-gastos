// Mantém o app no ar. Roda a partir da pasta da instalação (o deploy copia este arquivo para lá), por
// isso não importa nada do repositório. Quem o inicia é a tarefa "Controle de Gastos" do Windows.
// - servidor caiu: sobe de novo, com espera crescente;
// - current.txt mudou (deploy ou volta de versão): encerra o servidor e sobe a versão indicada.
import { spawn } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, openSync, closeSync, readFileSync, renameSync, statSync, watchFile, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const HOME = import.meta.dirname;
const CURRENT = join(HOME, 'current.txt');
const LOGS = join(HOME, 'logs');
const APP_LOG = join(LOGS, 'app.log');
const PORT = process.env.APP_PORT || '4310';
const MAX_LOG_BYTES = 5 * 1024 * 1024;
const MAX_DELAY_MS = 60_000;
const STABLE_MS = 5 * 60_000;

mkdirSync(LOGS, { recursive: true });

let child = null;
let retryTimer = null;
let delayMs = 1_000;
let switching = false;

function log(message) {
  appendFileSync(APP_LOG, `[supervisor ${new Date().toISOString()}] ${message}\n`);
}

function readCurrent() {
  return existsSync(CURRENT) ? readFileSync(CURRENT, 'utf8').trim() : '';
}

function rotateLog() {
  if (existsSync(APP_LOG) && statSync(APP_LOG).size > MAX_LOG_BYTES) renameSync(APP_LOG, join(LOGS, 'app.old.log'));
}

function start() {
  retryTimer = null;
  rotateLog();
  const release = readCurrent();
  const cwd = join(HOME, 'releases', release);
  if (!release || !existsSync(join(cwd, 'server.js'))) {
    log(`versão "${release}" não encontrada; aguardando o próximo deploy`);
    return;
  }

  const startedAt = Date.now();
  const out = openSync(APP_LOG, 'a');
  child = spawn(process.execPath, [`--env-file=${join(HOME, 'app.env')}`, 'server.js'], {
    cwd,
    env: { ...process.env, NODE_ENV: 'production', PORT, HOSTNAME: '127.0.0.1' },
    stdio: ['ignore', out, out],
    windowsHide: true,
  });
  closeSync(out);
  log(`versão ${release} iniciada (pid ${child.pid}, porta ${PORT})`);
  writeFileSync(join(HOME, 'running.json'), JSON.stringify({ release, pid: child.pid, startedAt: new Date().toISOString() }));

  let ended = false;
  const onEnd = (reason) => {
    if (ended) return;
    ended = true;
    child = null;
    if (switching || Date.now() - startedAt > STABLE_MS) delayMs = 1_000;
    log(`servidor encerrado (${reason}); novo início em ${delayMs / 1000} s`);
    retryTimer = setTimeout(start, delayMs);
    if (!switching) delayMs = Math.min(delayMs * 2, MAX_DELAY_MS);
    switching = false;
  };
  child.on('exit', (code, signal) => onEnd(`código ${code ?? signal}`));
  child.on('error', (err) => onEnd(err.message));
}

watchFile(CURRENT, { interval: 1_000 }, (now, before) => {
  if (now.mtimeMs === before.mtimeMs) return;
  log(`trocando para a versão ${readCurrent()}`);
  if (child) {
    switching = true;
    child.kill();
    return;
  }
  clearTimeout(retryTimer);
  delayMs = 1_000;
  start();
});

for (const signal of ['SIGINT', 'SIGTERM', 'SIGBREAK']) {
  process.on(signal, () => {
    child?.kill();
    process.exit(0);
  });
}

start();
