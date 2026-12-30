import { eq, sql, type SQL } from 'drizzle-orm';
import { alias, type PgSelect } from 'drizzle-orm/pg-core';
import {
  accounts,
  categories,
  institutions,
  invoices,
  merchants,
  transactions,
} from '@/server/db/schema';
import type { TxFilters } from '@/server/domain/filters';

export const parentCategories = alias(categories, 'parent_categories');

/**
 * Data efetiva conforme o regime (R5):
 * competência = data da transação; caixa = vencimento da fatura para cartão, data da transação para o resto.
 * Exige join do livro-razão (`joinLedger`).
 */
export function effectiveDate(basis?: TxFilters['basis']): SQL<string> {
  if (basis === 'cash') {
    return sql<string>`coalesce(case when ${accounts.type} = 'credit_card' then ${invoices.dueDate} end, ${transactions.date})`;
  }
  return sql<string>`${transactions.date}`;
}

/** Valor de gasto positivo: despesa conta positivo, estorno abate. */
export const spendValue = sql<number>`case when ${transactions.kind} in ('expense','refund') then -${transactions.amountCents} else 0 end`;
export const incomeValue = sql<number>`case when ${transactions.kind} = 'income' then ${transactions.amountCents} else 0 end`;

export type LedgerJoin = 'category' | 'parentCategory' | 'institution' | 'merchant';

/** Junta conta e fatura sempre; o resto só quando pedido. Ninguém mais escreve esses joins à mão. */
export function joinLedger<T extends PgSelect>(query: T, joins: readonly LedgerJoin[] = []): T {
  let q = query
    .innerJoin(accounts, eq(accounts.id, transactions.accountId))
    .leftJoin(invoices, eq(invoices.id, transactions.invoiceId)) as unknown as PgSelect;
  const set = new Set(joins);
  if (set.has('category') || set.has('parentCategory')) {
    q = q.leftJoin(categories, eq(categories.id, transactions.categoryId)) as unknown as PgSelect;
  }
  if (set.has('parentCategory')) {
    q = q.leftJoin(parentCategories, eq(parentCategories.id, categories.parentId)) as unknown as PgSelect;
  }
  if (set.has('institution')) {
    q = q.leftJoin(institutions, eq(institutions.id, accounts.institutionId)) as unknown as PgSelect;
  }
  if (set.has('merchant')) {
    q = q.leftJoin(merchants, eq(merchants.id, transactions.merchantId)) as unknown as PgSelect;
  }
  return q as unknown as T;
}
