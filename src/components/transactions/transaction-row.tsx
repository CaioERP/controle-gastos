'use client';

import * as React from 'react';
import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Money } from '@/components/format/money';
import { formatTimeBR } from '@/components/format/time-br';
import { cn } from '@/lib/utils';
import { formatDateBR } from '@/server/domain/dates';
import { KIND_LABELS, PAYMENT_METHOD_LABELS } from '@/server/domain/labels';
import type { CategoryTree } from '@/server/queries/catalog';
import type { TransactionRow as Tx } from '@/server/queries/transaction-row';
import { CategoryAvatar } from './category-avatar';
import { CategoryCell, type RecategorizeHandler } from './category-cell';
import { isReportable } from './tx-utils';

/** Colunas da "tabela" no desktop; no celular a linha vira um cartão em duas colunas. */
export const ROW_GRID = 'md:grid-cols-[minmax(0,2.4fr)_minmax(0,1.4fr)_minmax(0,1fr)_8.5rem]';

type TransactionRowProps = {
  tx: Tx;
  categories: CategoryTree[];
  onOpen: (tx: Tx) => void;
  onRecategorize: RecategorizeHandler;
  /** Fora da lista agrupada por dia (ex.: últimas transações), a linha mostra a data. */
  showDate?: boolean;
  /** Coluna estreita no desktop (ex.: últimas transações do Início): usa sempre o layout de cartão do celular. */
  compact?: boolean;
};

