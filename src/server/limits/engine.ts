import { and, eq } from 'drizzle-orm';
import {
  endOfWeek,
  format,
  getISOWeek,
  getISOWeekYear,
  parseISO,
  startOfWeek,
} from 'date-fns';
import type { Db } from '@/server/db/client';
import {
  spendingLimitDispatches,
  spendingLimits,
} from '@/server/db/schema';
import { formatDateBR, monthEnd, monthStart, today as getToday } from '@/server/domain/dates';
import type { LimitPeriod, NotificationType, PaymentMethod } from '@/server/domain/enums';
import { formatBRL } from '@/server/domain/money';
import { getSpentRows } from '@/server/ledger';
import { emitNotices, type Notice } from '@/server/notifications/emit';
import { limitPace, spentForLimit, type SpentRow } from './spent';

export type LimitPeriodRange = {
  from: string; // YYYY-MM-DD
  to: string; // YYYY-MM-DD
  periodKey: string; // 'YYYY-MM', 'YYYY-Wnn', 'YYYY'
};

/**
 * Calcula intervalo [from, to] e periodKey no fuso de São Paulo.
 * - monthly: YYYY-MM-01 .. YYYY-MM-lastDay, periodKey: 'YYYY-MM'
 * - weekly: segunda a domingo, periodKey: 'YYYY-Wnn'
 * - yearly: YYYY-01-01 .. YYYY-12-31, periodKey: 'YYYY'
 */
export function getLimitPeriodRange(period: LimitPeriod, refDate: string = getToday()): LimitPeriodRange {
  if (period === 'monthly') {
    const from = monthStart(refDate);
    const to = monthEnd(from);
    return {
      from,
      to,
      periodKey: from.slice(0, 7),
    };
  }

  if (period === 'yearly') {
    const year = refDate.slice(0, 4);
    return {
      from: `${year}-01-01`,
      to: `${year}-12-31`,
      periodKey: year,
    };
  }

  // weekly (segunda a domingo)
  const d = parseISO(refDate);
  const s = startOfWeek(d, { weekStartsOn: 1 });
  const e = endOfWeek(d, { weekStartsOn: 1 });
  const from = format(s, 'yyyy-MM-dd');
  const to = format(e, 'yyyy-MM-dd');
  const year = getISOWeekYear(s);
  const week = String(getISOWeek(s)).padStart(2, '0');
  return {
    from,
    to,
    periodKey: `${year}-W${week}`,
  };
}

/**
 * Monta URL de ação para /transacoes com os filtros corretos do período e limite.
 */
export function buildLimitActionUrl(filters: {
  from: string;
  to: string;
  categoryId?: string | null;
  paymentMethod?: PaymentMethod | null;
  accountId?: string | null;
}): string {
  const sp = new URLSearchParams();
  if (filters.from && filters.to) {
    if (filters.from.endsWith('-01') && filters.to === monthEnd(filters.from)) {
      sp.set('mes', filters.from.slice(0, 7));
    } else {
      sp.set('de', filters.from);
      sp.set('ate', filters.to);
    }
  }
  if (filters.categoryId) {
    sp.set('cat', filters.categoryId);
  }
  if (filters.paymentMethod) {
    sp.set('forma', filters.paymentMethod);
  }
  if (filters.accountId) {
    sp.set('contas', filters.accountId);
  }
  const qs = sp.toString();
  return qs ? `/transacoes?${qs}` : '/transacoes';
}

/**
 * Avalia todos os limites de gasto ativos e dispara notificações idempotentes de limiar e ritmo.
 */
