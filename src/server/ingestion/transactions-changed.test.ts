import { eq, sql } from 'drizzle-orm';
import { describe, expect, it, vi } from 'vitest';
import { createTestDb } from '../../../tests/helpers/db';
import {
  createManualAccount,
  createManualTransaction,
  deleteManualTransaction,
  recategorize,
  splitTransaction,
  unsplitTransaction,
  updateAccount,
  updateManualTransaction,
  upsertSpendingLimit,
} from '../commands';
import { seedBase } from '../db/seed';
import { categories, invoices, notifications, transactions } from '../db/schema';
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
