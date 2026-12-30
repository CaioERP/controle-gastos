'use client';

import { FormField } from '@/components/forms/form-field';
import { SelectField } from '@/components/forms/select-field';
import { Input } from '@/components/ui/input';
import { ASSET_CLASSES, type AssetClass } from '@/server/domain/enums';
import { ASSET_CLASS_LABELS } from '@/server/domain/labels';
import type { HoldingRow } from '@/server/queries/investments';

type HoldingIdentityFieldsProps = {
  holding?: HoldingRow;
  accounts: Array<{ id: string; name: string; institutionName: string }>;
  accountId: string;
  assetClass: AssetClass;
  ticker: string;
  name: string;
  isSynced: boolean;
  errors: Record<string, string>;
  onAccountChange: (value: string) => void;
  onAssetClassChange: (value: AssetClass) => void;
  onTickerChange: (value: string) => void;
  onNameChange: (value: string) => void;
};

/** Seção de identificação (conta, classe, ticker e nome) da posição de investimento. */
export function HoldingIdentityFields({
  holding,
  accounts,
  accountId,
  assetClass,
  ticker,
  name,
  isSynced,
  errors,
  onAccountChange,
  onAssetClassChange,
  onTickerChange,
  onNameChange,
}: HoldingIdentityFieldsProps) {
  return (
    <>
      <FormField id="account" label="Conta de investimento" error={errors.account} className="sm:col-span-2">
        <SelectField
          value={accountId}
          onChange={(e) => onAccountChange(e.target.value)}
          disabled={isSynced}
        >
          {isSynced && holding && !accounts.some((acc) => acc.id === holding.accountId) ? (
            <option value={holding.accountId}>
              {holding.institutionName} — {holding.accountName}
            </option>
          ) : null}
          {accounts.map((acc) => (
            <option key={acc.id} value={acc.id}>
              {acc.institutionName} — {acc.name}
            </option>
          ))}
        </SelectField>
      </FormField>

      <FormField id="assetClass" label="Classe do ativo">
        <SelectField
          value={assetClass}
          onChange={(e) => onAssetClassChange(e.target.value as AssetClass)}
          disabled={isSynced}
        >
          {ASSET_CLASSES.map((cls) => (
            <option key={cls} value={cls}>
              {ASSET_CLASS_LABELS[cls]}
            </option>
          ))}
        </SelectField>
      </FormField>

      <FormField
        id="ticker"
        label={<>Ticker / Código <span className="text-xs text-muted-foreground">(opcional)</span></>}
      >
        <Input
          value={ticker}
          onChange={(e) => onTickerChange(e.target.value)}
          placeholder="Ex.: PETR4, HGLG11, BTC"
          disabled={isSynced}
        />
      </FormField>

      <FormField
        id="name"
        label="Nome do ativo"
        error={errors.name}
        hint={
          isSynced
            ? undefined
            : 'Dica: preencha o ticker acima para permitir a atualização automática de cotações.'
        }
        className="sm:col-span-2"
      >
        <Input
          value={name}
          onChange={(e) => onNameChange(e.target.value)}
          placeholder="Ex.: CDB Banco Inter 110% CDI ou Tesouro Selic 2029"
          disabled={isSynced}
        />
      </FormField>
    </>
  );
}
