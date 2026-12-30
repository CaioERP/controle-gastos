import { describe, expect, it } from 'vitest';
import { and, between, eq, isNotNull, ne } from 'drizzle-orm';
import { createTestDb } from '../../../tests/helpers/db';
import { loadFixtures } from '../../../tests/fixtures/load';
import type { Db } from '../db/client';
import { accounts, categories, transactions } from '../db/schema';
import { seedBase } from '../db/seed';
import type { PaymentMethod } from '../domain/enums';
import { getSpentRows } from '../ledger';
import { getSpendingSummary } from '../queries/summary';
import { getLimitPeriodRange } from './engine';
import { limitPace, spentForLimit } from './spent';

async function summarySpent(
  db: Db,
  crit: { categoryId?: string; paymentMethod?: PaymentMethod; accountId?: string },
  range: { from: string; to: string },
): Promise<number> {
  const s = await getSpendingSummary(db, {
    from: range.from,
    to: range.to,
    basis: 'accrual',
    categoryIds: crit.categoryId ? [crit.categoryId] : undefined,
    paymentMethods: crit.paymentMethod ? [crit.paymentMethod] : undefined,
    accountIds: crit.accountId ? [crit.accountId] : undefined,
  });
  return s.expenseCents;
}

describe('spentForLimit batch evaluation (A6-11)', () => {
  it('produz exatamente o mesmo resultado que getSpendingSummary para cada tipo de meta', async () => {
    const db = await createTestDb();
    await seedBase(db);
    const refDate = '2026-10-15';
    await loadFixtures(db, { referenceDate: refDate, months: 6, seed: 42 });

    const range = getLimitPeriodRange('monthly', refDate);

    // Encontra categoria filha e categoria pai
    const [childCat] = await db
      .select({ id: categories.id, parentId: categories.parentId })
      .from(categories)
      .where(isNotNull(categories.parentId))
      .limit(1);

    expect(childCat).toBeDefined();
    const parentId = childCat!.parentId!;

    // Encontra uma conta
    const [acc] = await db
      .select({ id: accounts.id })
      .from(accounts)
      .where(eq(accounts.includeInTotals, true))
      .limit(1);

    expect(acc).toBeDefined();

    // Uma conta com gasto no mês fica fora dos totais: só conta na meta da própria conta
    const [outTx] = await db
      .select({ accountId: transactions.accountId })
      .from(transactions)
      .where(
        and(
          ne(transactions.accountId, acc!.id),
          eq(transactions.kind, 'expense'),
          between(transactions.date, range.from, range.to),
        ),
      )
      .limit(1);
    expect(outTx).toBeDefined();
    await db.update(accounts).set({ includeInTotals: false }).where(eq(accounts.id, outTx!.accountId));

    const rows = await getSpentRows(db, range);

    // 1. Meta por categoria filha
    const critChild = { categoryId: childCat!.id };
    const spentChildBatch = spentForLimit(critChild, rows);
    const spentChildSummary = await summarySpent(db, critChild, range);
    expect(spentChildBatch).toBe(spentChildSummary);

    // 2. Meta por categoria pai (deve incluir as filhas)
    const critParent = { categoryId: parentId };
    const spentParentBatch = spentForLimit(critParent, rows);
    const spentParentSummary = await summarySpent(db, critParent, range);
    expect(spentParentBatch).toBe(spentParentSummary);
    expect(spentParentBatch).toBeGreaterThan(0);

    // 3. Meta por forma de pagamento
    const critPayment = { paymentMethod: 'credit_card_single' as const };
    const spentPaymentBatch = spentForLimit(critPayment, rows);
    const spentPaymentSummary = await summarySpent(db, critPayment, range);
    expect(spentPaymentBatch).toBe(spentPaymentSummary);
    expect(spentPaymentBatch).toBeGreaterThan(0);

    // 4. Meta por conta
    const critAccount = { accountId: acc!.id };
    const spentAccountBatch = spentForLimit(critAccount, rows);
    const spentAccountSummary = await summarySpent(db, critAccount, range);
    expect(spentAccountBatch).toBe(spentAccountSummary);

    // 5. Meta mista (categoria e forma de pagamento)
    const critMixed = {
      categoryId: parentId,
      paymentMethod: 'pix' as const,
    };
    const spentMixedBatch = spentForLimit(critMixed, rows);
    const spentMixedSummary = await summarySpent(db, critMixed, range);
    expect(spentMixedBatch).toBe(spentMixedSummary);

    // 6. Meta da conta fora dos totais
    const critOut = { accountId: outTx!.accountId };
    const spentOutBatch = spentForLimit(critOut, rows);
    expect(spentOutBatch).toBe(await summarySpent(db, critOut, range));
    expect(spentOutBatch).toBeGreaterThan(0);
  });
});

describe('limitPace', () => {
  it('retorna accelerated com burstDate e projectedExceedDays quando projeção estoura antes do fim', () => {
    const res = limitPace({
      spentCents: 50000,
      amountCents: 100000,
      spentPercent: 50,
      from: '2026-10-01',
      to: '2026-10-31',
      today: '2026-10-10',
      notifyPace: true,
    });
    expect(res.status).toBe('accelerated');
    expect(res.projectedExceedDays).toBe(10);
    expect(res.burstDate).toBe('2026-10-20');
    expect(res.dailyRateCents).toBe(5000);
  });

  it('retorna null quando notifyPace está desligado ou já atingiu 100%', () => {
    expect(
      limitPace({
        spentCents: 100000,
        amountCents: 100000,
        spentPercent: 100,
        from: '2026-10-01',
        to: '2026-10-31',
        today: '2026-10-10',
        notifyPace: true,
      }).status,
    ).toBeNull();

    expect(
      limitPace({
        spentCents: 50000,
        amountCents: 100000,
        spentPercent: 50,
        from: '2026-10-01',
        to: '2026-10-31',
        today: '2026-10-10',
        notifyPace: false,
      }).status,
    ).toBeNull();
  });
});
