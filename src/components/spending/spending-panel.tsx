import * as React from 'react';
import dynamic from 'next/dynamic';
import { getDb, type Db } from '@/server/db/client';
import type { TxFilters } from '@/server/domain/filters';
import { getBreakdown } from '@/server/queries/breakdown';
import { listCategories } from '@/server/queries/catalog';
import { getRequestAccountsOverview } from '@/server/queries/request-cache';
import { categoryDimensionFor } from '@/server/queries/stats';
import { BreakdownDonutSkeleton } from '@/components/charts/breakdown-donut';
import type { BreakdownDimension } from '@/components/charts/breakdown-toggle';
import { accountsTotals, parentCategoryIds, type CategoryLinkOptions } from '@/components/charts/links';
import { PaymentMethodBars } from '@/components/dashboard/payment-method-bars';
import { cn } from '@/lib/utils';

const DynamicBreakdownDonut = dynamic(
  () => import('@/components/charts/breakdown-donut').then((m) => m.BreakdownDonut),
  { loading: () => <BreakdownDonutSkeleton /> },
);

export interface SpendingPanelProps {
  title: string;
  description?: string;
  filters: TxFilters;
  mode: BreakdownDimension;
  linkOptions?: CategoryLinkOptions;
  barsMode?: BreakdownDimension;
  className?: string;
}

async function resolveLinkOptions(
  db: Db,
  catDim: 'category' | 'parentCategory',
): Promise<CategoryLinkOptions> {
  const [overview, categories] = await Promise.all([
    getRequestAccountsOverview(),
    catDim === 'category' ? listCategories(db) : Promise.resolve(null),
  ]);
  const { totalsAccountIds, hasExcluded } = accountsTotals(overview);
  return {
    ...(categories ? { parentIds: parentCategoryIds(categories) } : {}),
    ...(hasExcluded ? { totalsAccountIds } : {}),
  };
}

function SpendingPanelSkeleton({ hasBars, className }: { hasBars: boolean; className?: string }) {
  if (!hasBars) {
    return <BreakdownDonutSkeleton className={className} />;
  }
  return (
    <div className={cn('grid grid-cols-1 gap-4 lg:grid-cols-2', className)}>
      <BreakdownDonutSkeleton />
      <BreakdownDonutSkeleton className="hidden md:flex" />
    </div>
  );
}

async function SpendingPanelContent({
  title,
  description,
  filters,
  mode,
  linkOptions,
  barsMode,
  className,
}: SpendingPanelProps) {
  const db = getDb();
  const catDim = categoryDimensionFor(filters);

  const [byCategory, byPaymentMethod, resolvedLinkOptions] = await Promise.all([
    getBreakdown(db, filters, catDim),
    getBreakdown(db, filters, 'paymentMethod'),
    linkOptions ? Promise.resolve(linkOptions) : resolveLinkOptions(db, catDim),
  ]);

  const totalCents = byCategory.reduce((acc, c) => acc + c.totalCents, 0);

  const donut = (
    <DynamicBreakdownDonut
      title={title}
      description={description}
      mode={mode}
      byCategory={byCategory}
      byPaymentMethod={byPaymentMethod}
      filters={filters}
      linkOptions={resolvedLinkOptions}
      totalCents={totalCents}
      className={barsMode ? undefined : className}
    />
  );

  if (!barsMode) return donut;

  return (
    <div className={cn('grid grid-cols-1 gap-4 lg:grid-cols-2', className)}>
      {donut}
      <PaymentMethodBars
        byPaymentMethod={byPaymentMethod}
        byCategory={byCategory}
        mode={barsMode}
        totalCents={totalCents}
        filters={filters}
        totalsAccountIds={resolvedLinkOptions.totalsAccountIds}
        parentIds={resolvedLinkOptions.parentIds}
      />
    </div>
  );
}

/** Server Component: busca os próprios dados da rosca (e barras, se pedido) com Suspense e esqueleto. */
export function SpendingPanel(props: SpendingPanelProps): React.JSX.Element {
  return (
    <React.Suspense
      fallback={<SpendingPanelSkeleton hasBars={Boolean(props.barsMode)} className={props.className} />}
    >
      <SpendingPanelContent {...props} />
    </React.Suspense>
  );
}