export async function evaluateLimitsEngine(
  db: Db,
  opts?: { today?: string },
): Promise<{ evaluatedLimits: number; newNotifications: number }> {
  const todayDate = opts?.today ?? getToday();

  const activeLimits = await db
    .select()
    .from(spendingLimits)
    .where(eq(spendingLimits.isActive, true));

  const uniquePeriods = [...new Set(activeLimits.map((l) => l.period))];
  const dataByPeriod = new Map<LimitPeriod, { range: LimitPeriodRange; rows: SpentRow[] }>();

  await Promise.all(
    uniquePeriods.map(async (period) => {
      const range = getLimitPeriodRange(period, todayDate);
      const rows = await getSpentRows(db, range);
      dataByPeriod.set(period, { range, rows });
    }),
  );

  let newNotifications = 0;

  for (const limit of activeLimits) {
    const notices: Notice[] = [];
    const { range, rows } = dataByPeriod.get(limit.period)!;
    const spentCents = spentForLimit(
      {
        categoryId: limit.categoryId,
        paymentMethod: limit.paymentMethod,
        accountId: limit.accountId,
      },
      rows,
    );

    const spentPercent =
      limit.amountCents > 0 ? Math.round((spentCents / limit.amountCents) * 100) : 100;

    // 1. Limiares de valor (ex.: 80%, 100%)
    const thresholds = [...(limit.thresholds ?? [80, 100])].sort((a, b) => a - b);
    for (const t of thresholds) {
      if (spentPercent >= t) {
        // Confere despacho existente
        const [existing] = await db
          .select({ id: spendingLimitDispatches.id })
          .from(spendingLimitDispatches)
          .where(
            and(
              eq(spendingLimitDispatches.limitId, limit.id),
              eq(spendingLimitDispatches.periodKey, range.periodKey),
              eq(spendingLimitDispatches.threshold, t),
            ),
          );

        if (!existing) {
          // Grava o despacho mesmo se o tipo estiver desativado nas preferências (reativar não dispara avisos antigos)
          await db
            .insert(spendingLimitDispatches)
            .values({
              limitId: limit.id,
              periodKey: range.periodKey,
              threshold: t,
              dispatchedAt: new Date(),
            })
            .onConflictDoNothing();

          const notifType: NotificationType = t >= 100 ? 'threshold_100' : 'threshold_80';
          const title =
            t >= 100
              ? `Limite atingido: ${limit.name}`
              : `Atenção ao limite: ${limit.name} (${t}%)`;
          const message = `Você gastou ${formatBRL(spentCents)} de ${formatBRL(limit.amountCents)} (${spentPercent}% do limite no período).`;
          const actionUrl = buildLimitActionUrl({
            from: range.from,
            to: range.to,
            categoryId: limit.categoryId,
            paymentMethod: limit.paymentMethod,
            accountId: limit.accountId,
          });
          const fingerprint = `limit:${limit.id}:${range.periodKey}:t:${t}`;

          notices.push({
            type: notifType,
            title,
            message,
            actionUrl,
            entityType: 'spending_limit',
            entityId: limit.id,
            fingerprint,
          });
        }
      }
    }

    // 2. Alerta de ritmo (projeção linear)
    const pace = limitPace({
      spentCents,
      amountCents: limit.amountCents,
      spentPercent,
      from: range.from,
      to: range.to,
      today: todayDate,
      notifyPace: limit.notifyPace,
    });

    if (pace.status === 'accelerated') {
      const [existingPace] = await db
        .select({ id: spendingLimitDispatches.id })
        .from(spendingLimitDispatches)
        .where(
          and(
            eq(spendingLimitDispatches.limitId, limit.id),
            eq(spendingLimitDispatches.periodKey, range.periodKey),
            eq(spendingLimitDispatches.threshold, -1),
          ),
        );

      if (!existingPace) {
        await db
          .insert(spendingLimitDispatches)
          .values({
            limitId: limit.id,
            periodKey: range.periodKey,
            threshold: -1,
            dispatchedAt: new Date(),
          })
          .onConflictDoNothing();

        const title = `Ritmo acelerado em ${limit.name}`;
        const message = `No ritmo atual de ${formatBRL(pace.dailyRateCents!)}/dia, você deve atingir o limite em ${pace.projectedExceedDays!} dias (dia ${formatDateBR(pace.burstDate!)}).`;
        const actionUrl = buildLimitActionUrl({
          from: range.from,
          to: range.to,
          categoryId: limit.categoryId,
          paymentMethod: limit.paymentMethod,
          accountId: limit.accountId,
        });
        const fingerprint = `limit:${limit.id}:${range.periodKey}:pace`;

        notices.push({
          type: 'pace_warning',
          title,
          message,
          actionUrl,
          entityType: 'spending_limit',
          entityId: limit.id,
          fingerprint,
        });
      }
    }

    // Por meta, e não no fim: o despacho já foi gravado, e uma falha na próxima meta perderia o aviso para sempre
    newNotifications += await emitNotices(db, notices);
  }

  return {
    evaluatedLimits: activeLimits.length,
    newNotifications,
  };
}
