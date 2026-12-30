import { beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { createTestDb } from '../../../tests/helpers/db';
import { seedBase } from '@/server/db/seed';
import { accounts, categories, institutions, spendingLimits, transactions } from '@/server/db/schema';
import type { Db } from '@/server/db/client';
import { dedupeParentChild, getMonthlyLimitsSummary } from './limits-summary';

describe('limits-summary', () => {
  describe('dedupeParentChild', () => {
    it('mantém categoria pai e descarta categoria filha com meta', () => {
      const limits = [
        { categoryId: 'cat-alim', name: 'Alimentação' },
        { categoryId: 'cat-rest', name: 'Restaurantes' },
        { categoryId: 'cat-transp', name: 'Transporte' },
      ];
      const parentOf = new Map<string, string | null>([
        ['cat-alim', null],
        ['cat-rest', 'cat-alim'],
        ['cat-transp', null],
      ]);

      const result = dedupeParentChild(limits, parentOf);
      expect(result.map((r) => r.name)).toEqual(['Alimentação', 'Transporte']);
    });
  });

  describe('getMonthlyLimitsSummary', () => {
    let db: Db;
    const TODAY = '2026-10-15';

    beforeAll(async () => {
      db = await createTestDb();
      await seedBase(db);
    });

    it('soma apenas metas mensais de categoria, ignorando semanais e por forma de pagamento', async () => {
      const [alimentacao] = await db
        .select()
        .from(categories)
        .where(eq(categories.slug, 'alimentacao'));
      const [transporte] = await db
        .select()
        .from(categories)
        .where(eq(categories.slug, 'transporte'));

      expect(alimentacao).toBeDefined();
      expect(transporte).toBeDefined();

      // 2 metas mensais de categoria
      await db.insert(spendingLimits).values([
        {
          name: 'Meta Alimentação Mensal',
          categoryId: alimentacao!.id,
          amountCents: 100000, // R$ 1.000,00
          period: 'monthly',
          isActive: true,
        },
        {
          name: 'Meta Transporte Mensal',
          categoryId: transporte!.id,
          amountCents: 50000, // R$ 500,00
          period: 'monthly',
          isActive: true,
        },
        // 1 meta semanal de categoria
        {
          name: 'Meta Alimentação Semanal',
          categoryId: alimentacao!.id,
          amountCents: 25000, // R$ 250,00
          period: 'weekly',
          isActive: true,
        },
        // 1 meta por forma de pagamento
        {
          name: 'Meta Pix',
          paymentMethod: 'pix',
          amountCents: 40000, // R$ 400,00
          period: 'monthly',
          isActive: true,
        },
      ]);

      const summary = await getMonthlyLimitsSummary(db, { today: TODAY });

      expect(summary.considered).toBe(2);
      expect(summary.budgetedCents).toBe(150000);
      expect(summary.spentCents).toBe(0);
      expect(summary.spentPercent).toBe(0);
      expect(summary.exceededCount).toBe(0);
      expect(summary.critical).toHaveLength(2);
    });

    it('ignora meta de categoria filha quando categoria pai também tem meta', async () => {
      const [restaurante] = await db
        .select()
        .from(categories)
        .where(eq(categories.slug, 'alimentacao-restaurante'));
      expect(restaurante).toBeDefined();

      await db.insert(spendingLimits).values({
        name: 'Meta Restaurante Mensal',
        categoryId: restaurante!.id,
        amountCents: 30000,
        period: 'monthly',
        isActive: true,
      });

      const summary = await getMonthlyLimitsSummary(db, { today: TODAY });
      // Ainda considera apenas 2: alimentacao e transporte (restaurante é descartado por ser filho de alimentacao)
      expect(summary.considered).toBe(2);
      expect(summary.budgetedCents).toBe(150000);
      expect(summary.worstStatus).toBe('ok');
    });
  });

  describe('worstStatus', () => {
    const TODAY = '2026-10-15';

    it('worstStatus segue a pior meta, não a soma', async () => {
      const db = await createTestDb();
      await seedBase(db);

      const [inst] = await db.select().from(institutions).limit(1);
      const [acc] = await db
        .insert(accounts)
        .values({
          institutionId: inst!.id,
          name: 'Conta Teste',
          type: 'checking',
          balanceCents: 100000,
          includeInTotals: true,
        })
        .returning();

      const [alimentacao] = await db
        .select()
        .from(categories)
        .where(eq(categories.slug, 'alimentacao'));
      const [transporte] = await db
        .select()
        .from(categories)
        .where(eq(categories.slug, 'transporte'));

      await db.insert(spendingLimits).values([
        {
          name: 'Meta A',
          categoryId: alimentacao!.id,
          amountCents: 10000, // R$ 100,00
          period: 'monthly',
          isActive: true,
        },
        {
          name: 'Meta B',
          categoryId: transporte!.id,
          amountCents: 100000, // R$ 1.000,00
          period: 'monthly',
          isActive: true,
        },
      ]);

      await db.insert(transactions).values([
        {
          accountId: acc!.id,
          date: '2026-10-05',
          amountCents: -12000, // 120% de R$ 100,00
          currency: 'BRL',
          descriptionRaw: 'Mercado',
          description: 'Mercado',
          kind: 'expense',
          paymentMethod: 'pix',
          status: 'posted',
          categoryId: alimentacao!.id,
        },
        {
          accountId: acc!.id,
          date: '2026-10-06',
          amountCents: -10000, // 10% de R$ 1.000,00
          currency: 'BRL',
          descriptionRaw: 'Uber',
          description: 'Uber',
          kind: 'expense',
          paymentMethod: 'pix',
          status: 'posted',
          categoryId: transporte!.id,
        },
      ]);

      const summary = await getMonthlyLimitsSummary(db, { today: TODAY });

      expect(summary.spentPercent).toBe(20);
      expect(summary.exceededCount).toBe(1);
      expect(summary.worstStatus).toBe('exceeded');
    });

    it('meta filha estourada e mãe tranquila mantém worstStatus = exceeded sem somar em dobro', async () => {
      const db = await createTestDb();
      await seedBase(db);

      const [inst] = await db.select().from(institutions).limit(1);
      const [acc] = await db
        .insert(accounts)
        .values({
          institutionId: inst!.id,
          name: 'Conta Teste',
          type: 'checking',
          balanceCents: 100000,
          includeInTotals: true,
        })
        .returning();

      const [alimentacao] = await db
        .select()
        .from(categories)
        .where(eq(categories.slug, 'alimentacao'));
      const [restaurante] = await db
        .select()
        .from(categories)
        .where(eq(categories.slug, 'alimentacao-restaurante'));

      await db.insert(spendingLimits).values([
        {
          name: 'Alimentação Mãe',
          categoryId: alimentacao!.id,
          amountCents: 100000, // R$ 1.000,00
          period: 'monthly',
          isActive: true,
        },
        {
          name: 'Restaurante Filha',
          categoryId: restaurante!.id,
          amountCents: 10000, // R$ 100,00
          period: 'monthly',
          isActive: true,
        },
      ]);

      await db.insert(transactions).values({
        accountId: acc!.id,
        date: '2026-10-08',
        amountCents: -12000, // R$ 120,00 -> 120% na filha, 12% na mãe
        currency: 'BRL',
        descriptionRaw: 'Restaurante',
        description: 'Restaurante',
        kind: 'expense',
        paymentMethod: 'pix',
        status: 'posted',
        categoryId: restaurante!.id,
      });

      const summary = await getMonthlyLimitsSummary(db, { today: TODAY });

      expect(summary.considered).toBe(1);
      expect(summary.budgetedCents).toBe(100000);
      expect(summary.spentCents).toBe(12000);
      expect(summary.spentPercent).toBe(12);
      expect(summary.exceededCount).toBe(1);
      expect(summary.worstStatus).toBe('exceeded');
      expect(summary.critical[0]?.name).toBe('Restaurante Filha');
    });
  });
});
