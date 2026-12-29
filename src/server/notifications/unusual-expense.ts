import { and, eq, inArray, sql } from 'drizzle-orm';
import type { Db } from '@/server/db/client';
import { categories, transactions } from '@/server/db/schema';
import { addDaysISO } from '@/server/domain/dates';
import { formatBRL } from '@/server/domain/money';
import { txLive } from '@/server/ledger';
import type { Notice } from './emit';

export async function unusualExpenseNotices(
  db: Db,
  today: string,
  transactionIds?: string[],
): Promise<Notice[]> {
  // Transações elegíveis: despesa recente >= R$ 100 (amountCents <= -10000)
  const txConds = [
    txLive,
    eq(transactions.kind, 'expense'),
    sql`${transactions.amountCents} <= -10000`,
    sql`${transactions.categoryId} is not null`,
  ];

  // A janela de 7 dias vale sempre: a primeira sincronização ou a importação de um extrato antigo
  // trazem meses de histórico, e só despesa recente deve virar aviso.
  const sinceDate = addDaysISO(today, -7);
  txConds.push(sql`${transactions.date} >= ${sinceDate}`);
  txConds.push(sql`${transactions.date} <= ${today}`);
  if (transactionIds && transactionIds.length > 0) {
    txConds.push(inArray(transactions.id, transactionIds));
  }

  const candidateTxs = await db
    .select({
      id: transactions.id,
      date: transactions.date,
      amountCents: transactions.amountCents,
      description: transactions.description,
      categoryId: transactions.categoryId,
      categoryName: categories.name,
    })
    .from(transactions)
    .leftJoin(categories, eq(categories.id, transactions.categoryId))
    .where(and(...txConds));

  const notices: Notice[] = [];

  for (const tx of candidateTxs) {
    if (!tx.categoryId) continue;

    const windowStart = addDaysISO(tx.date, -90);
    const pastExpenses = await db
      .select({
        amountCents: transactions.amountCents,
      })
      .from(transactions)
      .where(
        and(
          txLive,
          eq(transactions.categoryId, tx.categoryId),
          eq(transactions.kind, 'expense'),
          sql`${transactions.date} >= ${windowStart}`,
          sql`${transactions.date} <= ${tx.date}`,
          sql`${transactions.id} <> ${tx.id}`,
        ),
      );

    if (pastExpenses.length >= 5) {
      const values = pastExpenses.map((p) => -p.amountCents);
      const sum = values.reduce((acc, v) => acc + v, 0);
      const mean = sum / values.length;
      const variance =
        values.reduce((acc, v) => acc + Math.pow(v - mean, 2), 0) / values.length;
      const stdDev = Math.sqrt(variance);

      const currentExpense = -tx.amountCents;
      if (currentExpense > mean + 2 * stdDev) {
        const catLabel = tx.categoryName ?? 'Categoria';
        notices.push({
          type: 'unusual_expense',
          title: `Gasto fora do padrão: ${tx.description}`,
          message: `A despesa de ${formatBRL(currentExpense)} é significativamente maior que a sua média em ${catLabel} (${formatBRL(Math.round(mean))}).`,
          actionUrl: `/transacoes?q=${encodeURIComponent(tx.description)}`,
          entityType: 'transaction',
          entityId: tx.id,
          fingerprint: `tx:${tx.id}:unusual`,
        });
      }
    }
  }

  return notices;
}