export const TransactionRow = React.memo(function TransactionRow({
  tx,
  categories,
  onOpen,
  onRecategorize,
  showDate = false,
  compact = false,
}: TransactionRowProps) {
  const projected = tx.status === 'projected';
  const reportable = isReportable(tx.kind);
  const uncategorized = !tx.category && reportable;
  const merchantDiffers = tx.merchant && tx.merchant.name !== tx.description;

  const [mobilePickerOpen, setMobilePickerOpen] = React.useState(false);
  const pickerClosedAtRef = React.useRef(0);
  const pressDismissesPickerRef = React.useRef(false);

  const pickerJustClosed = () => Date.now() - pickerClosedAtRef.current < 200;

  const handlePickerOpenChange = React.useCallback((next: boolean) => {
    setMobilePickerOpen(next);
    if (!next) pickerClosedAtRef.current = Date.now();
  }, []);

  // Tocar na linha com o seletor aberto só o fecha. O fechamento pode vir no início ou no fim do toque,
  // por isso o início é registrado aqui e o clique confere os dois.
  const handleRowPointerDown = () => {
    pressDismissesPickerRef.current = mobilePickerOpen || pickerJustClosed();
  };

  // No celular, linha sem categoria abre o seletor de categoria; com categoria (ou no desktop) abre o detalhe.
  const handleRowAction = () => {
    const dismissing = pressDismissesPickerRef.current || pickerJustClosed();
    pressDismissesPickerRef.current = false;
    if (uncategorized && !window.matchMedia('(min-width: 768px)').matches) {
      if (!dismissing) setMobilePickerOpen(true);
      return;
    }
    onOpen(tx);
  };

  return (
    <li
      data-tx-id={tx.id}
      className={cn(
        'relative flex items-center justify-between gap-3 px-3 py-2.5 transition-colors hover:bg-muted/40',
        !compact && ['md:grid md:py-2 md:gap-x-3', ROW_GRID],
        projected && 'italic opacity-60',
      )}
    >
      {/* Coluna 4 (desktop): mantida antes do bloco móvel no DOM (com order-last) para o seletor padrão enxergar o valor visível */}
      {!compact && (
        <div className="hidden text-right md:order-last md:block">
          <Money
            sensitive={false}
            cents={tx.amountCents}
            colored={reportable}
            tone="flow"
            className={cn('whitespace-nowrap text-sm', !reportable && 'text-muted-foreground')}
          />
        </div>
      )}

      {/* Coluna 1 (desktop) / Bloco principal (celular): Avatar + Descrição + Valor (celular) + Metadados */}
      <div className={cn('flex min-w-0 flex-1 items-start gap-3', !compact && 'md:items-center')}>
        <CategoryAvatar category={tx.category} className={cn('mt-0.5', !compact && 'md:mt-0')} />
        <div className={cn('min-w-0 flex-1 space-y-1', !compact && 'md:space-y-0.5')}>
          <div className="flex items-start justify-between gap-2">
            {/* Botão na descrição (centro em Col 1 no desktop) estendido para a linha inteira via ::after */}
            <button
              type="button"
              onPointerDown={handleRowPointerDown}
              onClick={handleRowAction}
              className={cn(
                'min-w-0 flex-1 py-3 -my-3 text-left text-sm font-medium outline-none hover:underline',
                'after:absolute after:inset-0 after:z-0 after:content-[""]',
                'focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-ring',
                'md:py-0 md:my-0',
              )}
            >
              {/* O recorte fica no texto: no botão, o preenchimento deixaria aparecer parte da 3ª linha */}
              <span className="line-clamp-2 break-words md:block md:truncate">{tx.description}</span>
            </button>
            <Money
              sensitive={false}
              cents={tx.amountCents}
              colored={reportable}
              tone="flow"
              className={cn(
                'shrink-0 whitespace-nowrap text-sm font-medium',
                !compact && 'md:hidden',
                !reportable && 'text-muted-foreground',
              )}
            />
          </div>

          <div className={cn('flex items-center justify-between gap-2', !compact && 'md:block')}>
            <div className="flex min-w-0 flex-wrap items-center gap-1 text-xs text-muted-foreground">
              <span
                className="size-1.5 shrink-0 rounded-full"
                style={{ backgroundColor: tx.institution.color }}
                aria-hidden="true"
              />
              <span className="max-w-[120px] truncate">{tx.account.name}</span>
              {tx.card && <span className="shrink-0 tabular-nums">•{tx.card.last4}</span>}
              {(showDate || tx.occurredAt) && (
                <span className="shrink-0 tabular-nums">
                  ·{' '}
                  {[
                    showDate ? formatDateBR(tx.date).slice(0, 5) : null,
                    tx.occurredAt ? formatTimeBR(tx.occurredAt) : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              )}
              <span className={cn('shrink-0', !compact && 'md:hidden')}>
                · {PAYMENT_METHOD_LABELS[tx.paymentMethod]}
              </span>
              {!reportable && (
                <span className="shrink-0">
                  · {KIND_LABELS[tx.kind]} (fora dos gastos)
                </span>
              )}
              {tx.status === 'pending' && <span className="shrink-0 text-warning">· pendente</span>}
              {projected && <span className="shrink-0 text-warning">· prevista</span>}
              {merchantDiffers && (
                <span className="max-w-[100px] shrink-0 truncate">
                  ·{' '}
                  <Link
                    href={`/estabelecimentos/${tx.merchant!.id}`}
                    className="relative z-10 hidden hover:underline focus-visible:underline md:inline"
                  >
                    {tx.merchant!.name}
                  </Link>
                  <span className="md:hidden">{tx.merchant!.name}</span>
                </span>
              )}
              {tx.installment && (
                <span
                  className="shrink-0 tabular-nums"
                  aria-label={`Parcela ${tx.installment.number} de ${tx.installment.total}`}
                >
                  · {tx.installment.number}/{tx.installment.total}
                </span>
              )}
              {tx.tags.map((t) => (
                <span key={t.id} className="inline-flex shrink-0 items-center gap-1">
                  · <span className="size-1.5 rounded-full" style={{ backgroundColor: t.color }} aria-hidden="true" />
                  {t.name}
                </span>
              ))}
            </div>

            {uncategorized && (
              <div className={cn('relative z-10 flex shrink-0 items-center', !compact && 'md:hidden')}>
                <CategoryCell
                  tx={tx}
                  categories={categories}
                  onRecategorize={onRecategorize}
                  open={mobilePickerOpen}
                  onOpenChange={handlePickerOpenChange}
                  touchTarget
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={() => onOpen(tx)}
                  aria-label="Detalhes"
                  title="Detalhes"
                  className="size-11 text-muted-foreground hover:text-foreground md:hidden"
                >
                  <ChevronRight className="size-4" />
                </Button>
              </div>
            )}
          </div>
        </div>
      </div>

      {!compact && (
        <>
          {/* Coluna 2 (desktop apenas): CategoryCell */}
          <div className="relative z-10 hidden min-w-0 items-center md:flex">
            <CategoryCell tx={tx} categories={categories} onRecategorize={onRecategorize} />
          </div>

          {/* Coluna 3 (desktop apenas): Forma de pagamento */}
          <div className="hidden truncate text-xs text-muted-foreground md:block">
            {PAYMENT_METHOD_LABELS[tx.paymentMethod]}
          </div>
        </>
      )}
    </li>
  );
});
