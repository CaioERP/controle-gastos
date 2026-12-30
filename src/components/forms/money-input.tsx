'use client';

import * as React from 'react';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

/** Campo monetário com prefixo visual `R$` em centavos digitados como texto pt-BR. */
export function MoneyInput({
  className,
  type = 'text',
  inputMode = 'decimal',
  placeholder = '0,00',
  ...props
}: React.ComponentProps<typeof Input>) {
  return (
    <div className="relative">
      <span
        aria-hidden="true"
        className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm font-medium text-muted-foreground select-none"
      >
        R$
      </span>
      <Input
        type={type}
        inputMode={inputMode}
        placeholder={placeholder}
        className={cn('pl-9', className)}
        {...props}
      />
    </div>
  );
}
