import * as React from 'react';
import Link from 'next/link';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { buttonVariants } from '@/components/ui/button';
import { Money } from '@/components/format/money';
import type { MonthlyLimitsSummary } from '@/server/home/limits-summary';
import { cn } from '@/lib/utils';

export type LimitsSummaryCardProps = {
  summary: MonthlyLimitsSummary;
  className?: string;
};

export function LimitsSummaryCard({ summary, className }: LimitsSummaryCardProps) {
  if (summary.considered === 0) {
    return (
      <Card className={className}>
        <CardHeader className="flex flex-row items-center justify-between pb-2">
          <CardTitle className="text-base font-semibold">Metas do mês</CardTitle>
          <Link href="/limites" className="text-xs text-muted-foreground hover:underline">
            Ver todas
          </Link>
        </CardHeader>
        <CardContent className="space-y-4 pt-2">
          <p className="text-sm text-muted-foreground">
            Defina metas mensais por categoria para acompanhar aqui
          </p>
          <Link href="/limites" className={buttonVariants({ variant: 'outline', size: 'sm' })}>
            Definir metas
          </Link>
        </CardContent>
      </Card>
    );
  }

  const status = summary.worstStatus;
  const overallClamped = Math.min(100, Math.max(0, summary.spentPercent));
  const progressBarColor =
    status === 'exceeded'
      ? 'bg-negative'
      : status === 'warning'
        ? 'bg-warning'
        : 'bg-foreground/80';

  return (
    <Card className={className}>
      <CardHeader className="flex flex-row items-center justify-between pb-3">
        <CardTitle className="text-base font-semibold">Metas do mês</CardTitle>
        <Link href="/limites" className="text-xs text-muted-foreground hover:underline">
          Ver todas
        </Link>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-1.5">
          <div className="flex items-baseline justify-between gap-2 flex-wrap">
            <div className="text-sm">
              <Money cents={summary.spentCents} className="font-bold text-base text-foreground" />
              <span className="text-muted-foreground"> de </span>
              <Money cents={summary.budgetedCents} className="text-muted-foreground" />
              <span className="text-muted-foreground"> ({summary.spentPercent}%)</span>
            </div>
            {status === 'exceeded' && (
              <span className="text-xs font-semibold text-negative">
                {summary.exceededCount > 0
                  ? `${summary.exceededCount} ${summary.exceededCount === 1 ? 'meta passou do limite' : 'metas passaram do limite'}`
                  : 'Passou do limite'}
              </span>
            )}
            {status === 'warning' && (
              <span className="text-xs font-semibold text-warning">Em alerta</span>
            )}
          </div>
          <div
            role="progressbar"
            aria-label="Metas do mês"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={overallClamped}
            aria-valuetext={`${summary.spentPercent}%`}
            className="h-2 w-full rounded-full bg-muted overflow-hidden"
          >
            <div
              className={cn('h-full rounded-full transition-all', progressBarColor)}
              style={{ width: `${overallClamped}%` }}
            />
          </div>
        </div>

        {summary.critical.length > 0 && (
          <div className="space-y-2 pt-2 border-t border-border/50">
            {summary.critical.slice(0, 3).map((item) => {
              const itemStatus = item.status;
              const itemClamped = Math.min(100, Math.max(0, item.spentPercent));
              const itemColor =
                itemStatus === 'exceeded'
                  ? 'bg-negative'
                  : itemStatus === 'warning'
                    ? 'bg-warning'
                    : 'bg-foreground/80';
              const itemLabel = item.categoryName ?? item.name;
              return (
                <Link
                  key={item.id}
                  href={item.actionUrl}
                  className="group block space-y-1 rounded-md p-1.5 -mx-1.5 hover:bg-muted/50 transition-colors"
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span
                        className="size-2 rounded-full shrink-0"
                        style={{ backgroundColor: item.categoryColor ?? '#6B7280' }}
                        aria-hidden
                      />
                      <span className="truncate font-medium">{itemLabel}</span>
                    </div>
                    <div className="flex items-center gap-1.5 text-muted-foreground shrink-0 tabular-nums">
                      {itemStatus === 'exceeded' && (
                        <span className="text-negative font-medium">passou ·</span>
                      )}
                      {itemStatus === 'warning' && (
                        <span className="text-warning font-medium">alerta ·</span>
                      )}
                      <span>
                        <Money cents={item.spentCents} /> / <Money cents={item.amountCents} />
                      </span>
                    </div>
                  </div>
                  <div
                    role="progressbar"
                    aria-label={itemLabel}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={itemClamped}
                    aria-valuetext={`${item.spentPercent}%`}
                    className="h-1.5 w-full rounded-full bg-muted overflow-hidden"
                  >
                    <div
                      className={cn('h-full rounded-full transition-all', itemColor)}
                      style={{ width: `${itemClamped}%` }}
                    />
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
