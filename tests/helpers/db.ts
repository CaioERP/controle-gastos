import { randomUUID } from 'node:crypto';
import { Client } from 'pg';
import { createDb, type Db } from '@/server/db/client';
import { runMigrations } from '@/server/db/migrate';

/**
 * Banco novo com todas as migrations aplicadas. Use um por arquivo de teste (beforeAll).
 * Padrão: PGlite em memória. Com TEST_DATABASE_URL (superusuário de um PostgreSQL descartável),
 * cria um banco por chamada lá, para conferir que o app se comporta igual em produção.
 */
export async function createTestDb(): Promise<Db> {
  const url = process.env.TEST_DATABASE_URL ? await createPostgresDb(process.env.TEST_DATABASE_URL) : 'pglite://memory';
  const db = createDb(url);
  await runMigrations(db, url);
  return db;
}

async function createPostgresDb(adminUrl: string): Promise<string> {
  const name = `cg_test_${randomUUID().replaceAll('-', '')}`;
  const admin = new Client({ connectionString: adminUrl });
  await admin.connect();
  // template0: criações simultâneas a partir do template1 bloqueiam umas às outras.
  await admin.query(`CREATE DATABASE ${name} TEMPLATE template0`);
  await admin.end();
  const url = new URL(adminUrl);
  url.pathname = `/${name}`;
  return url.toString();
}
