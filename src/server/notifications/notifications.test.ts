import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { createTestDb } from '../../../tests/helpers/db';
import {
  accounts,
  categories,
  connections,
  institutions,
  invoices,
  notificationPreferences,
  notifications,
  spendingLimitDispatches,
  spendingLimits,
  transactions,
} from '../db/schema';
import { seedBase } from '../db/seed';
import { createPluggyAdapter } from '../ingestion/pluggy/adapter';
import type { PluggyAccount, PluggyApi, PluggyItem } from '../ingestion/pluggy/api';
import { createFakePluggyApi } from '../ingestion/pluggy/fake';
import { syncConnection } from '../ingestion/sync';
import { evaluateLimitsEngine } from '../limits/engine';
import { emitNotices } from './emit';
import { evaluateSystemAlerts } from './system-alerts';

async function setupInvoiceDb() {
  const db = await createTestDb();
  await seedBase(db);
  const [inst] = await db.select().from(institutions).limit(1);
  const [acc] = await db
    .insert(accounts)
    .values({
      institutionId: inst!.id,
      name: 'Cartão Teste',
      type: 'credit_card',
      balanceCents: 0,
    })
    .returning();
  return { db, inst: inst!, acc: acc! };
}

describe('notifications (M1-02)', () => {
  it('avalia alertas de sistema: fatura vencendo, consentimento expirando e gasto fora do padrão', async () => {
    const { db, inst, acc } = await setupInvoiceDb();

    // 1. Fatura vencendo em 3 dias (hoje: 2026-10-10, vencimento: 2026-10-13)
    await db.insert(invoices).values({
      accountId: acc.id,
      referenceMonth: '2026-10-01',
      closingDate: '2026-10-06',
      dueDate: '2026-10-13',
      totalCents: 45000,
      status: 'closed',
    });

    // 2. Conexão com consentimento expirando em 10 dias (< 15 dias)
    await db.insert(connections).values({
      provider: 'pluggy',
      institutionId: inst.id,
      externalId: 'conn-alert-1',
      status: 'active',
      consentExpiresAt: new Date('2026-10-20T12:00:00Z'),
    });

    // 3. Gasto fora do padrão:
    // Categoria com 5 despesas anteriores com média de R$ 50,00 e desvio baixo
    const [cat] = await db
      .insert(categories)
      .values({
        name: 'Café da Manhã',
        slug: 'cafe-teste',
        kind: 'expense',
        icon: 'coffee',
        color: '#773300',
      })
      .returning();

    for (let i = 1; i <= 5; i++) {
      await db.insert(transactions).values({
        accountId: acc.id,
        date: `2026-09-0${i}`,
        amountCents: -5000, // R$ 50
        currency: 'BRL',
        descriptionRaw: 'Padaria',
        description: 'Padaria',
        kind: 'expense',
        paymentMethod: 'debit_card',
        status: 'posted',
        categoryId: cat!.id,
      });
    }

    // Transação anormal recente de R$ 500,00 (50000 centavos >= 10000 e > 50 + 2*0)
    const [unusualTx] = await db
      .insert(transactions)
      .values({
        accountId: acc.id,
        date: '2026-10-09',
        amountCents: -50000,
        currency: 'BRL',
        descriptionRaw: 'Banquete de Luxo',
        description: 'Banquete de Luxo',
        kind: 'expense',
        paymentMethod: 'debit_card',
        status: 'posted',
        categoryId: cat!.id,
      })
      .returning();

    const notifsCount = await evaluateSystemAlerts(db, {
      today: '2026-10-10',
      transactionIds: [unusualTx!.id],
    });
    expect(notifsCount).toBe(3);

    const allNotifs = await db.select().from(notifications);
    const types = allNotifs.map((n) => n.type);
    expect(types).toContain('invoice_due_soon');
    expect(types).toContain('consent_expiring');
    expect(types).toContain('unusual_expense');
  });

  it('não avisa gasto fora do padrão em transação antiga trazida por sincronização ou importação', async () => {
    const db = await createTestDb();
    await seedBase(db);

    const [inst] = await db.select().from(institutions).limit(1);
    const [acc] = await db
      .insert(accounts)
      .values({ institutionId: inst!.id, name: 'Conta', type: 'checking', balanceCents: 0 })
      .returning();
    const [cat] = await db
      .insert(categories)
      .values({ name: 'Padaria', slug: 'padaria-antiga', kind: 'expense', icon: 'coffee', color: '#773300' })
      .returning();

    const base = {
      accountId: acc!.id,
      currency: 'BRL',
      kind: 'expense' as const,
      paymentMethod: 'debit_card' as const,
      status: 'posted' as const,
      categoryId: cat!.id,
    };
    for (let i = 1; i <= 5; i++) {
      await db.insert(transactions).values({
        ...base,
        date: `2026-07-0${i}`,
        amountCents: -5000,
        descriptionRaw: 'Padaria',
        description: 'Padaria',
      });
    }
    // Despesa anormal de dois meses atrás, vinda no lote do primeiro sync
    const [oldTx] = await db
      .insert(transactions)
      .values({ ...base, date: '2026-08-10', amountCents: -50000, descriptionRaw: 'Banquete', description: 'Banquete' })
      .returning();

    const count = await evaluateSystemAlerts(db, { today: '2026-10-10', transactionIds: [oldTx!.id] });
    expect(count).toBe(0);
  });

  it.each([
    [0, 'vence hoje'],
    [1, 'vence amanhã'],
    [2, 'vence em 2 dias'],
    [3, 'vence em 3 dias'],
  ])('avisa fatura com %i dia(s) para vencer ("%s")', async (daysOffset, expectedPhrase) => {
    const { db, acc } = await setupInvoiceDb();
    const dueDay = 10 + daysOffset;
    const dueDate = `2026-10-${String(dueDay).padStart(2, '0')}`;

    await db.insert(invoices).values({
      accountId: acc.id,
      referenceMonth: '2026-10-01',
      closingDate: '2026-10-03',
      dueDate,
      totalCents: 32500,
      status: 'closed',
    });

    const count = await evaluateSystemAlerts(db, { today: '2026-10-10' });
    expect(count).toBe(1);

    const [notif] = await db.select().from(notifications);
    expect(notif).toBeDefined();
    expect(notif!.type).toBe('invoice_due_soon');
    expect(notif!.message).toContain(expectedPhrase);
    expect(notif!.message).toContain('325,00');
    expect(notif!.fingerprint).toBe(`invoice:${notif!.entityId}:due-soon:${dueDate}`);
  });

  it('não avisa fatura que vence em 4 dias nem a que venceu ontem', async () => {
    const { db, acc } = await setupInvoiceDb();

    await db.insert(invoices).values([
      {
        accountId: acc.id,
        referenceMonth: '2026-09-01',
        closingDate: '2026-09-02',
        dueDate: '2026-10-09', // venceu ontem
        totalCents: 10000,
        status: 'closed',
      },
      {
        accountId: acc.id,
        referenceMonth: '2026-10-01',
        closingDate: '2026-10-07',
        dueDate: '2026-10-14', // vence em 4 dias
        totalCents: 20000,
        status: 'open',
      },
    ]);

    const count = await evaluateSystemAlerts(db, { today: '2026-10-10' });
    expect(count).toBe(0);
    expect(await db.select().from(notifications)).toHaveLength(0);
  });

  it('avisar em dias seguidos gera um aviso só por fatura', async () => {
    const { db, acc } = await setupInvoiceDb();

    await db.insert(invoices).values({
      accountId: acc.id,
      referenceMonth: '2026-10-01',
      closingDate: '2026-10-06',
      dueDate: '2026-10-13',
      totalCents: 45000,
      status: 'closed',
    });

    expect(await evaluateSystemAlerts(db, { today: '2026-10-10' })).toBe(1);
    expect(await evaluateSystemAlerts(db, { today: '2026-10-11' })).toBe(0);
    expect(await evaluateSystemAlerts(db, { today: '2026-10-12' })).toBe(0);
    expect(await evaluateSystemAlerts(db, { today: '2026-10-13' })).toBe(0);

    expect(await db.select().from(notifications)).toHaveLength(1);
  });

  it('consentimento: respeita 7 dias contados a partir de today', async () => {
    const { db, inst } = await setupInvoiceDb();

    const [conn] = await db
      .insert(connections)
      .values({
        provider: 'pluggy',
        institutionId: inst.id,
        externalId: 'conn-consent-7d',
        status: 'active',
        consentExpiresAt: new Date('2026-10-20T12:00:00Z'),
      })
      .returning();

    // Aviso anterior gravado em 2026-10-05 (createdAt no passado, alinhado com today fixo)
    await db.insert(notifications).values({
      type: 'consent_expiring',
      title: 'Consentimento expirando',
      message: 'Aviso anterior',
      actionUrl: '/conexoes',
      entityType: 'connection',
      entityId: conn!.id,
      channel: 'in_app',
      fingerprint: `conn:${conn!.id}:expiring:2026-10-05`,
      createdAt: new Date('2026-10-05T12:00:00Z'),
    });

    // 5 dias depois de 2026-10-05 -> não deve gerar novo aviso
    expect(await evaluateSystemAlerts(db, { today: '2026-10-10' })).toBe(0);

    // 8 dias depois de 2026-10-05 -> já passou dos 7 dias, deve gerar
    expect(await evaluateSystemAlerts(db, { today: '2026-10-13' })).toBe(1);

    const all = await db.select().from(notifications);
    expect(all).toHaveLength(2);
    const newest = all.find((n) => n.fingerprint === `conn:${conn!.id}:expiring:2026-10-13`);
    expect(newest).toBeDefined();
    expect(newest!.message).toContain('7 dias');
  });

  it('sincronização que falha gera um sync_error; a segunda falha seguida não gera outro', async () => {
    const db = await createTestDb();
    await seedBase(db);
    const [inst] = await db.select().from(institutions).limit(1);
    const [conn] = await db
      .insert(connections)
      .values({
        provider: 'pluggy',
        institutionId: inst!.id,
        externalId: 'item-err-1',
        status: 'active',
      })
      .returning();

    const failingApi: PluggyApi = {
      ...createFakePluggyApi(),
      async fetchAccounts() {
        throw new Error('TOKEN_SECRETO_INTERNO_500');
      },
    };

    const res1 = await syncConnection(db, conn!.id, {
      adapter: createPluggyAdapter(failingApi),
      today: '2026-10-10',
    });
    expect(res1.status).toBe('error');

    const notifs1 = await db
      .select()
      .from(notifications)
      .where(eq(notifications.type, 'sync_error'));
    expect(notifs1).toHaveLength(1);
    expect(notifs1[0]!.title).toBe(`Falha ao atualizar ${inst!.name}`);
    expect(notifs1[0]!.message).toBe(
      'Não foi possível buscar os lançamentos. Abra Conexões para ver o motivo.',
    );
    expect(notifs1[0]!.actionUrl).toBe('/conexoes');
    expect(notifs1[0]!.entityType).toBe('connection');
    expect(notifs1[0]!.entityId).toBe(conn!.id);
    expect(notifs1[0]!.fingerprint).toBe(`conn:${conn!.id}:sync-error:2026-10-10`);

    // Segunda falha seguida (mesmo em outro dia): conexão já estava em status 'error'
    const res2 = await syncConnection(db, conn!.id, {
      adapter: createPluggyAdapter(failingApi),
      today: '2026-10-11',
    });
    expect(res2.status).toBe('error');

    const notifs2 = await db
      .select()
      .from(notifications)
      .where(eq(notifications.type, 'sync_error'));
    expect(notifs2).toHaveLength(1);
  });

  it('depois de voltar a funcionar, uma nova falha em outro dia gera outro aviso', async () => {
    const db = await createTestDb();
    await seedBase(db);
    const [inst] = await db.select().from(institutions).limit(1);
    const [conn] = await db
      .insert(connections)
      .values({
        provider: 'pluggy',
        institutionId: inst!.id,
        externalId: 'item-recover-1',
        status: 'active',
      })
      .returning();

    const failingApi: PluggyApi = {
      ...createFakePluggyApi(),
      async fetchAccounts() {
        throw new Error('Falha temporária');
      },
    };
    const okItem: PluggyItem = {
      id: 'item-recover-1',
      status: 'UPDATED',
      connector: { id: 201, name: inst!.name },
    };
    const okAcc: PluggyAccount = {
      id: 'acc-rec-1',
      itemId: 'item-recover-1',
      type: 'BANK',
      subtype: 'CHECKING_ACCOUNT',
      name: 'Conta',
      balance: 100,
    };
    const okApi = createFakePluggyApi({
      items: [okItem],
      accounts: [okAcc],
      transactions: [],
    });

    await syncConnection(db, conn!.id, {
      adapter: createPluggyAdapter(failingApi),
      today: '2026-10-10',
    });
    expect(
      await db.select().from(notifications).where(eq(notifications.type, 'sync_error')),
    ).toHaveLength(1);

    // Volta a funcionar
    const okRes = await syncConnection(db, conn!.id, {
      adapter: createPluggyAdapter(okApi),
      today: '2026-10-11',
    });
    expect(okRes.status).toBe('success');

    // Nova falha em outro dia
    await syncConnection(db, conn!.id, {
      adapter: createPluggyAdapter(failingApi),
      today: '2026-10-12',
    });

    const allSyncErrors = await db
      .select()
      .from(notifications)
      .where(eq(notifications.type, 'sync_error'));
    expect(allSyncErrors).toHaveLength(2);
    expect(allSyncErrors.map((n) => n.fingerprint)).toEqual([
      `conn:${conn!.id}:sync-error:2026-10-10`,
      `conn:${conn!.id}:sync-error:2026-10-12`,
    ]);
  });

  it('o aviso de sync_error não contém o texto do erro', async () => {
    const db = await createTestDb();
    await seedBase(db);
    const [inst] = await db.select().from(institutions).limit(1);
    const [conn] = await db
      .insert(connections)
      .values({
        provider: 'pluggy',
        institutionId: inst!.id,
        externalId: 'item-err-msg',
        status: 'active',
      })
      .returning();

    const secretText = 'Pluggy API error: invalid credentials 998877';
    const failingApi: PluggyApi = {
      ...createFakePluggyApi(),
      async fetchAccounts() {
        throw new Error(secretText);
      },
    };

    await syncConnection(db, conn!.id, {
      adapter: createPluggyAdapter(failingApi),
      today: '2026-10-10',
    });

    const [notif] = await db
      .select()
      .from(notifications)
      .where(eq(notifications.type, 'sync_error'));
    expect(notif).toBeDefined();
    expect(notif!.title).not.toContain(secretText);
    expect(notif!.message).not.toContain(secretText);
    expect(notif!.message).not.toContain('998877');
  });

  it('tipo desativado nas preferências não gera aviso', async () => {
    const { db, acc } = await setupInvoiceDb();

    await db.insert(notificationPreferences).values([
      { type: 'invoice_due_soon', enabled: false },
      { type: 'threshold_80', enabled: false },
    ]);

    const emitted = await emitNotices(db, [
      {
        type: 'invoice_due_soon',
        title: 'Fatura',
        message: 'Teste',
        actionUrl: '/faturas',
        entityType: 'invoice',
        entityId: acc.id,
        fingerprint: `invoice:${acc.id}:due-soon:2026-10-10`,
      },
    ]);
    expect(emitted).toBe(0);
    expect(await db.select().from(notifications)).toHaveLength(0);

    // Em metas, spendingLimitDispatches continua sendo gravado mesmo com o tipo desativado
    const [cat] = await db
      .select()
      .from(categories)
      .where(eq(categories.kind, 'expense'))
      .limit(1);
    const [limit] = await db
      .insert(spendingLimits)
      .values({
        name: 'Meta Desativada',
        categoryId: cat!.id,
        amountCents: 10000,
        period: 'monthly',
        thresholds: [80, 100],
        notifyPace: false,
        isActive: true,
      })
      .returning();

    await db.insert(transactions).values({
      accountId: acc.id,
      date: '2026-10-05',
      amountCents: -8500,
      currency: 'BRL',
      descriptionRaw: 'Compra',
      description: 'Compra',
      kind: 'expense',
      paymentMethod: 'credit_card_single',
      status: 'posted',
      categoryId: cat!.id,
    });

    const evalRes = await evaluateLimitsEngine(db, { today: '2026-10-10' });
    expect(evalRes.newNotifications).toBe(0);
    expect(await db.select().from(notifications)).toHaveLength(0);

    const dispatches = await db
      .select()
      .from(spendingLimitDispatches)
      .where(eq(spendingLimitDispatches.limitId, limit!.id));
    expect(dispatches).toHaveLength(1);
    expect(dispatches[0]!.threshold).toBe(80);
  });
});
