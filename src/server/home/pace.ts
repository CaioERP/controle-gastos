import { differenceInCalendarDays, parseISO } from 'date-fns';
import { sql } from 'drizzle-orm';
import type { Db } from '@/server/db/client';
import { transactions } from '@/server/db/schema';
import { addMonthsISO, monthEnd, monthStart, today as getToday } from '@/server/domain/dates';
import type { TxFilters } from '@/server/domain/filters';
import { effectiveDate, joinLedger, spendValue } from '@/server/ledger';
import { buildTxWhere } from '@/server/queries/base';
import { percentChange } from '@/server/queries/stats';

/**
 * Média diária de gastos (em centavos inteiros) considerando os dias já passados do período.
 * Retorna null se o período for futuro ou tiver zero dias passados.
 */
export function dailyAverageExpenseCents(
  expenseCents: number,
  from: string,
  to: string,
  todayStr: string = getToday(),
): number | null {
  if (from > todayStr || to < from) return null;
  const effectiveEnd = to < todayStr ? to : todayStr;
  const elapsedDays = differenceInCalendarDays(parseISO(effectiveEnd), parseISO(from)) + 1;
  if (elapsedDays <= 0) return null;
  return Math.round(expenseCents / elapsedDays);
}

export type PacePoint = {
  day: number; // 1..31
  currentCents: number | null; // acumulado do mês atual até este dia; null depois de hoje
  previousCents: number; // acumulado do mês anterior até este dia
};

/**
 * daily*: gasto de cada dia, chave = dia do mês (1..31).
 * Dias do mês anterior que não existem no atual (ex.: 31) são ignorados; dias do mês atual que
 * não existiam no anterior (ex.: 31 depois de um mês de 30) repetem o último acumulado anterior.
 */
export function buildPaceSeries(args: {
  currentDaily: Map<number, number>;
  previousDaily: Map<number, number>;
  daysInMonth: number;
  todayDay: number;
}): PacePoint[] {
  let runningPrev = 0;
  let runningCurrent = 0;
  const points: PacePoint[] = [];

  for (let d = 1; d <= args.daysInMonth; d++) {
    if (args.previousDaily.has(d)) {
      runningPrev += args.previousDaily.get(d)!;
    }

    if (d <= args.todayDay) {
      if (args.currentDaily.has(d)) {
        runningCurrent += args.currentDaily.get(d)!;
      }
    }

    points.push({
      day: d,
      currentCents: d <= args.todayDay ? runningCurrent : null,
      previousCents: runningPrev,
    });
  }

  return points;
}

export type SpendingPace = {
  points: PacePoint[];
  currentTotalCents: number; // acumulado até hoje
  previousSameDayCents: number; // acumulado do mês anterior até o mesmo dia
  variationPercent: number | null; // percentChange(current, previousSameDay) de queries/stats.ts
};

export async function getSpendingPace(
  db: Db,
  f: TxFilters,
  opts: { today?: string } = {},
): Promise<SpendingPace> {
  const todayStr = opts.today ?? getToday();
  const fromStr = f.from;

  const monthFrom = monthStart(fromStr);
  const monthTo = monthEnd(monthFrom);
  const daysInMonth = parseInt(monthTo.slice(8, 10), 10);

  const isCurrentMonth = monthFrom === monthStart(todayStr);
  const todayDay = isCurrentMonth
    ? parseInt(todayStr.slice(8, 10), 10)
    : daysInMonth;

  const prevMonthFrom = monthStart(addMonthsISO(monthFrom, -1));
  const prevMonthTo = monthEnd(prevMonthFrom);

  const dExpr = effectiveDate(f.basis);

  const where = buildTxWhere(
    { ...f, from: prevMonthFrom, to: monthTo },
    { forTotals: true },
  );
  const rows = await joinLedger(
    db
      .select({
        date: dExpr,
        spentCents: sql<number>`coalesce(sum(${spendValue}), 0)`,
      })
      .from(transactions)
      .$dynamic(),
    f.categoryIds?.length ? ['category'] : [],
  )
    .where(where)
    .groupBy(dExpr);

  const currentDaily = new Map<number, number>();
  const previousDaily = new Map<number, number>();
  for (const r of rows) {
    if (!r.date) continue;
    const day = parseInt(r.date.slice(8, 10), 10);
    const spent = Number(r.spentCents);
    if (r.date >= monthFrom && r.date <= monthTo) {
      currentDaily.set(day, (currentDaily.get(day) ?? 0) + spent);
    } else if (r.date >= prevMonthFrom && r.date <= prevMonthTo) {
      previousDaily.set(day, (previousDaily.get(day) ?? 0) + spent);
    }
  }

  const points = buildPaceSeries({
    currentDaily,
    previousDaily,
    daysInMonth,
    todayDay,
  });

  const targetDay = Math.min(Math.max(todayDay, 1), daysInMonth);
  const pointAtDay = points[targetDay - 1];

  const currentTotalCents = pointAtDay?.currentCents ?? 0;
  const previousSameDayCents = pointAtDay?.previousCents ?? 0;
  const variationPercent = percentChange(currentTotalCents, previousSameDayCents);

  return {
    points,
    currentTotalCents,
    previousSameDayCents,
    variationPercent,
  };
}
