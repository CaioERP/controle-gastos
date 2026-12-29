'use client';

import * as React from 'react';
import Link from 'next/link';
import { Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger,
} from '@/components/ui/dialog';
import { useFormAction } from '@/components/forms/use-form-action';
import { toCents } from '@/server/domain/money';
import { toRateBps } from '@/server/investments/math';
import type { AssetClass, InvestmentIndexer } from '@/server/domain/enums';
import { deleteManualHoldingAction, upsertManualHoldingAction } from '@/app/(app)/investimentos/actions';
import type { HoldingRow } from '@/server/queries/investments';
import { FixedIncomeFields } from './fixed-income-fields';
import { HoldingIdentityFields } from './holding-identity-fields';
import { HoldingPositionFields } from './holding-position-fields';
import { centsToInput, parseCentsInput, parseQuantityInput, quantityToInput } from './input-format';

type ManualHoldingDialogProps = {
  holding?: HoldingRow;
  accounts: Array<{ id: string; name: string; institutionName: string }>;
  trigger?: React.ReactNode;
};

function ManualHoldingForm({
  holding,
  accounts,
  onClose,
}: {
  holding?: HoldingRow;
  accounts: Array<{ id: string; name: string; institutionName: string }>;
  onClose: () => void;
}) {
  const [deleting, startDeleteTransition] = React.useTransition();
  const isEditing = Boolean(holding);
  // Posição sincronizada (Pluggy): só quantidade e valores podem ser ajustados (R9); o resto vem da sincronização.
  const isSynced = Boolean(holding && holding.source !== 'manual');

  const [accountId, setAccountId] = React.useState(holding?.accountId ?? accounts[0]?.id ?? '');
  const [assetClass, setAssetClass] = React.useState<AssetClass>(holding?.assetClass ?? 'fixed_income');
  const [name, setName] = React.useState(holding?.assetName ?? '');
  const [ticker, setTicker] = React.useState(holding?.ticker ?? '');
  const [indexer, setIndexer] = React.useState<InvestmentIndexer | ''>(holding?.indexer ?? 'cdi');
  const [rate, setRate] = React.useState(
    holding?.rateBps ? (holding.rateBps / 100).toString().replace('.', ',') : '',
  );
  const [maturityDate, setMaturityDate] = React.useState(holding?.maturityDate ?? '');
  const [isTaxExempt, setIsTaxExempt] = React.useState(holding?.isTaxExempt ?? false);
  const [quantity, setQuantity] = React.useState(holding ? quantityToInput(holding.quantity) : '1');
  const [invested, setInvested] = React.useState(holding ? centsToInput(holding.investedCents) : '');
  const [currentValue, setCurrentValue] = React.useState(
    holding ? centsToInput(holding.currentValueCents) : '',
  );

  const showFixedIncomeFields = assetClass === 'fixed_income' || assetClass === 'treasury';

  const { errors, clearError, pending, submit } = useFormAction({
    validate: () => {
      const next: Record<string, string> = {};
      if (!accountId) next.account = 'Selecione a conta de investimento';
      if (!name.trim()) next.name = 'Informe o nome do ativo';
      const rateText = rate.trim().replace(/%$/, '');
      if (showFixedIncomeFields && !isSynced && rateText && !/^\d+([.,]\d+)?$/.test(rateText)) {
        next.rate = 'Taxa contratada inválida';
      }
      const qty = parseQuantityInput(quantity);
      if (!qty.ok) next.quantity = qty.message;
      if (parseCentsInput(invested) === null) {
        next.invested = invested.trim() ? 'Valor monetário inválido' : 'Informe o valor aplicado';
      }
      if (parseCentsInput(currentValue) === null) {
        next.currentValue = currentValue.trim() ? 'Valor monetário inválido' : 'Informe o valor bruto atual';
      }
      return next;
    },
    action: () => {
      const qty = parseQuantityInput(quantity);
      const rateText = rate.trim().replace(/%$/, '');
      const investedCents = toCents(invested || '0');
      const currentValueCents = toCents(currentValue || invested || '0');

      return upsertManualHoldingAction({
        holdingId: holding?.id,
        accountId,
        assetClass,
        name: name.trim(),
        ticker: ticker.trim() ? ticker.trim().toUpperCase() : null,
        indexer: showFixedIncomeFields && indexer ? indexer : null,
        rateBps: showFixedIncomeFields && rateText ? toRateBps(rateText) : null,
        maturityDate: showFixedIncomeFields && maturityDate ? maturityDate : null,
        isTaxExempt: showFixedIncomeFields ? isTaxExempt : false,
        quantity: qty.ok ? qty.value : '1',
        investedCents,
        currentValueCents,
      });
    },
    successMessage: isEditing ? 'Posição atualizada com sucesso' : 'Posição cadastrada com sucesso',
    errorMessage: 'Erro ao salvar posição',
    onSuccess: onClose,
  });

  const handleDelete = () => {
    if (!holding) return;
    if (!confirm(`Deseja realmente excluir a posição "${holding.assetName}"?`)) return;

    startDeleteTransition(async () => {
      const res = await deleteManualHoldingAction({ holdingId: holding.id });
      if (res.ok) {
        toast.success('Posição excluída com sucesso');
        onClose();
      } else {
        toast.error(res.error.message || 'Erro ao excluir posição');
      }
    });
  };

  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      className="space-y-4"
    >
      <DialogHeader>
        <DialogTitle>{isEditing ? 'Editar posição' : 'Nova posição manual de investimento'}</DialogTitle>
        <DialogDescription>
          {isSynced
            ? 'Posição sincronizada pelo Open Finance: ajuste quantidade e valores. O ajuste é preservado nas próximas sincronizações.'
            : isEditing
              ? 'Atualize os dados e valores da sua posição de investimento.'
              : 'Cadastre ativos de renda fixa, ações, FIIs ou cripto não sincronizados automaticamente.'}
        </DialogDescription>
      </DialogHeader>

      {accounts.length === 0 ? (
        <div className="rounded-lg border border-amber-500/20 bg-amber-500/10 p-3 text-xs text-amber-900 dark:text-amber-200">
          Nenhuma conta encontrada. Crie primeiro uma conta de investimento na aba{' '}
          <Link href="/contas" className="underline font-semibold">
            Contas e cartões
          </Link>
          .
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <HoldingIdentityFields
          holding={holding}
          accounts={accounts}
          accountId={accountId}
          assetClass={assetClass}
          ticker={ticker}
          name={name}
          isSynced={isSynced}
          errors={errors}
          onAccountChange={(val) => {
            setAccountId(val);
            clearError('account');
          }}
          onAssetClassChange={setAssetClass}
          onTickerChange={setTicker}
          onNameChange={(val) => {
            setName(val);
            clearError('name');
          }}
        />

        {showFixedIncomeFields ? (
          <FixedIncomeFields
            indexer={indexer}
            rate={rate}
            maturityDate={maturityDate}
            isTaxExempt={isTaxExempt}
            disabled={isSynced}
            rateError={errors.rate}
            onIndexerChange={setIndexer}
            onRateChange={(val) => {
              setRate(val);
              clearError('rate');
            }}
            onMaturityDateChange={setMaturityDate}
            onTaxExemptChange={setIsTaxExempt}
          />
        ) : null}

        <HoldingPositionFields
          quantity={quantity}
          invested={invested}
          currentValue={currentValue}
          errors={errors}
          onQuantityChange={(val) => {
            setQuantity(val);
            clearError('quantity');
          }}
          onInvestedChange={(val) => {
            setInvested(val);
            clearError('invested');
          }}
          onCurrentValueChange={(val) => {
            setCurrentValue(val);
            clearError('currentValue');
          }}
        />
      </div>

      <DialogFooter className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-2 pt-2">
        {isEditing && holding?.source === 'manual' ? (
          <Button
            type="button"
            variant="destructive"
            size="sm"
            onClick={handleDelete}
            disabled={pending || deleting}
            className="gap-1.5 sm:mr-auto"
          >
            <Trash2 className="size-4" />
            <span>{deleting ? 'Excluindo...' : 'Excluir'}</span>
          </Button>
        ) : (
          <span />
        )}

        <div className="flex items-center gap-2">
          <DialogClose
            render={
              <Button type="button" variant="outline" size="sm" disabled={pending || deleting}>
                Cancelar
              </Button>
            }
          />
          <Button type="submit" size="sm" disabled={pending || deleting}>
            {pending ? 'Salvando...' : 'Salvar posição'}
          </Button>
        </div>
      </DialogFooter>
    </form>
  );
}

export function ManualHoldingDialog({ holding, accounts, trigger }: ManualHoldingDialogProps) {
  const [open, setOpen] = React.useState(false);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        render={
          (trigger as React.ReactElement) ?? (
            <Button size="sm" className="gap-1.5">
              <Plus className="size-4" />
              <span>Nova posição manual</span>
            </Button>
          )
        }
      />

      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <ManualHoldingForm
          key={holding?.id ?? 'new'}
          holding={holding}
          accounts={accounts}
          onClose={() => setOpen(false)}
        />
      </DialogContent>
    </Dialog>
  );
}
