import { desc, eq, sql } from 'drizzle-orm';
import type { Db } from '@/server/db/client';
import { tags, transactions, transactionTags } from '@/server/db/schema';
import type { Dimension, TxFilters } from '@/server/domain/filters';
import { incomeValue, joinLedger, spendValue, type LedgerJoin } from '@/server/ledger';
import { buildTxWhere, dimensionSql } from './base';

export type BreakdownItem = {
  key: string;
  label: string;
  color: string | null;
  totalCents: number;
  count: number;
};

/**
 * Quebra do gasto (ou receita) por dimensão, ordenada por total decrescente.
 * Linhas com total zero são omitidas; linhas negativas (estornos maiores que as compras no período)
 * são mantidas para que a soma das linhas seja sempre igual ao total de getSpendingSummary.
 */
export async function getBreakdown(
  db: Db,
  f: TxFilters,
  by: Dimension,
  measure: 'expense' | 'income' = 'expense'
): Promise<BreakdownItem[]> {
  const where = buildTxWhere(f, { forTotals: true });
  const valueExpr = measure === 'expense' ? spendValue : incomeValue;
  const dim = dimensionSql(by);

  const joins: LedgerJoin[] = [];
  if (by === 'category' || by === 'parentCategory' || f.categoryIds?.length) joins.push('category');
  if (by === 'parentCategory' || f.categoryIds?.length) joins.push('parentCategory');
  if (by === 'institution' || by === 'account' || f.institutionIds?.length) joins.push('institution');
  if (by === 'merchant') joins.push('merchant');

  let query = joinLedger(
    db
      .select({
        key: dim.key,
        label: dim.label,
        color: dim.color,
        totalCents: sql<number>`coalesce(sum(${valueExpr}), 0)`,
        count: sql<number>`count(${transactions.id})`,
      })
      .from(transactions)
      .$dynamic(),
    joins,
  );

  // O filtro de etiqueta já é um exists no buildTxWhere; o join só serve para agrupar por etiqueta (senão duplica as somas)
  if (by === 'tag') {
    query = query
      .innerJoin(transactionTags, eq(transactionTags.transactionId, transactions.id))
      .innerJoin(tags, eq(tags.id, transactionTags.tagId));
  }

  const rows = await query
    .where(where)
    .groupBy(...dim.groupBy)
    .orderBy(desc(sql`coalesce(sum(${valueExpr}), 0)`));

  const items: BreakdownItem[] = [];
  for (const r of rows) {
    const totalCents = Number(r.totalCents ?? 0);
    if (totalCents === 0) continue;

    const label = dim.mapLabel ? dim.mapLabel(r.key, r.label) : r.label;
    items.push({
      key: r.key,
      label,
      color: r.color ?? null,
      totalCents,
      count: Number(r.count ?? 0),
    });
  }

  return items;
}
