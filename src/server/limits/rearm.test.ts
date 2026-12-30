import { describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { createTestDb } from '../../../tests/helpers/db';
import {
  accounts,
  categories,
  institutions,
  notifications,
  spendingLimitDispatches,
  transactions,
} from '../db/schema';
import { seedBase } from '../db/seed';
import { upsertSpendingLimit } from '../commands/limits';
import { evaluateLimitsEngine } from './engine';
import { rearmLimit } from './rearm';

async function setupEnv() {
  const db = await createTestDb();
  await seedBase(db);

  const [inst] = await db.select().from(institutions).limit(1);
  const [acc] = await db
    .insert(accounts)
    .values({
      institutionId: inst!.id,
      name: 'Conta Principal',
      type: 'checking',
      balanceCents: 200000,
    })
    .returning();

  const expenseCats = await db
    .select()
    .from(categories)
    .where(eq(categories.kind, 'expense'))
    .limit(2);

  return { db, acc: acc!, catA: expenseCats[0]!, catB: expenseCats[1]! };
}

describe('rearmLimit (M3-03)', () => {
  const today = '2026-10-15';

  it('aumentar a meta e estourar de novo avisa de novo', async () => {
    const { db, acc, catA } = await setupEnv();

    const { limitId } = await upsertSpendingLimit(db, {
      name: 'Mercado',
      categoryId: catA.id,
      amountCents: 50000,
      thresholds: [80, 100],
      notifyPace: false,
      period: 'monthly',
    });

    await db.insert(transactions).values({
      accountId: acc.id,
      date: '2026-10-05',
      amountCents: -50000,
      currency: 'BRL',
      descriptionRaw: 'Mercado 1',
      description: 'Mercado 1',
      kind: 'expense',
      paymentMethod: 'pix',
      status: 'posted',
      categoryId: catA.id,
    });

    const firstEval = await evaluateLimitsEngine(db, { today });
    expect(firstEval.newNotifications).toBe(2);

    // Aumenta para R$ 1.000 (gasto atual = 50%): libera 80% e 100%
    await upsertSpendingLimit(
      db,
      {
        id: limitId,
        name: 'Mercado',
        categoryId: catA.id,
        amountCents: 100000,
        thresholds: [80, 100],
        notifyPace: false,
        period: 'monthly',
      },
      { today },
    );

    const dispatchesAfterEdit = await db
      .select()
      .from(spendingLimitDispatches)
      .where(eq(spendingLimitDispatches.limitId, limitId));
    expect(dispatchesAfterEdit).toHaveLength(0);

    // Novo gasto leva o total a R$ 1.000 (100%)
    await db.insert(transactions).values({
      accountId: acc.id,
      date: '2026-10-12',
      amountCents: -50000,
      currency: 'BRL',
      descriptionRaw: 'Mercado 2',
      description: 'Mercado 2',
      kind: 'expense',
      paymentMethod: 'pix',
      status: 'posted',
      categoryId: catA.id,
    });

    const secondEval = await evaluateLimitsEngine(db, { today });
    expect(secondEval.newNotifications).toBe(2);

    // Os 2 avisos antigos permanecem no histórico e os 2 novos foram criados
    const allNotifs = await db.select().from(notifications);
    expect(allNotifs).toHaveLength(4);
    expect(allNotifs.filter((n) => n.fingerprint?.includes(':rearmado:'))).toHaveLength(2);
  });

  it('aumentar a meta e continuar acima de 80% não repete o aviso de 80%', async () => {
    const { db, acc, catA } = await setupEnv();

    const { limitId } = await upsertSpendingLimit(db, {
      name: 'Mercado',
      categoryId: catA.id,
      amountCents: 50000,
      thresholds: [80, 100],
      notifyPace: false,
      period: 'monthly',
    });

    await db.insert(transactions).values({
      accountId: acc.id,
      date: '2026-10-05',
      amountCents: -50000,
      currency: 'BRL',
      descriptionRaw: 'Mercado 1',
      description: 'Mercado 1',
      kind: 'expense',
      paymentMethod: 'pix',
      status: 'posted',
      categoryId: catA.id,
    });

    await evaluateLimitsEngine(db, { today });

    // Aumenta para R$ 600 (gasto atual = 83%): só o limiar 100 é liberado
    await upsertSpendingLimit(
      db,
      {
        id: limitId,
        name: 'Mercado',
        categoryId: catA.id,
        amountCents: 60000,
        thresholds: [80, 100],
        notifyPace: false,
        period: 'monthly',
      },
      { today },
    );

    const dispatchesAfterEdit = await db
      .select()
      .from(spendingLimitDispatches)
      .where(eq(spendingLimitDispatches.limitId, limitId));
    expect(dispatchesAfterEdit).toHaveLength(1);
    expect(dispatchesAfterEdit[0]!.threshold).toBe(80);

    const reEval = await evaluateLimitsEngine(db, { today });
    expect(reEval.newNotifications).toBe(0);
  });

  it('mudar só o nome não libera avisos', async () => {
    const { db, acc, catA } = await setupEnv();

    const { limitId } = await upsertSpendingLimit(db, {
      name: 'Mercado',
      categoryId: catA.id,
      amountCents: 50000,
      thresholds: [80, 100],
      notifyPace: false,
      period: 'monthly',
    });

    await db.insert(transactions).values({
      accountId: acc.id,
      date: '2026-10-05',
      amountCents: -50000,
      currency: 'BRL',
      descriptionRaw: 'Mercado 1',
      description: 'Mercado 1',
      kind: 'expense',
      paymentMethod: 'pix',
      status: 'posted',
      categoryId: catA.id,
    });

    await evaluateLimitsEngine(db, { today });

    await upsertSpendingLimit(
      db,
      {
        id: limitId,
        name: 'Supermercado do mês',
        categoryId: catA.id,
        amountCents: 50000,
        thresholds: [80, 100],
        notifyPace: false,
        period: 'monthly',
      },
      { today },
    );

    const dispatches = await db
      .select()
      .from(spendingLimitDispatches)
      .where(eq(spendingLimitDispatches.limitId, limitId));
    expect(dispatches).toHaveLength(2);

    const reEval = await evaluateLimitsEngine(db, { today });
    expect(reEval.newNotifications).toBe(0);
  });

  it('trocar a categoria da meta avalia com o gasto da nova categoria', async () => {
    const { db, acc, catA, catB } = await setupEnv();

    const { limitId } = await upsertSpendingLimit(db, {
      name: 'Meta',
      categoryId: catA.id,
      amountCents: 50000,
      thresholds: [80, 100],
      notifyPace: false,
      period: 'monthly',
    });

    await db.insert(transactions).values({
      accountId: acc.id,
      date: '2026-10-05',
      amountCents: -50000,
      currency: 'BRL',
      descriptionRaw: 'Compra A',
      description: 'Compra A',
      kind: 'expense',
      paymentMethod: 'pix',
      status: 'posted',
      categoryId: catA.id,
    });

    await evaluateLimitsEngine(db, { today });

    // Troca para categoria B que tem gasto 0: libera os 2 limiares
    await upsertSpendingLimit(
      db,
      {
        id: limitId,
        name: 'Meta',
        categoryId: catB.id,
        amountCents: 50000,
        thresholds: [80, 100],
        notifyPace: false,
        period: 'monthly',
      },
      { today },
    );

    const dispatches = await db
      .select()
      .from(spendingLimitDispatches)
      .where(eq(spendingLimitDispatches.limitId, limitId));
    expect(dispatches).toHaveLength(0);

    const reEval = await evaluateLimitsEngine(db, { today });
    expect(reEval.newNotifications).toBe(0);
  });

  it('rearmLimit libera alerta de ritmo quando projeção deixa de ser acelerada', async () => {
    const { db, acc, catA } = await setupEnv();
    const paceToday = '2026-10-10';

    const { limitId } = await upsertSpendingLimit(db, {
      name: 'Lazer',
      categoryId: catA.id,
      amountCents: 100000,
      thresholds: [80, 100],
      notifyPace: true,
      period: 'monthly',
    });

    // Dia 10/31 com 500 -> projeção 1.550 (> 1.000): dispara ritmo (-1)
    await db.insert(transactions).values({
      accountId: acc.id,
      date: '2026-10-08',
      amountCents: -50000,
      currency: 'BRL',
      descriptionRaw: 'Cinema',
      description: 'Cinema',
      kind: 'expense',
      paymentMethod: 'pix',
      status: 'posted',
      categoryId: catA.id,
    });

    const res1 = await evaluateLimitsEngine(db, { today: paceToday });
    expect(res1.newNotifications).toBe(1);

    // Sobe para 1.200: projeção 1.550 ainda > 1.200 (continua acelerado) -> não libera
    await upsertSpendingLimit(
      db,
      {
        id: limitId,
        name: 'Lazer',
        categoryId: catA.id,
        amountCents: 120000,
        thresholds: [80, 100],
        notifyPace: true,
        period: 'monthly',
      },
      { today: paceToday },
    );
    expect(await rearmLimit(db, limitId, { today: paceToday })).toBe(0);

    // Sobe para 2.000: projeção 1.550 <= 2.000 (no ritmo) -> libera -1
    await upsertSpendingLimit(
      db,
      {
        id: limitId,
        name: 'Lazer',
        categoryId: catA.id,
        amountCents: 200000,
        thresholds: [80, 100],
        notifyPace: true,
        period: 'monthly',
      },
      { today: paceToday },
    );

    const dispatches = await db
      .select()
      .from(spendingLimitDispatches)
      .where(eq(spendingLimitDispatches.limitId, limitId));
    expect(dispatches).toHaveLength(0);
  });
});
