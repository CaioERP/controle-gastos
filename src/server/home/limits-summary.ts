import { inArray } from 'drizzle-orm';
import type { Db } from '@/server/db/client';
import { categories } from '@/server/db/schema';
import { getLimitsOverview, type SpendingLimitRow } from '@/server/queries/limits';

export type LimitStatus = ReturnType<typeof import('@/server/queries/limits').limitStatus>;

export type MonthlyLimitsSummary = {
  budgetedCents: number; // soma dos tetos das metas consideradas
  spentCents: number; // soma do gasto dessas metas no mês
  spentPercent: number; // inteiro, ex.: 64
  worstStatus: LimitStatus; // pior status entre todas as metas mensais de categoria (antes da deduplicação)
  exceededCount: number; // metas mensais de categoria com status 'exceeded' (antes da deduplicação)
  considered: number; // quantas metas entraram na soma (após deduplicação mãe/filha)
  critical: SpendingLimitRow[]; // até 3, maior spentPercent primeiro (antes da deduplicação)
};

export function dedupeParentChild<T extends { categoryId: string | null }>(
  limits: T[],
  parentOf: Map<string, string | null>,
): T[] {
  const categoryIds = new Set<string>();
  for (const l of limits) {
    if (l.categoryId) categoryIds.add(l.categoryId);
  }

  return limits.filter((l) => {
    if (!l.categoryId) return true;
    let curr = parentOf.get(l.categoryId);
    const visited = new Set<string>();
    while (curr && !visited.has(curr)) {
      if (categoryIds.has(curr)) {
        return false;
      }
      visited.add(curr);
      curr = parentOf.get(curr) ?? null;
    }
    return true;
  });
}

export async function getMonthlyLimitsSummary(
  db: Db,
  opts: { today?: string } = {},
): Promise<MonthlyLimitsSummary> {
  const overview = await getLimitsOverview(db, opts.today, { withSuggestions: false });

  // Filtro: isActive && period === 'monthly' && categoryId !== null && paymentMethod === null && accountId === null
  const filtered = overview.limits.filter(
    (l) =>
      l.isActive &&
      l.period === 'monthly' &&
      l.categoryId !== null &&
      l.paymentMethod === null &&
      l.accountId === null,
  );

  const catIds = [...new Set(filtered.map((l) => l.categoryId).filter((id): id is string => id !== null))];

  const catRows =
    catIds.length > 0
      ? await db
          .select({ id: categories.id, parentId: categories.parentId })
          .from(categories)
          .where(inArray(categories.id, catIds))
      : [];

  const parentOf = new Map<string, string | null>(
    catRows.map((r) => [r.id, r.parentId]),
  );

  let worstStatus: LimitStatus = 'ok';
  let exceededCount = 0;

  for (const l of filtered) {
    if (l.status === 'exceeded') {
      exceededCount++;
      worstStatus = 'exceeded';
    } else if (l.status === 'warning' && worstStatus !== 'exceeded') {
      worstStatus = 'warning';
    }
  }

  const critical = [...filtered]
    .sort((a, b) => b.spentPercent - a.spentPercent)
    .slice(0, 3);

  const consideredLimits = dedupeParentChild(filtered, parentOf);

  let budgetedCents = 0;
  let spentCents = 0;

  for (const l of consideredLimits) {
    budgetedCents += l.amountCents;
    spentCents += l.spentCents;
  }

  const spentPercent =
    budgetedCents > 0 ? Math.round((spentCents * 100) / budgetedCents) : 0;

  return {
    budgetedCents,
    spentCents,
    spentPercent,
    worstStatus,
    exceededCount,
    considered: consideredLimits.length,
    critical,
  };
}
