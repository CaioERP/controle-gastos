'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  MoreVertical,
  Pause,
  Pencil,
  Play,
  Trash2,
  TrendingUp,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Money } from '@/components/format/money';
import type { SpendingLimitRow } from '@/server/queries/limits';
import {
  deleteSpendingLimitAction,
  toggleSpendingLimitActiveAction,
} from '@/app/(app)/limites/actions';
import { cn } from '@/lib/utils';

type LimitRowProps = {
  limit: SpendingLimitRow;
  onEdit: (limit: SpendingLimitRow) => void;
};

/**
 * Monta o subtítulo discreto com o que a meta mede (categoria, forma de pagamento e conta),
 * omitindo apenas quando o nome da meta já repete exatamente o único critério.
 */
function buildMeasureText(limit: SpendingLimitRow): string | null {
  const parts = [limit.categoryName, limit.paymentMethodLabel, limit.accountName].filter(
    (v): v is string => Boolean(v && v.trim()),
  );
  const normalizedName = limit.name.trim().toLocaleLowerCase('pt-BR');

  if (parts.length === 0) {
    return normalizedName === 'todas as despesas' ? null : 'Todas as despesas';
  }

  if (parts.length === 1 && parts[0]!.trim().toLocaleLowerCase('pt-BR') === normalizedName) {
    return null;
  }

  return parts.join(' · ');
}

export function LimitRow({ limit, onEdit }: LimitRowProps) {
  const [isPending, startTransition] = React.useTransition();

  const diffCents = limit.spentCents - limit.amountCents;
  const clampedPercent = Math.min(100, Math.max(0, limit.spentPercent));
  const measureText = buildMeasureText(limit);

  const statusTextColor = !limit.isActive
    ? 'text-muted-foreground'
    : limit.status === 'exceeded'
      ? 'text-negative'
      : limit.status === 'warning'
        ? 'text-warning'
        : 'text-foreground';

  const progressBarColor = !limit.isActive
    ? 'bg-muted-foreground/35'
    : limit.status === 'exceeded'
      ? 'bg-negative'
      : limit.status === 'warning'
        ? 'bg-warning'
        : 'bg-foreground/80';

  function handleToggleActive() {
    startTransition(async () => {
      try {
        const res = await toggleSpendingLimitActiveAction({
          limitId: limit.id,
          isActive: !limit.isActive,
        });
        if (res.ok) {
          toast.success(limit.isActive ? 'Meta pausada' : 'Meta reativada');
        } else {
          toast.error(res.error.message || 'Erro ao alterar meta');
        }
      } catch {
        toast.error('Erro de conexão ao alterar meta');
      }
    });
  }

  function handleDelete() {
    if (!window.confirm(`Deseja excluir a meta "${limit.name}"?`)) {
      return;
    }
    startTransition(async () => {
      try {
        const res = await deleteSpendingLimitAction({ limitId: limit.id });
        if (res.ok) {
          toast.success('Meta excluída');
        } else {
          toast.error(res.error.message || 'Erro ao excluir meta');
        }
      } catch {
        toast.error('Erro de conexão ao excluir meta');
      }
    });
  }

  return (
    <li
      data-testid={`limit-card-${limit.id}`}
      className={cn(
        'relative px-3.5 py-3 sm:px-4 sm:py-3.5 transition-colors hover:bg-muted/40',
        !limit.isActive && 'opacity-75',
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <Link
            href={limit.actionUrl}
            className={cn(
              'inline-block max-w-full text-sm sm:text-base font-medium text-foreground outline-none hover:underline',
              'after:absolute after:inset-0 after:z-0 after:content-[""]',
              'focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-ring',
            )}
          >
            <span className="line-clamp-2 break-words">{limit.name}</span>
          </Link>
          {measureText && (
            <p className="mt-0.5 text-xs text-muted-foreground truncate">{measureText}</p>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1 sm:gap-2">
          <span
            className={cn(
              'whitespace-nowrap text-sm sm:text-base font-semibold tabular-nums',
              statusTextColor,
            )}
          >
            {diffCents > 0 ? (
              <>
                passou <Money cents={diffCents} className="font-semibold" />
              </>
            ) : diffCents === 0 ? (
              'no limite'
            ) : (
              <>
                restam <Money cents={Math.abs(diffCents)} className="font-semibold" />
              </>
            )}
          </span>

          <div className="relative z-10 -mr-2 sm:-mr-1">
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="size-11 md:size-8 text-muted-foreground hover:text-foreground shrink-0"
                    aria-label={`Ações da meta ${limit.name}`}
                    disabled={isPending}
                  >
                    <MoreVertical className="h-4 w-4" />
                  </Button>
                }
              />
              <DropdownMenuContent align="end" className="w-44">
                <DropdownMenuItem
                  render={
                    <Link href={limit.actionUrl} className="flex items-center">
                      <ArrowRight className="mr-2 h-3.5 w-3.5" />
                      Ver transações
                    </Link>
                  }
                />
                <DropdownMenuItem onClick={() => onEdit(limit)}>
                  <Pencil className="mr-2 h-3.5 w-3.5" />
                  Editar
                </DropdownMenuItem>
                <DropdownMenuItem onClick={handleToggleActive}>
                  {limit.isActive ? (
                    <>
                      <Pause className="mr-2 h-3.5 w-3.5" />
                      Pausar
                    </>
                  ) : (
                    <>
                      <Play className="mr-2 h-3.5 w-3.5" />
                      Reativar
                    </>
                  )}
                </DropdownMenuItem>
                <DropdownMenuItem variant="destructive" onClick={handleDelete}>
                  <Trash2 className="mr-2 h-3.5 w-3.5" />
                  Excluir
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </div>

      <div className="mt-2 flex flex-col gap-1.5 sm:flex-row sm:items-center sm:gap-3">
        <div
          role="progressbar"
          aria-label={limit.name}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={clampedPercent}
          aria-valuetext={`${limit.spentPercent}%`}
          className="h-2 w-full sm:w-52 md:w-64 sm:shrink-0 overflow-hidden rounded-full bg-muted"
        >
          <div
            className={cn('h-full rounded-full transition-all duration-300', progressBarColor)}
            style={{ width: `${clampedPercent}%` }}
          />
        </div>

        <div className="flex flex-wrap items-baseline justify-between sm:justify-start gap-x-3 gap-y-1 text-xs text-muted-foreground min-w-0">
          <span className="tabular-nums">
            <Money cents={limit.spentCents} tone="flow" className="text-foreground font-medium" />
            {' de '}
            <Money cents={limit.amountCents} className="font-normal" />
          </span>

          {limit.isActive &&
            limit.paceStatus === 'accelerated' &&
            limit.projectedExceedDays !== null && (
              <span className="inline-flex items-center gap-1 font-medium text-warning">
                <TrendingUp className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>
                  No ritmo atual, passa em {limit.projectedExceedDays}{' '}
                  {limit.projectedExceedDays === 1 ? 'dia' : 'dias'}
                </span>
              </span>
            )}
        </div>
      </div>
    </li>
  );
}