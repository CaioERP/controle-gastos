'use client';

import { X } from 'lucide-react';
import { CategoryIcon } from '@/components/transactions/category-badge';
import { CategoryPicker } from '@/components/transactions/category-picker';
import type { FlatCategory } from '@/components/transactions/tx-utils';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import type { CategoryTree } from '@/server/queries/catalog';

type ManualTransactionCategoryFieldProps = {
  categories: CategoryTree[];
  kind: 'expense' | 'income';
  selectedCat: FlatCategory | null;
  onSelect: (cat: FlatCategory | null) => void;
};

/** Seletor de categoria com botão de limpar usado no lançamento manual. */
export function ManualTransactionCategoryField({
  categories,
  kind,
  selectedCat,
  onSelect,
}: ManualTransactionCategoryFieldProps) {
  return (
    <div className="space-y-1.5">
      <Label className="text-xs font-medium">Categoria (opcional)</Label>
      <div className="flex items-center gap-2">
        <CategoryPicker
          categories={categories}
          kind={kind}
          value={selectedCat?.id ?? null}
          onSelect={(cat) => onSelect(cat)}
          trigger={
            <Button type="button" variant="outline" className="w-full justify-start text-left font-normal">
              {selectedCat ? (
                <span className="flex items-center gap-2 truncate">
                  <CategoryIcon
                    name={selectedCat.icon}
                    className="size-4 shrink-0"
                    style={{ color: selectedCat.color }}
                  />
                  <span className="truncate">{selectedCat.name}</span>
                </span>
              ) : (
                <span className="text-muted-foreground">Selecionar categoria...</span>
              )}
            </Button>
          }
        />
        {selectedCat && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={() => onSelect(null)}
            title="Remover categoria"
          >
            <X className="size-4" />
          </Button>
        )}
      </div>
    </div>
  );
}
