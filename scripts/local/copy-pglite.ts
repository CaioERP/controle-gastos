// Cópia única dos dados do PGlite local para o PostgreSQL (tarefa A5-03).
// Uso, com o `npm run dev` parado: DATABASE_URL=postgres://... npx tsx scripts/local/copy-pglite.ts .data/pglite
// A origem é só lida: o trabalho acontece numa cópia temporária dela. Tudo entra numa transação, que só
// confirma se a contagem e o md5 de todas as tabelas baterem com a origem.
import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { Client } from 'pg';
import { createDb, type Db } from '../../src/server/db/client';
import { runMigrations } from '../../src/server/db/migrate';

type Row = Record<string, unknown>;
type Query = (text: string, params?: unknown[]) => Promise<Row[]>;

const quote = (name: string) => `"${name.replaceAll('"', '""')}"`;

/** Tabelas em ordem de dependência: quem é referenciado vem antes. Autorreferência não conta. */
async function tablesInOrder(query: Query): Promise<string[]> {
  const tables = (await query(`select tablename from pg_tables where schemaname = 'public' order by 1`)).map((r) => String(r.tablename));
  const deps = await query(
    `select c.relname as child, p.relname as parent from pg_constraint k
     join pg_class c on c.oid = k.conrelid join pg_class p on p.oid = k.confrelid
     where k.contype = 'f' and k.conrelid <> k.confrelid and k.connamespace = 'public'::regnamespace`,
  );
  const done: string[] = [];
  while (done.length < tables.length) {
    const next = tables.filter(
      (t) => !done.includes(t) && deps.every((d) => d.child !== t || done.includes(String(d.parent))),
    );
    if (next.length === 0) throw new Error('dependência circular entre tabelas');
    done.push(...next);
  }
  return done;
}

async function digest(query: Query, table: string): Promise<string> {
  const [row] = await query(
    `select count(*)::int as n, coalesce(md5(string_agg(h, '' order by h collate "C")), '') as md5
     from (select md5(to_jsonb(t)::text) as h from ${quote(table)} t) x`,
  );
  return `${row!.n}:${row!.md5}`;
}

async function main() {
  const source = process.argv[2];
  const url = process.env.DATABASE_URL;
  if (!source || !url?.startsWith('postgres')) {
    throw new Error('uso: DATABASE_URL=postgres://... npx tsx scripts/local/copy-pglite.ts <pasta-pglite>');
  }

  const temp = mkdtempSync(join(tmpdir(), 'cg-copia-'));
  const target = new Client({ connectionString: url });
  try {
    cpSync(source, join(temp, 'db'), { recursive: true });
    const lite = new PGlite(join(temp, 'db'));
    await runMigrations(drizzle(lite) as unknown as Db, 'pglite://copia');
    await runMigrations(createDb(url), url);
    await target.connect();

    const from: Query = async (text, params) => (await lite.query<Row>(text, params)).rows;
    const to: Query = async (text, params) => (await target.query<Row>(text, params)).rows;
    // O md5 compara o texto das linhas: os dois lados precisam escrever datas no mesmo fuso.
    await from(`set timezone = 'UTC'`);
    await to(`set timezone = 'UTC'`);

    const tables = await tablesInOrder(to);
    for (const t of tables) {
      const [row] = await to(`select exists (select 1 from ${quote(t)}) as filled`);
      if (row!.filled) throw new Error(`o destino já tem dados na tabela ${t}; nada foi copiado`);
    }

    await to('begin');
    for (const t of tables) {
      const [row] = await from(`select coalesce(json_agg(t), '[]')::text as data from ${quote(t)} t`);
      await to(`insert into ${quote(t)} select * from json_populate_recordset(null::${quote(t)}, $1::json)`, [row!.data]);
      const [a, b] = [await digest(from, t), await digest(to, t)];
      if (a !== b) throw new Error(`a tabela ${t} não conferiu (origem ${a}, destino ${b}); nada foi copiado`);
      console.log(`${t}: ${a.split(':')[0]} linhas conferidas`);
    }
    await to('commit');
    await lite.close();
    console.log('Cópia concluída e conferida.');
  } finally {
    await target.end().catch(() => {}); // sem commit, encerrar a conexão desfaz tudo
    rmSync(temp, { recursive: true, force: true });
  }
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(`Cópia falhou: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  });
