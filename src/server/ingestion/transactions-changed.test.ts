import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import { describe, expect, it, vi } from 'vitest';
import { createTestDb } from '../../../tests/helpers/db';
import {
  archiveCategory,
  createManualAccount,
  createManualTransaction,
  deleteManualTransaction,
  recategorize,
  splitTransaction,
  unsplitTransaction,
  updateAccount,
  updateManualTransaction,
  upsertRule,
  upsertSpendingLimit,
} from '../commands';
import { seedBase } from '../db/seed';
import { categories, invoices, notifications, transactions, transactionSources } from '../db/schema';
import { monthStart, today } from '../domain/dates';

describe('transactionsChanged (M1-01)', () => {
  async function setup() {
    const db = await createTestDb();
    await seedBase(db);

    const expenseCats = await db
      .select()
      .from(categories)
      .where(eq(categories.kind, 'expense'))
      .limit(2);

    return {
      db,
      cat1: expenseCats[0]!,
      cat2: expenseCats[1]!,
    };
  }

  it('compra manual em cartão entra na fatura do ciclo e soma no total', async () => {
    const { db, cat1 } = await setup();
    const { accountId } = await createManualAccount(db, {
      name: 'Cartão Manual',
      type: 'credit_card',
      closingDay: 10,
      dueDay: 17,
    });

    const ym = today().slice(0, 7);
    const { transactionId } = await createManualTransaction(db, {
      accountId,
      date: `${ym}-05`,
      amountCents: -5000,
      description: 'Compra no cartão',
      kind: 'expense',
      paymentMethod: 'credit_card_single',
      categoryId: cat1.id,
    });

    const [tx] = await db.select().from(transactions).where(eq(transactions.id, transactionId));
    expect(tx!.invoiceId).not.toBeNull();

    const [inv] = await db.select().from(invoices).where(eq(invoices.id, tx!.invoiceId!));
    expect(inv!.totalCents).toBe(5000);
  });

  it('mudar a data para depois do fechamento troca a fatura e recalcula as duas', async () => {
    const { db, cat1 } = await setup();
    const { accountId } = await createManualAccount(db, {
      name: 'Cartão Manual',
      type: 'credit_card',
      closingDay: 10,
      dueDay: 17,
    });

    const ym = today().slice(0, 7);
    const { transactionId } = await createManualTransaction(db, {
      accountId,
      date: `${ym}-05`,
      amountCents: -5000,
      description: 'Compra no cartão',
      kind: 'expense',
      paymentMethod: 'credit_card_single',
      categoryId: cat1.id,
    });

    const [beforeTx] = await db.select().from(transactions).where(eq(transactions.id, transactionId));
    const oldInvoiceId = beforeTx!.invoiceId!;
    expect(oldInvoiceId).not.toBeNull();

    await updateManualTransaction(db, {
      transactionId,
      patch: { date: `${ym}-15` },
    });

    const [afterTx] = await db.select().from(transactions).where(eq(transactions.id, transactionId));
    const newInvoiceId = afterTx!.invoiceId!;
    expect(newInvoiceId).not.toBeNull();
    expect(newInvoiceId).not.toBe(oldInvoiceId);

    const [oldInv] = await db.select().from(invoices).where(eq(invoices.id, oldInvoiceId));
    const [newInv] = await db.select().from(invoices).where(eq(invoices.id, newInvoiceId));
    expect(oldInv!.totalCents).toBe(0);
    expect(newInv!.totalCents).toBe(5000);
  });

  it('excluir a compra zera o total da fatura', async () => {
    const { db, cat1 } = await setup();
    const { accountId } = await createManualAccount(db, {
      name: 'Cartão Manual',
      type: 'credit_card',
      closingDay: 10,
      dueDay: 17,
    });

    const ym = today().slice(0, 7);
    const { transactionId } = await createManualTransaction(db, {
      accountId,
      date: `${ym}-05`,
      amountCents: -5000,
      description: 'Compra única na fatura',
      kind: 'expense',
      paymentMethod: 'credit_card_single',
      categoryId: cat1.id,
    });

    const [tx] = await db.select().from(transactions).where(eq(transactions.id, transactionId));
    const invoiceId = tx!.invoiceId!;

    await deleteManualTransaction(db, { transactionId });

    const [inv] = await db.select().from(invoices).where(eq(invoices.id, invoiceId));
    expect(inv!.totalCents).toBe(0);
  });

  it('editar um gasto manual até passar da meta gera o aviso da meta', async () => {
    const { db, cat1 } = await setup();
    const { accountId } = await createManualAccount(db, {
      name: 'Carteira',
      type: 'wallet',
      initialBalanceCents: 50000,
    });

    const { limitId } = await upsertSpendingLimit(db, {
      name: 'Meta Mensal',
      categoryId: cat1.id,
      period: 'monthly',
      amountCents: 10000,
      thresholds: [80, 100],
      notifyPace: false,
    });

    const todayStr = today();
    const { transactionId } = await createManualTransaction(db, {
      accountId,
      date: todayStr,
      amountCents: -1000,
      description: 'Gasto pequeno',
      kind: 'expense',
      paymentMethod: 'cash',
      categoryId: cat1.id,
    });

    expect(await db.select().from(notifications)).toHaveLength(0);

    await updateManualTransaction(db, {
      transactionId,
      patch: { amountCents: -15000 },
    });

    const period = monthStart(todayStr).slice(0, 7);
    const notifs = await db.select().from(notifications);
    expect(notifs.some((n) => n.fingerprint === `limit:${limitId}:${period}:t:100`)).toBe(true);
  });

  it('recategorizar para a categoria da meta gera o aviso', async () => {
    const { db, cat1, cat2 } = await setup();
    const { accountId } = await createManualAccount(db, {
      name: 'Carteira',
      type: 'wallet',
      initialBalanceCents: 50000,
    });

    const { limitId } = await upsertSpendingLimit(db, {
      name: 'Meta Categoria 2',
      categoryId: cat2.id,
      period: 'monthly',
      amountCents: 10000,
      thresholds: [80, 100],
      notifyPace: false,
    });

    const todayStr = today();
    const { transactionId } = await createManualTransaction(db, {
      accountId,
      date: todayStr,
      amountCents: -12000,
      description: 'Compra na categoria 1',
      kind: 'expense',
      paymentMethod: 'cash',
      categoryId: cat1.id,
    });

    expect(await db.select().from(notifications)).toHaveLength(0);

    await recategorize(db, {
      transactionId,
      categoryId: cat2.id,
      scope: 'this',
    });

    const period = monthStart(todayStr).slice(0, 7);
    const notifs = await db.select().from(notifications);
    expect(notifs.some((n) => n.fingerprint === `limit:${limitId}:${period}:t:100`)).toBe(true);
  });

  it('dividir gasto para a categoria da meta gera o aviso', async () => {
    const { db, cat1, cat2 } = await setup();
    const { accountId } = await createManualAccount(db, {
      name: 'Carteira',
      type: 'wallet',
      initialBalanceCents: 50000,
    });

    const { limitId } = await upsertSpendingLimit(db, {
      name: 'Meta Split',
      categoryId: cat2.id,
      period: 'monthly',
      amountCents: 10000,
      thresholds: [80, 100],
      notifyPace: false,
    });

    const todayStr = today();
    const { transactionId } = await createManualTransaction(db, {
      accountId,
      date: todayStr,
      amountCents: -20000,
      description: 'Compra dividida',
      kind: 'expense',
      paymentMethod: 'cash',
      categoryId: cat1.id,
    });

    await splitTransaction(db, {
      transactionId,
      parts: [
        { amountCents: -5000, categoryId: cat1.id },
        { amountCents: -15000, categoryId: cat2.id },
      ],
    });

    const period = monthStart(todayStr).slice(0, 7);
    const notifs = await db.select().from(notifications);
    expect(notifs.some((n) => n.fingerprint === `limit:${limitId}:${period}:t:100`)).toBe(true);

    // Desfazer divisão não lança erro
    await unsplitTransaction(db, { transactionId });
  });

  it('dividir compra com fatura da fonte mantém as partes na mesma fatura', async () => {
    const { db, cat1, cat2 } = await setup();
    const { accountId } = await createManualAccount(db, {
      name: 'Cartão',
      type: 'credit_card',
      closingDay: 10,
      dueDay: 17,
    });
    // A fatura da fonte (dezembro) não coincide com o ciclo da conta (novembro)
    const [bill] = await db
      .insert(invoices)
      .values({
        accountId,
        referenceMonth: '2026-12-01',
        closingDate: '2026-12-10',
        dueDate: '2026-12-17',
        totalCents: 10000,
        externalId: 'bill-1',
        status: 'closed',
      })
      .returning();
    const [mother] = await db
      .insert(transactions)
      .values({
        accountId,
        invoiceId: bill!.id,
        date: '2026-11-05',
        amountCents: -10000,
        descriptionRaw: 'Mercado',
        description: 'Mercado',
        kind: 'expense',
        paymentMethod: 'credit_card_single',
        categoryId: cat1.id,
      })
      .returning();
    await db.insert(transactionSources).values({
      transactionId: mother!.id,
      source: 'pluggy',
      externalId: 'tx-1',
      raw: { creditCardMetadata: { billId: 'bill-1' } },
    });

    const { splitIds } = await splitTransaction(db, {
      transactionId: mother!.id,
      parts: [
        { amountCents: -4000, categoryId: cat1.id },
        { amountCents: -6000, categoryId: cat2.id },
      ],
    });

    const parts = await db.select().from(transactions).where(inArray(transactions.id, splitIds));
    expect(parts.map((p) => p.invoiceId)).toEqual([bill!.id, bill!.id]);
    expect(await db.select().from(invoices)).toHaveLength(1);
  });

  it.each(['regra', 'categoria arquivada'] as const)(
    'mover lançamentos antigos por %s para a categoria da meta gera o aviso',
    async (via) => {
      const { db } = await setup();
      // Duas categorias principais: o destino do arquivamento não pode ser subcategoria da origem
      const parents = await db
        .select()
        .from(categories)
        .where(and(eq(categories.kind, 'expense'), isNull(categories.parentId)))
        .limit(2);
      const [cat1, cat2] = [parents[0]!, parents[1]!];
      const { accountId } = await createManualAccount(db, {
        name: 'Carteira',
        type: 'wallet',
        initialBalanceCents: 50000,
      });
      const { limitId } = await upsertSpendingLimit(db, {
        name: 'Meta Categoria 2',
        categoryId: cat2.id,
        period: 'monthly',
        amountCents: 10000,
        thresholds: [80, 100],
        notifyPace: false,
      });
      const todayStr = today();
      await db.insert(transactions).values({
        accountId,
        date: todayStr,
        amountCents: -12000,
        descriptionRaw: 'Padaria Central',
        description: 'Padaria Central',
        kind: 'expense',
        paymentMethod: 'cash',
        categoryId: cat1.id,
        categorySource: 'default',
      });

      if (via === 'regra') {
        await upsertRule(db, {
          priority: 0,
          matchField: 'description',
          matchType: 'contains',
          pattern: 'padaria central',
          accountId: null,
          amountMinCents: null,
          amountMaxCents: null,
          setCategoryId: cat2.id,
          setKind: null,
          setPaymentMethod: null,
          enabled: true,
        });
      } else {
        await archiveCategory(db, { categoryId: cat1.id, moveTransactionsTo: cat2.id });
      }

      const period = monthStart(todayStr).slice(0, 7);
      const notifs = await db.select().from(notifications);
      expect(notifs.some((n) => n.fingerprint === `limit:${limitId}:${period}:t:100`)).toBe(true);
    },
  );

  it('falha na avaliação de metas não desfaz o lançamento', async () => {
    const { db, cat1 } = await setup();
    const { accountId } = await createManualAccount(db, {
      name: 'Carteira',
      type: 'wallet',
      initialBalanceCents: 50000,
    });

    await db.execute(sql`alter table spending_limits rename to spending_limits_off`);
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    const { transactionId } = await createManualTransaction(db, {
      accountId,
      date: today(),
      amountCents: -3500,
      description: 'Lanche',
      kind: 'expense',
      paymentMethod: 'cash',
      categoryId: cat1.id,
    });

    const [tx] = await db.select().from(transactions).where(eq(transactions.id, transactionId));
    expect(tx).toBeDefined();
    expect(errSpy).toHaveBeenCalled();
    errSpy.mockRestore();
  });

  it('compra manual não roda parcelas nem altera natureza, e mudança de ciclo recalcula faturas', async () => {
    const { db, cat1 } = await setup();
    const { accountId } = await createManualAccount(db, {
      name: 'Cartão Manual',
      type: 'credit_card',
      closingDay: 10,
      dueDay: 17,
    });

    const ym = today().slice(0, 7);
    const { transactionId } = await createManualTransaction(db, {
      accountId,
      date: `${ym}-12`,
      amountCents: -10000,
      description: 'Notebook 1/3',
      kind: 'expense',
      paymentMethod: 'credit_card_single',
      categoryId: cat1.id,
    });

    const txs = await db.select().from(transactions).where(eq(transactions.accountId, accountId));
    expect(txs).toHaveLength(1);
    expect(txs[0]!.id).toBe(transactionId);
    expect(txs[0]!.kind).toBe('expense');
    expect(txs[0]!.categoryId).toBe(cat1.id);

    const oldInvoiceId = txs[0]!.invoiceId!;
    expect(oldInvoiceId).not.toBeNull();

    // Alterar fechamento de 10 para 15 traz a compra do dia 12 para a fatura do mês atual
    await updateAccount(db, {
      accountId,
      patch: { closingDay: 15, dueDay: 22 },
    });

    const [updatedTx] = await db.select().from(transactions).where(eq(transactions.id, transactionId));
    expect(updatedTx!.invoiceId).not.toBe(oldInvoiceId);

    const [oldInv] = await db.select().from(invoices).where(eq(invoices.id, oldInvoiceId));
    const [newInv] = await db.select().from(invoices).where(eq(invoices.id, updatedTx!.invoiceId!));
    expect(oldInv!.totalCents).toBe(0);
    expect(newInv!.totalCents).toBe(10000);
  });
});
