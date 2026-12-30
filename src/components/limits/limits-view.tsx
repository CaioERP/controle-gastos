'use client';

import * as React from 'react';
import { format, parseISO } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import { Plus, Target } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { PageHeader } from '@/components/layout/page-header';
import { EmptyState } from '@/components/states/empty-state';
import { formatDateBR } from '@/server/domain/dates';
import type { LimitPeriod } from '@/server/domain/enums';
import { LimitsSummaryCards } from './limits-summary-cards';
import { SuggestedBudgetsBanner } from './suggested-budgets-banner';
import { LimitRow } from './limit-row';
import { SpendingLimitDialog, type AccountOption } from './spending-limit-dialog';
import type { CategoryTree } from '@/server/queries/catalog';
import type { LimitsOverview, SpendingLimitRow } from '@/server/queries/limits';

type LimitsViewProps = {
  overview: LimitsOverview;
  categories: CategoryTree[];
  accounts: AccountOption[];
  suggestionsSlot?: React.ReactNode;
};

type TabFilter = 'active' | 'paused';

const STATUS_RANK: Record<SpendingLimitRow['status'], number> = {
  exceeded: 2,
  warning: 1,
  ok: 0,
};

function formatPeriodGroupTitle(period: LimitPeriod, from: string, to: string): string {
  const fromShort = formatDateBR(from).slice(0, 5);
  const toShort = formatDateBR(to).slice(0, 5);
  if (period === 'monthly') {
    const monthName = format(parseISO(from), 'MMMM', { locale: ptBR });
    return `Metas de ${monthName} (${fromShort} a ${toShort})`;
  }
  if (period === 'weekly') {
    return `Metas da semana (${fromShort} a ${toShort})`;
  }
  const year = from.slice(0, 4);
  return `Metas de ${year} (${fromShort} a ${toShort})`;
}

