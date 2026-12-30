import { sql } from 'drizzle-orm';
import type { Db } from '@/server/db/client';
import { accounts, categories, transactions } from '@/server/db/schema';
import type { SpentRow } from '@/server/limits/spent';
import { buildTxWhere } from '@/server/queries/base';
import { joinLedger, spendValue } from './select';

/**
 * Gasto da janela agrupado por categoria, categoria pai, forma de pagamento e conta, para calcular
 * várias metas com `spentForLimit` numa consulta só. Inclui contas fora dos totais (marcadas em
 * `inTotals`), que só contam em metas da própria conta.
 */
export async function getSpentRows(db: Db, range: { from: string; to: string }): Promise<SpentRow[]> {
  const where = buildTxWhere(
    { from: range.from, to: range.to, basis: 'accrual' },
    { forTotals: false },
  );

  const rows = await joinLedger(
    db
      .select({
        categoryId: transactions.categoryId,
        categoryParentId: categories.parentId,
        paymentMethod: transactions.paymentMethod,
        accountId: transactions.accountId,
        inTotals: accounts.includeInTotals,
        spentCents: sql<number>`coalesce(sum(${spendValue}), 0)`,
      })
      .from(transactions)
      .$dynamic(),
    ['category'],
  )
    .where(where)
    .groupBy(
      transactions.categoryId,
      categories.parentId,
      transactions.paymentMethod,
      transactions.accountId,
      accounts.includeInTotals,
    );

  return rows.map((r) => ({ ...r, spentCents: Number(r.spentCents ?? 0) }));
}
