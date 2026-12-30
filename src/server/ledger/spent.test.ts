import { describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { createTestDb } from '../../../tests/helpers/db';
import { accounts, categories, institutions, notifications, spendingLimits, transactions } from '@/server/db/schema';
import { seedBase } from '@/server/db/seed';
import { formatBRL } from '@/server/domain/money';
import { evaluateLimitsEngine } from '@/server/limits/engine';
import { getLimitsOverview } from '@/server/queries/limits';

describe('ledger/spent: consistência entre aviso e tela', () => {
  it('aviso e tela usam o mesmo gasto: categoria-mãe com subcategoria, estorno e lançamento dividido', async () => {
    const db = await createTestDb();
    await seedBase(db);

    const [inst] = await db.select().from(institutions).limit(1);
    const [acc] = await db
      .insert(accounts)
      .values({
        institutionId: inst!.id,
        name: 'Conta Principal',
        type: 'checking',
        balanceCents: 100000,
        includeInTotals: true,
      })
      .returning();

    const [parentCat] = await db
      .insert(categories)
      .values({
        name: 'Alimentação Razão',
        slug: 'alimentacao-razao',
        kind: 'expense',
        icon: 'utensils',
        color: '#F97316',
      })
      .returning();

    const [childCat] = await db
      .insert(categories)
      .values({
        parentId: parentCat!.id,
        name: 'Delivery Razão',
        slug: 'delivery-razao',
        kind: 'expense',
        icon: 'bike',
        color: '#FB923C',
      })
      .returning();

    const [otherCat] = await db
      .insert(categories)
      .values({
        name: 'Limpeza Razão',
        slug: 'limpeza-razao',
        kind: 'expense',
        icon: 'sparkles',
        color: '#38BDF8',
      })
      .returning();

    const [limit] = await db
      .insert(spendingLimits)
      .values({
        name: 'Meta Alimentação',
        categoryId: parentCat!.id,
        amountCents: 20000, // R$ 200,00
        period: 'monthly',
        thresholds: [80, 100],
        notifyPace: false,
        isActive: true,
      })
      .returning();

    const motherId = crypto.randomUUID();
    await db.insert(transactions).values([
      // 1. Gasto na categoria mãe: R$ 50,00
      {
        accountId: acc!.id,
        date: '2026-10-05',
        amountCents: -5000,
        currency: 'BRL',
        descriptionRaw: 'Mercado',
        description: 'Mercado',
        kind: 'expense',
        paymentMethod: 'debit_card',
        status: 'posted',
        categoryId: parentCat!.id,
      },
      // 2. Gasto na subcategoria: R$ 100,00
      {
        accountId: acc!.id,
        date: '2026-10-06',
        amountCents: -10000,
        currency: 'BRL',
        descriptionRaw: 'iFood',
        description: 'iFood',
        kind: 'expense',
        paymentMethod: 'pix',
        status: 'posted',
        categoryId: childCat!.id,
      },
      // 3. Estorno na subcategoria: R$ 20,00
      {
        accountId: acc!.id,
        date: '2026-10-07',
        amountCents: 2000,
        currency: 'BRL',
        descriptionRaw: 'Estorno iFood',
        description: 'Estorno iFood',
        kind: 'refund',
        paymentMethod: 'pix',
        status: 'posted',
        categoryId: childCat!.id,
      },
      // 4. Lançamento mãe dividido (não deve contar no lugar das filhas)
      {
        id: motherId,
        accountId: acc!.id,
        date: '2026-10-08',
        amountCents: -10000,
        currency: 'BRL',
        descriptionRaw: 'Compra Mista',
        description: 'Compra Mista',
        kind: 'expense',
        paymentMethod: 'pix',
        status: 'posted',
        categoryId: parentCat!.id,
      },
      // Filha 1 na subcategoria: R$ 60,00 (soma = 50 + 100 - 20 + 60 = 190,00)
      {
        parentTransactionId: motherId,
        accountId: acc!.id,
        date: '2026-10-08',
        amountCents: -6000,
        currency: 'BRL',
        descriptionRaw: 'Compra Mista - Delivery',
        description: 'Compra Mista - Delivery',
        kind: 'expense',
        paymentMethod: 'pix',
        status: 'posted',
        categoryId: childCat!.id,
      },
      // Filha 2 em outra categoria: R$ 40,00 (não entra na meta)
      {
        parentTransactionId: motherId,
        accountId: acc!.id,
        date: '2026-10-08',
        amountCents: -4000,
        currency: 'BRL',
        descriptionRaw: 'Compra Mista - Limpeza',
        description: 'Compra Mista - Limpeza',
        kind: 'expense',
        paymentMethod: 'pix',
        status: 'posted',
        categoryId: otherCat!.id,
      },
    ]);

    const overview = await getLimitsOverview(db, '2026-10-15', { withSuggestions: false });
    const limitRow = overview.limits.find((l) => l.id === limit!.id);
    expect(limitRow).toBeDefined();
    expect(limitRow!.spentCents).toBe(19000);

    const engineRes = await evaluateLimitsEngine(db, { today: '2026-10-15' });
    expect(engineRes.newNotifications).toBe(1);

    const [notif] = await db
      .select()
      .from(notifications)
      .where(eq(notifications.entityId, limit!.id));
    expect(notif).toBeDefined();
    expect(notif!.type).toBe('threshold_80');
    expect(notif!.message).toContain(formatBRL(limitRow!.spentCents));
  });
});
