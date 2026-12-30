import { differenceInCalendarDays, parseISO } from 'date-fns';
import { addDaysISO } from '@/server/domain/dates';

export type SpentRow = {
  categoryId: string | null;
  categoryParentId: string | null;
  paymentMethod: string | null;
  accountId: string | null;
  /** A conta entra nos totais (`include_in_totals`) */
  inTotals: boolean;
  spentCents: number;
};

export type LimitCriteria = {
  categoryId?: string | null;
  paymentMethod?: string | null;
  accountId?: string | null;
};

/**
 * Calcula o gasto total de uma meta em memória a partir das linhas agrupadas por categoria,
 * categoria pai, forma de pagamento e conta. Categoria pai inclui as filhas.
 * Como no `buildTxWhere`, contas fora dos totais só contam em metas da própria conta.
 */
export function spentForLimit(limit: LimitCriteria, rows: SpentRow[]): number {
  let total = 0;
  for (const row of rows) {
    if (!limit.accountId && !row.inTotals) continue;
    if (limit.categoryId) {
      const matchCat = row.categoryId === limit.categoryId || row.categoryParentId === limit.categoryId;
      if (!matchCat) continue;
    }
    if (limit.paymentMethod && row.paymentMethod !== limit.paymentMethod) {
      continue;
    }
    if (limit.accountId && row.accountId !== limit.accountId) {
      continue;
    }
    total += Number(row.spentCents);
  }
  return total;
}

export function spentPercent(spentCents: number, amountCents: number): number {
  return amountCents > 0 ? Math.round((spentCents / amountCents) * 100) : 100;
}

export type LimitPace = {
  status: 'on_track' | 'accelerated' | null;
  projectedExceedDays: number | null;
  burstDate: string | null;
  dailyRateCents: number | null;
};

/**
 * Calcula o ritmo de gasto de uma meta no período (projeção linear a partir de 25% do período).
 * Usado pela tela de metas e pelo motor de avisos para manter os dois alinhados.
 */
export function limitPace(args: {
  spentCents: number;
  amountCents: number;
  spentPercent: number;
  from: string;
  to: string;
  today: string;
  notifyPace: boolean;
  isActive?: boolean;
}): LimitPace {
  const isActive = args.isActive ?? true;
  if (!args.notifyPace || !isActive || args.spentPercent >= 100) {
    return { status: null, projectedExceedDays: null, burstDate: null, dailyRateCents: null };
  }

  const D = differenceInCalendarDays(parseISO(args.to), parseISO(args.from)) + 1;
  const dRaw = differenceInCalendarDays(parseISO(args.today), parseISO(args.from)) + 1;
  const d = Math.max(1, Math.min(D, dRaw));
  const p = d / D;

  if (p >= 0.25 && args.spentCents > 0) {
    const projectedTotal = Math.round((args.spentCents / d) * D);
    if (projectedTotal > args.amountCents) {
      const dEstouro = Math.ceil((args.amountCents * d) / args.spentCents);
      if (dEstouro <= D) {
        return {
          status: 'accelerated',
          projectedExceedDays: Math.max(1, dEstouro - d),
          burstDate: addDaysISO(args.from, dEstouro - 1),
          dailyRateCents: Math.round(args.spentCents / d),
        };
      }
    }
  }

  return { status: 'on_track', projectedExceedDays: null, burstDate: null, dailyRateCents: null };
}
