import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { createTestDb } from '../../../tests/helpers/db';
import type { Db } from '../db/client';
import { accounts, institutions, invoices, transactions } from '../db/schema';
import { seedBase } from '../db/seed';
import { recalculateInvoices } from './invoices';
import { findSettlement, settleInvoices, type CardMovement } from './settle-invoices';
import { transactionsChanged } from './transactions-changed';

const invoice = { closingDate: '2026-03-10', dueDate: '2026-03-17', totalCents: 50000 };
const payment = (date: string, amountCents: number): CardMovement => ({ date, amountCents, kind: 'invoice_payment' });

describe('findSettlement', () => {
  it('aceita pagamento atrasado da conta corrente, até o fechamento seguinte', () => {
    expect(findSettlement(invoice, [{ date: '2026-03-24', amountCents: 50000 }], [])).toEqual({
      paidAt: '2026-03-24',
      paidAmountCents: 50000,
    });
    expect(findSettlement(invoice, [{ date: '2026-04-10', amountCents: 50000 }], [])).not.toBeNull();
    expect(findSettlement(invoice, [{ date: '2026-04-11', amountCents: 50000 }], [])).toBeNull();
    expect(findSettlement(invoice, [{ date: '2026-03-10', amountCents: 50000 }], [])).toBeNull();
  });

  it('aceita só o "Pagamento recebido" do cartão, somando pagamentos em partes', () => {
    expect(findSettlement(invoice, [], [payment('2026-03-17', 50000)])).toEqual({
      paidAt: '2026-03-17',
      paidAmountCents: 50000,
    });
    expect(findSettlement(invoice, [], [payment('2026-03-16', 20000)])).toBeNull();
    expect(findSettlement(invoice, [], [payment('2026-03-18', 30000), payment('2026-03-16', 20000)])).toEqual({
      paidAt: '2026-03-18',
      paidAmountCents: 50000,
    });
  });

  it('desconta o estorno que entrou entre o fechamento e o pagamento', () => {
    const withRefund = { closingDate: '2026-08-10', dueDate: '2026-08-17', totalCents: 80000 };
    const refund: CardMovement = { date: '2026-08-13', amountCents: 5000, kind: 'refund' };
    expect(findSettlement(withRefund, [{ date: '2026-08-25', amountCents: 75000 }], [refund])).toEqual({
      paidAt: '2026-08-25',
      paidAmountCents: 75000,
    });
    expect(findSettlement(withRefund, [], [refund, payment('2026-08-25', 75000)])).not.toBeNull();
    expect(findSettlement(withRefund, [{ date: '2026-08-25', amountCents: 75000 }], [])).toBeNull();
  });

  it('o par "saldo em atraso" / "crédito de atraso" não vale como pagamento nem como estorno', () => {
    const rollover: CardMovement[] = [
      { date: '2026-03-20', amountCents: 50000, kind: 'refund' },
      { date: '2026-03-20', amountCents: -50000, kind: 'expense' },
    ];
    expect(findSettlement(invoice, [], rollover)).toBeNull();
    expect(findSettlement(invoice, [], [...rollover, payment('2026-03-24', 5000)])).toBeNull();
  });
});

async function setup(db: Db) {
  await seedBase(db);
  const [inst] = await db.select().from(institutions).limit(1);
  const [checking, card] = await db
    .insert(accounts)
    .values([
      { institutionId: inst!.id, type: 'checking', name: 'Conta Fictícia' },
      { institutionId: inst!.id, type: 'credit_card', name: 'Cartão Fictício', closingDay: 10, dueDay: 17 },
    ])
    .returning();
  return { checking: checking!, card: card! };
}

describe('settleInvoices', () => {
  it('quita a fatura vencida com pagamento antigo e não usa o mesmo pagamento em outra', async () => {
    const db = await createTestDb();
    const { checking, card } = await setup(db);
    const [otherCard] = await db
      .insert(accounts)
      .values({ institutionId: card.institutionId, type: 'credit_card', name: 'Outro Cartão', closingDay: 10, dueDay: 18 })
      .returning();
    const base = { referenceMonth: '2026-03-01', closingDate: '2026-03-10', totalCents: 50000, externalId: null };
    const [late, other] = await db
      .insert(invoices)
      .values([
        { ...base, accountId: card.id, dueDate: '2026-03-17', status: 'overdue' as const },
        { ...base, accountId: otherCard!.id, dueDate: '2026-03-18', status: 'overdue' as const },
      ])
      .returning();
    await db.insert(transactions).values({
      accountId: checking.id,
      date: '2026-03-24',
      amountCents: -50000,
      description: 'Pagamento de fatura',
      descriptionRaw: 'Pagamento de fatura',
      kind: 'invoice_payment',
      paymentMethod: 'other',
    });

    expect(await settleInvoices(db, '2026-04-22')).toBe(1);
    expect(await settleInvoices(db, '2026-04-22')).toBe(0);

    const rows = await db.select().from(invoices);
    expect(rows.find((i) => i.id === late!.id)).toMatchObject({
      status: 'paid',
      paidAt: '2026-03-24',
      paidAmountCents: 50000,
    });
    expect(rows.find((i) => i.id === other!.id)).toMatchObject({ status: 'overdue', paidAt: null });
  });

  it('roda ao mudar um lançamento, mesmo que a conta alterada não seja a do cartão', async () => {
    const db = await createTestDb();
    const { checking, card } = await setup(db);
    const [inv] = await db
      .insert(invoices)
      .values({
        accountId: card.id,
        referenceMonth: '2026-03-01',
        closingDate: '2026-03-10',
        dueDate: '2026-03-17',
        totalCents: 50000,
        externalId: 'bill-1',
        status: 'overdue',
      })
      .returning();
    const [tx] = await db
      .insert(transactions)
      .values({
        accountId: checking.id,
        date: '2026-03-24',
        amountCents: -50000,
        description: 'Cartão',
        descriptionRaw: 'Cartão',
        kind: 'invoice_payment',
        paymentMethod: 'other',
      })
      .returning();
    await transactionsChanged(db, {
      reason: 'edited',
      accountIds: [checking.id],
      transactionIds: [tx!.id],
      today: '2026-04-22',
    });
    const [after] = await db.select().from(invoices).where(eq(invoices.id, inv!.id));
    expect(after!.status).toBe('paid');
  });

  it('fatura fechada sem valor não fica vencida, e volta a cobrar se ganhar valor', async () => {
    const db = await createTestDb();
    const { card } = await setup(db);
    const [inv] = await db
      .insert(invoices)
      .values({
        accountId: card.id,
        referenceMonth: '2026-03-01',
        closingDate: '2026-03-10',
        dueDate: '2026-03-17',
        totalCents: 0,
        externalId: 'bill-0',
        status: 'overdue',
      })
      .returning();
    await recalculateInvoices(db, [card.id], '2026-04-22');
    expect((await db.select().from(invoices).where(eq(invoices.id, inv!.id)))[0]!.status).toBe('paid');

    await db.update(invoices).set({ totalCents: 1000 }).where(eq(invoices.id, inv!.id));
    await recalculateInvoices(db, [card.id], '2026-04-22');
    expect((await db.select().from(invoices).where(eq(invoices.id, inv!.id)))[0]!.status).toBe('overdue');
  });
});
