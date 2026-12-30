import { and, eq, sql } from 'drizzle-orm';
import {
  differenceInCalendarDays,
  endOfWeek,
  format,
  getISOWeek,
  getISOWeekYear,
  parseISO,
  startOfWeek,
} from 'date-fns';
import type { Db } from '@/server/db/client';
import {
  accounts,
  categories,
  invoices,
  spendingLimitDispatches,
  spendingLimits,
  transactions,
} from '@/server/db/schema';
import { addDaysISO, formatDateBR, monthEnd, monthStart, today as getToday } from '@/server/domain/dates';
import type { LimitPeriod, NotificationType, PaymentMethod } from '@/server/domain/enums';
import { formatBRL } from '@/server/domain/money';
import { emitNotices, type Notice } from '@/server/notifications/emit';
import { buildTxWhere, spendValue } from '@/server/queries/base';
import type { SpentRow } from './spent';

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
 * Soma o gasto efetivo de um limite no período.
 * Usa regime de competência (accrual), spendValue e herança de categorias filhas via buildTxWhere.
 */
export async function getLimitSpent(
  db: Db,
  limit: {
    categoryId?: string | null;
    paymentMethod?: PaymentMethod | null;
    accountId?: string | null;
  },
  dateRange: { from: string; to: string },
): Promise<number> {
  const where = buildTxWhere(
    {
      from: dateRange.from,
      to: dateRange.to,
      basis: 'accrual',
      categoryIds: limit.categoryId ? [limit.categoryId] : undefined,
      paymentMethods: limit.paymentMethod ? [limit.paymentMethod] : undefined,
      accountIds: limit.accountId ? [limit.accountId] : undefined,
    },
    { forTotals: true },
  );

  const [row] = await db
    .select({
      spentCents: sql<number>`coalesce(sum(${spendValue}), 0)`,
    })
    .from(transactions)
    .innerJoin(accounts, eq(accounts.id, transactions.accountId))
    .leftJoin(invoices, eq(invoices.id, transactions.invoiceId))
    .leftJoin(categories, eq(categories.id, transactions.categoryId))
    .where(where);

  return Number(row?.spentCents ?? 0);
}

/**
 * Gasto da janela agrupado por categoria, categoria pai, forma de pagamento e conta, para calcular
 * várias metas com `spentForLimit` numa consulta só. Inclui contas fora dos totais (marcadas em
 * `inTotals`), que só contam em metas da própria conta, como em `getLimitSpent`.
 */
export async function getSpentRows(db: Db, dateRange: { from: string; to: string }): Promise<SpentRow[]> {
  const where = buildTxWhere(
    { from: dateRange.from, to: dateRange.to, basis: 'accrual' },
    { forTotals: false },
  );

  const rows = await db
    .select({
      categoryId: transactions.categoryId,
      categoryParentId: categories.parentId,
      paymentMethod: transactions.paymentMethod,
      accountId: transactions.accountId,
      inTotals: accounts.includeInTotals,
      spentCents: sql<number>`coalesce(sum(${spendValue}), 0)`,
    })
    .from(transactions)
    .innerJoin(accounts, eq(accounts.id, transactions.accountId))
    .leftJoin(invoices, eq(invoices.id, transactions.invoiceId))
    .leftJoin(categories, eq(categories.id, transactions.categoryId))
    .where(where)
    .groupBy(
      transactions.categoryId,
      categories.parentId,
      transactions.paymentMethod,
      transactions.accountId,
      accounts.includeInTotals,
    );

  return rows.map((r) => ({ ...r, spentCents: Number(r.spentCents ?? 0) }));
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

  let newNotifications = 0;

  for (const limit of activeLimits) {
    const notices: Notice[] = [];
    const range = getLimitPeriodRange(limit.period, todayDate);
    const spentCents = await getLimitSpent(db, limit, range);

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
    if (limit.notifyPace && spentPercent < 100 && spentCents > 0) {
      const D = differenceInCalendarDays(parseISO(range.to), parseISO(range.from)) + 1;
      const dRaw = differenceInCalendarDays(parseISO(todayDate), parseISO(range.from)) + 1;
      const d = Math.max(1, Math.min(D, dRaw));
      const p = d / D;

      if (p >= 0.25) {
        const projectedTotal = Math.round((spentCents / d) * D);
        if (projectedTotal > limit.amountCents) {
          const dEstouro = Math.ceil((limit.amountCents * d) / spentCents);
          if (dEstouro <= D) {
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

              const burstDate = addDaysISO(range.from, dEstouro - 1);
              const daysRemaining = Math.max(1, dEstouro - d);
              const dailyRateCents = Math.round(spentCents / d);
              const title = `Ritmo acelerado em ${limit.name}`;
              const message = `No ritmo atual de ${formatBRL(dailyRateCents)}/dia, você deve atingir o limite em ${daysRemaining} dias (dia ${formatDateBR(burstDate)}).`;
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
        }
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
