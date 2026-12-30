'use client';

import { FormField } from '@/components/forms/form-field';
import { MoneyInput } from '@/components/forms/money-input';
import { Input } from '@/components/ui/input';

type HoldingPositionFieldsProps = {
  quantity: string;
  invested: string;
  currentValue: string;
  errors: Record<string, string>;
  onQuantityChange: (value: string) => void;
  onInvestedChange: (value: string) => void;
  onCurrentValueChange: (value: string) => void;
};

/** Campos de quantidade e valores financeiros de uma posição de investimento. */
export function HoldingPositionFields({
  quantity,
  invested,
  currentValue,
  errors,
  onQuantityChange,
  onInvestedChange,
  onCurrentValueChange,
}: HoldingPositionFieldsProps) {
  return (
    <>
      <FormField id="quantity" label="Quantidade" error={errors.quantity}>
        <Input
          value={quantity}
          onChange={(e) => onQuantityChange(e.target.value)}
          placeholder="Ex.: 100 ou 0,015"
          inputMode="decimal"
        />
      </FormField>

      <FormField id="invested" label="Valor aplicado (R$)" error={errors.invested}>
        <MoneyInput
          value={invested}
          onChange={(e) => onInvestedChange(e.target.value)}
          placeholder="Ex.: 1.000,00"
        />
      </FormField>

      <FormField
        id="currentValue"
        label="Valor bruto atual (R$)"
        error={errors.currentValue}
        className="sm:col-span-2"
      >
        <MoneyInput
          value={currentValue}
          onChange={(e) => onCurrentValueChange(e.target.value)}
          placeholder="Ex.: 1.050,00"
        />
      </FormField>
    </>
  );
}
