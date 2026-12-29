// Preparação única: cria o usuário e o banco no PostgreSQL e o app.env da instalação.
// Uso: npm run local:setup -- <arquivo com a senha do postgres> <arquivo com a senha do app>
// As senhas vêm de arquivos para não aparecerem no histórico do terminal nem na lista de processos.
import { randomBytes, scryptSync } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import pg from 'pg';
import { ENV_FILE, HOME } from './home.mjs';

const NAME = 'controle_gastos';
const COPIED_KEYS = [
  'PLUGGY_CLIENT_ID', 'PLUGGY_CLIENT_SECRET', 'PLUGGY_ITEM_IDS', 'PLUGGY_WEBHOOK_SECRET',
  'BRAPI_TOKEN', 'COINGECKO_API_KEY', 'APP_TOTP_SECRET',
  'VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY', 'VAPID_SUBJECT',
];

const readSecret = (path) => readFileSync(path, 'utf8').replace(/\r?\n$/, '');

/** Mesmo formato de src/server/auth/password.ts. */
function hashPassword(password) {
  const salt = randomBytes(16);
  return ['scrypt', salt.toString('hex'), scryptSync(password, salt, 64).toString('hex')].join(':');
}

async function main() {
  const [pgPasswordFile, appPasswordFile] = process.argv.slice(2);
  if (!pgPasswordFile || !appPasswordFile) throw new Error('uso: npm run local:setup -- <senha-postgres> <senha-app> (arquivos)');
  if (existsSync(ENV_FILE)) throw new Error(`${ENV_FILE} já existe; apague-o para refazer a preparação`);
  const appPassword = readSecret(appPasswordFile);
  if (appPassword.length < 12) throw new Error('a senha do app precisa de pelo menos 12 caracteres');

  const host = process.env.PGHOST || '127.0.0.1';
  const port = Number(process.env.PGPORT || 5432);
  const admin = new pg.Client({ host, port, user: 'postgres', database: 'postgres', password: readSecret(pgPasswordFile) });
  await admin.connect();
  const dbPassword = randomBytes(24).toString('hex');
  const { rowCount: roleExists } = await admin.query('select 1 from pg_roles where rolname = $1', [NAME]);
  await admin.query(`${roleExists ? 'ALTER' : 'CREATE'} ROLE ${NAME} LOGIN PASSWORD '${dbPassword}'`);
  const { rowCount: dbExists } = await admin.query('select 1 from pg_database where datname = $1', [NAME]);
  if (!dbExists) await admin.query(`CREATE DATABASE ${NAME} OWNER ${NAME} ENCODING 'UTF8' TEMPLATE template0`);
  await admin.query(`REVOKE CONNECT ON DATABASE ${NAME} FROM PUBLIC`);
  await admin.end();

  const dev = existsSync('.env.local') ? parseEnv(readFileSync('.env.local', 'utf8')) : {};
  const values = {
    DATABASE_URL: `postgres://${NAME}:${dbPassword}@${host}:${port}/${NAME}`,
    APP_PASSWORD_HASH: hashPassword(appPassword),
    SESSION_SECRET: randomBytes(32).toString('hex'),
    CRON_SECRET: randomBytes(32).toString('hex'),
    SCHEDULER_ENABLED: 'true',
    ...Object.fromEntries(COPIED_KEYS.map((k) => [k, dev[k] ?? ''])),
    BACKUP_COPY_DIR: '',
  };
  mkdirSync(HOME, { recursive: true });
  writeFileSync(ENV_FILE, Object.entries(values).map(([k, v]) => `${k}=${v}\n`).join(''), { mode: 0o600 });
  console.log(`Banco "${NAME}" pronto e configuração criada em ${ENV_FILE}`);
}

main().catch((err) => {
  console.error(`Preparação falhou: ${err.message}`);
  process.exit(1);
});
