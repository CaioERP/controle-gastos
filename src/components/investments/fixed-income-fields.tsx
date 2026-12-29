'use client';

import { FormField } from '@/components/forms/form-field';
import { SelectField } from '@/components/forms/select-field';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { INVESTMENT_INDEXERS, type InvestmentIndexer } from '@/server/domain/enums';
import { INVESTMENT_INDEXER_LABELS } from '@/server/domain/labels';

type FixedIncomeFieldsProps = {
  indexer: InvestmentIndexer | '';
  rate: string;
  maturityDate: string;
  isTaxExempt: boolean;
  disabled: boolean;
  rateError?: string;
  onIndexerChange: (value: InvestmentIndexer) => void;
  onRateChange: (value: string) => void;
  onMaturityDateChange: (value: string) => void;
  onTaxExemptChange: (checked: boolean) => void;
};

/** Seção de campos específicos de renda fixa e Tesouro Direto. */
export function FixedIncomeFields({
  indexer,
  rate,
  maturityDate,
  isTaxExempt,
  disabled,
  rateError,
  onIndexerChange,
  onRateChange,
  onMaturityDateChange,
  onTaxExemptChange,
}: FixedIncomeFieldsProps) {
  return (
    <>
      <FormField id="indexer" label="Indexador">
        <SelectField
          value={indexer}
          onChange={(e) => onIndexerChange(e.target.value as InvestmentIndexer)}
          disabled={disabled}
        >
          {INVESTMENT_INDEXERS.map((idx) => (
            <option key={idx} value={idx}>
              {INVESTMENT_INDEXER_LABELS[idx]}
            </option>
          ))}
        </SelectField>
      </FormField>

      <FormField id="rate" label="Taxa contratada (%)" error={rateError}>
        <Input
          value={rate}
          onChange={(e) => onRateChange(e.target.value)}
          placeholder="Ex.: 110 (para 110% CDI) ou 6,25 (IPCA + 6,25%)"
          disabled={disabled}
        />
      </FormField>

      <FormField id="maturityDate" label="Data de vencimento">
        <Input
          type="date"
          value={maturityDate}
          onChange={(e) => onMaturityDateChange(e.target.value)}
          disabled={disabled}
        />
      </FormField>

      <div className="flex items-center space-x-2 pt-6">
        <Checkbox
          id="isTaxExempt"
          checked={isTaxExempt}
          onCheckedChange={(checked) => onTaxExemptChange(Boolean(checked))}
          disabled={disabled}
        />
        <Label htmlFor="isTaxExempt" className="text-xs font-normal cursor-pointer">
          Isento de Imposto de Renda (LCI, LCA, CRI, CRA)
        </Label>
      </div>
    </>
  );
}
