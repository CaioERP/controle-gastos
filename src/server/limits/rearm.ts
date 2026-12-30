import { and, eq, inArray } from 'drizzle-orm';
import type { Db } from '@/server/db/client';
import {
  notifications,
  spendingLimitDispatches,
  spendingLimits,
} from '@/server/db/schema';
import { today as getToday } from '@/server/domain/dates';
import { getSpentRows } from '@/server/ledger';
import { getLimitPeriodRange } from './engine';
import { limitPace, spentForLimit, spentPercent } from './spent';

/**
 * Libera os disparos do período atual cujo limiar ainda não foi atingido com os novos critérios da meta
 * (e o alerta de ritmo se a projeção não estiver mais acelerada). Renomeia o fingerprint da notificação
 * antiga para manter o histórico e permitir novo aviso se a meta estourar de novo.
 */
export async function rearmLimit(
  db: Db,
  limitId: string,
  opts?: { today?: string },
): Promise<number> {
  const [limit] = await db
    .select()
    .from(spendingLimits)
    .where(eq(spendingLimits.id, limitId));
  if (!limit) return 0;

  const todayDate = opts?.today ?? getToday();
  const range = getLimitPeriodRange(limit.period, todayDate);

  const dispatches = await db
    .select({
      id: spendingLimitDispatches.id,
      threshold: spendingLimitDispatches.threshold,
    })
    .from(spendingLimitDispatches)
    .where(
      and(
        eq(spendingLimitDispatches.limitId, limit.id),
        eq(spendingLimitDispatches.periodKey, range.periodKey),
      ),
    );

  if (dispatches.length === 0) return 0;

  const rows = await getSpentRows(db, range);
  const spentCents = spentForLimit(
    {
      categoryId: limit.categoryId,
      paymentMethod: limit.paymentMethod,
      accountId: limit.accountId,
    },
    rows,
  );
  const pct = spentPercent(spentCents, limit.amountCents);

  const pace = limitPace({
    spentCents,
    amountCents: limit.amountCents,
    spentPercent: pct,
    from: range.from,
    to: range.to,
    today: todayDate,
    notifyPace: true,
  });

  const toRelease = dispatches.filter((d) =>
    d.threshold === -1 ? pace.status !== 'accelerated' : d.threshold > pct,
  );
  if (toRelease.length === 0) return 0;

  await db
    .delete(spendingLimitDispatches)
    .where(
      inArray(
        spendingLimitDispatches.id,
        toRelease.map((d) => d.id),
      ),
    );

  const fps = toRelease.map((d) =>
    d.threshold === -1
      ? `limit:${limit.id}:${range.periodKey}:pace`
      : `limit:${limit.id}:${range.periodKey}:t:${d.threshold}`,
  );

  const oldNotifs = await db
    .select({ id: notifications.id, fingerprint: notifications.fingerprint })
    .from(notifications)
    .where(inArray(notifications.fingerprint, fps));

  for (const n of oldNotifs) {
    await db
      .update(notifications)
      .set({ fingerprint: `${n.fingerprint}:rearmado:${n.id}` })
      .where(eq(notifications.id, n.id));
  }

  return toRelease.length;
}
