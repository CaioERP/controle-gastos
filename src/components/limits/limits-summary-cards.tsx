import * as React from 'react';
import { StatStrip, type StatItem } from '@/components/layout/stat-strip';
import { Money } from '@/components/format/money';

type LimitsSummaryCardsProps = {
  totalBudgetedCents: number;
  totalSpentCents: number;
  spentPercent: number;
  limitsCount: number;
  warningCount: number;
  exceededCount: number;
};

export function LimitsSummaryCards({
  totalBudgetedCents,
  totalSpentCents,
  spentPercent,
  limitsCount,
  warningCount,
  exceededCount,
}: LimitsSummaryCardsProps) {
  const items: StatItem[] = [
    {
      label: 'Total orçado no mês',
      value: <Money cents={totalBudgetedCents} />,
      hint: `${limitsCount} ${limitsCount === 1 ? 'meta ativa' : 'metas ativas'}`,
      testId: 'kpi-total-orcado',
    },
    {
      label: 'Total gasto',
      value: <Money cents={totalSpentCents} tone="flow" />,
      hint: `${spentPercent}% do orçado`,
      tone: spentPercent >= 100 ? 'negative' : spentPercent >= 80 ? 'warning' : 'flow',
      testId: 'kpi-total-gasto',
    },
    {
      label: 'Em alerta',
      value: warningCount,
      hint: `${warningCount} ${warningCount === 1 ? 'meta perto do teto' : 'metas perto do teto'}`,
      tone: warningCount > 0 ? 'warning' : 'default',
      testId: 'kpi-limites-alerta',
    },
    {
      label: 'Estouradas',
      value: exceededCount,
      hint: `${exceededCount} ${exceededCount === 1 ? 'meta passou do teto' : 'metas passaram do teto'}`,
      tone: exceededCount > 0 ? 'negative' : 'default',
      testId: 'kpi-limites-ultrapassados',
    },
  ];

  return <StatStrip items={items} />;
}
