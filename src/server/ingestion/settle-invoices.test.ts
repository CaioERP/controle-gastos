import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { createTestDb } from '../../../tests/helpers/db';
import type { Db } from '../db/client';
import { accounts, institutions, invoices, transactions } from '../db/schema';
import { seedBase } from '../db/seed';
import { recalculateInvoices } from './invoices';
import {
  matchSettlements,
  nextClosingOf,
  settleInvoices,
  type CardMovement,
  type Payment,
  type UnpaidInvoice,
} from './settle-invoices';
import { transactionsChanged } from './transactions-changed';

const invoice: UnpaidInvoice = {
  id: 'a',
  accountId: 'card-a',
  closingDate: '2026-03-10',
  nextClosing: '2026-04-10',
  dueDate: '2026-03-17',
  totalCents: 50000,
};
const onCard = (date: string, amountCents: number, kind: CardMovement['kind'], extra = {}): CardMovement => ({
  accountId: 'card-a',
  invoiceId: null,
  date,
  amountCents,
  kind,
  ...extra,
});
const received = (date: string, amountCents: number) => onCard(date, amountCents, 'invoice_payment');
const settle = (bank: Payment[], card: CardMovement[], inv = invoice) => matchSettlements([inv], [], bank, card).get('a');

describe('matchSettlements', () => {
  it('aceita pagamento atrasado da conta corrente, até o fechamento seguinte', () => {
    const paidOn = (date: string) => settle([{ date, amountCents: 50000 }], []);
    expect(paidOn('2026-03-24')).toEqual({ paidAt: '2026-03-24', paidAmountCents: 50000 });
    expect(paidOn('2026-04-10')).toBeDefined();
    expect(paidOn('2026-04-11')).toBeUndefined();
    expect(paidOn('2026-03-10')).toBeUndefined();
  });

  it('aceita só o "Pagamento recebido" do cartão, somando pagamentos em partes', () => {
    expect(settle([], [received('2026-03-17', 50000)])).toEqual({ paidAt: '2026-03-17', paidAmountCents: 50000 });
    expect(settle([], [received('2026-03-16', 20000)])).toBeUndefined();
    expect(settle([], [received('2026-03-18', 30000), received('2026-03-16', 20000)])).toEqual({
      paidAt: '2026-03-18',
      paidAmountCents: 50000,
    });
  });

  it('desconta o estorno que entrou entre o fechamento e o pagamento', () => {
    const refund = onCard('2026-03-13', 5000, 'refund');
    const bank = [{ date: '2026-03-25', amountCents: 45000 }];
    expect(settle(bank, [refund])).toEqual({ paidAt: '2026-03-25', paidAmountCents: 45000 });
    expect(settle([], [refund, received('2026-03-25', 45000)])).toBeDefined();
    expect(settle(bank, [])).toBeUndefined();
  });

  it('não desconta estorno já somado na fatura nem o de compra nova cancelada', () => {
    const bank = [{ date: '2026-03-25', amountCents: 20000 }];
    expect(settle(bank, [onCard('2026-03-13', 30000, 'refund', { invoiceId: 'a' })])).toBeUndefined();
    expect(
      settle(bank, [onCard('2026-03-12', -30000, 'expense'), onCard('2026-03-13', 30000, 'refund')]),
    ).toBeUndefined();
  });

  it('o par "saldo em atraso" / "crédito de atraso" não vale como pagamento nem como estorno', () => {
    const rollover = [onCard('2026-03-20', 50000, 'refund'), onCard('2026-03-20', -50000, 'expense')];
    expect(settle([], rollover)).toBeUndefined();
    expect(settle([], [...rollover, received('2026-03-24', 5000)])).toBeUndefined();
  });

  it('o pagamento de um cartão não quita a fatura de mesmo valor de outro', () => {
    const other: UnpaidInvoice = {
      ...invoice,
      id: 'b',
      accountId: 'card-b',
      closingDate: '2026-03-08',
      nextClosing: '2026-04-08',
      dueDate: '2026-03-15',
    };
    const bank = [{ date: '2026-03-17', amountCents: 50000 }];
    // Com recebimento no cartão A (um dia depois), a saída da conta é dele
    expect([...matchSettlements([other, invoice], [], bank, [received('2026-03-18', 50000)]).keys()]).toEqual(['a']);
    // Sem recebimento, vale o vencimento mais próximo
    expect([...matchSettlements([other, invoice], [], bank, []).keys()]).toEqual(['a']);
    // Já usado numa fatura paga antes, com um dia de diferença
    expect(matchSettlements([other], [{ date: '2026-03-18', amountCents: 50000 }], bank, []).size).toBe(0);
  });
});

describe('nextClosingOf', () => {
  it('usa a próxima fatura do cartão e, sem ela, um mês depois', () => {
    expect(nextClosingOf('2026-03-10', ['2026-05-10', '2026-04-08', '2026-03-10'])).toBe('2026-04-08');
    expect(nextClosingOf('2026-03-10', ['2026-06-10'])).toBe('2026-04-10');
    expect(nextClosingOf('2026-02-28', [])).toBe('2026-03-31');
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
      .values({ institutionId: card.institutionId, type: 'credit_card', name: 'Outro Cartão', closingDay: 10, dueDay: 5 })
      .returning();
    const base = { referenceMonth: '2026-03-01', closingDate: '2026-03-10', totalCents: 50000, externalId: null };
    const [late, other] = await db
      .insert(invoices)
      .values([
        { ...base, accountId: card.id, dueDate: '2026-03-17', status: 'overdue' as const },
        { ...base, accountId: otherCard!.id, dueDate: '2026-04-05', status: 'overdue' as const },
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
