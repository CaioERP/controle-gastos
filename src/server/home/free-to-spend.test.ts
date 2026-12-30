import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Db } from '@/server/db/client';
import { accounts, categories, institutions, invoices, recurrences } from '@/server/db/schema';
import { createTestDb } from '../../../tests/helpers/db';
import { computeFreeToSpend, getFreeToSpend, type FreeToSpendEvent } from './free-to-spend';

vi.mock('server-only', () => ({}));

describe('computeFreeToSpend', () => {
  it('calcula livre para gastar corretamente (saldo - faturas - fixas + receitas)', () => {
    const events: FreeToSpendEvent[] = [
      { date: '2026-10-20', kind: 'invoice', label: 'Fatura Nubank', amountCents: 300000 },
      { date: '2026-10-18', kind: 'fixed_expense', label: 'Aluguel', amountCents: 150000 },
      { date: '2026-10-25', kind: 'income', label: 'Salário', amountCents: 500000 },
    ];

    // Saldo: R$ 10.000,00 (1.000.000 centavos)
    const result = computeFreeToSpend(1000000, events, '2026-10-31');

    // 10.000 - 3.000 - 1.500 + 5.000 = 10.500 (1.050.000 centavos)
    expect(result.balanceCents).toBe(1000000);
    expect(result.invoicesCents).toBe(300000);
    expect(result.fixedExpensesCents).toBe(150000);
    expect(result.incomeCents).toBe(500000);
    expect(result.freeCents).toBe(1050000);
    expect(result.untilDate).toBe('2026-10-31');
  });

  it('permite resultado negativo quando as saídas passam do saldo', () => {
    const events: FreeToSpendEvent[] = [
      { date: '2026-10-20', kind: 'invoice', label: 'Fatura Nubank', amountCents: 300000 },
    ];

    // Saldo: R$ 1.000,00
    const result = computeFreeToSpend(100000, events, '2026-10-31');

    // 1.000 - 3.000 = -2.000
    expect(result.freeCents).toBe(-200000);
  });

  it('ordena os eventos cronologicamente por data', () => {
    const events: FreeToSpendEvent[] = [
      { date: '2026-10-25', kind: 'income', label: 'Salário', amountCents: 500000 },
      { date: '2026-10-10', kind: 'fixed_expense', label: 'Internet', amountCents: 12000 },
      { date: '2026-10-18', kind: 'invoice', label: 'Fatura', amountCents: 200000 },
    ];

    const result = computeFreeToSpend(500000, events, '2026-10-31');

    expect(result.events.map((e) => e.date)).toEqual([
      '2026-10-10',
      '2026-10-18',
      '2026-10-25',
    ]);
  });
});

describe('getFreeToSpend — dueAfter', () => {
  let db: Db;

  beforeAll(async () => {
    db = await createTestDb();
  });

  beforeEach(async () => {
    await db.delete(recurrences);
    await db.delete(invoices);
    await db.delete(accounts);
    await db.delete(categories);
    await db.delete(institutions);
  });

  it('dueAfter soma só o que vence nos 7 dias depois do fim do mês', async () => {
    const [inst] = await db
      .insert(institutions)
      .values({ name: 'Banco Teste', slug: 'banco-teste', color: '#000000' })
      .returning();

    const [checking] = await db
      .insert(accounts)
      .values({
        institutionId: inst!.id,
        type: 'checking',
        name: 'Conta Corrente',
        balanceCents: 200000,
      })
      .returning();

    const [card] = await db
      .insert(accounts)
      .values({
        institutionId: inst!.id,
        type: 'credit_card',
        name: 'Cartão',
        closingDay: 25,
        dueDay: 5,
      })
      .returning();

    const [expenseCat, incomeCat] = await db
      .insert(categories)
      .values([
        { name: 'Moradia', slug: 'moradia-teste', kind: 'expense', icon: 'home', color: '#111111' },
        { name: 'Salário', slug: 'salario-teste', kind: 'income', icon: 'wallet', color: '#222222' },
      ])
      .returning();

    await db.insert(invoices).values([
      {
        accountId: card!.id,
        referenceMonth: '2027-01-01',
        closingDate: '2026-12-25',
        dueDate: '2027-01-05',
        totalCents: 94116,
        status: 'closed',
      },
      {
        accountId: card!.id,
        referenceMonth: '2027-02-01',
        closingDate: '2027-01-25',
        dueDate: '2027-01-08',
        totalCents: 50000,
        status: 'open',
      },
    ]);

    await db.insert(recurrences).values([
      {
        description: 'Condomínio',
        categoryId: expenseCat!.id,
        accountId: checking!.id,
        paymentMethod: 'direct_debit',
        frequency: 'monthly',
        amountCents: 10000,
        lastAmountCents: 10000,
        firstDate: '2026-11-02',
        lastDate: '2026-12-02',
        status: 'active',
      },
      {
        description: 'Salário',
        categoryId: incomeCat!.id,
        accountId: checking!.id,
        paymentMethod: 'ted_doc',
        frequency: 'monthly',
        amountCents: 500000,
        lastAmountCents: 500000,
        firstDate: '2026-11-05',
        lastDate: '2026-12-05',
        status: 'active',
      },
    ]);

    const result = await getFreeToSpend(db, { today: '2026-12-29' });

    expect(result.dueAfter).toEqual({
      totalCents: 104116,
      untilDate: '2027-01-05',
    });
    expect(result.freeCents).toBe(200000);
    expect(result.events).toEqual([]);
  });

  it('dueAfter é null sem vencimentos na janela', async () => {
    const [inst] = await db
      .insert(institutions)
      .values({ name: 'Banco Teste', slug: 'banco-teste-vazio', color: '#000000' })
      .returning();

    const [checking] = await db
      .insert(accounts)
      .values({
        institutionId: inst!.id,
        type: 'checking',
        name: 'Conta Corrente',
        balanceCents: 150000,
      })
      .returning();

    const [card] = await db
      .insert(accounts)
      .values({
        institutionId: inst!.id,
        type: 'credit_card',
        name: 'Cartão',
        closingDay: 25,
        dueDay: 10,
      })
      .returning();

    const [incomeCat] = await db
      .insert(categories)
      .values({ name: 'Salário', slug: 'salario-vazio', kind: 'income', icon: 'wallet', color: '#222222' })
      .returning();

    await db.insert(invoices).values([
      {
        accountId: card!.id,
        referenceMonth: '2027-01-01',
        closingDate: '2026-12-25',
        dueDate: '2027-01-05',
        totalCents: 80000,
        status: 'paid',
      },
      {
        accountId: card!.id,
        referenceMonth: '2027-02-01',
        closingDate: '2027-01-25',
        dueDate: '2027-01-10',
        totalCents: 50000,
        status: 'open',
      },
    ]);

    await db.insert(recurrences).values({
      description: 'Salário',
      categoryId: incomeCat!.id,
      accountId: checking!.id,
      paymentMethod: 'ted_doc',
      frequency: 'monthly',
      amountCents: 400000,
      lastAmountCents: 400000,
      firstDate: '2026-11-05',
      lastDate: '2026-12-05',
      status: 'active',
    });

    const result = await getFreeToSpend(db, { today: '2026-12-29' });

    expect(result.dueAfter).toBeNull();
    expect(result.freeCents).toBe(150000);
    expect(result.events).toEqual([]);
  });
});