export function LimitsView({ overview, categories, accounts, suggestionsSlot }: LimitsViewProps) {
  const [dialogOpen, setDialogOpen] = React.useState(false);
  const [editingLimit, setEditingLimit] = React.useState<SpendingLimitRow | null>(null);
  const [tab, setTab] = React.useState<TabFilter>('active');

  function handleOpenNew() {
    setEditingLimit(null);
    setDialogOpen(true);
  }

  function handleOpenEdit(limit: SpendingLimitRow) {
    setEditingLimit(limit);
    setDialogOpen(true);
  }

  const activeLimits = React.useMemo(
    () => overview.limits.filter((l) => l.isActive),
    [overview.limits],
  );
  const pausedLimits = React.useMemo(
    () => overview.limits.filter((l) => !l.isActive),
    [overview.limits],
  );

  // Se a última meta pausada for reativada/excluída com a aba Pausadas aberta, volta para Ativas.
  if (tab === 'paused' && pausedLimits.length === 0) {
    setTab('active');
  }
  const effectiveTab: TabFilter = tab === 'paused' && pausedLimits.length === 0 ? 'active' : tab;

  const groupedLimits = React.useMemo(() => {
    const source = effectiveTab === 'paused' ? pausedLimits : activeLimits;
    const sorted = [...source].sort((a, b) => {
      if (effectiveTab === 'active') {
        const rankDiff = STATUS_RANK[b.status] - STATUS_RANK[a.status];
        if (rankDiff !== 0) return rankDiff;
      }
      if (b.spentPercent !== a.spentPercent) return b.spentPercent - a.spentPercent;
      return a.name.localeCompare(b.name);
    });

    const groups = new Map<
      LimitPeriod,
      { period: LimitPeriod; periodFrom: string; periodTo: string; limits: SpendingLimitRow[] }
    >();

    for (const limit of sorted) {
      const existing = groups.get(limit.period);
      if (existing) {
        existing.limits.push(limit);
      } else {
        groups.set(limit.period, {
          period: limit.period,
          periodFrom: limit.periodFrom,
          periodTo: limit.periodTo,
          limits: [limit],
        });
      }
    }

    return Array.from(groups.values());
  }, [effectiveTab, activeLimits, pausedLimits]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Limites e metas"
        description="Acompanhe e controle seus orçamentos por categoria e forma de pagamento."
        actions={
          <Button onClick={handleOpenNew} className="gap-1.5" data-testid="new-limit-btn">
            <Plus className="h-4 w-4" />
            <span>Nova meta</span>
          </Button>
        }
      />

      {/* Faixa de Resumo */}
      <LimitsSummaryCards
        totalBudgetedCents={overview.totalBudgetedCents}
        totalSpentCents={overview.totalSpentCents}
        spentPercent={overview.spentPercent}
        limitsCount={overview.limitsCount}
        warningCount={overview.warningCount}
        exceededCount={overview.exceededCount}
      />

      {/* Banner de Sugestões de Orçamento */}
      {suggestionsSlot ?? <SuggestedBudgetsBanner suggestions={overview.suggestions} />}

      {/* Listagem de Limites */}
      <div className="space-y-4">
        {overview.limits.length > 0 && (
          <div className="flex items-center justify-between border-b" role="tablist">
            <div className="flex items-center gap-2">
              <button
                type="button"
                role="tab"
                aria-selected={effectiveTab === 'active'}
                onClick={() => setTab('active')}
                className={`min-h-11 md:min-h-0 px-2 py-2 md:pb-2 md:pt-1 text-xs sm:text-sm font-medium transition-colors border-b-2 -mb-px ${
                  effectiveTab === 'active'
                    ? 'border-primary text-foreground'
                    : 'border-transparent text-muted-foreground hover:text-foreground'
                }`}
              >
                Ativas ({activeLimits.length})
              </button>
              {pausedLimits.length > 0 && (
                <button
                  type="button"
                  role="tab"
                  aria-selected={effectiveTab === 'paused'}
                  onClick={() => setTab('paused')}
                  className={`min-h-11 md:min-h-0 px-2 py-2 md:pb-2 md:pt-1 text-xs sm:text-sm font-medium transition-colors border-b-2 -mb-px ${
                    effectiveTab === 'paused'
                      ? 'border-primary text-foreground'
                      : 'border-transparent text-muted-foreground hover:text-foreground'
                  }`}
                >
                  Pausadas ({pausedLimits.length})
                </button>
              )}
            </div>
          </div>
        )}

        {groupedLimits.length === 0 ? (
          overview.limits.length === 0 ? (
            <EmptyState
              icon={Target}
              title="Nenhuma meta cadastrada"
              description="Defina limites de gastos por categoria ou forma de pagamento para manter seu orçamento sob controle."
              action={
                <Button onClick={handleOpenNew} className="gap-1.5">
                  <Plus className="h-4 w-4" />
                  <span>Criar primeira meta</span>
                </Button>
              }
            />
          ) : (
            <EmptyState
              icon={Target}
              title="Nenhuma meta ativa"
              description="Todas as suas metas estão pausadas no momento."
              action={
                <Button variant="outline" onClick={() => setTab('paused')}>
                  Ver pausadas ({pausedLimits.length})
                </Button>
              }
            />
          )
        ) : (
          <div className="space-y-5">
            {groupedLimits.map((group) => (
              <section key={group.period} className="space-y-2">
                <h2 className="text-sm font-medium text-muted-foreground">
                  {formatPeriodGroupTitle(group.period, group.periodFrom, group.periodTo)}
                </h2>
                <ul className="divide-y divide-border/60 rounded-xl border border-border/60 bg-card overflow-hidden">
                  {group.limits.map((limit) => (
                    <LimitRow key={limit.id} limit={limit} onEdit={handleOpenEdit} />
                  ))}
                </ul>
              </section>
            ))}
          </div>
        )}
      </div>

      {/* Diálogo de Criação/Edição */}
      <SpendingLimitDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        categories={categories}
        accounts={accounts}
        limit={editingLimit}
      />
    </div>
  );
}